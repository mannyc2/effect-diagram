/**
 * The browser's files: each entry the pages named (islands.ts), written under .build and bundled by Bun with the
 * production condition (no devtools), and the character's chunk. No script ships development code.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { Entries } from "./islands.ts"
import { BuildError, Folders, generate } from "./site.ts"

/** No script ships development code: Effect UI's development checks or hot reload, or a devtools client. */
const development = [
  ["unmounted and mounted again in the same flush", "Effect UI's development checks (#ui/dev)"],
  ["[effect/ui] hot reload", "Effect UI's hot reload (#ui/hot)"],
  ["effect/ui/devtools", "Effect UI's devtools hook"],
  ["ws://localhost:34437", "Effect's devtools client (effect/devtools)"]
] as const

/** A bundle that failed stops the build, with Bun's messages. */
const succeeded = (output: Bun.BuildOutput, what: string): Effect.Effect<Bun.BuildOutput, BuildError> =>
  output.success
    ? Effect.succeed(output)
    : Effect.fail(
      new BuildError({ message: Array.join([what, ...Array.map(output.logs, (log) => log.message)], "\n") })
    )

/** What development code a script holds. */
const heldBy = (output: Bun.BuildArtifact): Effect.Effect<ReadonlyArray<string>> =>
  Effect.map(Effect.promise(() => output.text()), (text) =>
    Array.map(
      Array.filter(development, ([marker]) => String.includes(text, marker)),
      ([, what]) => `${output.path} holds ${what}`
    ))

/** Bundles every entry, a group at a time, then the character's chunk: how many scripts. */
export const bundles = Effect.fn("docs/build/bundles/bundles")(function*() {
  const path = yield* Path.Path
  const { dist, gen } = yield* Folders
  const entries = yield* (yield* Entries).all
  yield* Effect.forEach(entries, (e) => generate(e.name, e.body), { concurrency: 1, discard: true })
  const browser = {
    outdir: path.join(dist, "assets"),
    target: "browser" as const,
    format: "esm" as const,
    minify: true,
    conditions: ["@effect-diagram/source", "production"]
  }
  // Each group on its own, with its chunks split among its entries: the boards' pages share theirs, and an island that
  // starts on first use (the gallery, the room, the playground with its readers) splits only its own. Built together,
  // the islands' chunks (the playground's 33 readers above all) cut the boards' shared code into more and smaller
  // chunks, about 5 KB more on each board's page. The price is a copy of Effect for each group.
  const groups = new Map<string, Array<string>>()
  for (const { group, name } of entries) groups.set(group, Array.append(groups.get(group) ?? [], name))
  const grouped = yield* Effect.forEach(groups.values(), (names) =>
    Effect.promise(() =>
      Bun.build({
        ...browser,
        entrypoints: Array.map(names, (name) => path.join(gen, `${name}.ts`)),
        splitting: true,
        naming: { entry: "[name].js", chunk: "chunk-[hash].js" }
      })
    ), { concurrency: "unbounded" })
  yield* Effect.forEach(grouped, (b) => succeeded(b, "the browser bundle failed"), { concurrency: 1, discard: true })
  // The character's chunk: one file of its own, which the inline loader imports after idle and no page loads
  // statically. It is bundled apart from the pages' scripts so that it leaves their chunks as they were: built with
  // them, it split the chunks the islands share and added about 4 KB to each island page's first load (r10 §10's rule
  // 6: nothing added to a first load). The price is its own copy of Effect, loaded after idle.
  yield* generate("character", `import "../src/character/main.ts"\n`)
  const character = yield* succeeded(
    yield* Effect.promise(() =>
      Bun.build({
        ...browser,
        entrypoints: [path.join(gen, "character.ts")],
        splitting: false,
        naming: { entry: "[name].js" }
      })
    ),
    "the character's bundle failed"
  )
  const scripts = Array.appendAll(Array.flatMap(grouped, (b) => b.outputs), character.outputs)
  const held = Array.flatten(yield* Effect.forEach(scripts, heldBy, { concurrency: "unbounded" }))
  if (held.length > 0) {
    return yield* new BuildError({ message: `the docs' scripts hold development code:\n${Array.join(held, "\n")}` })
  }
  return scripts.length
})

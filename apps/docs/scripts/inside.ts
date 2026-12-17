/**
 * What the package's root entry holds, module by module, into apps/docs/examples/data/inside-root.json: the root
 * entry built by bench/lib/bytes.ts (minified, for a browser, Effect outside), and each source module's bytes in that
 * output as Bun's metafile counts them. Run it from anywhere:
 *
 *   bun apps/docs/scripts/inside.ts
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { SOURCE } from "../../../bench/lib/workspace.ts"
import * as Library from "./library.ts"
import * as Repo from "./repo.ts"

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  // Each module by its path from its package's src/ (apps/docs/scripts/library.ts): the library's source as one tree.
  const pathOf = yield* Library.pathOf()
  const entry = path.join(Repo.root, "packages/effect-diagram/src/index.ts")
  const at = yield* Repo.commit
  const weighed = yield* build(entry, { external: OUTSIDE, conditions: [SOURCE] })
  const out = yield* Effect.promise(() =>
    Bun.build({
      entrypoints: [entry],
      minify: true,
      target: "browser",
      external: [...OUTSIDE],
      conditions: [SOURCE],
      metafile: true
    })
  )
  if (!out.success || out.metafile === undefined) {
    return yield* new Repo.Unexpected({ message: Array.join(Array.map(out.logs, globalThis.String), "\n") })
  }
  const rawInputs = Array.flatMap(
    Record.values(out.metafile.outputs),
    (output) => Record.toEntries(output.inputs)
  )
  const inputs = yield* Effect.forEach(
    rawInputs,
    ([input, { bytesInOutput }]) => {
      const file = pathOf(path.resolve(Repo.root, input))
      return Option.match(file, {
        onNone: () => Effect.fail(new Repo.Unexpected({ message: `a module outside the library's src: ${input}` })),
        onSome: (resolved) => Effect.succeed({ file: resolved, bytes: bytesInOutput })
      })
    },
    { concurrency: 1 }
  )
  const bytes = Record.map(
    Array.groupBy(inputs, (i) => i.file),
    (held) => Number.sumAll(Array.map(held, (i) => i.bytes))
  )
  const modules = Array.map(
    Array.sortWith(Array.filter(Record.toEntries(bytes), ([, n]) => n > 0), ([, n]) => n, Order.flip(Number.Order)),
    ([file, n]) => ({ file, bytes: n })
  )
  yield* fs.writeFileString(
    path.join(Repo.root, "apps/docs/examples/data/inside-root.json"),
    yield* Repo.text({
      at,
      command: "bun apps/docs/scripts/inside.ts",
      entry: ".",
      gzipped: weighed.gzipped,
      minified: weighed.minified,
      modules
    })
  )
  yield* Console.log(`examples/data/inside-root.json: ${modules.length} modules, ${weighed.gzipped} B gzipped`)
})

program.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)

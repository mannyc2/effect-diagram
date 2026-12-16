/**
 * The playground's readers, weighed (format-lazy-grammars): what a text loads for its first word, against every
 * reader at once. Run it after the docs build, which writes the playground's entries under apps/docs/.build:
 *
 *   bun run docs:build && bun --conditions=@effect-diagram/source apps/docs/scripts/lazy.ts
 *
 * The playground's entry is bundled alone, as the build bundles it (src/build/bundles.ts) (a browser target, minified, split, the production
 * condition), each chunk named for its module so a type's reader can be found. Each file is weighed gzipped at
 * level 6, as the build weighs a page for dist/pages.json, and a load counts the files it adds to those already
 * loaded: a chunk two readers share is counted with the first that needs it.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { keys } from "../src/keys.ts"
import * as Repo from "./repo.ts"

/** What the docs build wrote of each page: the bytes it loads first. */
const Pages = Schema.Struct({
  commit: Schema.String,
  pages: Schema.Record(Schema.String, Schema.Struct({ bytes: Schema.Finite }))
})

/** A file of the bundle: the files it imports statically, and its bytes gzipped at level 6. */
interface Chunk {
  readonly imports: ReadonlyArray<string>
  readonly gzipped: number
}

/** A file of the bundle, read. An `import("./x.js")` loads later: it is not a static import. */
const chunkOf = Effect.fnUntraced(function*(dir: string, file: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const text = yield* fs.readFileString(path.join(dir, file))
  const found = Array.fromIterable(String.matchAll(text, /(?:from|import)\s*(\(\s*)?"\.\/([^"]+\.js)"/g))
  const chunk: Chunk = {
    imports: Array.map(Array.filter(found, (m) => m[1] === undefined), (m) => m[2]!),
    gzipped: Bun.gzipSync(new Uint8Array(yield* fs.readFile(path.join(dir, file))), { level: 6 }).length
  }
  return [file, chunk] as const
})

/** What is loaded after a load, and what that load added to it, gzipped. */
interface Load {
  readonly loaded: ReadonlySet<string>
  readonly gzipped: number
}

/** Loads among the bundle's files: what loading some of them adds to what is loaded already. */
const loads = (chunks: ReadonlyMap<string, Chunk>) => {
  const chunk = (file: string): Chunk => {
    const c = chunks.get(file)
    if (c === undefined) throw new Error(`the bundle has no ${file}`)
    return c
  }
  // A file and every file it imports statically: what loading it fetches.
  const closure = (file: string): ReadonlyArray<string> => {
    const seen = new Set<string>()
    const visit = (f: string): void => {
      if (seen.has(f)) return
      seen.add(f)
      for (const next of chunk(f).imports) visit(next)
    }
    visit(file)
    return Array.fromIterable(seen)
  }
  return (loaded: ReadonlySet<string>, entries: ReadonlyArray<string>): Load => {
    const adds = Array.filter(Array.dedupe(Array.flatMap(entries, (e) => closure(e))), (f) => !loaded.has(f))
    return { loaded: new Set([...loaded, ...adds]), gzipped: Number.sumAll(Array.map(adds, (f) => chunk(f).gzipped)) }
  }
}

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const app = path.join(Repo.root, "apps/docs")
  const at = yield* Repo.commit
  const pages = yield* Repo.readJson(path.join(app, "dist/pages.json"), Pages)
  const first = pages.pages["/play"]?.bytes
  if (first === undefined) {
    return yield* new Repo.Unexpected({ message: "dist/pages.json has no /play: run bun run docs:build first" })
  }
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "docs-lazy-" })
  const built = yield* Effect.promise(() =>
    Bun.build({
      entrypoints: [path.join(app, ".build/play.ts")],
      outdir: dir,
      target: "browser",
      format: "esm",
      minify: true,
      splitting: true,
      conditions: ["@effect-diagram/source", "production"],
      naming: { entry: "[name].js", chunk: "[name]-[hash].js" }
    })
  )
  if (!built.success) {
    return yield* new Repo.Unexpected({
      message: Array.join(["the playground's bundle failed", ...Array.map(built.logs, globalThis.String)], "\n")
    })
  }
  const files = yield* fs.readDirectory(dir)
  // The chunk a lazy import of this module became.
  const named = (name: string): Effect.Effect<string, Repo.Unexpected> =>
    Option.match(Array.findFirst(files, (x) => String.startsWith(x, `${name}-`) && String.endsWith(x, ".js")), {
      onNone: () => Effect.fail(new Repo.Unexpected({ message: `no chunk for ${name}` })),
      onSome: Effect.succeed
    })
  const chunks = yield* Effect.forEach(Array.filter(files, String.endsWith(".js")), (f) => chunkOf(dir, f), {
    concurrency: 1
  })
  const load = loads(new Map(chunks))
  const shell = load(new Set(), ["play.js"])
  const playground = load(shell.loaded, [yield* named("Play")])
  const reading = load(playground.loaded, [yield* named("PlayRead")])
  const readers = yield* Effect.forEach(keys, (type) => named(`play-${type}`), { concurrency: 1 })
  // Each type's reader alone, after the reading: what a text of that type loads first.
  const types = Array.map(Array.zip(keys, readers), ([type, reader]) => ({
    type,
    gzipped: load(reading.loaded, [reader]).gzipped
  }))
  const all = load(reading.loaded, readers).gzipped
  yield* Repo.write(at, "playground-readers.json", {
    site: pages.commit,
    command: "bun run docs:build && bun --conditions=@effect-diagram/source apps/docs/scripts/lazy.ts (gzip level 6)",
    first,
    playground: playground.gzipped,
    reading: reading.gzipped,
    all,
    types
  })
})

program.pipe(Effect.scoped, Effect.provide(BunServices.layer), BunRuntime.runMain)

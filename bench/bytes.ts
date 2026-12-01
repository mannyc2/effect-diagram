/**
 * What fills an entry point's bytes. `bun run bench` holds each entry point to one number. This says where the
 * number comes from: each module in the bundle a page loads, the bytes it has there, the bytes the page would
 * stop loading without it, and the imports that bring it in. It prints a table, or JSON for a tool or an agent.
 *
 *   bun run bytes                    every entry point in budgets.json: its size and its budget
 *   bun run bytes ./board            what fills one of them, by its name there
 *   bun run bytes src/draw/Layered.ts    or any file, built the same way
 *   bun run bytes bench/fixtures/mermaid-lazy.ts --first    only what the file loads at first, where it loads the rest later
 *   bun run bytes . --json           as JSON
 *   bun run bytes . --top 40         more than the first 20 modules
 *   bun run bytes . ./board --sizes  sizes alone, for the ones named
 *
 * Both numbers are measured. `minified` is the bundler's own count of a module's bytes in the bundle, and the
 * modules' counts add up to the bundle. `saved` is the gzipped bytes the bundle loses when it is built again
 * with that module's exports emptied, so it counts the module and whatever only the module brought in. The
 * `saved` of two modules don't add up: a module that imports another counts the other too. Each `saved` is a
 * build, so it is measured for the modules shown, the largest `--top` of them.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import budgets from "./budgets.json" with { type: "json" }
import { renamed } from "./chunks.ts"

const rootDir = Effect.map(Path.Path, (path) => path.resolve(import.meta.dirname, ".."))

/**
 * How a page's bundler builds a file: minified, for a browser, with Effect and Effect UI outside, and
 * each package of the split read as its source, as the repo reads it, so a presenter's fixture in its own package
 * builds against this one's `src`.
 */
const PAGE: Pick<Bun.BuildConfig, "minify" | "target" | "external" | "conditions"> = {
  minify: true,
  target: "browser",
  external: ["effect", "effect/*", "@effect/ui", "@effect/ui/*"],
  conditions: ["@effect-diagram/source"]
}

/**
 * An entry point as budgets.json holds it: the file it names, the gzipped bytes it may take, the page in
 * bench/fixtures that uses it where the gate measures it by its use, and `first` where it loads its parts on
 * first use, so that what counts is what it loads at first.
 */
export type Entry = Readonly<{ file: string; budget: number; fixture?: string; first?: boolean }>

export const ENTRIES: ReadonlyArray<readonly [string, Entry]> = Object.entries(budgets.bytes.entries)

export type Size = Readonly<{ minified: number; gzipped: number }>

export type Module = Readonly<{
  /** The module's file, from the package's root. */
  module: string
  /** The module's minified bytes in the bundle. */
  minified: number
  /** The gzipped bytes the bundle loses with the module's exports emptied. The file built has none, and neither has a module past the largest few. */
  saved?: number
  /** The imports that bring the module in, from the file built to the module, by the shortest way. */
  via: ReadonlyArray<string>
}>

/** A file's bundle and the modules in it, the largest first. */
export type Filled = Size & Readonly<{ file: string; modules: ReadonlyArray<Module> }>

type Meta = NonNullable<Bun.BuildOutput["metafile"]>

type Bundle = Size & Readonly<{
  inputs: Meta["inputs"]
  /** Each file in the bundle, as the bundler names it, with its minified bytes there. */
  modules: ReadonlyMap<string, number>
}>

/**
 * A file's bundle, or why it didn't build. With `first`, the bundle is what a page loads at first: the file's
 * own chunk and the chunks that one imports, each gzipped by itself as a page fetches it, without the chunks an
 * `import()` loads later. Each chunk is named by the modules it holds (chunks.ts), so the same files weigh the same
 * from any folder.
 */
const bundle = Effect.fnUntraced(function*(file: string, first: boolean, files: Record<string, string> = {}) {
  const [path, root] = yield* Effect.zip(Path.Path, rootDir)
  const entry = path.resolve(root, file)
  const out = yield* Effect.promise(() => Bun.build({ ...PAGE, entrypoints: [entry], files, metafile: true, splitting: first }))
  if (!out.success || out.metafile === undefined) return out.logs.join("\n")
  const chunks = out.metafile.outputs
  const own = Object.keys(chunks).find((chunk) => chunks[chunk]?.entryPoint !== undefined) ?? ""
  const loaded = new Set([own])
  for (const chunk of loaded) {
    for (const { path: next, kind } of chunks[chunk]?.imports ?? []) if (kind !== "dynamic-import" && chunks[next] !== undefined) loaded.add(next)
  }
  let minified = 0
  let gzipped = 0
  const modules = new Map<string, number>()
  // The metafile names a chunk's modules from the folder the build runs in.
  const modulesOf = (chunkPath: string) => Object.keys(chunks[chunkPath]?.inputs ?? {}).map((input) => path.resolve(input))
  const rawChunks = yield* Effect.forEach(
    out.outputs,
    (output) => Effect.promise(async () => ({ name: output.hash, text: await output.text(), modules: modulesOf(output.path) })),
    { concurrency: "unbounded" }
  )
  const texts = renamed(rawChunks, path.dirname(entry))
  for (const [at, output] of out.outputs.entries()) {
    if (!loaded.has(output.path)) continue
    const text = texts[at] ?? ""
    minified += text.length
    gzipped += Bun.gzipSync(text).length
    for (const [key, { bytesInOutput }] of Object.entries(chunks[output.path]?.inputs ?? {})) modules.set(key, bytesInOutput)
  }
  return { minified, gzipped, inputs: out.metafile.inputs, modules } satisfies Bundle
})

/** A file built as a page's bundler builds it, minified and gzipped: the whole of it, or what it loads at first. */
export const built = Effect.fnUntraced(function*(file: string, first = false) {
  const out = yield* bundle(file, first)
  if (typeof out === "string") return yield* Effect.die(`${file} didn't build: ${out}`)
  return { minified: out.minified, gzipped: out.gzipped } satisfies Size
})

const transpiler = new Bun.Transpiler({ loader: "ts" })

/** A module with the exports of the one at the path and nothing in them. */
const emptied = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const text = yield* fs.readFileString(file)
  return transpiler.scan(text).exports.map((name) => (name === "default" ? "export default undefined" : `export const ${name} = undefined`)).join("\n")
})

/**
 * The shortest chain of imports from one of the bundle's files to each file it reaches. What is outside the
 * bundle has no imports here, and in a first load that is what loads later too, so no chain passes through either.
 */
const ways = (inputs: Meta["inputs"], from: string): ReadonlyMap<string, ReadonlyArray<string>> => {
  const found = new Map<string, ReadonlyArray<string>>([[from, [from]]])
  const queue = [from]
  for (const at of queue) {
    for (const { path } of inputs[at]?.imports ?? []) {
      if (found.has(path)) continue
      found.set(path, [...(found.get(at) ?? []), path])
      queue.push(path)
    }
  }
  return found
}

/** What fills the bundle of a file, given from the package's root, with `saved` measured for the largest `top` modules. */
export const filled = Effect.fnUntraced(function*(file: string, first = false, top = Infinity) {
  const [path, root, whole] = yield* Effect.all([Path.Path, rootDir, bundle(file, first)])
  if (typeof whole === "string") return yield* Effect.die(`${file} didn't build: ${whole}`)
  // The bundler names each file from the folder it runs in.
  const named = (key: string): string => path.relative(root, path.resolve(key))
  const entry = Object.keys(whole.inputs).find((key) => named(key) === path.relative(root, path.resolve(root, file))) ?? ""
  const via = ways(whole.inputs, entry)
  const modules: Array<Module> = []
  for (const [at, [key, minified]] of [...whole.modules].sort((a, b) => b[1] - a[1]).entries()) {
    const resolved = path.resolve(key)
    const without = key === entry || at >= top ? undefined : yield* bundle(file, first, { [resolved]: yield* emptied(resolved) })
    modules.push({
      module: named(key),
      minified,
      ...(without === undefined || typeof without === "string" ? {} : { saved: whole.gzipped - without.gzipped }),
      via: (via.get(key) ?? []).map(named)
    })
  }
  // The bundler counts no modules in a stylesheet, which is all its own.
  if (modules.length === 0) modules.push({ module: named(entry), minified: whole.minified, via: [named(entry)] })
  return { file, minified: whole.minified, gzipped: whole.gzipped, modules } satisfies Filled
})

const command = Command.make(
  "bytes",
  {
    asked: Argument.String("name").pipe(Argument.atLeast(0)),
    top: Flag.Int("top").pipe(Flag.withDefault(20)),
    first: Flag.Boolean("first").pipe(Flag.withDefault(false)),
    sizes: Flag.Boolean("sizes").pipe(Flag.withDefault(false)),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false))
  },
  Effect.fnUntraced(function*({ asked, top, first: wantFirst, sizes: sizesOnly, json }) {
    // What a name asks for: an entry point as budgets.json has it, built as the page that uses it where it names one, or a file.
    const named = asked.length === 0 ? ENTRIES.map(([entry]) => entry) : asked
    const wanted = named.map((name) => {
      const given = ENTRIES.find(([entry]) => entry === name)?.[1]
      return given === undefined
        ? { file: name, first: wantFirst }
        : { entry: name, budget: given.budget, file: given.fixture ?? given.file, first: given.first === true }
    })
    if (asked.length === 0 || sizesOnly) {
      const sizes = yield* Effect.forEach(
        wanted,
        ({ first, ...row }) => Effect.map(built(row.file, first), (size) => ({ ...row, ...size })),
        { concurrency: "unbounded" }
      )
      if (json) {
        yield* Console.log(JSON.stringify(sizes, null, 2))
      } else {
        yield* Console.log(" gzipped   budget  minified  entry point, and the file built")
        for (const row of sizes) {
          yield* Console.log(`${String(row.gzipped).padStart(8)} ${String(row.budget ?? "").padStart(8)} ${String(row.minified).padStart(9)}  ${row.entry === undefined ? "" : `${row.entry} as `}${row.file}`)
        }
      }
      return
    }
    const results = yield* Effect.forEach(
      wanted,
      ({ first, ...row }) => Effect.map(filled(row.file, first, top), (found) => ({ ...row, ...found }))
    )
    if (json) {
      yield* Console.log(JSON.stringify(results, null, 2))
    } else {
      for (const result of results) {
        const held = result.budget === undefined ? "" : ` against a budget of ${result.budget}`
        yield* Console.log(`\n${result.entry === undefined ? "" : `${result.entry} as `}${result.file}: ${result.gzipped} gzipped${held}, ${result.minified} minified, ${result.modules.length} modules`)
        yield* Console.log("minified   saved  module, and what imports it")
        for (const row of result.modules.slice(0, top)) {
          yield* Console.log(`${String(row.minified).padStart(8)} ${String(row.saved ?? "").padStart(7)}  ${row.module}${row.via.length > 1 ? `  from ${row.via[row.via.length - 2]}` : ""}`)
        }
        if (result.modules.length > top) yield* Console.log(`${" ".repeat(18)}and ${result.modules.length - top} smaller modules: --top ${result.modules.length} lists them`)
      }
    }
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}

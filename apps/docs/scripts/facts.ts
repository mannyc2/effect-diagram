/**
 * The library's own data, read from this repository into apps/docs/examples/data, where the examples that draw it
 * read it (committed, so a test never reads the repository's moving parts). Run it again to refresh them all, or name
 * the files to refresh only those (`cli-timings.json` and `png-ihdr.json` are read together, from one run of the
 * command line):
 *
 *   bun apps/docs/scripts/facts.ts
 *   bun apps/docs/scripts/facts.ts board-imports.json
 *
 * Each file records the commit it was read at. Lines are counted as `wc -l` counts them: every line of every `.ts`
 * file. `rewrite-merges.json` reads the `rewrite` branch, so a full run needs it.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
// pattern-exception: PAT-04 — the timed region: a step of the command line, spawned and waited for between two clock reads (bench: no harness code inside a measurement)
// oxlint-disable-next-line effecttsgo/node-builtin-import
import { execFileSync } from "node:child_process"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { entries, SOURCE } from "../../../bench/lib/workspace.ts"
import * as Library from "./library.ts"
import * as Repo from "./repo.ts"

/** A file's lines, as `wc -l` counts them. */
const linesOf = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return String.split(yield* fs.readFileString(file), "\n").length - 1
})

/** The lines of these files, together. */
const sum = Effect.fnUntraced(function*(files: ReadonlyArray<string>) {
  return Number.sumAll(yield* Effect.forEach(files, linesOf, { concurrency: 1 }))
})

/** The library's `.ts` files under a folder of its source (`types/pie`), at any depth: absolute. */
const tsFiles = (files: ReadonlyArray<Library.SourceFile>, dir: string): ReadonlyArray<string> =>
  Array.flatMap(files, (f) => String.startsWith(f.path, `${dir}/`) && String.endsWith(f.path, ".ts") ? [f.file] : [])

/** The names a folder of the library's source holds, a step down ("" is its root): files and folders, each once. */
const namesIn = (files: ReadonlyArray<Library.SourceFile>, dir: string): ReadonlyArray<string> => {
  const under = dir === "" ? "" : `${dir}/`
  return Array.dedupe(Array.flatMap(files, (f) =>
    String.startsWith(f.path, under)
      ? [Array.headNonEmpty(String.split(String.slice(f.path, under.length), "/"))]
      : []))
}

/** Whether a name of the library's source is a folder. */
const isFolder = (files: ReadonlyArray<Library.SourceFile>, name: string): boolean =>
  Array.some(files, (f) => String.startsWith(f.path, `${name}/`))

/** A merge into `rewrite` (`<hash>\t<date>\t<subject>`): its lane, from the lane's first commit to the merge. */
const merge = Effect.fnUntraced(function*(row: string) {
  const [hash, merged, subject] = String.split(row, "\t") as [string, string, string]
  const lane = /^Merge (?:branch '?)?(?:lane\/)?([\w.-]+)/.exec(subject)?.[1] ?? subject
  const times = yield* Repo.git("log", "--format=%cI", `${hash}^1..${hash}^2`)
  const commits = Array.filter(String.split(times, "\n"), (s) => s !== "")
  return {
    lane,
    subject: String.replace(subject, /^Merge lane\/[\w.-]+:\s*/, ""),
    first: commits[commits.length - 1] ?? merged,
    merged,
    commits: commits.length,
    hash: String.slice(hash, 0, 8)
  }
})

// The rewrite's lanes: each merge into `rewrite`, from the lane's first commit to the merge.
const merges = Effect.gen(function*() {
  const log = yield* Repo.git("log", "--first-parent", "--merges", "--reverse", "--format=%H%x09%cI%x09%s", "rewrite")
  return {
    command: "git log --first-parent --merges rewrite",
    merges: yield* Effect.forEach(String.split(log, "\n"), merge, { concurrency: 1 })
  }
})

/** A type's files, and the lines of its Mermaid reader against the rest (its model and drawing). */
const typeLines = Effect.fnUntraced(function*(source: ReadonlyArray<Library.SourceFile>, key: string) {
  const files = tsFiles(source, `types/${key}`)
  const reader = Array.filter(files, String.endsWith("/mermaid.ts"))
  const mermaid = yield* sum(reader)
  return {
    key,
    files: files.length,
    mermaid,
    model: yield* sum(Array.filter(files, (f) => !Array.contains(reader, f)))
  }
})

// Lines by folder of the library's source (apps/docs/scripts/library.ts: the packages' src/ folders as one tree), and each
// type's model and drawing against its Mermaid reader.
const srcLines = Effect.gen(function*() {
  const source = yield* Library.sourceFiles()
  const names = namesIn(source, "")
  const top = Array.flatMap(
    source,
    (f) => !String.includes(f.path, "/") && String.endsWith(f.path, ".ts") ? [f.file] : []
  )
  const folders = Array.filter(names, (d) => isFolder(source, d))
  const groups = [
    { area: "public modules", files: top },
    ...Array.map(Array.sort(folders, String.Order), (d) => ({ area: d, files: tsFiles(source, d) }))
  ]
  const areas = yield* Effect.forEach(
    groups,
    ({ area, files }) => Effect.map(sum(files), (lines) => ({ area, files: files.length, lines })),
    { concurrency: 1 }
  )
  const keys = Array.sort(namesIn(source, "types"), String.Order)
  const types = yield* Effect.forEach(keys, (key) => typeLines(source, key), { concurrency: 1 })
  return { command: "wc -l over the library's src/**/*.ts (apps/docs/scripts/library.ts)", areas, types }
})

// The Mermaid documentation's examples of each type, as the corpus test keeps them.
const corpus = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = path.join(Repo.root, "packages/effect-diagram/test/corpus")
  const files = Array.sort(Array.filter(yield* fs.readDirectory(dir), String.endsWith("-docs.json")), String.Order)
  const corpus = yield* Effect.forEach(
    files,
    (f) =>
      Effect.map(Repo.readJson(path.join(dir, f), Schema.Array(Schema.Unknown)), (examples) => ({
        key: pipe(f, String.replace(/-docs\.json$/, ""), String.replace(/^git$/, "gitgraph")),
        examples: examples.length
      })),
    { concurrency: 1 }
  )
  return { command: "the entries of packages/effect-diagram/test/corpus/*-docs.json", corpus }
})

/** What bench/configs/rewrite.json says of bytes: the entries no page loads. */
const Config = Schema.Struct({ bytes: Schema.Struct({ outside: Schema.Record(Schema.String, Schema.String) }) })

// Each entry of effect-diagram (the paths a page imports; its packages' own entries are the same modules) gzipped,
// built alone by bench/lib/bytes.ts (minified for a browser, Effect outside, gzip level 6), but the entries no page
// loads: those the yardstick's config calls outside (the bins' and the test kits').
const bytes = Effect.gen(function*() {
  const { outside } = (yield* Repo.readJson("bench/configs/rewrite.json", Config)).bytes
  const listed = Array.filter(yield* entries(), (entry) => entry.pkg.name === Library.UMBRELLA)
  const rows = yield* Effect.forEach(
    Array.filter(listed, (entry) => !Record.has(outside, entry.subpath)),
    (entry) =>
      Effect.map(
        build(entry.file, { external: OUTSIDE, conditions: [SOURCE] }),
        ({ gzipped }) => ({ entry: entry.subpath, measured: gzipped })
      ),
    { concurrency: 1 }
  )
  return {
    command:
      "bench/lib/bytes.ts build of each entry a page can load (bench/configs/rewrite.json bytes.outside left out)",
    rows
  }
})

/** What these facts read of the package's package.json. */
const Package = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  exports: Schema.Record(Schema.String, Schema.Unknown),
  peerDependencies: Schema.Record(Schema.String, Schema.String),
  peerDependenciesMeta: Schema.optional(
    Schema.Record(Schema.String, Schema.Struct({ optional: Schema.optional(Schema.Boolean) }))
  )
})

// The package's entry points other than the 33 types, and its peers. The types' entries are four patterns
// (`./types/*` and its `/model`, `/draw` and `/mermaid`), each an entry for every type's folder; a pattern is not
// listed among the entries, nor is a subpath the package closes (`./internal/*: null`).
const exportsOf = Effect.fnUntraced(function*(pkg: typeof Package.Type) {
  const subpaths = Record.keys(pkg.exports)
  const source = yield* Library.sourceFiles()
  const types = Array.filter(namesIn(source, "types"), (name) => isFolder(source, `types/${name}`))
  return {
    command: "packages/effect-diagram/package.json exports",
    exports: Array.filter(subpaths, (k) => !String.startsWith(k, "./types/") && !String.includes(k, "*")),
    typeEntries: Array.filter(subpaths, String.startsWith("./types/")).length * types.length
  }
})

/** What the peers read of each of the library's package.json files. */
const Peers = Schema.Struct({
  peerDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  peerDependenciesMeta: Package.fields.peerDependenciesMeta
})
const decodePeers = Schema.decodeUnknownEffect(Peers)

// The library's peers, each once (effect-diagram's, and those of the packages it re-exports), and what the command's
// own package adds: what only it needs (the library's packages it runs are left out).
const peersOf = Effect.fnUntraced(function*(pkg: typeof Package.Type) {
  const library = yield* Library.libraryPackages()
  const names = Array.map(library, (p) => p.name)
  const read = yield* Effect.forEach(library, (p) => decodePeers(p.json), { concurrency: 1 })
  const peers = Array.flatMap(read, (p) =>
    Array.map(Record.toEntries(p.peerDependencies ?? {}), ([name, range]) => ({
      name,
      range,
      optional: p.peerDependenciesMeta?.[name]?.optional === true
    })))
  const cli = yield* Repo.readJson(
    "apps/cli/package.json",
    Schema.Struct({ dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)) })
  )
  return {
    command: "the library's peerDependencies (apps/docs/scripts/library.ts), apps/cli/package.json dependencies",
    version: pkg.version,
    dependencies: Array.flatMap(
      Record.toEntries(cli.dependencies ?? {}),
      ([name, range]) => Array.contains(names, name) ? [] : [{ name, range }]
    ),
    peers: Array.sort(
      Array.dedupeWith(peers, (a, b) => a.name === b.name),
      Order.mapInput(String.Order, (p: { readonly name: string }) => p.name)
    )
  }
})

// `bun run ready`'s stages, in order, as bench/ready.ts declares them.
const ready = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const text = yield* fs.readFileString(path.join(Repo.root, "bench/ready.ts"))
  const stages = yield* Repo.decode(Schema.Array(Schema.String))(
    `[${/const STAGES = \[([^\]]+)\]/.exec(text)?.[1] ?? ""}]`
  )
  return { command: "the STAGES of bench/ready.ts", stages }
})

/** A name in the source tree, a folder deep: a folder with its count of children, or a file with its lines. */
const treeEntry = Effect.fnUntraced(function*(source: ReadonlyArray<Library.SourceFile>, name: string) {
  if (isFolder(source, name)) return { name: `${name}/`, children: namesIn(source, name).length }
  const file = Array.findFirst(source, (f) => f.path === name)
  return { name, lines: yield* Option.match(file, { onNone: () => Effect.succeed(0), onSome: (f) => linesOf(f.file) }) }
})

// The library's source tree, a folder deep.
const srcTree = Effect.gen(function*() {
  const source = yield* Library.sourceFiles()
  const names = Array.sort(namesIn(source, ""), String.Order)
  return {
    command: "ls of the library's src/ (apps/docs/scripts/library.ts)",
    tree: yield* Effect.forEach(names, (name) => treeEntry(source, name), { concurrency: 1 })
  }
})

/**
 * A module's value imports of the library's modules, each as a path from src: beside it by a relative path, or in
 * another of the library's packages by its entry's name (`@effect-diagram/core/Diagram` is `Diagram.ts`).
 */
const importsOf = Effect.fnUntraced(function*(
  named: Readonly<Record<string, string>>,
  file: Library.SourceFile
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const found = String.matchAll(yield* fs.readFileString(file.file), /^import (?!type)[^"]*"([^"]+)"/gm)
  return Array.flatMap(Array.fromIterable(found), ([, spec = ""]) => {
    if (String.startsWith(spec, ".")) return [path.join(path.dirname(file.path), spec)]
    const entry = named[spec]
    return entry === undefined ? [] : [entry]
  })
})

/** Each module from `start` down `depth` steps of value imports, with its imports, in the order they are met. */
const chain = Effect.fnUntraced(function*(start: string, depth: number) {
  const source = Record.fromEntries(Array.map(yield* Library.sourceFiles(), (f) => [f.path, f] as const))
  const named = yield* Library.specifiers()
  const seen = new Map<string, ReadonlyArray<string>>()
  const visit: (rel: string, d: number) => Effect.Effect<void, PlatformError, FileSystem.FileSystem | Path.Path> =
    Effect.fnUntraced(function*(rel: string, d: number) {
      if (seen.has(rel) || d > depth) return
      const file = source[rel]
      if (file === undefined) return yield* Effect.die(new Error(`the library's source has no ${rel}`))
      const next = yield* importsOf(named, file)
      seen.set(rel, next)
      for (const n of next) yield* visit(n, d + 1)
    })
  yield* visit(start, 0)
  return Array.map(Array.fromIterable(seen), ([module, imports]) => ({ module, imports }))
})

// What the board's view (`effect-diagram/BoardView`) imports from the library, two steps down.
const boardImports = Effect.gen(function*() {
  return {
    command: "the value imports of the library's BoardView.ts (apps/docs/scripts/library.ts), two steps down",
    modules: yield* chain("BoardView.ts", 1)
  }
})

// Effect's own modules: which of effect 4.2.0's top-level modules import which.
const effectModules = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dist = path.join(Repo.root, "node_modules/effect/dist")
  const { version } = yield* Repo.readJson(
    "node_modules/effect/package.json",
    Schema.Struct({ version: Schema.String })
  )
  const modules = Array.map(
    Array.filter(yield* fs.readDirectory(dist), String.endsWith(".js")),
    String.replace(/\.js$/, "")
  )
  const graph = yield* Effect.forEach(
    modules,
    (m) =>
      Effect.map(fs.readFileString(path.join(dist, `${m}.js`)), (text) => ({
        module: m,
        imports: Array.sort(
          Array.filter(
            Array.dedupe(
              Array.map(Array.fromIterable(String.matchAll(text, /from "\.\/([A-Za-z]+)\.js"/g)), (x) => x[1]!)
            ),
            (x) => Array.contains(modules, x) && x !== m
          ),
          String.Order
        )
      })),
    { concurrency: 1 }
  )
  return { command: "the imports between node_modules/effect/dist/*.js", version, graph }
})

/** A step of the command line, run once by this bun in `scratch`: how long it took, in whole ms. */
const timed = (scratch: string, bin: string, args: ReadonlyArray<string>): number => {
  const began = performance.now()
  execFileSync(process.execPath, ["--conditions=@effect-diagram/source", bin, ...args], { cwd: scratch })
  return Math.round(performance.now() - began)
}

// The command line, timed: each step of drawing a first PNG, on the machine that ran this script.
const cliTimings = Effect.fnUntraced(function*(scratch: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const text = path.join(scratch, "steps.mmd")
  yield* fs.writeFileString(text, "flowchart LR\n  write[Write the text] --> check[Check it] --> draw[Draw it]\n")
  const bin = path.join(Repo.root, "apps/cli/bin/effect-diagram.ts")
  const png = path.join(scratch, "steps.png")
  const steps = [
    { step: "Read the help", command: "effect-diagram --help", ms: timed(scratch, bin, ["--help"]) },
    { step: "Check the text", command: "effect-diagram check steps.mmd", ms: timed(scratch, bin, ["check", text]) },
    {
      step: "Draw it as SVG",
      command: "effect-diagram draw steps.mmd --as svg",
      ms: timed(scratch, bin, ["draw", text, "--as", "svg"])
    },
    {
      step: "Draw it as a PNG",
      command: "effect-diagram draw steps.mmd --png steps.png",
      ms: timed(scratch, bin, ["draw", text, "--png", png])
    },
    {
      step: "See three widths",
      command: "effect-diagram draw steps.mmd --widths [320,640,960] --png widths.png",
      ms: timed(scratch, bin, ["draw", text, "--widths", "[320,640,960]", "--png", path.join(scratch, "widths.png")])
    }
  ]
  return {
    command: "apps/docs/scripts/facts.ts, each step run once by bun",
    machine: `${process.platform} ${process.arch}`,
    steps
  }
})

// The PNG the bin just wrote: its signature and its IHDR chunk.
const pngIhdr = Effect.fnUntraced(function*(png: string) {
  const fs = yield* FileSystem.FileSystem
  const bytes = yield* fs.readFile(png)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const hex = (n: number, digits: number): string => String.padStart(n.toString(16), digits, "0")
  return {
    command: "effect-diagram draw steps.mmd --png steps.png, then its first 33 bytes",
    bytes: bytes.length,
    signature: Array.join(Array.map(Array.fromIterable(bytes.subarray(0, 8)), (b) => hex(b, 2)), " "),
    length: view.getUint32(8),
    type: globalThis.String.fromCharCode(...bytes.subarray(12, 16)),
    width: view.getUint32(16),
    height: view.getUint32(20),
    depth: bytes[24],
    colour: bytes[25],
    compression: bytes[26],
    filter: bytes[27],
    interlace: bytes[28],
    crc: hex(view.getUint32(29), 8)
  }
})

/** The files this script writes, in the order it writes them. */
const FILES: ReadonlyArray<string> = [
  "rewrite-merges.json",
  "src-lines.json",
  "corpus.json",
  "bytes.json",
  "exports.json",
  "peers.json",
  "ready.json",
  "src-tree.json",
  "board-imports.json",
  "effect-modules.json",
  "cli-timings.json",
  "png-ihdr.json"
]

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  // The files named on the command line, or every one; a name it does not write is a mistake, not a quiet no-op.
  const named = Array.drop(process.argv, 2)
  const strays = Array.filter(named, (file) => !Array.contains(FILES, file))
  if (strays.length > 0) {
    return yield* Effect.die(
      new Error(`facts.ts writes none of ${Array.join(strays, ", ")}: ${Array.join(FILES, ", ")}`)
    )
  }
  const wanted = (...files: ReadonlyArray<string>) =>
    named.length === 0 || Array.some(files, (file) => Array.contains(named, file))
  const at = yield* Repo.commit
  if (wanted("rewrite-merges.json")) yield* Repo.write(at, "rewrite-merges.json", yield* merges)
  if (wanted("src-lines.json")) yield* Repo.write(at, "src-lines.json", yield* srcLines)
  if (wanted("corpus.json")) yield* Repo.write(at, "corpus.json", yield* corpus)
  if (wanted("bytes.json")) yield* Repo.write(at, "bytes.json", yield* bytes)
  const pkg = yield* Repo.readJson("packages/effect-diagram/package.json", Package)
  if (wanted("exports.json")) yield* Repo.write(at, "exports.json", yield* exportsOf(pkg))
  if (wanted("peers.json")) yield* Repo.write(at, "peers.json", yield* peersOf(pkg))
  if (wanted("ready.json")) yield* Repo.write(at, "ready.json", yield* ready)
  if (wanted("src-tree.json")) yield* Repo.write(at, "src-tree.json", yield* srcTree)
  if (wanted("board-imports.json")) yield* Repo.write(at, "board-imports.json", yield* boardImports)
  if (wanted("effect-modules.json")) yield* Repo.write(at, "effect-modules.json", yield* effectModules)
  if (wanted("cli-timings.json", "png-ihdr.json")) {
    const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "facts-" })
    yield* Repo.write(at, "cli-timings.json", yield* cliTimings(scratch))
    yield* Repo.write(at, "png-ihdr.json", yield* pngIhdr(path.join(scratch, "steps.png")))
  }
})

program.pipe(Effect.scoped, Effect.provide(BunServices.layer), BunRuntime.runMain)

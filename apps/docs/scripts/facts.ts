/**
 * The library's own data, read from this repository into apps/docs/examples/data, where the examples that draw it
 * read it (committed, so a test never reads the repository's moving parts). Run it again to refresh them all:
 *
 *   bun apps/docs/scripts/facts.ts
 *
 * Each file records the commit it was read at. Lines are counted as `wc -l` counts them: every line of every `.ts`
 * file.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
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
import * as Repo from "./repo.ts"

/** packages/effect-diagram/src, where most of these facts are read. */
const sourceDir = Effect.map(Effect.service(Path.Path), (path) => path.join(Repo.root, "packages/effect-diagram/src"))

/** A file's lines, as `wc -l` counts them. */
const linesOf = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return String.split(yield* fs.readFileString(file), "\n").length - 1
})

/** The lines of these files, together. */
const sum = Effect.fnUntraced(function*(files: ReadonlyArray<string>) {
  return Number.sumAll(yield* Effect.forEach(files, linesOf, { concurrency: 1 }))
})

/** Every `.ts` file under a folder, at any depth. */
const tsFiles = Effect.fnUntraced(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const names = yield* fs.readDirectory(dir, { recursive: true })
  return Array.map(Array.filter(names, String.endsWith(".ts")), (f) => path.join(dir, f))
})

/** Whether a path is a folder. */
const isFolder = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return (yield* fs.stat(file)).type === "Directory"
})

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
const typeLines = Effect.fnUntraced(function*(dir: string, key: string) {
  const files = yield* tsFiles(dir)
  const reader = Array.filter(files, String.endsWith("/mermaid.ts"))
  const mermaid = yield* sum(reader)
  return {
    key,
    files: files.length,
    mermaid,
    model: yield* sum(Array.filter(files, (f) => !Array.contains(reader, f)))
  }
})

// Lines by folder of packages/effect-diagram/src, and each type's model and drawing against its Mermaid reader.
const srcLines = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const src = yield* sourceDir
  const names = yield* fs.readDirectory(src)
  const top = Array.map(Array.filter(names, String.endsWith(".ts")), (f) => path.join(src, f))
  const folders = yield* Effect.filter(names, (d) => isFolder(path.join(src, d)), { concurrency: 1 })
  const groups = [
    { area: "public modules", files: top },
    ...yield* Effect.forEach(
      Array.sort(folders, String.Order),
      (d) => Effect.map(tsFiles(path.join(src, d)), (files) => ({ area: d, files })),
      { concurrency: 1 }
    )
  ]
  const areas = yield* Effect.forEach(
    groups,
    ({ area, files }) => Effect.map(sum(files), (lines) => ({ area, files: files.length, lines })),
    { concurrency: 1 }
  )
  const keys = Array.sort(yield* fs.readDirectory(path.join(src, "types")), String.Order)
  const types = yield* Effect.forEach(keys, (key) => typeLines(path.join(src, "types", key), key), { concurrency: 1 })
  return { command: "wc -l over packages/effect-diagram/src/**/*.ts", areas, types }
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

// Each entry's gzipped bytes, built alone by bench/lib/bytes.ts (minified for a browser, Effect outside, gzip level 6),
// but the entries no page loads: those the yardstick's config calls outside (the bins' and the test kits').
const bytes = Effect.gen(function*() {
  const { outside } = (yield* Repo.readJson("bench/configs/rewrite.json", Config)).bytes
  const listed = yield* entries()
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

// The package's entry points other than the 33 types, and its peers.
const exportsOf = (pkg: typeof Package.Type) => {
  const subpaths = Record.keys(pkg.exports)
  return {
    command: "packages/effect-diagram/package.json exports",
    exports: Array.filter(subpaths, (k) => !String.startsWith(k, "./types/") && !String.includes(k, "*")),
    typeEntries: Array.filter(subpaths, String.startsWith("./types/")).length
  }
}

// The command's own package adds what only it needs (the library it runs is left out).
const peersOf = Effect.fnUntraced(function*(pkg: typeof Package.Type) {
  const cli = yield* Repo.readJson(
    "packages/effect-diagram-cli/package.json",
    Schema.Struct({ dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)) })
  )
  return {
    command:
      "packages/effect-diagram/package.json peerDependencies, packages/effect-diagram-cli/package.json dependencies",
    version: pkg.version,
    dependencies: Array.flatMap(
      Record.toEntries(cli.dependencies ?? {}),
      ([name, range]) => name === pkg.name ? [] : [{ name, range }]
    ),
    peers: Array.map(Record.toEntries(pkg.peerDependencies), ([name, range]) => ({
      name,
      range,
      optional: pkg.peerDependenciesMeta?.[name]?.optional === true
    }))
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
const treeEntry = Effect.fnUntraced(function*(src: string, name: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const full = path.join(src, name)
  return (yield* isFolder(full))
    ? { name: `${name}/`, children: (yield* fs.readDirectory(full)).length }
    : { name, lines: yield* linesOf(full) }
})

// The source tree, a folder deep.
const srcTree = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const src = yield* sourceDir
  const names = Array.sort(yield* fs.readDirectory(src), String.Order)
  return {
    command: "ls packages/effect-diagram/src",
    tree: yield* Effect.forEach(names, (name) => treeEntry(src, name), { concurrency: 1 })
  }
})

/** A module's value imports of modules beside it, each as a path from src. */
const importsOf = Effect.fnUntraced(function*(src: string, file: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const found = String.matchAll(yield* fs.readFileString(file), /^import (?!type)[^"]*"(\.\.?\/[^"]+)"/gm)
  return Array.map(Array.fromIterable(found), (m) => path.relative(src, path.join(file, "..", m[1]!)))
})

/** Each module from `start` down `depth` steps of value imports, with its imports, in the order they are met. */
const chain = Effect.fnUntraced(function*(src: string, start: string, depth: number) {
  const path = yield* Path.Path
  const seen = new Map<string, ReadonlyArray<string>>()
  const visit: (rel: string, d: number) => Effect.Effect<void, PlatformError, FileSystem.FileSystem | Path.Path> =
    Effect.fnUntraced(function*(rel: string, d: number) {
      if (seen.has(rel) || d > depth) return
      const next = yield* importsOf(src, path.join(src, rel))
      seen.set(rel, next)
      for (const n of next) yield* visit(n, d + 1)
    })
  yield* visit(start, 0)
  return Array.map(Array.fromIterable(seen), ([module, imports]) => ({ module, imports }))
})

// What the board's view imports from the library, two steps down.
const boardImports = Effect.gen(function*() {
  const src = yield* sourceDir
  return {
    command: "the value imports of packages/effect-diagram/src/ui/BoardView.ts, two steps down",
    modules: yield* chain(src, "ui/BoardView.ts", 1)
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
  const bin = path.join(Repo.root, "packages/effect-diagram-cli/bin/effect-diagram.ts")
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

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const at = yield* Repo.commit
  yield* Repo.write(at, "rewrite-merges.json", yield* merges)
  yield* Repo.write(at, "src-lines.json", yield* srcLines)
  yield* Repo.write(at, "corpus.json", yield* corpus)
  yield* Repo.write(at, "bytes.json", yield* bytes)
  const pkg = yield* Repo.readJson("packages/effect-diagram/package.json", Package)
  yield* Repo.write(at, "exports.json", exportsOf(pkg))
  yield* Repo.write(at, "peers.json", yield* peersOf(pkg))
  yield* Repo.write(at, "ready.json", yield* ready)
  yield* Repo.write(at, "src-tree.json", yield* srcTree)
  yield* Repo.write(at, "board-imports.json", yield* boardImports)
  yield* Repo.write(at, "effect-modules.json", yield* effectModules)
  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "facts-" })
  yield* Repo.write(at, "cli-timings.json", yield* cliTimings(scratch))
  yield* Repo.write(at, "png-ihdr.json", yield* pngIhdr(path.join(scratch, "steps.png")))
})

program.pipe(Effect.scoped, Effect.provide(BunServices.layer), BunRuntime.runMain)

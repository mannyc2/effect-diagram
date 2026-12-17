/**
 * The chart and map examples' own facts, read from this repository into examples/data, each file with the commit it
 * read (catalog §D: own data is written by a script, never by hand). Run it from anywhere:
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts
 *
 * It measures layout time with bench/measure.ts, so the figures are this machine's, which the file records.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { identity } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { SOURCE } from "../../../bench/lib/workspace.ts"
import * as Library from "./library.ts"
import * as Repo from "./repo.ts"

/** What these facts read of the package's package.json. */
const Package = Schema.Struct({
  version: Schema.String,
  exports: Schema.Record(Schema.String, Schema.NullOr(Schema.Record(Schema.String, Schema.String)))
})
type Package = typeof Package.Type

/** An entry's source file, through the source condition. */
const source = Effect.fnUntraced(function*(pkg: Package, entry: string) {
  const path = yield* Path.Path
  const file = pkg.exports[entry]?.["@effect-diagram/source"]
  if (file === undefined) return yield* new Repo.Unexpected({ message: `package.json has no source for ${entry}` })
  return path.join(Repo.root, "packages/effect-diagram", file)
})

/** Every `.ts` and `.tsx` file under a folder, in the order a walk meets them. */
const files: (dir: string) => Effect.Effect<ReadonlyArray<string>, PlatformError, FileSystem.FileSystem | Path.Path> =
  Effect.fnUntraced(function*(dir: string) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const found = yield* Effect.forEach(yield* fs.readDirectory(dir), (f) => {
      const p = path.join(dir, f)
      return Effect.flatMap(
        fs.stat(p),
        (info) => info.type === "Directory" ? files(p) : Effect.succeed(/\.tsx?$/.test(f) ? [p] : [])
      )
    }, { concurrency: 1 })
    return Array.flatten(found)
  })

/** What bench/measure.ts writes of its layout measure. */
const LayoutRun = Schema.Struct({
  machine: Schema.Struct({ cpu: Schema.String, os: Schema.String, bun: Schema.String }),
  measures: Schema.Struct({
    layout: Schema.Struct({
      random: Schema.Array(Schema.Struct({
        nodes: Schema.Finite,
        edges: Schema.Finite,
        runs: Schema.Finite,
        freshMedianMs: Schema.Finite
      }))
    })
  })
})

/** bench/budgets.json's time rows. */
const Budgets = Schema.Struct({
  time: Schema.Struct({
    ratio: Schema.Finite,
    gated: Schema.Array(Schema.Finite),
    quiet: Schema.Record(Schema.String, Schema.Finite)
  })
})

// Layout time: bench/measure.ts's layout measure (the layered engine on fresh graphs of 20, 50 and 200 nodes, the
// time gate's figures), against bench/budgets.json's time rows: a size passes at `ratio` times its quiet figure.
const layoutMs = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "charts-layout-" })
  const file = path.join(dir, "layout.json")
  yield* Repo.run("bun", [
    "bench/measure.ts",
    "--worktree",
    Repo.root,
    "--probe",
    "bench/probes/rewrite.ts",
    "--out",
    file,
    "--only",
    "layout"
  ])
  const run = yield* Repo.readJson(file, LayoutRun)
  const { time } = yield* Repo.decode(Budgets)(yield* Repo.git("show", "HEAD:bench/budgets.json"))
  return {
    command:
      "bun bench/measure.ts --worktree <repo> --probe bench/probes/rewrite.ts --only layout; bench/budgets.json time",
    machine: { cpu: run.machine.cpu, os: run.machine.os, bun: run.machine.bun },
    ratio: time.ratio,
    rows: yield* Effect.forEach(
      time.gated,
      (nodes) => {
        const row = Array.findFirst(run.measures.layout.random, (r) => r.nodes === nodes)
        const quiet = time.quiet[globalThis.String(nodes)]
        if (Option.isNone(row) || quiet === undefined) {
          return Effect.fail(new Repo.Unexpected({ message: `no layout figure for ${nodes} nodes` }))
        }
        return Effect.succeed({
          nodes,
          edges: row.value.edges,
          runs: row.value.runs,
          medianMs: Number.round(row.value.freshMedianMs, 3),
          quietMs: quiet
        })
      },
      { concurrency: 1 }
    )
  }
}).pipe(Effect.scoped)

/** An entry weighed: gzipped and minified, and each module's minified bytes in it, most first. */
const weigh = Effect.fnUntraced(function*(pkg: Package, entry: string) {
  const path = yield* Path.Path
  const file = yield* source(pkg, entry)
  const weighed = yield* build(file, { external: OUTSIDE, conditions: [SOURCE] })
  const built = yield* Effect.promise(() =>
    Bun.build({
      entrypoints: [file],
      minify: true,
      target: "browser",
      external: [...OUTSIDE],
      conditions: [SOURCE],
      metafile: true
    })
  )
  if (!built.success || built.metafile === undefined) {
    return yield* new Repo.Unexpected({ message: Array.join(Array.map(built.logs, globalThis.String), "\n") })
  }
  // Each module by its path from its package's src/ (apps/docs/scripts/library.ts): the library's source as one tree.
  const pathOf = yield* Library.pathOf()
  const src = path.join(Repo.root, "packages/effect-diagram/src")
  const inputs = Array.flatMap(
    Record.values(built.metafile.outputs),
    (output) =>
      Array.map(Record.toEntries(output.inputs), ([input, { bytesInOutput }]) => ({
        module: Option.getOrElse(pathOf(path.join(Repo.root, input)), () =>
          path.relative(src, path.join(Repo.root, input))),
        bytes: bytesInOutput
      }))
  )
  const bytes = Record.map(
    Array.groupBy(inputs, (i) => i.module),
    (held) => Number.sumAll(Array.map(held, (i) => i.bytes))
  )
  return {
    entry,
    gzipped: weighed.gzipped,
    minified: weighed.minified,
    modules: Array.map(
      Array.sortWith(Array.filter(Record.toEntries(bytes), ([, b]) => b > 0), ([, b]) => b, Order.flip(Number.Order)),
      ([module, minified]) => ({ module, minified })
    )
  }
})

// Each entry's bytes by module: the entry built by bench/lib/bytes.ts (minified, for a browser, Effect outside) for
// its gzipped total, and again with Bun's metafile for each module's minified bytes in that output
// (apps/docs/scripts/inside.ts does the same for the root entry).
const entryBytes = Effect.fnUntraced(function*(pkg: Package) {
  const entries = ["./Diagram", "./Mermaid", "./Svg", "./Board", "./ui"]
  return {
    command: "bench/lib/bytes.ts build (gzipped, Effect outside) and Bun.build's metafile (bytesInOutput per module)",
    entries: yield* Effect.forEach(entries, (entry) => weigh(pkg, entry), { concurrency: 1 })
  }
})

/** A public name as the file lists it: its module, then its name (`Diagram.draw`). */
const name = (entry: string, n: string) => `${String.slice(entry, 2)}.${n}`

/** The names of the package's modules a text uses: off a namespace import, or imported by name (not as types). */
const namesIn = (universe: ReadonlyMap<string, ReadonlySet<string>>, text: string): ReadonlyArray<string> => [
  ...Array.flatMap(
    Array.fromIterable(String.matchAll(text, /import\s+\*\s+as\s+(\w+)\s+from\s+"effect-diagram\/([^"]+)"/g)),
    ([, alias = "", sub = ""]) => {
      const names = universe.get(`./${sub}`)
      if (names === undefined) return []
      const uses = Array.fromIterable(String.matchAll(text, new RegExp(`(?<![\\w.$])${alias}\\.(\\w+)`, "g")))
      return Array.map(Array.filter(uses, (u) => names.has(u[1] ?? "")), (u) => name(`./${sub}`, u[1] ?? ""))
    }
  ),
  ...Array.flatMap(
    Array.fromIterable(String.matchAll(text, /import\s+(type\s+)?\{([^}]*)\}\s+from\s+"effect-diagram\/([^"]+)"/g)),
    ([, typeOnly, specs = "", sub = ""]) => {
      const names = universe.get(`./${sub}`)
      if (typeOnly !== undefined || names === undefined) return []
      const specifiers = Array.filter(
        Array.map(String.split(specs, ","), String.trim),
        (s) => s !== "" && !String.startsWith(s, "type ")
      )
      const imported = Array.map(specifiers, (spec) => String.trim(String.split(spec, /\s+as\s+/)[0]))
      return Array.map(Array.filter(imported, (n) => names.has(n)), (n) => name(`./${sub}`, n))
    }
  )
]

/** The names of the package's modules the files under a folder of the repository use, sorted. */
const used = Effect.fnUntraced(function*(universe: ReadonlyMap<string, ReadonlySet<string>>, dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const texts = yield* Effect.forEach(yield* files(path.join(Repo.root, dir)), (file) => fs.readFileString(file), {
    concurrency: 1
  })
  return Array.sort(Array.dedupe(Array.flatMap(texts, (text) => namesIn(universe, text))), String.Order)
})

// The public names each consumer uses: every runtime export of the package's modules (each entry but the root, the
// 132 type entries and internal/), and the names a file of the docs app, the package's tests or the examples imports
// by name or reads off a namespace import (`Diagram.draw`). Type-only imports are left out.
const exportsUsed = Effect.fnUntraced(function*(pkg: Package) {
  const entries = Array.filter(
    Record.keys(pkg.exports),
    (k) => k !== "." && k !== "./package.json" && !String.includes(k, "*") && !String.startsWith(k, "./types/")
  )
  const universe = new Map(
    yield* Effect.forEach(
      entries,
      (entry) =>
        Effect.map(
          Effect.flatMap(source(pkg, entry), (file) => Effect.promise((): Promise<object> => import(file))),
          (module) => [entry, new Set(Record.keys(module))] as const
        ),
      { concurrency: 1 }
    )
  )
  return {
    command:
      "each module entry's runtime exports; import scan of apps/docs/src, packages/effect-diagram/test and apps/docs/examples",
    modules: Array.map(
      Array.fromIterable(universe),
      ([entry, names]) => ({ entry, names: Array.sort(Array.fromIterable(names), String.Order) })
    ),
    used: {
      docs: yield* used(universe, "apps/docs/src"),
      tests: yield* used(universe, "packages/effect-diagram/test"),
      examples: yield* used(universe, "apps/docs/examples")
    }
  }
})

// What each type declares through its public members: its own problem codes, its lint checks, the forms it
// re-forms to in less room, the layout engines it lays out with, its kinds of parts and the places a part names
// another (Part.Catalog's collections and refs).
const typesCapabilities = Effect.gen(function*() {
  const { codecs, keys } = yield* Effect.promise(() => import("../src/types.ts"))
  return {
    command: "each type's Diagram members: codes, lint, forms, engines, catalog.collections, catalog.refs",
    types: Array.map(keys, (key) => {
      const d = codecs[key].diagram
      return {
        key,
        codes: d.codes.length,
        lint: d.lint.length,
        forms: d.forms.length,
        engines: d.engines.length,
        parts: d.catalog.collections.length,
        refs: d.catalog.refs.length
      }
    })
  }
})

/** The sentences of a commit (`<hash>\x1f<date>\x1f<subject>\x1f<body>`) that say a check failed. */
const failuresIn = (record: string) => {
  const [commit, date = "", subject = "", body = ""] = String.split(String.trim(record), "\x1f")
  if (commit === "") return []
  const sentences = String.split(`${subject}. ${String.replace(body, /\n(?!\n)/g, " ")}`, /(?<=[.;])\s+(?=[A-Z`(])/)
  return Array.flatMap(sentences, (sentence) => {
    if (/\bplant/i.test(sentence) && !/\bbaseline\b/.test(sentence)) return []
    const failed = /(?<!\b(?:the|not|what|a) )\bfailed\b/i.test(sentence)
    const audit = /\b(?:r11'?s?|the) audit/i.test(sentence) &&
      /(\d\.\d+:1|\d\.\d+ and|lost word|clipped)/i.test(sentence)
    return failed || audit ? [{ commit, date, subject, sentence, found: failed ? "failed" : "audit" }] : []
  })
}

// Checks that failed in the rewrite's history, as the commits that fixed them say: a sentence of a commit message
// on `rewrite` (merges left out) that says something "failed", or names a finding of r11's render audit (a contrast
// ratio, a lost word, clipped text). A failure made on purpose (a plant) is left out, a plant's baseline kept.
const ciFailures = Effect.gen(function*() {
  const log = yield* Repo.git("log", "rewrite", "--no-merges", "--date=short", "--format=%h%x1f%ad%x1f%s%x1f%b%x1e")
  return {
    command:
      "git log rewrite --no-merges: sentences saying a check failed or naming an r11 audit finding, plants left out",
    failures: Array.flatMap(String.split(log, "\x1e"), failuresIn)
  }
})

/** What the character's facts read of the docs app's package.json. */
const DocsPackage = Schema.Struct({
  private: Schema.optional(Schema.Boolean),
  version: Schema.optional(Schema.String),
  dependencies: Schema.Record(Schema.String, Schema.String)
})

/** A tour file's steps, by kind. */
const Tours = Schema.Struct({
  tours: Schema.Array(Schema.Struct({ steps: Schema.Array(Schema.Struct({ _tag: Schema.String })) }))
})

/** What a character module imports of effect and effect-diagram. */
const importsOf = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const found = String.matchAll(yield* fs.readFileString(file), /from\s+"((?:effect|effect-diagram)\/[^"]+)"/g)
  return Array.map(Array.fromIterable(found), (m) => m[1] ?? "")
})

// The docs character's parts: the docs app's dependencies, the character's imports and the tours it plays.
const docsCharacter = Effect.fnUntraced(function*(pkg: Package) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const docs = yield* Repo.readJson("apps/docs/package.json", DocsPackage)
  const character = yield* files(path.join(Repo.root, "apps/docs/src/character"))
  const imports = Array.flatten(yield* Effect.forEach(character, importsOf, { concurrency: 1 }))
  const dir = path.join(Repo.root, "apps/docs/tours")
  const tours = Array.filter(yield* fs.readDirectory(dir), String.endsWith(".json"))
  const read = yield* Effect.forEach(tours, (file) => Repo.readJson(path.join(dir, file), Tours), { concurrency: 1 })
  const tags = Array.flatMap(read, (tour) => Array.flatMap(tour.tours, (t) => Array.map(t.steps, (step) => step._tag)))
  const steps = Record.toEntries(Record.map(Array.groupBy(tags, identity), (same) => same.length))
  return {
    command:
      "apps/docs/package.json; the effect and effect-diagram imports of apps/docs/src/character; apps/docs/tours/*.json",
    docs: { private: docs.private === true, version: docs.version ?? null, dependencies: docs.dependencies },
    library: { version: pkg.version },
    character: { modules: character.length, imports: Array.sort(Array.dedupe(imports), String.Order) },
    tours: {
      files: tours.length,
      steps: Record.fromEntries(Array.sortWith(steps, ([, n]) => n, Order.flip(Number.Order)))
    }
  }
})

const program = Effect.gen(function*() {
  const at = yield* Repo.commit
  const pkg = yield* Repo.readJson("packages/effect-diagram/package.json", Package)
  yield* Repo.write(at, "layout-ms.json", yield* layoutMs)
  yield* Repo.write(at, "entry-bytes.json", yield* entryBytes(pkg))
  yield* Repo.write(at, "exports-used.json", yield* exportsUsed(pkg))
  yield* Repo.write(at, "types-capabilities.json", yield* typesCapabilities)
  yield* Repo.write(at, "ci-failures.json", yield* ciFailures)
  yield* Repo.write(at, "docs-character.json", yield* docsCharacter(pkg))
})

program.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)

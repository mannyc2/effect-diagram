/**
 * The layers of docs/layout.md, checked. Each group is a package, `packages/<group>`, published as
 * `@effect-diagram/<group>`, and every file under its `src/` belongs to that group (LAY-02, LAY-04). A group imports
 * only the groups its row lists, or a single module of another group its row names (`MAY_MODULES`), by package name and
 * never their `internal/` modules (LAY-02, LAY-05). Each package's package.json declares the workspace packages its
 * code imports, and the code imports nothing the package.json doesn't declare; so does each example's (examples/), and
 * an example imports only `effect-diagram/<entry>`, `effect/<module>` and its own files. A package's own tests
 * (`packages/<group>/test`) keep to the same rows. What a page needs to draw loads no drag, motion or morph when it
 * runs, whatever its types name (LAY-02). The umbrella, `effect-diagram`, only re-exports (LAY-03). Every
 * `pattern-exception` comment names a rule and gives a reason. Lint holds every file to one config, whose root turns a
 * rule off only by a ruling, and to 500 code lines (LAY-07).
 *
 * The violations there are today are listed in `KNOWN`, each with the plan phase that removes it. The list only
 * shrinks: a violation not on it fails the test, and so does an entry that no longer occurs, until it is deleted.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/**
 * The repository's root, the packages under it, the apps (the deployables and hosts: the command on Bun, the docs)
 * and the examples (diagram types built on the public API alone).
 */
const places = Effect.gen(function*() {
  const path = yield* Path.Path
  const root = path.resolve(import.meta.dirname, "../../../..")
  return {
    root,
    packages: path.join(root, "packages"),
    apps: path.join(root, "apps"),
    examples: path.join(root, "examples")
  }
})

/**
 * The folders directly under one, by path, sorted, and none when it is missing. A stray file there (macOS's
 * `.DS_Store`) is not a folder, so it is never read as a package.
 */
const foldersIn = (
  dir: string
): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    if (!(yield* fs.exists(dir))) return Array.empty<string>()
    const names = Array.map(
      Array.filter(yield* fs.readDirectoryEntries(dir), (e) => e.type === "Directory"),
      (e) => e.name
    )
    return Array.map(Array.sort(names, String.Order), (name) => path.join(dir, name))
  })

/** The umbrella's folder and name: it re-exports every group's entries at the paths of the one-package layout. */
const UMBRELLA = "effect-diagram"
/** The scope of the group packages: `@effect-diagram/<group>`. */
const SCOPE = "@effect-diagram/"

type Group =
  | "doc"
  | "grammar"
  | "scale"
  | "text"
  | "scene"
  | "layout"
  | "render"
  | "morph"
  | "motion"
  | "core"
  | "types"
  | "drag"
  | "board"
  | "agent"
  | "cli"
  | "testing"

/** Where each file goes, first match wins: the "Public modules" and "Internal folders" columns of LAY-02. */
const PLACES: ReadonlyArray<readonly [Group, RegExp]> = [
  ["doc", /^(Part|Problem|Patch|Order|Data|GraphView|Kernel|Digest|Observe)\.ts$/],
  ["doc", /^internal\/(model\/[^/]+|observe\/[^/]+|formats\/(lines|prefix)\.ts)$/],
  ["grammar", /^(Grammar\.ts|internal\/formats\/(engine|pieces|statements)\.ts)$/],
  ["scale", /^(Scale|Time)\.ts$/],
  ["text", /^(Text\.ts|FontFiles\.ts|fonts\/[^/]+|internal\/scene\/(text|textTypes|geist)\.ts)$/],
  [
    "scene",
    /^(Scene\.ts|Look\.ts|Color\.ts|Viewport\.ts|Camera\.ts|Units\.ts|Visual\.ts|Geometry\.ts|Pen\.ts|Shape\.ts|internal\/visual\/[^/]+|internal\/geometry\/[^/]+|internal\/scene\/(scene|sceneTypes|guards|kinds|outline|marks|trace|lint|legible|finish|ground|space|image|place|recent|color|camera|manifest|ids)\.ts|internal\/look\/[^/]+)$/
  ],
  ["layout", /^(Layout\.ts|Solver\.ts|Track\.ts|Elk\.ts|internal\/layout\/.+)$/],
  [
    "render",
    /^(Svg\.ts|Png\.ts|Frames\.ts|Assets\.ts|Video\.ts|internal\/(svg|render)\/[^/]+)$/
  ],
  ["morph", /^((Curve|Spring|Morph|Transition)\.ts|internal\/morph\/[^/]+)$/],
  [
    "motion",
    /^((Motion|Script|Move|Manner|Mix|Pose|Page|Host|Film|View|ScriptTesting|HostTesting|Signal|Position|FrameClock|Preferences|Player)\.ts|internal\/motion\/[^/]+)$/
  ],
  [
    "core",
    /^(Actor\.ts|Diagram\.ts|DragTarget\.ts|Fit\.ts|Mermaid\.ts|Story\.ts|kit\/[^/]+\.ts|internal\/(run|kits|catalog|formats\/mermaid)\/[^/]+)$/
  ],
  ["types", /^(Types\.ts|types\/.+)$/],
  ["drag", /^(Drag(Testing)?\.ts|internal\/drag\/.+)$/],
  [
    "board",
    /^((A11y|Board|BoardView|EventLog|Layers|Stage|ToolState)\.ts|ui\/.+|internal\/(board|stage|eventlog)\/[^/]+)$/
  ],
  ["agent", /^((Agent|AgUi)\.ts|internal\/agent\/[^/]+)$/],
  ["cli", /^(Cli\.ts|internal\/cli\/[^/]+)$/],
  ["testing", /^(testing\/.+|internal\/testing\/[^/]+)$/]
]

const TO_CORE: ReadonlyArray<Group> = [
  "doc",
  "grammar",
  "scale",
  "text",
  "scene",
  "layout",
  "render",
  "morph",
  "motion",
  "drag",
  "core"
]

/** The "May import" column of LAY-02. A group always imports itself. */
const MAY: Readonly<Record<Group, ReadonlyArray<Group>>> = {
  doc: [],
  grammar: ["doc"],
  scale: ["doc"],
  text: [],
  scene: ["doc", "text"],
  layout: ["doc", "text", "scene"],
  render: ["doc", "text", "scene"],
  morph: ["doc", "text", "scene"],
  motion: ["doc", "text", "scene", "morph"],
  core: ["doc", "grammar", "scale", "text", "scene", "layout", "morph", "motion", "drag"],
  types: TO_CORE,
  // No Part, Patch, Layout or Text (spec 04 §2, PAT-19), and no motion (spec 03 §1.6): the clock helpers fail with
  // the drag's own `Drag.Unreachable`. Of doc, `Observe` alone (`MAY_MODULES`).
  drag: ["scene", "morph"],
  board: TO_CORE,
  agent: TO_CORE,
  cli: [...TO_CORE, "types", "agent"],
  testing: [...TO_CORE, "board", "agent"]
}

/**
 * Single modules a group may import of a group its `MAY` row leaves out, each by its whole specifier: no other module of
 * that group comes with it. The drag says what it does as `Observe`'s typed events, and knows nothing of doc's model.
 */
const MAY_MODULES: Readonly<Partial<Record<Group, ReadonlyArray<string>>>> = {
  drag: [`${SCOPE}doc/Observe`]
}

/** Whether group `from` may import `specifier`, a module of group `to`: by its row, or by the module's own name. */
const mayImport = (from: Group, to: Group, specifier: string): boolean =>
  to === from || MAY[from].includes(to) || (MAY_MODULES[from] ?? []).includes(specifier)

/**
 * Today's violations, each with the plan phase that removes it. `LAY-02 a -> b`: group `a` imports group `b`, which
 * its row doesn't list. `LAY-05 a -> b`: group `a` imports a module under `internal/` that group `b` owns.
 */
const KNOWN: Readonly<Record<string, string>> = {}

const GROUPS = Record.keys(MAY) as ReadonlyArray<Group>
const isGroup = (name: string): name is Group => (GROUPS as ReadonlyArray<string>).includes(name)

/** Every TypeScript file under a folder, but dependencies and build output; none when the folder is missing. */
const walk = (
  dir: string
): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    if (!(yield* fs.exists(dir))) return Array.empty<string>()
    const found = yield* Effect.forEach(
      yield* fs.readDirectoryEntries(dir),
      (e) =>
        e.name === "node_modules" || e.name === "dist"
          ? Effect.succeed(Array.empty<string>())
          : e.type === "Directory"
          ? walk(path.join(dir, e.name))
          : Effect.succeed(String.endsWith(e.name, ".ts") ? Array.of(path.join(dir, e.name)) : Array.empty<string>()),
      { concurrency: 1 }
    )
    return Array.flatten(found)
  })

/** A file's path from a folder, with `/` between folders. */
const under = (path: Path.Path, dir: string, file: string): string =>
  Array.join(String.split(path.relative(dir, file), path.sep), "/")

/** Every source file of every group's package: its group, and its path from the package's src/, sorted. */
const listed = Effect.gen(function*() {
  const path = yield* Path.Path
  const { packages } = yield* places
  const each = yield* Effect.forEach(GROUPS, (group) => {
    const src = path.join(packages, group, "src")
    return Effect.map(
      walk(src),
      (files) => Array.map(Array.map(files, (f) => under(path, src, f)).sort(), (f) => [group, f] as const)
    )
  }, { concurrency: 1 })
  return Array.flatten(each)
})

const groupOf = (file: string): Group | undefined =>
  Option.getOrUndefined(Array.findFirst(PLACES, ([, re]) => re.test(file)))?.[0]

/** Code without its comments, so an import written in a doc comment is not one. */
const code = (text: string): string =>
  Array.join(
    Array.filter(String.split(String.replace(text, /\/\*[\s\S]*?\*\//g, ""), "\n"), (l) =>
      !String.startsWith(String.trimStart(l), "//")),
    "\n"
  )

/**
 * The specifiers a text imports: static, type-only, re-exported and dynamic imports alike. A `${...}` makes the text
 * a template's, not an import (Png.ts writes its worker's `import { run } from "${worker.href}"`).
 */
const specifiersIn = (text: string): ReadonlyArray<string> =>
  Array.filter(
    Array.map([...String.matchAll(code(text), /(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)"([^"]+)"/gm)], (m) => m[1]!),
    (s) => !String.includes(s, "${")
  )

/** The specifiers a file imports. */
const specifiersOf = (file: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    return specifiersIn(yield* fs.readFileString(file))
  })

/** The source files of every group's package, each with what it imports. */
const graph = Effect.gen(function*() {
  const path = yield* Path.Path
  const { packages } = yield* places
  const files = yield* listed
  const imports = yield* Effect.forEach(
    files,
    ([group, file]) => specifiersOf(path.join(packages, group, "src", file)),
    { concurrency: 16 }
  )
  return Array.zip(files, imports)
})

/** A bare specifier's package: `@effect-diagram/scene/Scene` is `@effect-diagram/scene`, `effect/Schema` is `effect`. */
const packageName = (specifier: string): string =>
  Array.join(Array.take(String.split(specifier, "/"), String.startsWith(specifier, "@") ? 2 : 1), "/")

/**
 * What an example imports, besides its own files (DESIGN-3 §4): an entry of the umbrella, `effect-diagram/<entry>`, or
 * of Effect, `effect/<module>`, and no internal module of either. Its tests may import their runner, @effect/vitest.
 */
const PUBLIC = /^(effect-diagram|effect)\/(?!internal(\/|$))[\w./-]+$/

/** What a package's own tests may import besides packages of its row: Effect, and what they are run with. */
const TESTED_WITH = /^(effect\/(?!internal(\/|$))[\w./-]+|@effect\/vitest(\/utils)?|fast-check)$/

/** The groups whose own tests may take the laws of `testing`: the others would load every package to test one. */
const MAY_TEST_WITH_LAWS: ReadonlyArray<Group> = ["core", "types", "board", "agent", "cli"]

/** The groups whose own tests run on the platform's files: the command reads and writes them. */
const MAY_TEST_ON_FILES: ReadonlyArray<Group> = ["cli"]
const FILES = "@effect/platform-bun/BunFileSystem"

/** The texts that Mermaid's own documentation gives of each type: the tests of the types and of the whole library read them. */
const DOCUMENTED = /\/packages\/effect-diagram\/test\/corpus\/[\w-]+\.json$/

/** A platform's own modules, which no package.json declares. */
const isBuiltin = (specifier: string): boolean =>
  String.startsWith(specifier, "node:") || specifier === "bun" || String.startsWith(specifier, "bun:")

/** What the dependency check reads of a package.json. */
const Manifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    private: Schema.optional(Schema.Boolean),
    files: Schema.optional(Schema.Array(Schema.String)),
    dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    peerDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String))
  })
)

const decodeManifest = Schema.decodeEffect(Manifest)

/** What LAY-03 reads of a package.json: its exports map, each entry's source file or `null` for a blocked path. */
const Exports = Schema.fromJsonString(
  Schema.Struct({
    exports: Schema.Record(Schema.String, Schema.NullOr(Schema.Struct({ "@effect-diagram/source": Schema.String })))
  })
)

const decodeExports = Schema.decodeEffect(Exports)

/**
 * A package's entries: each subpath its exports map opens (`Diagram`, `types/pie`, `.` for the root), with the source
 * file it resolves to, from the package's folder. A `*` entry opens one subpath per file under src/ its source pattern
 * matches; a blocked (`null`) one opens none.
 */
const entriesOf = (dir: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { exports } = yield* decodeExports(yield* fs.readFileString(path.join(dir, "package.json")))
    const files = Array.map(yield* walk(path.join(dir, "src")), (f) => under(path, dir, f))
    return Array.flatMap(Record.toEntries(exports), ([key, target]): ReadonlyArray<readonly [string, string]> => {
      if (target === null) return []
      const subpath = key === "." ? key : String.replace(key, "./", "")
      const source = String.replace(target["@effect-diagram/source"], "./", "")
      const [before, after] = String.split(source, "*")
      if (after === undefined) return [[subpath, source]]
      return Array.flatMap(files, (f) =>
        String.startsWith(f, before) && String.endsWith(f, after) && f.length > before.length + after.length
          ? [[String.replace(subpath, "*", String.slice(f, before.length, f.length - after.length)), f] as const]
          : [])
    })
  })

/**
 * The umbrella's entries that mirror a group's entry at another path than the group's own, each with the entry it
 * mirrors: kept tiny, each a path a spec names.
 */
const MOVED: Readonly<Record<string, string>> = {
  // Spec 07 §2.3: the board's event log sits under `Board/`, never in the root barrel.
  "Board/EventLog": `${SCOPE}board/EventLog`
}

/** The rules of .oxlintrc.json, the root's and each override's, read once its comment lines and trailing commas go. */
const Config = Schema.fromJsonString(
  Schema.Struct({
    rules: Schema.Record(Schema.String, Schema.Unknown),
    overrides: Schema.Array(
      Schema.Struct({ files: Schema.Array(Schema.String), rules: Schema.Record(Schema.String, Schema.Unknown) })
    )
  })
)

const decodeConfig = Schema.decodeEffect(Config)

/** The lint config, .oxlintrc.json. */
const lintConfig = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { root } = yield* places
  const text = yield* fs.readFileString(path.join(root, ".oxlintrc.json"))
  const json = String.replace(
    Array.join(Array.filter(String.split(text, "\n"), (l) => !String.startsWith(String.trimStart(l), "//")), "\n"),
    /,(\s*[}\]])/g,
    "$1"
  )
  return yield* decodeConfig(json)
})

/**
 * The rules the root of .oxlintrc.json turns off, each by a ruling and none to wait for a cleanup: unstable Effect
 * modules may be used (the user's), and the type check, not lint, holds a namespace's members and a default export
 * (lint reads the package's own modules through dist, which may be older than the source).
 */
const RULINGS = ["effecttsgo/unstable-api-usage", "import/default", "import/namespace"]

/** Each violation, with the imports behind it. */
const violations = (edges: Effect.Success<typeof graph>): ReadonlyMap<string, ReadonlyArray<string>> => {
  const found = new Map<string, Array<string>>()
  const add = (key: string, where: string) => found.set(key, [...(found.get(key) ?? []), where])
  for (const [[from, file], specifiers] of edges) {
    for (const specifier of specifiers) {
      const where = `packages/${from}/src/${file} -> ${specifier}`
      if (specifier === UMBRELLA || String.startsWith(specifier, `${UMBRELLA}/`)) {
        add(`LAY-02 ${from} -> ${UMBRELLA}`, where)
      }
      if (!String.startsWith(specifier, SCOPE)) continue
      const [to, ...entry] = String.split(String.replace(specifier, SCOPE, ""), "/")
      if (!isGroup(to)) add(`LAY-02 ${from} -> ${to}`, where)
      else if (!mayImport(from, to, specifier)) add(`LAY-02 ${from} -> ${to}`, where)
      if (entry[0] === "internal") add(`LAY-05 ${from} -> ${to}`, where)
    }
  }
  return found
}

/** The shipped .ts files of a package or published app (respecting an app's explicit `files` list). */
const shippedFilesOf = (dir: string, appsDir: string, files: ReadonlyArray<string> | undefined) =>
  Effect.gen(function*() {
    const path = yield* Path.Path
    if (path.dirname(dir) === appsDir && files !== undefined) {
      return Array.map(Array.filter(files, (f) => String.endsWith(f, ".ts")), (f) => path.join(dir, f))
    }
    return Array.flatten(yield* Effect.forEach(["src", "bin"], (sub) => walk(path.join(dir, sub)), { concurrency: 1 }))
  })

describe("the layers (docs/layout.md)", () => {
  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("places every file under a group's src/ in that group (LAY-02, LAY-04)", () =>
      Effect.gen(function*() {
        const misplaced = Array.flatMap(yield* listed, ([group, file]) =>
          groupOf(file) === group ? [] : [`packages/${group}/src/${file} belongs to ${groupOf(file) ?? "no group"}`])
        expect(misplaced).toEqual([])
      }))

    it.effect("resolves every relative import to a file of its own package", () =>
      Effect.gen(function*() {
        const path = yield* Path.Path
        const edges = yield* graph
        const own = new Set(Array.map(edges, ([[group, file]]) => `${group}/${file}`))
        const missing = Array.flatMap(edges, ([[group, file], specifiers]) =>
          Array.flatMap(
            Array.filter(specifiers, (s) => String.startsWith(s, ".")),
            (s: string) => {
              const target = path.normalize(path.join(path.dirname(file), s))
              return own.has(`${group}/${target}`) ? [] : [`packages/${group}/src/${file} -> ${target}`]
            }
          ))
        expect(missing).toEqual([])
      }))

    it.effect("imports across groups only as LAY-02 and LAY-05 allow, but for the known violations", () =>
      Effect.gen(function*() {
        const found = violations(yield* graph)
        const where = Array.flatMap(
          Array.filter([...found], ([key]) => !(key in KNOWN)),
          ([key, at]: readonly [string, ReadonlyArray<string>]) => Array.map(at, (a) => `${key}: ${a}`)
        )
        expect([...found.keys()].sort(), Array.join(where, "\n")).toEqual(Record.keys(KNOWN).sort())
      }))

    it.effect("keeps the umbrella to re-exports: src/index.ts by namespace, every other module an entry (LAY-03)", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { packages } = yield* places
        const src = path.join(packages, UMBRELLA, "src")
        const lines = (file: string) =>
          Effect.map(
            fs.readFileString(file),
            (text) => Array.filter(String.split(code(text), "\n"), (l) => String.trim(l) !== "")
          )
        const index = yield* lines(path.join(src, "index.ts"))
        expect(Array.filter(index, (l) => !/^export \* as \w+ from "\.\/\w+\.ts"$/.test(l))).toEqual([])
        // Every other module re-exports one group's entry, at the path that entry had in the one package.
        const entry = new RegExp(`^export \\* from "(${SCOPE}(?:${Array.join(GROUPS, "|")})/[\\w./-]+)"$`)
        const others = Array.filter(yield* walk(src), (f) => under(path, src, f) !== "index.ts")
        const bad = yield* Effect.forEach(
          others,
          (f) =>
            Effect.map(
              lines(f),
              (ls) => Array.map(Array.filter(ls, (l) => !entry.test(l)), (l) => `${under(path, src, f)}: ${l}`)
            ),
          { concurrency: 16 }
        )
        expect(Array.flatten(bad)).toEqual([])
        // Each umbrella entry but the barrel mirrors one group entry at that entry's own path (but MOVED's), and every
        // group entry is mirrored exactly once: one map, path for path.
        const umbrella = yield* entriesOf(path.join(packages, UMBRELLA))
        const mirrored = yield* Effect.forEach(
          Array.filter(umbrella, ([subpath]) => subpath !== "."),
          ([subpath, file]) =>
            Effect.map(lines(path.join(packages, UMBRELLA, file)), (ls) => {
              const target = Option.getOrElse(
                Option.flatMapNullishOr(Array.head(ls), (l) => entry.exec(l)?.[1]),
                () => `none (${file})`
              )
              return [subpath, target] as const
            }),
          { concurrency: 16 }
        )
        const groups = yield* Effect.forEach(GROUPS, (group) =>
          Effect.map(
            entriesOf(path.join(packages, group)),
            Array.map(([subpath]) => subpath === "." ? `${SCOPE}${group}` : `${SCOPE}${group}/${subpath}`)
          ), { concurrency: 4 })
        expect(Array.map(mirrored, ([, target]) => target).sort()).toEqual(Array.flatten(groups).sort())
        const moved = Array.filter(mirrored, ([subpath, target]) => !String.endsWith(target, `/${subpath}`))
        expect(Record.fromEntries(moved)).toEqual(MOVED)
        // Every other module is one of the umbrella's entries.
        const files = new Set(Array.map(umbrella, ([, file]) => file))
        expect(Array.filter(others, (f) => !files.has(under(path, path.join(packages, UMBRELLA), f)))).toEqual([])
      }))

    it.effect("names in src/index.ts's comment every top-level module its barrel leaves out (LAY-03)", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { packages } = yield* places
        const src = path.join(packages, UMBRELLA, "src")
        const text = yield* fs.readFileString(path.join(src, "index.ts"))
        const barrel = new Set(Array.map([...String.matchAll(code(text), /from "\.\/(\w+)\.ts"/g)], (m) => m[1]!))
        const top = Array.flatMap(
          yield* fs.readDirectory(src),
          (name) => Array.fromNullishOr(/^(\w+)\.ts$/.exec(name)?.[1])
        )
        const left = Array.filter(top, (name) => name !== "index" && !barrel.has(name))
        expect(Array.filter(left, (name) => !String.includes(text, `\`${name}\``)).sort()).toEqual([])
      }))

    it.effect("declares in each package.json the packages its code imports, and depends on none it doesn't", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { apps, examples, packages } = yield* places
        // Each package, then each published app (apps/cli, the command's host; the docs app ships nothing), then each
        // example: a private package, held to the same manifest.
        const dirs = [...(yield* foldersIn(packages)), ...(yield* foldersIn(apps)), ...(yield* foldersIn(examples))]
        const bad = yield* Effect.forEach(dirs, (dir) =>
          Effect.gen(function*() {
            const file = path.join(dir, "package.json")
            if (!(yield* fs.exists(file))) return Array.empty<string>()
            const manifest = yield* decodeManifest(yield* fs.readFileString(file))
            if (manifest.private === true && path.dirname(dir) === apps) return Array.empty<string>()
            const shipped = yield* shippedFilesOf(dir, apps, manifest.files)
            const specifiers = Array.flatten(yield* Effect.forEach(shipped, specifiersOf, { concurrency: 16 }))
            const imported = new Set(
              Array.map(Array.filter(specifiers, (s) => !String.startsWith(s, ".") && !isBuiltin(s)), packageName)
            )
            imported.delete(manifest.name)
            const dependencies = Record.keys(manifest.dependencies ?? {})
            const declared = new Set([...dependencies, ...Record.keys(manifest.peerDependencies ?? {})])
            return [
              ...Array.map(Array.filter([...imported], (name) => !declared.has(name)), (name) =>
                `${manifest.name} imports ${name}`),
              ...Array.map(
                Array.filter(dependencies, (name) =>
                  !imported.has(name)),
                (name) => `${manifest.name} never imports ${name}`
              )
            ]
          }), { concurrency: 1 })
        expect(Array.flatten(bad)).toEqual([])
      }))

    it.effect("keeps each example to the public API: effect-diagram/<entry>, effect/<module> and its own files", () =>
      Effect.gen(function*() {
        const path = yield* Path.Path
        const { examples } = yield* places
        const bad = yield* Effect.forEach(
          yield* walk(examples),
          (file) =>
            Effect.map(specifiersOf(file), (specifiers) => {
              const at = under(path, examples, file)
              const [name, folder] = String.split(at, "/")
              const own = (s: string) =>
                !String.startsWith(path.relative(path.join(examples, name), path.resolve(path.dirname(file), s)), "..")
              const lawful = (s: string) =>
                String.startsWith(s, ".") ? own(s) : PUBLIC.test(s) || (folder === "test" && s === "@effect/vitest")
              return Array.map(Array.filter(specifiers, (s) => !lawful(s)), (s) => `examples/${at} -> ${s}`)
            }),
          { concurrency: 16 }
        )
        expect(Array.flatten(bad)).toEqual([])
      }))

    it.effect("gives every pattern-exception comment a rule and a reason (docs/layout.md, docs/patterns.md)", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { root } = yield* places
        // A rule and a reason; never LAY-06 or LAY-08, which take no exceptions; PAT-04 names its measurement, or the
        // operation Effect has no form of.
        const lawful = (line: string) =>
          /\/\/ pattern-exception: (PAT|LAY)-\d+ — \S/.test(line) &&
          !/pattern-exception: LAY-0[68]\b/.test(line) &&
          (!String.includes(line, "pattern-exception: PAT-04") || /\((bench|no Effect form): [^)]+\)/.test(line))
        const sources = Array.flatten(
          yield* Effect.forEach(
            ["packages", "apps", "examples", "bench"],
            (d) => walk(path.join(root, d)),
            { concurrency: 1 }
          )
        )
        const bad = Array.flatten(
          yield* Effect.forEach(sources, (f) =>
            Effect.map(fs.readFileString(f), (text) =>
              Array.flatMap(
                String.split(text, "\n"),
                (line, i) =>
                  /\/\/\s*pattern-exception\b/.test(line) && !lawful(line) ? [`${path.relative(root, f)}:${i + 1}`] : []
              )), { concurrency: 16 })
        )
        expect(bad).toEqual([])
      }))

    it.effect("holds every file to one lint config: no rule off but by a ruling or the cleanup, 800 code lines (LAY-07, PAT-04)", () =>
      Effect.gen(function*() {
        const { overrides, rules } = yield* lintConfig
        // The rules the 2026-12-16 cleanup turned on at the root, for every file. A rule the root turns off is off by a
        // ruling.
        const cleanup = [
          "effect-diagram/no-throw-in-effect",
          "effect-diagram/no-tuple-pack-declaration",
          "effect-diagram/no-unbounded-module-collection",
          "max-depth",
          "max-lines-per-function",
          "one-var"
        ]
        const isOff = (setting: unknown) => setting === "off" || (Array.isArray(setting) && setting[0] === "off")
        expect(Record.keys(Record.filter(rules, isOff)).sort()).toEqual([...RULINGS].sort())
        expect(Array.filter(cleanup, (rule) => !Record.has(rules, rule) || isOff(rules[rule]))).toEqual([])
        // At most 800 code lines in every file, with no override to raise the cap for some.
        expect(rules["max-lines"]).toEqual(["error", { max: 800, skipBlankLines: true, skipComments: true }])
        expect(Array.filter(overrides, (o) => Record.has(o.rules, "max-lines"))).toEqual([])
        // A complexity of 20, set once at the root.
        expect(rules["complexity"]).toEqual(["error", { max: 20 }])
        expect(Array.filter(overrides, (o) => Record.has(o.rules, "complexity"))).toEqual([])
      }))
  })
})

describe("a single module a group may import of another (`MAY_MODULES`)", () => {
  it("lets the drag import doc's Observe, and no other module of doc or of a group its row leaves out (LAY-02)", () => {
    const keysOf = (from: Group, specifier: string) => [...violations([[[from, "x.ts"], [specifier]]]).keys()]
    expect(keysOf("drag", `${SCOPE}doc/Observe`)).toEqual([])
    for (const name of ["Part", "Patch", "Data", "Problem", "Digest", "Kernel", "Order", "GraphView", "Observe/x"]) {
      expect(keysOf("drag", `${SCOPE}doc/${name}`), name).toEqual(["LAY-02 drag -> doc"])
    }
    expect(keysOf("drag", `${SCOPE}doc`)).toEqual(["LAY-02 drag -> doc"])
    expect(keysOf("drag", `${SCOPE}doc/internal/observe/types`)).toEqual(["LAY-02 drag -> doc", "LAY-05 drag -> doc"])
    for (const [to, name] of [["layout", "Layout"], ["text", "Text"], ["motion", "Motion"], ["core", "Diagram"]]) {
      expect(keysOf("drag", `${SCOPE}${to}/${name}`)).toEqual([`LAY-02 drag -> ${to}`])
    }
    // It is the drag's alone: a group with no row for doc still may not.
    expect(keysOf("text", `${SCOPE}doc/Observe`)).toEqual(["LAY-02 text -> doc"])
  })
})

/** An import or a re-export that is not written `import type` or `export type`, with its specifier. */
const LOADED =
  /^(?:import\s+(?!type\s)(?:[^"]*?\sfrom\s+)?|export\s+(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+)"([^"]+)"/gm

/**
 * What a module's text loads when it runs, by specifier. An import whose names are all types (`import { type A }`)
 * still loads its module. A dynamic import waits until it is called, so it is none.
 */
const loadedBy = (text: string): ReadonlyArray<string> =>
  Array.map([...String.matchAll(code(text), LOADED)], (m) => m[1]!)

/** Every source file of every group, by path from packages/ (`core/src/Diagram.ts`), with the files it loads. */
const loads = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { packages } = yield* places
  const each = yield* Effect.forEach(GROUPS, (group) =>
    Effect.map(
      entriesOf(path.join(packages, group)),
      Array.map(([subpath, file]) => [`${SCOPE}${group}/${subpath}`, `${group}/${file}`] as const)
    ), { concurrency: 4 })
  const entries = new Map<string, string>(Array.flatten(each))
  const files = yield* Effect.forEach(yield* listed, ([group, name]) => {
    const file = `${group}/src/${name}`
    const at = (s: string) => String.startsWith(s, ".") ? path.join(path.dirname(file), s) : entries.get(s)
    return Effect.map(
      fs.readFileString(path.join(packages, file)),
      (text) => [file, Array.flatMap(loadedBy(text), (s) => Array.fromNullishOr(at(s)))] as const
    )
  }, { concurrency: 16 })
  return new Map(files)
})

/** The files of drag, motion and morph that come with `from`, each with the file through which it came first. */
const movers = (all: Effect.Success<typeof loads>, from: ReadonlyArray<string>): ReadonlyArray<string> => {
  const through = new Map<string, string>(Array.map(from, (file) => [file, "the entry itself"] as const))
  // A Map is read on while it grows, so this goes to the end of the graph.
  for (const file of through.keys()) {
    for (const next of all.get(file) ?? []) if (!through.has(next)) through.set(next, file)
  }
  return Array.map(
    Array.filter([...through], ([file]) => /^(drag|motion|morph)\//.test(file)),
    ([file, by]) => `${file}, loaded by ${by}`
  )
}

describe("what a drawing loads (docs/layout.md, LAY-02)", () => {
  it("reads as loaded every import and re-export but those of types alone", () => {
    const text = [
      "import * as A from \"a\"",
      "import type * as B from \"b\"",
      "import {",
      "  c",
      "} from \"c\"",
      "import { type D } from \"d\"",
      "import \"e\"",
      "// import * as F from \"f\"",
      "export * from \"g\"",
      "export type { H } from \"h\"",
      "export { i } from \"i\"",
      "export const j = () => import(\"j\")"
    ]
    expect(loadedBy(Array.join(text, "\n"))).toEqual(["a", "c", "d", "e", "g", "i"])
  })

  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("brings no drag, motion or morph with Diagram, the type kit and the built-in types", () =>
      Effect.gen(function*() {
        const all = yield* loads
        const drawing = Array.filter(
          [...all.keys()],
          (file) => /^(core\/src\/(Diagram\.ts|kit\/.+)|types\/src\/.+)$/.test(file)
        )
        expect(drawing).toContain("core/src/Diagram.ts")
        expect(drawing).toContain("types/src/Types.ts")
        expect(movers(all, drawing)).toEqual([])
      }))

    it.effect("finds them behind DragTarget and Actor, which are entries of their own for it", () =>
      Effect.gen(function*() {
        const all = yield* loads
        const packagesOf = (file: string) =>
          Array.dedupe(Array.map(movers(all, [file]), (at) => String.split(at, "/")[0])).sort()
        expect(packagesOf("core/src/DragTarget.ts")).toEqual(["drag", "morph", "motion"])
        expect(packagesOf("core/src/Actor.ts")).toEqual(["morph", "motion"])
      }))
  })
})

/** Whether `file`, one of `group`'s own tests under `dir`, may import a module: its own files, or a package of its row. */
const mayTestWith = (path: Path.Path, group: Group, dir: string, file: string) => (s: string): boolean => {
  if (String.startsWith(s, ".")) {
    const at = path.resolve(path.dirname(file), s)
    return !String.startsWith(under(path, dir, at), "..") || (group === "types" && DOCUMENTED.test(at))
  }
  if (!String.startsWith(s, SCOPE)) {
    return isBuiltin(s) || TESTED_WITH.test(s) || (s === FILES && MAY_TEST_ON_FILES.includes(group))
  }
  const [to, entry] = String.split(String.replace(s, SCOPE, ""), "/")
  return entry !== "internal" && isGroup(to) &&
    (mayImport(group, to, s) || (to === "testing" && MAY_TEST_WITH_LAWS.includes(group)))
}

/** What the rule refuses in `file`, one of `group`'s own tests under `dir`, whose code is `text`. */
const refusedIn = (
  path: Path.Path,
  group: Group,
  dir: string,
  file: string,
  text: string
): ReadonlyArray<string> => {
  const at = `packages/${group}/test/${under(path, dir, file)}`
  const wrong = Array.filter(specifiersIn(text), (s) => !mayTestWith(path, group, dir, file)(s))
  return [
    ...Array.map(wrong, (s) => `${at} -> ${s}`),
    ...(/\bvi\.(mock|doMock)\(/.test(code(text)) ? [`${at} mocks a module`] : []),
    ...(/(M|Stage|Phase|Round)\d+(\.type)?\.test\.ts$/.test(file) ? [`${at} is named after a milestone`] : [])
  ]
}

describe("each package's own tests (docs/testing.md)", () => {
  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("import what the package may, mock nothing, are named after what they test, and are type-checked", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { packages } = yield* places
        const read = yield* Effect.forEach(GROUPS, (group) =>
          Effect.gen(function*() {
            const dir = path.join(packages, group, "test")
            const files = yield* walk(dir)
            const bad = yield* Effect.forEach(
              files,
              (file) => Effect.map(fs.readFileString(file), (text) => refusedIn(path, group, dir, file, text)),
              { concurrency: 8 }
            )
            // The gate type-checks a test folder by its own tsconfig.json, and leaves out one that has none.
            const typed = files.length === 0 || (yield* fs.exists(path.join(dir, "tsconfig.json")))
            return [group, files.length, [
              ...Array.flatten(bad),
              ...(typed ? [] : [`packages/${group}/test has no tsconfig.json`])
            ]] as const
          }), { concurrency: 1 })
        expect(Array.flatMap(read, ([, , bad]) => bad)).toEqual([])
        // Morph's moved first: a run that finds no file of theirs checked nothing.
        expect(Array.flatMap(read, ([group, files]) => (files > 0 ? [group] : []))).toContain("morph")
      }))

    it.effect("are refused what the rule names, and that alone (planted)", () =>
      Effect.gen(function*() {
        const path = yield* Path.Path
        const dir = "/repo/packages/morph/test"
        const refused = (file: string, text: string) => refusedIn(path, "morph", dir, `${dir}/${file}`, text)
        const takes = (specifier: string) => refused("Morph.test.ts", `import * as X from "${specifier}"`)
        const allowed = [
          `${SCOPE}morph/Morph`,
          `${SCOPE}scene/Scene`,
          `${SCOPE}doc/Observe`,
          "./fixtures.ts",
          "effect/Array",
          "@effect/vitest",
          "fast-check",
          "node:fs"
        ]
        for (const s of allowed) expect(takes(s), s).toEqual([])
        const others = [
          // A group above morph, the laws, which load every package, and the umbrella.
          `${SCOPE}motion/Motion`,
          `${SCOPE}testing/testing`,
          "effect-diagram/Morph",
          // A module's inside, its own package's too, by name or by path.
          `${SCOPE}morph/internal/morph/pair`,
          "../src/Morph.ts",
          "../../scene/test/fixtures.ts",
          "effect/internal/core",
          "vitest",
          // The platform's files, which the command's own tests alone run on.
          FILES
        ]
        for (const s of others) expect(takes(s), s).toEqual([`packages/morph/test/Morph.test.ts -> ${s}`])
        const own = "/repo/packages/cli/test"
        expect(refusedIn(path, "cli", own, `${own}/Cli.test.ts`, `import * as X from "${FILES}"`)).toEqual([])
        for (const call of ["mock", "doMock"]) {
          expect(refused("Morph.test.ts", `vi.${call}("node:fs")`)).toEqual([
            "packages/morph/test/Morph.test.ts mocks a module"
          ])
        }
        expect(refused("Morph.test.ts", "// not vi.mock(")).toEqual([])
        for (const file of ["MorphM5.test.ts", "MorphStage2.test.ts", "deep/Phase5.type.test.ts"]) {
          expect(refused(file, "")).toEqual([`packages/morph/test/${file} is named after a milestone`])
        }
      }))
  })
})

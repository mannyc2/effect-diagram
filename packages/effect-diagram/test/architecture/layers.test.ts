/**
 * The layers of docs/layout.md, checked. Every file under `src/` belongs to one group (LAY-02, LAY-04). A group imports
 * only the groups its row lists (LAY-02). A module under `internal/` is imported only by its own group (LAY-05).
 * `src/index.ts` only re-exports (LAY-03). Every `pattern-exception` comment names a rule and gives a reason.
 *
 * The violations there are today are listed in `KNOWN`, each with the plan phase that removes it. The list only
 * shrinks: a violation not on it fails the test, and so does an entry that no longer occurs, until it is deleted.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, layer } from "@effect/vitest"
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

/** The repository's root, and the library's sources under it. */
const places = Effect.gen(function*() {
  const path = yield* Path.Path
  const root = path.resolve(import.meta.dirname, "../../../..")
  return { root, src: path.join(root, "packages/effect-diagram/src") }
})

type Group =
  | "doc"
  | "grammar"
  | "scale"
  | "text"
  | "scene"
  | "layout"
  | "render"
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
  ["doc", /^(Part|Problem|Patch|Data|GraphView|Kernel|Digest)\.ts$/],
  ["doc", /^internal\/(model\/[^/]+|run\/(run|sliced)\.ts|formats\/lines\.ts)$/],
  ["grammar", /^(Grammar\.ts|internal\/formats\/grammar(Types)?\.ts)$/],
  ["scale", /^(Scale|Time)\.ts$/],
  ["text", /^(Text\.ts|FontFiles\.ts|fonts\/[^/]+|internal\/scene\/(text|textTypes|geist)\.ts)$/],
  [
    "scene",
    /^(Scene\.ts|Look\.ts|Color\.ts|Frame\.ts|internal\/scene\/(scene|sceneTypes|outline|hit|lint|space|image|defs)\.ts|internal\/look\/[^/]+)$/
  ],
  ["layout", /^(Layout\.ts|Track\.ts|internal\/layout\/.+)$/],
  ["render", /^(Svg\.ts|Png\.ts|Frames\.ts|Assets\.ts|internal\/scene\/(svg|svgDefs)\.ts|internal\/render\/[^/]+)$/],
  ["motion", /^(Motion\.ts|internal\/motion\/[^/]+)$/],
  ["core", /^(Diagram\.ts|Fit\.ts|Mermaid\.ts|kit\/[^/]+\.ts|internal\/(run|kits|formats\/mermaid)\/[^/]+)$/],
  ["types", /^(Types\.ts|types\/.+)$/],
  ["drag", /^(Drag(Testing)?\.ts|internal\/drag\/.+)$/],
  ["board", /^(Board\.ts|ui\/.+|internal\/board\/[^/]+)$/],
  ["agent", /^(Agent\.ts|internal\/agent\/[^/]+)$/],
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
  layout: ["doc"],
  render: ["doc", "text", "scene"],
  motion: ["doc", "scene"],
  core: ["doc", "grammar", "scale", "text", "scene", "layout", "drag"],
  types: TO_CORE,
  drag: ["doc", "text", "scene", "layout", "motion"],
  board: TO_CORE,
  agent: TO_CORE,
  cli: [...TO_CORE, "types", "agent"],
  testing: [...TO_CORE, "board", "agent"]
}

/**
 * Today's violations, each with the plan phase that removes it. `LAY-02 a -> b`: group `a` imports group `b`, which
 * its row doesn't list. `LAY-05 a -> b`: group `a` imports a module under `internal/` that group `b` owns.
 */
const KNOWN: Readonly<Record<string, string>> = {}

/** Every TypeScript file under a folder, but dependencies and build output. */
const walk = (
  dir: string
): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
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

/** The files under `src/`, as paths from it with `/` between folders, sorted. */
const listed = Effect.gen(function*() {
  const path = yield* Path.Path
  const { src } = yield* places
  return Array.map(yield* walk(src), (f) => Array.join(String.split(path.relative(src, f), path.sep), "/")).sort()
})

const groupOf = (file: string): Group | undefined =>
  Option.getOrUndefined(Array.findFirst(PLACES, ([, re]) => re.test(file)))?.[0]

/**
 * What joins the strict lint set whole (LAY-07): a group, but for the types, which join a type at a time. A type is
 * its folder under `types/`, and `Types.ts` stands alone as `types`.
 */
const unitOf = (file: string): string | undefined => {
  const group = groupOf(file)
  return group === "types" && String.startsWith(file, "types/")
    ? Array.join(String.split(file, "/").slice(0, 2), "/")
    : group
}

/** Code without its comments, so an import written in a doc comment is not one. */
const code = (text: string): string =>
  Array.join(
    Array.filter(String.split(String.replace(text, /\/\*[\s\S]*?\*\//g, ""), "\n"), (l) =>
      !String.startsWith(String.trimStart(l), "//")),
    "\n"
  )

/**
 * The files under `src/`, and for each the files under `src/` it imports: static, type-only, re-exported and dynamic
 * imports alike.
 */
const graph = Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const { src } = yield* places
  const files = yield* listed
  const imports = yield* Effect.forEach(
    files,
    (file) =>
      Effect.map(fs.readFileString(path.join(src, file)), (text) =>
        Array.map(
          [...String.matchAll(code(text), /(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)"(\.{1,2}\/[^"]+)"/gm)],
          (m) => path.normalize(path.join(path.dirname(file), m[1]!))
        )),
    { concurrency: 16 }
  )
  const byFile = new Map(Array.zip(files, imports))
  return { files, importsOf: (file: string): ReadonlyArray<string> => byFile.get(file) ?? [] }
})

/** The `files` globs of each override of .oxlintrc.json, read as JSON once its comment lines and trailing commas go. */
const Config = Schema.fromJsonString(
  Schema.Struct({ overrides: Schema.Array(Schema.Struct({ files: Schema.Array(Schema.String) })) })
)

/** The strict lint set: the `files` globs of the last override of .oxlintrc.json (LAY-07, PAT-04). */
const strictGlobs = Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const { root } = yield* places
  const text = yield* fs.readFileString(path.join(root, ".oxlintrc.json"))
  const json = String.replace(
    Array.join(Array.filter(String.split(text, "\n"), (l) => !String.startsWith(String.trimStart(l), "//")), "\n"),
    /,(\s*[}\]])/g,
    "$1"
  )
  const config = yield* Schema.decodeEffect(Config)(json)
  return config.overrides.at(-1)?.files ?? []
})

/** A glob as a regular expression: `{a,b}` alternatives, `*` inside a folder, `**` across folders. */
const globRe = (glob: string): RegExp => {
  const escaped = String.replace(glob, /[.+^$()|[\]\\]/g, "\\$&")
  // pattern-exception: PAT-04 — each `{a,b}` becomes the alternation of its parts (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const alternatives = escaped.replace(
    /\{([^}]*)\}/g,
    (_, alts: string) => `(?:${Array.join(String.split(alts, ","), "|")})`
  )
  const stars = String.replace(
    String.replace(String.replace(alternatives, /\*\*\//g, "<globstar>"), /\*/g, "[^/]*"),
    /<globstar>/g,
    "(?:.*/)?"
  )
  return new RegExp(`^${stars}$`)
}

/** Each violation, with the imports behind it. */
const violations = (
  { files, importsOf }: Effect.Success<typeof graph>
): ReadonlyMap<string, ReadonlyArray<string>> => {
  const found = new Map<string, Array<string>>()
  const add = (key: string, where: string) => found.set(key, [...(found.get(key) ?? []), where])
  for (const file of files) {
    const from = groupOf(file)
    if (from === undefined) continue
    for (const target of importsOf(file)) {
      const to = groupOf(target)
      if (to === undefined || to === from) continue
      if (!MAY[from].includes(to)) add(`LAY-02 ${from} -> ${to}`, `${file} -> ${target}`)
      if (String.startsWith(target, "internal/")) add(`LAY-05 ${from} -> ${to}`, `${file} -> ${target}`)
    }
  }
  return found
}

describe("the layers (docs/layout.md)", () => {
  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("places every file under src/ in a group (LAY-02, LAY-04)", () =>
      Effect.gen(function*() {
        const files = yield* listed
        expect(Array.filter(files, (f) => f !== "index.ts" && groupOf(f) === undefined)).toEqual([])
      }))

    it.effect("resolves every relative import to a file under src/", () =>
      Effect.gen(function*() {
        const { files, importsOf } = yield* graph
        const missing = Array.flatMap(
          files,
          (f) => Array.map(Array.filter(importsOf(f), (t) => !files.includes(t)), (t) => `${f} -> ${t}`)
        )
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

    it.effect("keeps src/index.ts to namespace re-exports (LAY-03)", () =>
      Effect.gen(function*() {
        const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
        const { src } = yield* places
        const lines = Array.filter(
          String.split(code(yield* fs.readFileString(path.join(src, "index.ts"))), "\n"),
          (l) => String.trim(l) !== ""
        )
        expect(Array.filter(lines, (l) => !/^export \* as \w+ from "\.\/\w+\.ts"$/.test(l))).toEqual([])
      }))

    it.effect("gives every pattern-exception comment a rule and a reason (docs/layout.md, docs/patterns.md)", () =>
      Effect.gen(function*() {
        const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
        const { root } = yield* places
        // A rule and a reason; never LAY-06 or LAY-08, which take no exceptions; PAT-04 names its measurement, or the
        // operation Effect has no form of.
        const lawful = (line: string) =>
          /\/\/ pattern-exception: (PAT|LAY)-\d+ — \S/.test(line) &&
          !/pattern-exception: LAY-0[68]\b/.test(line) &&
          (!String.includes(line, "pattern-exception: PAT-04") || /\((bench|no Effect form): [^)]+\)/.test(line))
        const sources = Array.flatten(
          yield* Effect.forEach(["packages", "apps", "bench"], (d) => walk(path.join(root, d)), { concurrency: 1 })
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

    it.effect("puts a group, or a type, on the strict lint set whole or not at all (LAY-07, PAT-04)", () =>
      Effect.gen(function*() {
        const files = yield* listed
        const library = Array.map(
          Array.filter(yield* strictGlobs, (g) => String.startsWith(g, "packages/effect-diagram/src/")),
          globRe
        )
        const strict = (file: string) => Array.some(library, (re) => re.test(`packages/effect-diagram/src/${file}`))
        const units = [...new Set(Array.flatMap(files, (f) => Option.toArray(Option.fromUndefinedOr(unitOf(f)))))]
        const partial = Array.flatMap(units, (u) => {
          const own = Array.filter(files, (f) => unitOf(f) === u)
          return Array.some(own, strict) ? Array.map(Array.filter(own, (f) => !strict(f)), (f) => `${u}: ${f}`) : []
        })
        expect(partial).toEqual([])
        // A glob that names no file is a typo, or a file since moved.
        expect(Array.filter(library, (re) => !Array.some(files, (f) => re.test(`packages/effect-diagram/src/${f}`))))
          .toEqual([])
      }))
  })
})

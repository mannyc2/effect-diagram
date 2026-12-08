/**
 * The layers of docs/layout.md, checked. Every file under `src/` belongs to one group (LAY-02, LAY-04). A group imports
 * only the groups its row lists (LAY-02). A module under `internal/` is imported only by its own group (LAY-05).
 * `src/index.ts` only re-exports (LAY-03). Every `pattern-exception` comment names a rule and gives a reason.
 *
 * The violations there are today are listed in `KNOWN`, each with the plan phase that removes it. The list only
 * shrinks: a violation not on it fails the test, and so does an entry that no longer occurs, until it is deleted.
 */
import { describe, expect, it } from "@effect/vitest"
import * as fs from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../../../..")
const SRC = path.join(ROOT, "packages/effect-diagram/src")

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
  // The type kit's model helpers, which `kit/Model` takes over in phase 5.
  ["core", /^internal\/model\/model\.ts$/],
  ["doc", /^(Part|Problem|Patch|Data|GraphView|Kernel)\.ts$/],
  ["doc", /^internal\/(model\/[^/]+|run\/(run|sliced)\.ts|formats\/(json|lines)\.ts)$/],
  ["grammar", /^(Grammar\.ts|internal\/formats\/grammar(Types)?\.ts)$/],
  ["scale", /^(Scale\.ts|internal\/kits\/time\.ts)$/],
  ["text", /^(Text\.ts|FontFiles\.ts|fonts\/[^/]+|internal\/scene\/(text|textTypes|geist)\.ts)$/],
  ["scene", /^(Scene\.ts|Look\.ts|internal\/scene\/(scene|sceneTypes|geom)\.ts|internal\/look\/[^/]+)$/],
  ["layout", /^(Layout\.ts|Track\.ts|internal\/layout\/.+|internal\/kits\/dodge\.ts)$/],
  ["render", /^(Svg\.ts|Png\.ts|internal\/scene\/svg\.ts)$/],
  ["motion", /^(Motion\.ts|internal\/motion\/[^/]+)$/],
  ["core", /^(Diagram\.ts|Fit\.ts|Mermaid\.ts|internal\/(run|kits|formats\/mermaid)\/[^/]+)$/],
  ["types", /^(Types\.ts|types\/.+)$/],
  ["drag", /^(Drag\.ts|internal\/board\/drag(Gen|Start|Types)?\.ts)$/],
  ["board", /^(Board\.ts|ui\/.+|internal\/board\/board(Types)?\.ts)$/],
  ["agent", /^Agent\.ts$/],
  ["cli", /^Cli\.ts$/],
  ["testing", /^testing\/.+$/]
]

const TO_CORE: ReadonlyArray<Group> = ["doc", "grammar", "scale", "text", "scene", "layout", "render", "motion", "core"]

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
  core: ["doc", "grammar", "scale", "text", "scene", "layout"],
  types: TO_CORE,
  drag: ["doc", "text", "scene", "layout", "motion"],
  board: [...TO_CORE, "drag"],
  agent: [...TO_CORE, "drag"],
  cli: [...TO_CORE, "types", "agent"],
  testing: [...TO_CORE, "drag", "board", "agent"]
}

/**
 * Today's violations, each with the plan phase that removes it. `LAY-02 a -> b`: group `a` imports group `b`, which
 * its row doesn't list. `LAY-05 a -> b`: group `a` imports a module under `internal/` that group `b` owns.
 */
const KNOWN: Readonly<Record<string, string>> = {
  "LAY-02 board -> testing": "phase 5: ui/testing.ts drives testing/session.ts; the board split takes the session in",
  "LAY-02 core -> drag": "phase 5: Diagram's members name Drag.Override; drag moves below core",
  "LAY-02 drag -> core": "phase 5: the drag engine takes { render, apply } instead of a Diagram",
  "LAY-02 layout -> scene": "phase 3: layout measures with internal/scene/geom.ts, which moves down",
  "LAY-02 types -> drag": "phase 5: quadrant and xychart drag specs; lawful once drag is below core",
  "LAY-05 grammar -> doc": "phase 3",
  "LAY-05 layout -> doc": "phase 3",
  "LAY-05 layout -> scene": "phase 3",
  "LAY-05 motion -> scene": "phase 3",
  "LAY-05 render -> doc": "phase 3",
  "LAY-05 render -> scene": "phase 3",
  "LAY-05 scale -> doc": "phase 3",
  "LAY-05 scene -> doc": "phase 3",
  "LAY-05 core -> doc": "phase 5",
  "LAY-05 core -> drag": "phase 5",
  "LAY-05 core -> grammar": "phase 5",
  "LAY-05 core -> layout": "phase 5",
  "LAY-05 core -> scene": "phase 5",
  "LAY-05 core -> text": "phase 5",
  "LAY-05 types -> core": "phase 5: the public type kit",
  "LAY-05 types -> doc": "phase 5",
  "LAY-05 types -> drag": "phase 5",
  "LAY-05 types -> grammar": "phase 5",
  "LAY-05 types -> layout": "phase 5",
  "LAY-05 types -> scene": "phase 5",
  "LAY-05 drag -> doc": "phase 5",
  "LAY-05 drag -> motion": "phase 5",
  "LAY-05 drag -> scene": "phase 5",
  "LAY-05 board -> doc": "phase 5",
  "LAY-05 board -> drag": "phase 5",
  "LAY-05 board -> motion": "phase 5",
  "LAY-05 board -> render": "phase 5",
  "LAY-05 board -> scene": "phase 5",
  "LAY-05 agent -> core": "phase 5",
  "LAY-05 agent -> doc": "phase 5",
  "LAY-05 agent -> drag": "phase 5",
  "LAY-05 cli -> core": "phase 5",
  "LAY-05 cli -> doc": "phase 5",
  "LAY-05 testing -> board": "phase 5",
  "LAY-05 testing -> doc": "phase 5",
  "LAY-05 testing -> drag": "phase 5",
  "LAY-05 testing -> scene": "phase 5"
}

/** Every TypeScript file under a folder, but dependencies and build output. */
const walk = (dir: string): ReadonlyArray<string> =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name === "dist"
      ? []
      : e.isDirectory()
      ? walk(path.join(dir, e.name))
      : e.name.endsWith(".ts")
      ? [path.join(dir, e.name)]
      : []
  )

const files = walk(SRC).map((f) => path.relative(SRC, f).split(path.sep).join("/")).sort()
const groupOf = (file: string): Group | undefined => PLACES.find(([, re]) => re.test(file))?.[0]

/** Code without its comments, so an import written in a doc comment is not one. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n")

/** The files under `src/` a file imports: static, type-only, re-exported and dynamic imports alike. */
const importsOf = (file: string): ReadonlyArray<string> =>
  [
    ...code(fs.readFileSync(path.join(SRC, file), "utf8")).matchAll(
      /(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)"(\.{1,2}\/[^"]+)"/gm
    )
  ].map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1]!)))

/** The strict lint set: the `files` globs of the last override of .oxlintrc.json (LAY-07, PAT-04). */
const strictGlobs = (): ReadonlyArray<string> => {
  const text = fs.readFileSync(path.join(ROOT, ".oxlintrc.json"), "utf8")
  const json = text.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n").replace(/,(\s*[}\]])/g, "$1")
  const config: { readonly overrides: ReadonlyArray<{ readonly files: ReadonlyArray<string> }> } = JSON.parse(json)
  return config.overrides.at(-1)?.files ?? []
}

/** A glob as a regular expression: `{a,b}` alternatives, `*` inside a folder, `**` across folders. */
const globRe = (glob: string): RegExp =>
  new RegExp(
    `^${
      glob
        .replace(/[.+^$()|[\]\\]/g, "\\$&")
        .replace(/\{([^}]*)\}/g, (_, alts: string) => `(?:${alts.split(",").join("|")})`)
        .replace(/\*\*\//g, "<globstar>")
        .replace(/\*/g, "[^/]*")
        .replace(/<globstar>/g, "(?:.*/)?")
    }$`
  )

/** Each violation, with the imports behind it. */
const violations = (): ReadonlyMap<string, ReadonlyArray<string>> => {
  const found = new Map<string, Array<string>>()
  const add = (key: string, where: string) => found.set(key, [...(found.get(key) ?? []), where])
  for (const file of files) {
    const from = groupOf(file)
    if (from === undefined) continue
    for (const target of importsOf(file)) {
      const to = groupOf(target)
      if (to === undefined || to === from) continue
      if (!MAY[from].includes(to)) add(`LAY-02 ${from} -> ${to}`, `${file} -> ${target}`)
      // Until the type kit is public (phase 5), the built-in types may use `internal/kits/*`.
      const kit = from === "types" && target.startsWith("internal/kits/")
      if (target.startsWith("internal/") && !kit) add(`LAY-05 ${from} -> ${to}`, `${file} -> ${target}`)
    }
  }
  return found
}

describe("the layers (docs/layout.md)", () => {
  it("places every file under src/ in a group (LAY-02, LAY-04)", () => {
    expect(files.filter((f) => f !== "index.ts" && groupOf(f) === undefined)).toEqual([])
  })

  it("resolves every relative import to a file under src/", () => {
    const missing = files.flatMap((f) => importsOf(f).filter((t) => !files.includes(t)).map((t) => `${f} -> ${t}`))
    expect(missing).toEqual([])
  })

  it("imports across groups only as LAY-02 and LAY-05 allow, but for the known violations", () => {
    const found = violations()
    const where = [...found].filter(([key]) => !(key in KNOWN)).flatMap(([key, at]) => at.map((a) => `${key}: ${a}`))
    expect([...found.keys()].sort(), where.join("\n")).toEqual(Object.keys(KNOWN).sort())
  })

  it("keeps src/index.ts to namespace re-exports (LAY-03)", () => {
    const lines = code(fs.readFileSync(path.join(SRC, "index.ts"), "utf8")).split("\n").filter((l) => l.trim() !== "")
    expect(lines.filter((l) => !/^export \* as \w+ from "\.\/\w+\.ts"$/.test(l))).toEqual([])
  })

  it("gives every pattern-exception comment a rule and a reason (docs/layout.md, docs/patterns.md)", () => {
    // A rule and a reason; never LAY-06 or LAY-08, which take no exceptions; PAT-04 names its measurement.
    const lawful = (line: string) =>
      /\/\/ pattern-exception: (PAT|LAY)-\d+ — \S/.test(line) &&
      !/pattern-exception: LAY-0[68]\b/.test(line) &&
      (!line.includes("pattern-exception: PAT-04") || /\(bench: [^)]+\)/.test(line))
    const sources = ["packages", "apps", "bench"].flatMap((d) => walk(path.join(ROOT, d)))
    const bad = sources.flatMap((f) =>
      fs.readFileSync(f, "utf8").split("\n").flatMap((line, i) =>
        /\/\/\s*pattern-exception\b/.test(line) && !lawful(line) ? [`${path.relative(ROOT, f)}:${i + 1}`] : []
      )
    )
    expect(bad).toEqual([])
  })

  it("puts a group on the strict lint set whole or not at all (LAY-07, PAT-04)", () => {
    const library = strictGlobs().filter((g) => g.startsWith("packages/effect-diagram/src/")).map(globRe)
    const strict = (file: string) => library.some((re) => re.test(`packages/effect-diagram/src/${file}`))
    const groups = [...new Set(files.flatMap((f) => groupOf(f) ?? []))]
    const partial = groups.flatMap((g) => {
      const own = files.filter((f) => groupOf(f) === g)
      return own.some(strict) ? own.filter((f) => !strict(f)).map((f) => `${g}: ${f}`) : []
    })
    expect(partial).toEqual([])
    // A glob that names no file is a typo, or a file since moved.
    expect(library.filter((re) => !files.some((f) => re.test(`packages/effect-diagram/src/${f}`)))).toEqual([])
  })
})

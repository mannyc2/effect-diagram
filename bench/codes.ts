/**
 * Problem codes from 0.1.0-beta.0 to the rewrite: the table in MIGRATING.md, generated here so it can't drift.
 *
 *   bun bench/codes.ts            print the table
 *   bun bench/codes.ts --write    write it into MIGRATING.md between its markers
 *   bun bench/codes.ts --check    exit 1 when MIGRATING.md's table differs from this script's, or the fixture from
 *                                 9fed63dc's source (that part only where git has 9fed63dc's objects)
 *   bun bench/codes.ts --list     today's codes with the files that make them, and the rewrite's codes
 *   bun bench/codes.ts --fixture  collect today's codes from 9fed63dc's source into bench/fixtures/codes-0.1.0-beta.0.json
 *
 * The table, --list and bench/test/codes.test.ts read today's codes from that fixture, so they hold in any checkout
 * (CI's included, whatever its depth); only --fixture and --check read git. 9fed63dc never changes, so the fixture
 * moves only when the collector below does.
 *
 * Today's codes are collected from the source of 0.1.0-beta.0 (`main` at 9fed63dc, read from git's objects, so any
 * clone sharing them reads the same): every `code:` property given a string (both arms of a conditional), every
 * literal in a `code` property's type, the code argument of the helpers that take one (CODE_ARGS: `duplicateIds`,
 * `missing`, GitGraph's `fail` and `stop`, `new Failure`, the Tokenizer's `invalid`, `stopped` and `unread`), and the
 * codes built from a word:
 * `unknown-<what>` (ModelCheck's `unknownIds`) and `<chart>-syntax` / `<chart>-unrecognized` (the chart reader's
 * `readResult`). A `code:` given anything else is listed in `unread`, which the test holds at the known few that are
 * not codes being made (a value passed along).
 *
 * The rewrite's codes are Problem.ts's built-in table and each type's own, `<type>/<name>`, collected from the string
 * literals under src/types whose prefix is a type's name.
 *
 * MAP below says, for each of today's codes, the code the rewrite gives instead, or what happens instead when there is
 * none. Its targets are checked: each is a built-in code or a type's own.
 */
import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"
import { typescript } from "./lib/ts.ts"

const ROOT = path.resolve(import.meta.dirname, "..")
const SRC = path.join(ROOT, "packages/effect-diagram/src")
/** 0.1.0-beta.0: `main` when the rewrite began. */
export const TODAY = "9fed63dc"
export const MIGRATING = path.join(ROOT, "MIGRATING.md")
/** Today's codes as `--fixture` collected them from TODAY's source. */
export const FIXTURE = path.join(ROOT, "bench/fixtures/codes-0.1.0-beta.0.json")
const BEGIN = "<!-- codes:begin (bun bench/codes.ts --write) -->"
const END = "<!-- codes:end -->"

const git = (args: ReadonlyArray<string>, input?: string): Buffer => {
  const out = spawnSync("git", args, { cwd: ROOT, input, maxBuffer: 1 << 28 })
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.toString()}`)
  return out.stdout
}

/** Today's TypeScript sources under src, read from git's objects in one `cat-file --batch`. */
const todaySources = (): ReadonlyArray<{ readonly file: string; readonly text: string }> => {
  const files = git(["ls-tree", "-r", "--name-only", TODAY, "--", "src"]).toString().split("\n").filter((f) =>
    f.endsWith(".ts")
  )
  const out = git(["cat-file", "--batch"], `${files.map((f) => `${TODAY}:${f}`).join("\n")}\n`)
  const sources: Array<{ file: string; text: string }> = []
  let at = 0
  for (const file of files) {
    const nl = out.indexOf(10, at)
    const size = Number(out.subarray(at, nl).toString().split(" ")[2])
    sources.push({ file, text: out.subarray(nl + 1, nl + 1 + size).toString() })
    at = nl + 1 + size + 1
  }
  return sources
}

/** The helpers that take a code, by the name they are called with: the argument it is, and the file when the name is common. */
const CODE_ARGS: ReadonlyMap<string, { readonly at: number; readonly file?: string }> = new Map([
  ["duplicateIds", { at: 0 }], // internal/kit/Checks.ts
  ["missing", { at: 0 }], // internal/kit/Checks.ts
  ["fail", { at: 0, file: "src/types/GitGraph.ts" }],
  ["stop", { at: 0, file: "src/types/GitGraph.ts" }],
  ["Failure", { at: 0 }], // internal/mermaid/PeleText.ts, `new Failure(code, ...)`
  ["invalid", { at: 1 }], // internal/mermaid/Tokenizer.ts
  ["stopped", { at: 1 }], // internal/mermaid/Tokenizer.ts, the outline and lane readers
  ["unread", { at: 3 }] // internal/mermaid/Tokenizer.ts, a reader failure's own code
])
const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export interface Today {
  /** Each code and the files (under src) that make it. */
  readonly codes: ReadonlyMap<string, ReadonlyArray<string>>
  /** `code:` properties given something other than a string or a conditional of strings: file:line and the text. */
  readonly unread: ReadonlyArray<string>
}

export const today = async (): Promise<Today> => {
  const ts = await typescript()
  const codes = new Map<string, Set<string>>()
  const unread: Array<string> = []
  const add = (code: string, file: string): void => {
    if (!KEBAB.test(code)) return
    const files = codes.get(code) ?? new Set<string>()
    files.add(file.replace(/^src\//, ""))
    codes.set(code, files)
  }
  for (const { file, text } of todaySources()) {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const where = (node: any): string => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`
    const literal = (node: any): string | undefined =>
      node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        ? node.text
        : undefined
    const value = (node: any): void => {
      if (ts.isParenthesizedExpression(node)) return value(node.expression)
      if (ts.isConditionalExpression(node)) return (value(node.whenTrue), value(node.whenFalse))
      const word = literal(node)
      if (word !== undefined) add(word, file)
      else unread.push(`${where(node)} ${node.getText(sf)}`)
    }
    const name = (node: any): string | undefined =>
      node === undefined ? undefined : ts.isIdentifier(node) || ts.isStringLiteral(node) ? node.text : undefined
    const callee = (node: any): string | undefined =>
      ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : undefined
    const visit = (node: any): void => {
      if (ts.isPropertyAssignment(node) && name(node.name) === "code") value(node.initializer)
      if (ts.isPropertySignature(node) && name(node.name) === "code" && node.type !== undefined) {
        const types = ts.isUnionTypeNode(node.type) ? node.type.types : [node.type]
        for (const t of types) if (ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal)) add(t.literal.text, file)
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const called = callee(node.expression)
        const args = node.arguments ?? []
        const first = literal(args[0])
        const taking = called === undefined ? undefined : CODE_ARGS.get(called)
        const code = taking === undefined || (taking.file !== undefined && taking.file !== file)
          ? undefined
          : literal(args[taking.at])
        if (code !== undefined) add(code, file)
        if (called === "unknownIds" && literal(args[3]) !== undefined) add(`unknown-${literal(args[3])}`, file)
        if (called === "readResult" && first !== undefined) {
          add(`${first}-syntax`, file)
          add(`${first}-unrecognized`, file)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  const sorted = new Map([...codes].sort(([a], [b]) => a.localeCompare(b)).map(([c, f]) => [c, [...f].sort()]))
  return { codes: sorted, unread }
}

/** Whether git has TODAY's objects (a shallow clone does not). */
export const canReadToday = (): boolean =>
  spawnSync("git", ["cat-file", "-e", `${TODAY}^{commit}`], { cwd: ROOT }).status === 0

/** The fixture's text for today's codes: each code with the files that make it, and the `code:` sites not read. */
export const fixtureText = (t: Today): string =>
  `${
    JSON.stringify(
      {
        note:
          `0.1.0-beta.0's problem codes, collected from ${TODAY}'s source by \`bun bench/codes.ts --fixture\`: each code with the files under src that make it, and the code: sites the collector does not read. bench/test/codes.test.ts and the MIGRATING.md table read this file.`,
        source: TODAY,
        codes: Object.fromEntries(t.codes),
        unread: t.unread
      },
      null,
      1
    )
  }\n`

/** Today's codes as the fixture holds them. */
export const fixture = (): Today => {
  const json = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as {
    readonly codes: Record<string, ReadonlyArray<string>>
    readonly unread: ReadonlyArray<string>
  }
  return { codes: new Map(Object.entries(json.codes)), unread: json.unread }
}

export interface Rewrite {
  readonly builtin: ReadonlyArray<string>
  /** Each type's own codes, `<type>/<name>`, with the file that makes it (under src/types). */
  readonly types: ReadonlyMap<string, string>
}

/** The rewrite's codes: Problem.ts's table, and the `<type>/<name>` literals under src/types. */
export const rewrite = async (): Promise<Rewrite> => {
  const Problem = await import("../packages/effect-diagram/src/Problem.ts")
  const builtin = Problem.codes.map((c: { code: string }) => c.code)
  const names = new Set<string>()
  const dirs = fs.readdirSync(path.join(SRC, "types")).filter((d) =>
    fs.existsSync(path.join(SRC, "types", d, "index.ts"))
  )
  for (const dir of dirs) {
    const mod: Record<string, unknown> = await import(path.join(SRC, "types", dir, "index.ts"))
    for (const v of Object.values(mod)) {
      if (
        (typeof v === "object" || typeof v === "function") && v !== null && "~effect-diagram/Diagram" in v &&
        typeof (v as unknown as { name?: unknown }).name === "string"
      ) {
        names.add((v as unknown as { name: string }).name)
      }
    }
  }
  const types = new Map<string, string>()
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(at)
      else if (entry.name.endsWith(".ts")) {
        for (
          const [, code] of fs.readFileSync(at, "utf8").matchAll(
            /["'`]([a-z][a-zA-Z0-9]*\/[a-z0-9]+(?:-[a-z0-9]+)*)["'`]/g
          )
        ) {
          if (names.has(code!.split("/")[0]!) && !types.has(code!)) {
            types.set(code!, path.relative(path.join(SRC, "types"), at))
          }
        }
      }
    }
  }
  walk(path.join(SRC, "types"))
  return { builtin, types: new Map([...types].sort(([a], [b]) => a.localeCompare(b))) }
}

// ------------------------------------------------------------------------------------------------ the map

const GEOMETRY = "not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests"
const SCORE =
  "0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan"
const ROUTES = "routes and their steps left the flowchart model"
const BANDS = "bands left the flowchart model"
const KINDS = "node kinds left the flowchart model; a node's look is its `class`"
const GRID = "0.1.0-beta.0's grid placement left; `Align` rules place parts in rows and columns"
const LANES = "a swimlane is a flowchart whose lanes are its groups"
const LAYOUT =
  "0.1.0-beta.0's `layout` block left; layout is rules (`Pin`, `Align`, `Size`, ...) that target parts by key"
const SVG_IN = "reading SVG left: the library writes SVG and reads none"
const READER = "the reader refuses the text"
const RANGE = "a value its Schema refuses"
const CLI = "the command fails with its message; problems are for diagrams"

/**
 * Each of today's codes: the rewrite's code for the same condition (a built-in or `<type>/<name>`), or `none`, with
 * what happens instead. By meaning: what today's problem says, and what the rewrite checks, read in both trees and
 * tried with `effect-diagram check` where Mermaid can write the condition (NOTES, "Release preparation").
 */
export const MAP: Readonly<Record<string, readonly [now: string, note?: string]>> = {
  "align-few": ["none", "`align` reads as an `Align` layout rule; a rule of one part says nothing"],
  "align-twice": ["none", "`align` reads as an `Align` layout rule; a part named twice in it says nothing"],
  "align-unknown": ["none", "`align` reads as an `Align` layout rule; a rule naming no part says nothing"],
  "animation-without-id": ["lossy", "animation is not drawn"],
  "annotation-twice": ["duplicate-id"],
  "apart": ["none", "a graph in pieces is laid out as it is"],
  "backward-span": ["none", LANES],
  "bad-columns": ["wrong-value"],
  "bad-front-matter": ["syntax"],
  "bad-json": ["syntax"],
  "bad-row": ["wrong-value"],
  "bad-span": ["wrong-value"],
  "beat-too-soon": ["none", SCORE],
  "block-branches": ["sequence/wrong-branch"],
  "boundary-cycle": ["cycle"],
  "camera-no-read": ["none", SCORE],
  "camera-no-subject": ["none", SCORE],
  "choice-empty": ["wrong-value"],
  "collapsed-node": ["lossy", "a collapsed group is drawn open"],
  "confusion-overflow": ["omitted"],
  "connector-unresolved": ["dangling-ref"],
  "contact-not-drawn": ["none", SCORE],
  "contact-off": ["none", SCORE],
  "created-twice": ["sequence/created-twice"],
  "crosses-node": ["none", GEOMETRY],
  "date-invalid": ["gantt/date"],
  "destroyed-by-itself": ["sequence/destroyed-by-itself"],
  "direction-unused": ["none", "a direction on a state that holds none is kept, and says nothing"],
  "domain-twice": ["duplicate-id"],
  "dotted-words": ["none", "a label is drawn as written"],
  "drag-data": ["none", "`fromData` and `toData` left (Drags, 38)"],
  "duplicate-actor": ["duplicate-id"],
  "duplicate-attribute": ["duplicate-id"],
  "duplicate-band": ["none", BANDS],
  "duplicate-boundary": ["duplicate-id"],
  "duplicate-class": ["duplicate-id"],
  "duplicate-edge-id": ["duplicate-id"],
  "duplicate-element": ["duplicate-id"],
  "duplicate-entity": ["duplicate-id"],
  "duplicate-frame": ["duplicate-id"],
  "duplicate-group": ["duplicate-id"],
  "duplicate-id": ["duplicate-id"],
  "duplicate-kind": ["none", KINDS],
  "duplicate-lane": ["duplicate-id", LANES],
  "duplicate-namespace": ["duplicate-id"],
  "duplicate-participant": ["duplicate-id"],
  "duplicate-relationship-id": ["duplicate-id"],
  "duplicate-requirement": ["duplicate-id"],
  "duplicate-state": ["duplicate-id"],
  "duplicate-style": ["duplicate-id"],
  "duplicate-table": ["duplicate-id"],
  "duplicate-use-case": ["duplicate-id"],
  "duration-negative": ["gantt/backwards"],
  "edge-group-border": ["none", "the edge is drawn between the two ends, and says nothing"],
  "edge-to-group": ["none", "an edge may end at a group (`{group}`)"],
  "edge-unknown": ["dangling-ref"],
  "element-is-requirement": ["none", "ids are checked within each collection"],
  "empty-composite": ["none", "drawn as a state that holds none"],
  "empty-group": ["none", "drawn as an empty group"],
  "empty-id": ["wrong-value"],
  "empty-item": ["wrong-value"],
  "empty-label": ["none", "a node with no label shows its id"],
  "empty-route": ["none", ROUTES],
  "end-unreadable": ["gantt/no-end"],
  "entity-is-frame": ["none", "ids are checked within each collection"],
  "eventmodeling-data": ["dangling-ref"],
  "eventmodeling-duplicate-frame": ["duplicate-id"],
  "eventmodeling-empty": ["missing-field"],
  "eventmodeling-note": ["dangling-ref"],
  "eventmodeling-source": ["dangling-ref"],
  "eventmodeling-source-later": ["none", "no check of its own: a source that is not before its frame draws no line"],
  "eventmodeling-specification": ["dangling-ref"],
  "eventmodeling-syntax": ["syntax"],
  "excluded-always": ["gantt/excluded-always"],
  "flow-cycle": ["cycle"],
  "forms-gap": ["none", "each type's forms are its own (`Fit`); under the narrowest the drawing scrolls (`scrolls`)"],
  "frame-covers-node": ["none", GEOMETRY],
  "frame-off-plane": ["none", GEOMETRY],
  "frames-overlap": ["none", GEOMETRY],
  "gantt-semantic": ["syntax"],
  "gitgraph-branch-exists": ["syntax", READER],
  "gitgraph-checkout": ["none", "a checkout of a branch not made yet reads, and says nothing"],
  "gitgraph-cherry-pick": ["syntax", READER],
  "gitgraph-duplicate-id": ["none", "a commit id written twice reads, and says nothing"],
  "gitgraph-empty": ["missing-field"],
  "gitgraph-merge": ["gitGraph/refused"],
  "gitgraph-order": ["wrong-value"],
  "gitgraph-syntax": ["syntax"],
  "grid-missing-node": ["none", GRID],
  "grid-twice": ["none", GRID],
  "grid-unknown-frame": ["none", GRID],
  "grid-unknown-node": ["none", GRID],
  "group-loop": ["cycle"],
  "id-twice": ["duplicate-id"],
  "id-unknown": ["syntax", "the reader refuses an `after` that names no task"],
  "image-not-allowed": ["lossy", "images are not drawn"],
  "in-itself": ["cycle"],
  "inactive-participant": ["sequence/inactive"],
  "inside-itself": ["cycle"],
  "ishikawa-empty": ["none", "drawn empty"],
  "ishikawa-syntax": ["syntax"],
  "ishikawa-text": ["wrong-value"],
  "journey-empty": ["none", "drawn empty"],
  "journey-score": ["wrong-value"],
  "journey-score-range": ["wrong-value"],
  "journey-section-missing": ["none", "a task before any section belongs to none, and says nothing"],
  "journey-syntax": ["syntax"],
  "kanban-column-width": ["wrong-value"],
  "kanban-empty": ["missing-field"],
  "kanban-priority": ["wrong-value"],
  "kanban-syntax": ["syntax"],
  "kanban-ticket-placeholder": ["none", "tickets are not drawn as links; the address is kept in the model"],
  "kanban-ticket-url": ["none", "tickets are not drawn as links; the address is kept in the model"],
  "label-covers-node": ["none", GEOMETRY],
  "labels-overlap": ["overlap"],
  "layered-lanes": ["none", `${LANES}, which every engine draws`],
  "left-out": ["unsupported"],
  "line-crosses-frame-label": ["overlap"],
  "link-not-allowed": ["unsupported", "a link a drawing may not open (`javascript:`) is not drawn"],
  "link-to-itself": ["none", "drawn as written"],
  "link-to-nowhere": ["dangling-ref"],
  "low-contrast": ["low-contrast"],
  "marker-covers-node": ["none", GEOMETRY],
  "meaning": ["syntax"],
  "mindmap-empty": ["missing-field"],
  "mindmap-node-empty": ["wrong-value"],
  "mindmap-node-width": ["wrong-value"],
  "mindmap-syntax": ["syntax"],
  "missing-band": ["none", BANDS],
  "missing-boundary": ["dangling-ref"],
  "missing-class": ["dangling-ref"],
  "missing-entity": ["dangling-ref"],
  "missing-frame": ["dangling-ref"],
  "missing-group": ["dangling-ref"],
  "missing-lane": ["dangling-ref", LANES],
  "missing-namespace": ["dangling-ref"],
  "missing-node": ["dangling-ref"],
  "missing-part": ["dangling-ref"],
  "missing-source": ["missing-field"],
  "missing-state": ["dangling-ref"],
  "move-to-itself": ["syntax", READER],
  "never-starts": ["gantt/never-starts"],
  "no-choice": [
    "none",
    "`moves` gives each choice as a patch and `edit --ops` applies the one sent: no number to miss"
  ],
  "no-diagram": ["syntax"],
  "no-lane": ["none", `${LANES}; a node outside every group is drawn outside the lanes`],
  "no-lanes": ["none", `${LANES}; one with no groups is drawn as a flowchart`],
  "no-mark": ["none", "`marks` left; `draw --as parts` lists the parts with their boxes"],
  "no-part": ["dangling-ref", "`moves --part` naming no part"],
  "no-participants": ["sequence/no-participants"],
  "no-pin": ["none", LAYOUT],
  "no-reader": ["unsupported"],
  "no-rules": ["none", "drawn empty"],
  "no-step": ["none", `${ROUTES}; \`--step\` left the CLI`],
  "no-tasks": ["gantt/no-tasks"],
  "no-type": ["unsupported"],
  "node-twice": ["duplicate-id"],
  "nonterminal-unnamed": ["wrong-value"],
  "not-a-number": ["wrong-value", "the scene's own check"],
  "not-agentflow": ["syntax"],
  "not-block": ["syntax"],
  "not-c4": ["syntax"],
  "not-imported": ["none", "the CLI imports no module: a look is JSON (`draw --look`)"],
  "not-loaded": ["syntax"],
  "not-read": ["none", CLI],
  "not-swimlane": ["syntax"],
  "not-written": ["lossy"],
  "note-participants": ["sequence/note-participants"],
  "off-picture": ["none", GEOMETRY],
  "off-plane": ["none", GEOMETRY],
  "orphan-node": ["none", "a node with no lines is drawn, and says nothing"],
  "out-of-range": ["wrong-value"],
  "over-without-par": ["sequence/over-without-par"],
  "overlap": ["none", `\`overlap\` now means text over text or over a line; a part over a part is ${GEOMETRY}`],
  "packet-empty": ["missing-field"],
  "packet-field-label": ["none", "a field with no label is drawn empty"],
  "packet-field-width": ["wrong-value"],
  "packet-row-width": ["wrong-value"],
  "packet-syntax": ["syntax"],
  "packet-too-long": ["too-large"],
  "page-no-layout": ["none", SCORE],
  "page-no-place": ["none", SCORE],
  "parent-not-composite": ["none", "a state with states inside is composite"],
  "parent-not-group": ["dangling-ref"],
  "parent-unknown": ["dangling-ref"],
  "parse": ["syntax"],
  "part-of-nowhere": ["dangling-ref"],
  "participant-in-two-boxes": ["sequence/participant-in-two-boxes"],
  "pie-duplicate": ["lossy", "the first value of a slice named twice is kept"],
  "pie-empty": ["pie/empty"],
  "pie-label-at": ["wrong-value"],
  "pie-legend": ["wrong-value"],
  "pie-no-slices": ["pie/no-slices"],
  "pie-ring": ["wrong-value"],
  "pie-syntax": ["syntax"],
  "pie-unrecognized": ["syntax"],
  "pie-value": ["syntax", READER],
  "pipeline-of-nowhere": ["dangling-ref"],
  "pipeline-twice": ["duplicate-id"],
  "quadrant-class": ["quadrantChart/class"],
  "quadrant-color": ["quadrantChart/color"],
  "quadrant-empty": ["quadrantChart/empty"],
  "quadrant-range": ["syntax", READER],
  "quadrant-syntax": ["syntax"],
  "quadrant-unrecognized": ["syntax"],
  "radar-axes": ["radar/axes"],
  "radar-axis-repeated": ["duplicate-id"],
  "radar-curve-repeated": ["duplicate-id"],
  "radar-empty": ["radar/empty"],
  "radar-range": ["radar/range"],
  "radar-syntax": ["syntax"],
  "radar-ticks": ["wrong-value"],
  "radar-unrecognized": ["syntax"],
  "radar-value": ["radar/range", "a value past the scale is drawn at its end"],
  "radar-values": ["wrong-value"],
  "region-alone": ["none", "no check of its own: a region is a state of kind `region`"],
  "repetition-count": ["wrong-value"],
  "route-crosses-node": ["none", ROUTES],
  "route-step": ["none", ROUTES],
  "rule-twice": ["duplicate-id"],
  "rule-unnamed": ["wrong-value"],
  "same-id": ["duplicate-id", "the scene's own check"],
  "sankey-alignment": ["wrong-value"],
  "sankey-color": ["sankey/color"],
  "sankey-cycle": ["sankey/cycle"],
  "sankey-empty": ["sankey/empty"],
  "sankey-self": ["sankey/self"],
  "sankey-syntax": ["syntax"],
  "sankey-unrecognized": ["syntax"],
  "sankey-value": ["syntax", READER],
  "sankey-zero": ["sankey/zero"],
  "seek-draw": ["none", SCORE],
  "seek-enter": ["none", SCORE],
  "seek-key-order": ["none", SCORE],
  "seek-no-main": ["none", SCORE],
  "seek-path": ["none", SCORE],
  "seek-room": ["none", SCORE],
  "seek-spec": ["none", SCORE],
  "seek-unmet": ["none", SCORE],
  "self-edge": ["none", "no check of its own: a line from a part back to it is drawn"],
  "semantic": ["syntax"],
  "sequence-empty": ["wrong-value"],
  "shape": ["wrong-value", RANGE],
  "shared-id": ["none", "ids are checked within each collection"],
  "short-line": ["none", GEOMETRY],
  "size-clamped": ["wrong-value"],
  "stage-boundaries-some": [
    "none",
    "no check of its own: the stages are drawn at their boundaries only when every stage gives one"
  ],
  "stages-few": ["none", "no check of its own: a map's stages are drawn as given"],
  "style-not-allowed": ["unsupported"],
  "svg-not-xml": ["none", SVG_IN],
  "svg-root": ["none", SVG_IN],
  "syntax": ["syntax"],
  "target-size": ["small-target"],
  "task-unnamed": ["gantt/no-name"],
  "timeline-empty": ["none", "drawn empty"],
  "timeline-period-label": ["syntax", READER],
  "timeline-section-missing": ["none", "a period before any section belongs to none, and says nothing"],
  "timeline-syntax": ["syntax"],
  "today-invalid": ["gantt/date"],
  "too-deep": ["too-large"],
  "too-large": ["too-large"],
  "too-long": ["too-large"],
  "too-many-edges": ["too-large"],
  "too-many-marks": ["too-large"],
  "too-many-nodes": ["too-large"],
  "too-many-spaces": ["too-large"],
  "too-much-work": ["gantt/too-much-work"],
  "too-small": ["wrong-value", "a request's value its Schema refuses"],
  "treemap-class": ["none", "a class no `classDef` defines is not applied, and says nothing"],
  "treemap-empty": ["none", "drawn empty"],
  "treemap-negative": ["syntax", READER],
  "treemap-no-nodes": ["missing-field"],
  "treemap-repeated": ["duplicate-id"],
  "treemap-syntax": ["syntax"],
  "treemap-unrecognized": ["syntax"],
  "treemap-value": ["syntax", READER],
  "treeview-empty": ["none", "drawn empty"],
  "treeview-name": ["wrong-value"],
  "treeview-syntax": ["syntax"],
  "trend-of-nowhere": ["dangling-ref"],
  "unexpected": ["syntax"],
  "unknown-boundary": ["dangling-ref"],
  "unknown-class": ["none", "a class nothing defines is not applied, and says nothing"],
  "unknown-end": ["dangling-ref"],
  "unknown-flow": ["dangling-ref"],
  "unknown-format": ["none", "the CLI's `--as` takes its choices only, and refuses others before it runs"],
  "unknown-key": ["unknown-field"],
  "unknown-kind": ["none", KINDS],
  "unknown-lane": ["none", LAYOUT],
  "unknown-node": ["none", LAYOUT],
  "unknown-participant": ["dangling-ref"],
  "unknown-type": ["unsupported", "no type here is named so"],
  "unread-lane": ["none", LANES],
  "unreadable": ["syntax"],
  "unrecognized-text": ["syntax"],
  "unused-bands": ["none", BANDS],
  "unused-hub": ["none", "hubs and tracks left the flowchart model"],
  "unused-lane": ["none", ROUTES],
  "venn-duplicate": ["duplicate-id"],
  "venn-duplicate-text": ["duplicate-id"],
  "venn-empty": ["venn/empty"],
  "venn-overlap-big": ["venn/big"],
  "venn-overlap-sets": ["wrong-value"],
  "venn-size": ["venn/size"],
  "venn-syntax": ["syntax"],
  "venn-text-region": ["dangling-ref"],
  "venn-text-sets": ["dangling-ref"],
  "venn-unknown-set": ["dangling-ref"],
  "venn-unrecognized": ["syntax"],
  "vert-milestone": ["gantt/vert-milestone"],
  "which-type": [
    "syntax",
    "for text no reader takes; a JSON model with no `type` and no `--type` gets `unknown-field` for its fields"
  ],
  "words-on-line": ["overlap"],
  "words-on-node": ["none", GEOMETRY],
  "words-overlap": ["overlap"],
  "words-run-together": ["none", GEOMETRY],
  "wrong-type": ["syntax"],
  "xychart-empty-series": ["xychart/values"],
  "xychart-labels": ["lossy"],
  "xychart-no-categories": ["none", "bars or lines with no categories are numbered"],
  "xychart-no-series": ["xychart/no-series"],
  "xychart-syntax": ["syntax"],
  "xychart-unrecognized": ["syntax"],
  "xychart-value": ["xychart/values"],
  "xychart-x-range": ["xychart/axis"],
  "xychart-y-range": ["xychart/axis"]
}

/** Where a code is made, in a few words: its types, or its module. */
const madeIn = (files: ReadonlyArray<string>): string =>
  [...new Set(files.map((f) => f.replace(/\.ts$/, "").replace(/^(types|mermaid)\//, "").replace(/^internal\//, "")))]
    .join(", ")

export interface Table {
  readonly markdown: string
  readonly mapped: number
  readonly none: number
  readonly codes: number
  /** Today's codes MAP leaves out, MAP's rows for codes today does not make, and targets the rewrite does not have. */
  readonly unmapped: ReadonlyArray<string>
  readonly extra: ReadonlyArray<string>
  readonly missingTargets: ReadonlyArray<string>
}

export const table = (t: Today, r: Rewrite): Table => {
  const known = new Set([...r.builtin, ...r.types.keys()])
  const unmapped = [...t.codes.keys()].filter((c) => MAP[c] === undefined)
  const extra = Object.keys(MAP).filter((c) => !t.codes.has(c))
  const missingTargets = Object.entries(MAP).filter(([, [now]]) => now !== "none" && !known.has(now)).map((
    [c, [now]]
  ) => `${c} -> ${now}`)
  const rows = [...t.codes].map(([code, files]) => {
    const [now, note] = MAP[code] ?? ["?"]
    return `| \`${code}\` | ${madeIn(files)} | ${now === "none" ? "none" : `\`${now}\``} | ${note ?? ""} |`
  })
  const none = [...t.codes.keys()].filter((c) => MAP[c]?.[0] === "none").length
  const markdown = [
    BEGIN,
    "",
    `${t.codes.size} codes in 0.1.0-beta.0: ${
      t.codes.size - none
    } have a code now (${r.builtin.length} built-in codes and ${r.types.size} types' own), ${none} have none, and the note says what happens instead.`,
    "",
    "| 0.1.0-beta.0 | made in | now | note |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    END
  ].join("\n")
  return { markdown, mapped: t.codes.size - none, none, codes: t.codes.size, unmapped, extra, missingTargets }
}

/**
 * Whether two tables say the same, whatever their padding: `bun run fmt` (dprint) aligns a Markdown table's columns
 * and wraps its lines, so the table is compared with its whitespace and its rule's dashes folded.
 */
export const same = (a: string, b: string): boolean => {
  const fold = (t: string) => t.replace(/-{3,}/g, "---").replace(/\s+/g, "")
  return fold(a) === fold(b)
}

/** MIGRATING.md's table as written, between its markers, or undefined when the markers are missing. */
export const written = (text: string): string | undefined => {
  const from = text.indexOf(BEGIN)
  const to = text.indexOf(END)
  return from < 0 || to < from ? undefined : text.slice(from, to + END.length)
}

if (import.meta.main) {
  const argv = process.argv.slice(2)
  if (argv.includes("--fixture")) {
    const t = await today()
    fs.writeFileSync(FIXTURE, fixtureText(t))
    console.log(
      `codes: wrote ${t.codes.size} codes and ${t.unread.length} unread sites from ${TODAY} into ${
        path.relative(ROOT, FIXTURE)
      }`
    )
    process.exit(0)
  }
  if (argv.includes("--list")) {
    const t = fixture()
    for (const [code, files] of t.codes) console.log(`${code}\t${files.join(" ")}`)
    console.log(`today: ${t.codes.size} codes; unread: ${t.unread.length}`)
    for (const u of t.unread) console.log(`  unread ${u}`)
    const r = await rewrite()
    console.log(`rewrite: ${r.builtin.length} built-in, ${r.types.size} types' own`)
    for (const [code, file] of r.types) console.log(`  ${code}\t${file}`)
    process.exit(0)
  }
  const t = table(fixture(), await rewrite())
  const wrong = [
    ...t.unmapped.map((c) => `today makes ${c}, and MAP has no row for it`),
    ...t.extra.map((c) => `MAP has a row for ${c}, which today does not make`),
    ...t.missingTargets.map((c) => `MAP sends ${c}, which the rewrite does not have`)
  ]
  for (const w of wrong) console.error(`codes: ${w}`)
  if (wrong.length > 0) process.exit(1)
  const text = fs.readFileSync(MIGRATING, "utf8")
  const now = written(text)
  if (argv.includes("--write")) {
    if (now === undefined) throw new Error(`MIGRATING.md has no ${BEGIN} ... ${END} markers`)
    fs.writeFileSync(MIGRATING, text.replace(now, t.markdown))
    console.log(
      `codes: wrote ${t.codes} rows (${t.mapped} with a code now, ${t.none} with none) into MIGRATING.md; run \`bun run fmt\` to align it`
    )
  } else if (argv.includes("--check")) {
    if (now === undefined || !same(now, t.markdown)) {
      console.error("codes: MIGRATING.md's table differs from bun bench/codes.ts; run it with --write")
      process.exit(1)
    }
    console.log(`codes: MIGRATING.md's table matches (${t.codes} codes)`)
    if (!canReadToday()) console.log(`codes: git has no ${TODAY} here, so the fixture is not checked against it`)
    else if (fs.readFileSync(FIXTURE, "utf8") !== fixtureText(await today())) {
      console.error(`codes: ${path.relative(ROOT, FIXTURE)} differs from ${TODAY}'s source; run --fixture`)
      process.exit(1)
    } else console.log(`codes: the fixture matches ${TODAY}'s source`)
  } else console.log(t.markdown)
}

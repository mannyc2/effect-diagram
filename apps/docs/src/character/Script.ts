/**
 * The script (r10 §5, R-CHAR-46): the one format for tours, tests and, later, live turns. Checked before anything
 * plays, all or nothing: it decodes, every anchor is in the page's anchor list, every `edit` and `draw` names
 * something that exists, and it lasts at most 30 s. Each failure is a problem `{ code, path, fix }`, the fix naming
 * the closest anchor or handle.
 *
 * Part keys hold `/` and `>` (`nodes/read`, `edges/read->draw`), so an anchor's part is any run of non-space
 * characters after the `#`, wider than r10's pattern.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import { moods } from "./Rig.ts"

export const Anchor = Schema.String.check(Schema.isPattern(/^(ui:[a-z-]+|[a-z0-9-]+(#\S+)?)$/))
const Ms = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 10_000 }))
export const Mood = Schema.Literals(moods)
const opt = Schema.optionalKey

export const Step = Schema.Union([
  Schema.TaggedStruct("go", { to: Anchor, by: opt(Schema.Literals(["roll", "hop", "zip"])) }),
  Schema.TaggedStruct("trace", { path: Anchor }),
  Schema.TaggedStruct("look", { at: Schema.Union([Anchor, Schema.Literal("reader")]) }),
  Schema.TaggedStruct("point", { at: Anchor, hold: opt(Ms) }),
  Schema.TaggedStruct("press", { at: Anchor }),
  Schema.TaggedStruct("drag", { part: Anchor, into: Anchor }),
  Schema.TaggedStruct("become", { mark: Anchor, hold: opt(Ms) }),
  Schema.TaggedStruct("split", { to: Schema.Array(Anchor).check(Schema.isMinLength(1), Schema.isMaxLength(8)) }),
  Schema.TaggedStruct("merge", { at: opt(Anchor) }),
  Schema.TaggedStruct("say", { text: Schema.String.check(Schema.isMaxLength(140)), mood: opt(Mood) }),
  /** A pose taken by name: a mood, or one the character knows (a drop on its board saves one, `yours`). */
  Schema.TaggedStruct("pose", { name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)) }),
  Schema.TaggedStruct("draw", { block: Anchor }),
  Schema.TaggedStruct("edit", { edit: Schema.String, show: opt(Schema.Literals(["draw", "swap"])) }),
  Schema.TaggedStruct("wait", { ms: Ms }),
  Schema.TaggedStruct("react", { kind: Schema.Literals(["cheer", "shrug", "nod", "bonk"]) })
]).pipe(Schema.toTaggedUnion("_tag"))
export type Step = typeof Step.Type
export type Kind = Step["_tag"]

export const Script = Schema.Struct({ steps: Schema.Array(Step).check(Schema.isMinLength(1), Schema.isMaxLength(12)) })
export type Script = typeof Script.Type

/** A tour: a script with the words its offer shows, the words the ask box matches, and its clock (r10 §6). */
export const Tour = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9-]+$/)),
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60)),
  words: opt(Schema.Array(Schema.String)),
  /** `scroll`: it also follows scroll through `section` (the block it starts at, to the next heading). */
  clock: opt(Schema.Literals(["press", "scroll"])),
  section: opt(Anchor),
  steps: Script.fields.steps
})
export type Tour = typeof Tour.Type

export interface Problem {
  readonly code:
    | "does-not-decode"
    | "unknown-anchor"
    | "unknown-edit"
    | "unknown-block"
    | "too-long"
    | "scroll-edit"
    | "split-open"
  readonly path: string
  readonly fix: string
}

/** What a script is checked against: the page's anchors, its drawn blocks and its edit handles. */
export interface Known {
  readonly anchors: ReadonlyArray<string>
  readonly blocks: ReadonlyArray<string>
  readonly edits: ReadonlyArray<string>
}

const LONGEST: Readonly<Record<Kind, number>> = {
  go: 1600,
  trace: 2800,
  look: 400,
  point: 1500,
  press: 1400,
  drag: 4200,
  become: 1300,
  split: 1200,
  merge: 1200,
  say: 0,
  pose: 400,
  draw: 9000,
  edit: 9000,
  wait: 0,
  react: 1100
}

/** The longest each step can take, in ms: every verb caps its own length, so this bound needs no layout. */
export const longest = (s: Step): number =>
  LONGEST[s._tag] +
  (s._tag === "point" || s._tag === "become"
    ? s.hold ?? 900
    : s._tag === "say"
    ? sayLength(s.text)
    : s._tag === "wait"
    ? s.ms
    : 0)

/** How long a line is said: long enough to read. */
export const sayLength = (text: string): number => Math.min(7000, 900 + 45 * text.length)

export const LIMIT = 30_000

const distance = (a: string, b: string): number => {
  const row = Array.range(0, b.length)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const was = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = was
    }
  }
  return row[b.length]!
}

/** The closest name in a list, by edit distance: what a fix offers. */
export const closest = (name: string, among: ReadonlyArray<string>): string | undefined => {
  let best: [string, number] | undefined
  for (const a of among) {
    const d = distance(name, a)
    if (best === undefined || d < best[1]) best = [a, d]
  }
  return best?.[0]
}

const fixFor = (name: string, among: ReadonlyArray<string>): string => {
  const c = closest(name, among)
  return c === undefined ? "none exist on this page" : `closest: ${c}`
}

const format = SchemaIssue.makeFormatterStandardSchemaV1()

/** Why an input does not decode: a problem at each issue's JSON pointer. */
const undecoded = (issue: SchemaIssue.Issue): ReadonlyArray<Problem> =>
  Array.map(format(issue).issues, (x) => ({
    code: "does-not-decode" as const,
    path: `/${Array.join(Array.map(x.path ?? [], (k) => String(typeof k === "object" ? k.key : k)), "/")}`,
    fix: x.message
  }))

/** The anchors a step names, with their paths. */
export const named = (s: Step, i: number): ReadonlyArray<readonly [string, string]> => {
  const p = `/steps/${i}`
  switch (s._tag) {
    case "go":
      return [[`${p}/to`, s.to]]
    case "trace":
      return [[`${p}/path`, s.path]]
    case "look":
      return s.at === "reader" ? [] : [[`${p}/at`, s.at]]
    case "point":
    case "press":
      return [[`${p}/at`, s.at]]
    case "drag":
      return [[`${p}/part`, s.part], [`${p}/into`, s.into]]
    case "become":
      return [[`${p}/mark`, s.mark]]
    case "split":
      return Array.map(s.to, (a, j) => [`${p}/to/${j}`, a] as const)
    case "merge":
      return s.at === undefined ? [] : [[`${p}/at`, s.at]]
    default:
      return []
  }
}

/** Checks steps against what a page has. */
export const checkSteps = (steps: ReadonlyArray<Step>, known: Known, scroll = false): ReadonlyArray<Problem> => {
  const anchors = new Set(known.anchors)
  const out: Array<Problem> = []
  Array.forEach(steps, (s, i) => {
    for (const [path, a] of named(s, i)) {
      if (!anchors.has(a)) out.push({ code: "unknown-anchor", path, fix: fixFor(a, known.anchors) })
    }
    if (s._tag === "draw" && !known.blocks.includes(s.block)) {
      out.push({ code: "unknown-block", path: `/steps/${i}/block`, fix: fixFor(s.block, known.blocks) })
    }
    if (s._tag === "edit" && !known.edits.includes(s.edit)) {
      out.push({ code: "unknown-edit", path: `/steps/${i}/edit`, fix: fixFor(s.edit, known.edits) })
    }
    if (s._tag === "edit" && scroll) {
      out.push({ code: "scroll-edit", path: `/steps/${i}`, fix: "an edit plays only when pressed: drop the clock" })
    }
  })
  // Split, the character is its pieces: they can wait and speak, and nothing else plays until they merge.
  let split = false
  Array.forEach(steps, (s, i) => {
    if (split && s._tag !== "wait" && s._tag !== "say" && s._tag !== "merge") {
      out.push({ code: "split-open", path: `/steps/${i}`, fix: "merge first: put a merge step before it" })
    }
    split = s._tag === "split" || (split && s._tag !== "merge")
  })
  if (split) {
    out.push({ code: "split-open", path: `/steps/${steps.length - 1}`, fix: "end whole: put a merge step last" })
  }
  const total = Number.sumAll(Array.map(steps, longest))
  if (total > LIMIT) {
    out.push({
      code: "too-long",
      path: "/steps",
      fix: `shorten it by ${Math.ceil((total - LIMIT) / 100) / 10} s: it may last ${LIMIT / 1000} s, and can last ${
        Math.ceil(total / 100) / 10
      } s`
    })
  }
  return out
}

const decodeScript = /*#__PURE__*/ Schema.decodeUnknownResult(Script, { errors: "all" })

/** Decodes and checks a script, all or nothing: the script, or every problem found. */
export const check = (input: unknown, known: Known): Result.Result<Script, ReadonlyArray<Problem>> => {
  const decoded = decodeScript(input)
  if (Result.isFailure(decoded)) return Result.fail(undecoded(decoded.failure.issue))
  const problems = checkSteps(decoded.success.steps, known)
  return problems.length === 0 ? Result.succeed(decoded.success) : Result.fail(problems)
}

const decodeTour = /*#__PURE__*/ Schema.decodeUnknownResult(Tour, { errors: "all" })

/** Decodes and checks a tour: its steps as a script, and its clock (an edit only plays when pressed). */
export const checkTour = (input: unknown, known: Known): Result.Result<Tour, ReadonlyArray<Problem>> => {
  const decoded = decodeTour(input)
  if (Result.isFailure(decoded)) return Result.fail(undecoded(decoded.failure.issue))
  const t = decoded.success
  const section = t.section !== undefined && !known.anchors.includes(t.section)
    ? [{ code: "unknown-anchor" as const, path: "/section", fix: fixFor(t.section, known.anchors) }]
    : []
  const problems = [...section, ...checkSteps(t.steps, known, t.clock === "scroll")]
  return problems.length === 0 ? Result.succeed(t) : Result.fail(problems)
}

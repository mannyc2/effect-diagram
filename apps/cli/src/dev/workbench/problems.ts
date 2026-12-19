/**
 * What a run found wrong with its drawing, at the marks it found it on (`problemPins`), and its last scene with every
 * check's findings beside it (`lintStage`), the scrubber's last stage.
 *
 * A pin is placed only where the run names a mark: a look rule's say it could not honour (`RuleEval`), a line no detour
 * got round its obstacles (`DetourStep`), and a check's wide event that names the mark it is of. The library's own
 * checks (`scene/lint`, `scene/overlaps`, `scene/legible`) tell how many problems of each code they found and not where,
 * so each of those codes is one pin with no box: the page lists it as not located, and puts it on no mark.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { finalFrame } from "./geometry.ts"

/** The most pins a report holds, the worst first. */
export const PINS = 500

/** The most checks a lint stage lists. */
export const CHECKS = 50

/** The units a scene's checks tell their wide events under. */
const UNITS: ReadonlyArray<string> = ["scene/lint", "scene/overlaps", "scene/legible"]

/** The fields of a check's wide event that name the mark or the part it is of, the first that is there. */
const NAMES = ["mark", "target", "part", "at"] as const

/** A place on a pass, in the drawing's pixels. */
const Place = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, w: Schema.Finite, h: Schema.Finite })
type Place = typeof Place.Type

/**
 * One problem: its code, severity and message, how many the run counted, and the entry that told it. With the mark it
 * is on (`target`, and the model's `part`) where the run names one, and where a pass placed that mark: its `box`, the
 * pass's entry (`frame`) and the pass's span.
 */
export const ProblemPin = Schema.Struct({
  code: Schema.String,
  severity: Problem.Severity,
  message: Schema.String,
  count: Schema.Int,
  seq: Schema.Int,
  source: Schema.String,
  target: Schema.optionalKey(Schema.String),
  part: Schema.optionalKey(Schema.String),
  box: Schema.optionalKey(Place),
  frame: Schema.optionalKey(Schema.Int),
  span: Schema.optionalKey(Schema.String)
})
export type ProblemPin = typeof ProblemPin.Type

/** A check of a scene as its wide event told it: what it checked, its findings in all and by code, and its time. */
export const Check = Schema.Struct({
  unit: Schema.String,
  seq: Schema.Int,
  ok: Schema.Boolean,
  ms: Schema.optionalKey(Schema.Finite),
  findings: Schema.Finite,
  codes: Schema.Record(Schema.String, Schema.Finite)
})
export type Check = typeof Check.Type

/**
 * The last scene as the scrubber's last stage: its boxes and routes, the checks told of it (the last of each unit when
 * its own span told none), their findings by severity, and how many findings the checks of the run's other scenes had.
 */
export const LintStage = Schema.Struct({
  seq: Schema.Int,
  at: Schema.Finite,
  span: Schema.optionalKey(Schema.String),
  stage: Schema.Literal("lint"),
  pass: Schema.Int,
  boxes: Schema.Array(Observe.Box),
  routes: Schema.Array(Observe.Route),
  moved: Schema.Array(Observe.Moved),
  checks: Schema.Array(Check),
  error: Schema.Finite,
  warning: Schema.Finite,
  info: Schema.Finite,
  elsewhere: Schema.Finite,
  summary: Schema.String
})
export type LintStage = typeof LintStage.Type

const codeOf = Schema.decodeUnknownOption(Problem.CodeSchema)

/** A code's severity, as `Problem` has it: a code it does not know is a warning. */
const severityOf = (code: string): Problem.Severity =>
  Option.match(codeOf(code), { onNone: () => "warning", onSome: (known) => Problem.make(known, "", "").severity })

// ── What the run tells ────────────────────────────────────────────────────────────────────────────────────────────────

/** A problem as an entry tells it, before it is placed: `name` is the mark, part or line it names, if any. */
interface Told {
  readonly entry: Observe.Entry
  readonly code: string
  readonly severity: Problem.Severity
  readonly message: string
  readonly count: number
  readonly source: string
  readonly name: string | undefined
}

type Wide = Extract<Observe.Event, { readonly _tag: "WideEvent" }>

/** Whether an event is a unit of work's wide event. */
const isWide = Observe.Event.isAnyOf(["WideEvent"])
/** Whether an event is a rule's say over one property of a mark or part. */
const isRuleEval = Observe.Event.isAnyOf(["RuleEval"])
/** Whether an event is a route's try round its obstacles. */
const isDetourStep = Observe.Event.isAnyOf(["DetourStep"])

const isCheck = (e: Observe.Event): e is Wide => isWide(e) && Array.contains(UNITS, e.unit)

/** A check's findings by code: its `code.<code>` fields. */
const codesOf = (e: Wide): Readonly<Record<string, number>> =>
  Record.fromEntries(
    Array.flatMap(Record.toEntries(e.fields), ([key, value]) =>
      String.startsWith("code.")(key) && Predicate.isNumber(value) && value > 0
        ? [[String.slice(5)(key), value] as const]
        : [])
  )

const text = (value: unknown): string | undefined =>
  Predicate.isString(value) && String.isNonEmpty(value) ? value : undefined

/** Located findings packed onto a check wide event (`finding.<i>.code`, `.at`, `.msg`). */
const locatedByCheck = (entry: Observe.Entry, e: Wide): ReadonlyArray<Told> => {
  const out: Array<Told> = []
  for (let i = 0; i < 64; i++) {
    const code = text(e.fields[`finding.${i}.code`])
    const at = text(e.fields[`finding.${i}.at`])
    if (code === undefined || at === undefined) break
    out.push({
      entry,
      code,
      severity: severityOf(code),
      message: text(e.fields[`finding.${i}.msg`]) ?? `${e.unit} found ${code}`,
      count: 1,
      source: e.unit,
      name: at
    })
  }
  return out
}

/** What a check's event tells: located mark/part findings when present, plus any remaining unlocated counts. */
const toldByCheck = (entry: Observe.Entry, e: Wide): ReadonlyArray<Told> => {
  const code = text(e.fields["code"])
  const said = text(e.fields["message"])
  if (code !== undefined) {
    const name = Option.getOrUndefined(Array.findFirst(NAMES, (key) => text(e.fields[key]) !== undefined))
    return [{
      entry,
      code,
      severity: severityOf(code),
      message: said ?? `${e.unit} found ${code}`,
      count: 1,
      source: e.unit,
      name: name === undefined ? undefined : text(e.fields[name])
    }]
  }
  const located = locatedByCheck(entry, e)
  const placedCounts = new Map<string, number>()
  for (const t of located) placedCounts.set(t.code, (placedCounts.get(t.code) ?? 0) + 1)
  const rest = Array.flatMap(Record.toEntries(codesOf(e)), ([counted, n]): ReadonlyArray<Told> => {
    const left = Math.round(n) - (placedCounts.get(counted) ?? 0)
    return left > 0
      ? [{
        entry,
        code: counted,
        severity: severityOf(counted),
        message: `${e.unit} counted ${left} ${counted}, and its event does not say on which marks`,
        count: left,
        source: e.unit,
        name: undefined
      }]
      : []
  })
  return [...located, ...rest]
}

/** The problems an entry tells. */
const toldBy = (entry: Observe.Entry): ReadonlyArray<Told> => {
  const e = entry.event
  if (isCheck(e)) return toldByCheck(entry, e)
  if (isRuleEval(e) && e.outcome === "unhonored") {
    const by = e.by === undefined ? "" : ` (${e.by})`
    const message = `the rule ${e.rule} could not set ${e.property} on ${e.target}${by}`
    return [{
      entry,
      code: "unhonored",
      severity: severityOf("unhonored"),
      message,
      count: 1,
      source: "look",
      name: e.target
    }]
  }
  if (isDetourStep(e) && e.exhausted) {
    const message = `no way round ${e.obstacles} obstacles in ${e.tries} tries: ${e.edge} keeps its route through them`
    return [{
      entry,
      code: "exhausted-detour",
      severity: "warning",
      message,
      count: 1,
      source: "detour",
      name: e.edge
    }]
  }
  return []
}

// ── Where it is ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A mark as a pass placed it. */
interface Placed {
  readonly frame: Observe.PassFrame
  readonly id: string
  readonly part: string | undefined
  readonly place: Place
}

/** The names a problem may mean by `name`: itself, and as a JSON Pointer (`/nodes/a~1b`) the part key it points to. */
const meant = (name: string): ReadonlyArray<string> =>
  String.startsWith("/")(name) ? [name, JsonPointer.unescapeToken(String.slice(1)(name))] : [name]

/** A route's bounds, or none when it has no point. */
const alongRoute = (points: ReadonlyArray<number>): Place | undefined => {
  const xs = Array.filter(points, (_, i) => i % 2 === 0)
  const ys = Array.filter(points, (_, i) => i % 2 === 1)
  if (!Array.isReadonlyArrayNonEmpty(xs) || !Array.isReadonlyArrayNonEmpty(ys)) return undefined
  const x = Array.min(xs, Order.Number)
  const y = Array.min(ys, Order.Number)
  return { x, y, w: Array.max(xs, Order.Number) - x, h: Array.max(ys, Order.Number) - y }
}

/** Where a pass places each of `names`: the mark of that id, else the first of that part, else the line of that id. */
const placedOn = (frame: Observe.PassFrame, names: ReadonlySet<string>): ReadonlyMap<string, Placed> => {
  const byId = new Map<string, Placed>()
  const byPart = new Map<string, Placed>()
  for (const { h, id, part, w, x, y } of frame.boxes) {
    const placed: Placed = { frame, id, part, place: { x, y, w, h } }
    if (names.has(id)) byId.set(id, placed)
    if (part !== undefined && names.has(part) && !byPart.has(part)) byPart.set(part, placed)
  }
  const lines = new Map<string, Placed>()
  for (const { id, points } of frame.routes) {
    const place = names.has(id) ? alongRoute(points) : undefined
    if (place !== undefined) lines.set(id, { frame, id, part: undefined, place })
  }
  return new Map([...lines, ...byPart, ...byId])
}

/** Where the passes place each of `names`, in the order placed. */
const placements = (
  frames: ReadonlyArray<Observe.PassFrame>,
  names: ReadonlySet<string>
): ReadonlyMap<string, ReadonlyArray<Placed>> => {
  const all = new Map<string, Array<Placed>>()
  if (names.size === 0) return all
  for (const frame of frames) {
    for (const [name, placed] of placedOn(frame, names)) {
      const known = all.get(name)
      if (known === undefined) all.set(name, [placed])
      else known.push(placed)
    }
  }
  return all
}

/** Where a problem is: on the last pass of its span that places what it names, else the last before it, else the first. */
const placeOf = (told: Told, placed: ReadonlyMap<string, ReadonlyArray<Placed>>): Placed | undefined => {
  if (told.name === undefined) return undefined
  const { seq, span } = told.entry
  const where = Array.findFirst(meant(told.name), (name) => placed.has(name)).pipe(
    Option.map((name) => placed.get(name) ?? []),
    Option.getOrElse((): ReadonlyArray<Placed> => [])
  )
  return Array.findLast(where, (p) => span !== undefined && p.frame.span === span).pipe(
    Option.orElse(() => Array.findLast(where, (p) => p.frame.seq <= seq)),
    Option.getOrElse(() => where[0])
  )
}

const pinOf = (told: Told, placed: Placed | undefined): ProblemPin => {
  const target = placed?.id ?? told.name
  return {
    code: told.code,
    severity: told.severity,
    message: told.message,
    count: told.count,
    seq: told.entry.seq,
    source: told.source,
    ...(target === undefined ? {} : { target }),
    ...(placed?.part === undefined ? {} : { part: placed.part }),
    ...(placed === undefined ? {} : { box: placed.place, frame: placed.frame.seq }),
    ...(placed?.frame.span === undefined ? {} : { span: placed.frame.span })
  }
}

const RANK: Readonly<Record<Problem.Severity, number>> = { error: 0, warning: 1, info: 2 }

const worst = Order.combine(
  Order.mapInput(Order.Number, (p: ProblemPin) => RANK[p.severity]),
  Order.mapInput(Order.Number, (p: ProblemPin) => p.seq)
)

/**
 * Every problem the run tells, the worst first, each placed on its mark where the run names one. One told again of the
 * same mark in the same pass (a rule's say at each repaint) is one pin.
 */
export const problemPins = (
  entries: ReadonlyArray<Observe.Entry>,
  frames: ReadonlyArray<Observe.PassFrame>
): ReadonlyArray<ProblemPin> => {
  const told = Array.flatMap(entries, toldBy)
  const names = new Set(Array.flatMap(told, (t) => (t.name === undefined ? [] : meant(t.name))))
  const placed = placements(frames, names)
  const pins = new Map<string, ProblemPin>()
  for (const t of told) {
    const pin = pinOf(t, placeOf(t, placed))
    const key = Array.join([pin.source, pin.code, pin.target ?? `#${pin.seq}`, pin.message, `${pin.frame ?? ""}`], "\n")
    if (!pins.has(key)) pins.set(key, pin)
  }
  return Array.sort(pins.values(), worst)
}

// ── The last stage ────────────────────────────────────────────────────────────────────────────────────────────────────

interface Checked {
  readonly span: string | undefined
  readonly check: Check
}

const checkOf = (entry: Observe.Entry): ReadonlyArray<Checked> => {
  const e = entry.event
  if (!isCheck(e)) return []
  const codes = codesOf(e)
  const counted = e.fields["findings"]
  return [{
    span: entry.span,
    check: {
      unit: e.unit,
      seq: entry.seq,
      ok: e.ok,
      ...(e.ms === undefined ? {} : { ms: e.ms }),
      findings: Predicate.isNumber(counted) ? counted : Math.max(e.ok ? 0 : 1, Number.sumAll(Record.values(codes))),
      codes
    }
  }]
}

const findingsOf = (checks: ReadonlyArray<Checked>): number =>
  Number.sumAll(Array.map(checks, ({ check }) => check.findings))

/** The checks of the last scene: those of its span, else the last of each unit, whatever scene it was of. */
const checksOf = (all: ReadonlyArray<Checked>, final: Observe.PassFrame | undefined): ReadonlyArray<Checked> => {
  const own = final?.span === undefined ? [] : Array.filter(all, (c) => c.span === final.span)
  if (own.length > 0) return own
  return Array.flatMap(UNITS, (unit) => Array.fromOption(Array.findLast(all, (c) => c.check.unit === unit)))
}

/**
 * The run's last scene as it was checked, or none when the run tells of no check and no problem. `pins` are the run's:
 * those of this scene are the ones on one of its span's passes, or told by one of its checks.
 */
export const lintStage = (
  entries: ReadonlyArray<Observe.Entry>,
  frames: ReadonlyArray<Observe.PassFrame>,
  pins: ReadonlyArray<ProblemPin>
): LintStage | undefined => {
  const all = Array.flatMap(entries, checkOf)
  if (all.length === 0 && pins.length === 0) return undefined
  const final = finalFrame(frames)
  const checks = checksOf(all, final)
  const told = new Set(Array.map(checks, ({ check }) => check.seq))
  const here = Array.filter(
    pins,
    (p) =>
      told.has(p.seq) || (final !== undefined && p.frame !== undefined && (p.frame === final.seq ||
        (p.span !== undefined && p.span === final.span)))
  )
  const of = (severity: Problem.Severity) =>
    Number.sumAll(Array.map(Array.filter(here, (p) => p.severity === severity), (p) => p.count))
  const error = of("error")
  const warning = of("warning")
  const info = of("info")
  const elsewhere = findingsOf(all) - findingsOf(checks)
  const located = Array.filter(here, (p) => p.box !== undefined).length
  return {
    seq: final?.seq ?? checks[checks.length - 1]?.check.seq ?? 0,
    at: final?.at ?? 0,
    ...(final?.span === undefined ? {} : { span: final.span }),
    stage: "lint",
    pass: final?.pass ?? 0,
    boxes: final?.boxes ?? [],
    routes: final?.routes ?? [],
    moved: [],
    checks: Array.take(Array.map(checks, ({ check }) => check), CHECKS),
    error,
    warning,
    info,
    elsewhere,
    summary: error + warning + info === 0
      ? `no problems in ${checks.length} checks`
      : `${error} errors, ${warning} warnings, ${info} notes; ${located} located on a mark`
  }
}

/**
 * The look's rules, applied once for every type alike. The pipeline makes one `Styles` a draw, from the type's look,
 * its collections and the model: the drawing reads from it what it measures or places (`Look.Shaping`: text size,
 * weight and face, shape, icon, line ends) and `hidden`; after fitting, `paint` sets the rest on every mark by its
 * part and role (fill and stroke, their width and dash, opacity, text colour), the chrome (title, axis, grid, legend)
 * by rules that name its role, and leaves out what a rule hides. `unhonored` says each field a rule sets that the
 * type does not draw. No Schema and no Effect. Given a sink that takes `Observe.MATCH`, `paint` tells what the
 * cascade gave each mark (`RuleEval`) and each rule's tally (`MatchStat`): the cascade's say, every mark the paint is
 * handed, before the paint decides what each field does to it (see `traceRules`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import * as Color from "../../Color.ts"
import { lies } from "../scene/lint.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { isGlyph, isImage, isPath, isText } from "../scene/sceneTypes.ts"
import { ordered, styler } from "./look.ts"
import type * as Look from "./lookTypes.ts"
import { colorOf, schemesOf } from "./palettes.ts"

/** What a rule sets that changes what is measured or placed (`Look.Shaping`): only a drawing can honour it. */
const SHAPING: ReadonlyArray<Look.Shaping> = ["size", "weight", "font", "shape", "icon", "head", "tail"]
type Styles = Look.Styles

const NONE: Look.Style = {}
/** A rule that names no part: a chrome mark (no part) takes it when it names the mark's role. */
const partless = (w: Part.Select) =>
  w.ids === undefined && w.class === undefined && w.where === undefined && w.collection === undefined

/** One type's styles, with what `unhonored` asks of its model: whether a rule picks a part, and whether it has any. */
export interface Resolved extends Styles {
  /** Whether a rule picks any part of the model. */
  readonly picks: (rule: Look.Rule) => boolean
  /** Whether the type keys any collection, so its parts can be picked at all. */
  readonly parted: boolean
  /** Whether the type styles any part itself. */
  readonly owned: boolean
  /** The type the styles are for, which a rule's `type` is tested against: what `paint` tells a rule's picks by. */
  readonly type?: string | undefined
  /** Each part's element by its key (`collection/key`), which a rule's `class` and `where` test. */
  readonly parts?: ReadonlyMap<string, unknown> | undefined
}

/** A part's key split at its first `/`: its collection and its own key (no collection when it has no `/`). */
const split = (part: string): readonly [string, string] =>
  Option.match(String.indexOf(part, "/"), {
    onNone: () => ["", part],
    onSome: (at) => [String.slice(part, 0, at), String.slice(part, at + 1)]
  })

/**
 * The styles of one type's model: each part's element found by its key (`collection/key`, as `Keys.keysOf` keys
 * it) in the collections the type keys, so `class` and `where` test the part's own fields; under the rules, the
 * type's own style for a part (`Drawable.styles`).
 */
export const make = (
  look: Look.Look,
  type: string,
  colls: ReadonlyArray<Part.Keying>,
  model: unknown,
  own: Iterable<readonly [part: string, style: Look.Style]> = []
): Resolved => {
  const rules = ordered(look.rules)
  const mine = new Map(own)
  const memo = new Map<string, Look.Style>()
  const parts = new Map<string, unknown>()
  for (const c of rules.length === 0 ? [] : colls) {
    for (const [k, element] of Part.keyed(model, c)) parts.set(`${c.key}/${k}`, element)
  }
  const of = styler(look, type)
  // Chrome (no part) takes a rule only when it names the mark's role and no part.
  const chrome = (role: string) =>
    Array.reduce(
      rules,
      NONE,
      (out, { set, when: w }) => w.role === role && partless(w) && (w.type ?? type) === type ? { ...out, ...set } : out
    )
  const styles = (part: string | undefined, role: string): Look.Style => {
    const k = `${role}\u0000${part ?? ""}`
    let out = rules.length === 0 && mine.size === 0 ? NONE : memo.get(k)
    if (out === undefined) {
      out = part === undefined ? chrome(role) : { ...mine.get(part), ...of(...split(part), parts.get(part), role) }
      memo.set(k, out = Struct.keys(out).length === 0 ? NONE : out)
    }
    return out
  }
  const picks = (r: Look.Rule) =>
    Array.some(Array.fromIterable(parts.keys()), (part) => Part.picks(r.when, type, ...split(part), parts.get(part)))
  return Object.assign(styles, { rules, picks, parted: colls.length > 0, owned: mine.size > 0, type, parts })
}

/** A look rule's stroke width, a token or px, against the look's strokes. */
export const widthOf = (m: Look.Metrics, w: Look.Style["strokeWidth"]): number | undefined =>
  typeof w === "number" ? w : w === undefined ? undefined : m.stroke[w]

/** Whether a colour reads on the canvas, 3:1, in each of the look's schemes. */
const reads = (look: Look.Look, c: string) =>
  Array.every(
    schemesOf(look),
    ([, p]) =>
      Option.exists(Color.ratio(colorOf(p, c) ?? c, colorOf(p, "canvas") ?? ""), Number.isGreaterThanOrEqualTo(3))
  )

/** Marks a rule leaves unpainted when it is not text: halos, ornaments and grips. */
const KEPT = /*#__PURE__*/ new Set(["label", "decoration", "handle"])
const shown = (c: unknown) => c !== undefined && c !== "none"
const put = (p: Record<string, unknown>, k: string, v: unknown) => {
  if (v !== undefined) p[k] = v
}
const isLine = (m: Scene.Mark) => isPath(m) && Array.every(m.outline.contours, (c) => !c.closed)
const isShape = (m: Scene.Mark) => !isGlyph(m) && !isImage(m)

/** A mark no paint shows: one at opacity 0, or a shape with neither fill nor stroke (room, a press target). */
const unseen = (m: Scene.Mark) =>
  m.paint?.opacity === 0 || (isShape(m) && !isLine(m) && !shown(m.paint?.fill) && !shown(m.paint?.stroke))

/**
 * A shape or line painted from its style where it is drawn: its fill if it has one, its outline or line with the
 * stroke's width and dash, and the effects and blend of either. A line end (an edge's shape that is not the part's own
 * mark: a head, a rail's dot) takes its line's colour, as its fill too unless it is hollow (on the canvas). Whether a
 * rule's fill now paints the shape.
 */
const shape = (m: Scene.Mark, p: Record<string, unknown>, s: Look.Style, metrics: Look.Metrics): boolean => {
  const line = isLine(m)
  const fills = !line && shown(p["fill"])
  const strokes = p["stroke"] !== "canvas" && (line || shown(p["stroke"]))
  if (fills || strokes) {
    put(p, "effect", s.effect)
    put(p, "blend", s.blend)
  }
  if (strokes) put(p, "stroke", s.stroke)
  if (m.role === "edge" && !line && m.id !== m.part) {
    if (fills && p["fill"] !== "canvas") put(p, "fill", s.stroke)
    return false
  }
  if (fills) put(p, "fill", s.fill)
  if (strokes) {
    put(p, "strokeWidth", widthOf(metrics, s.strokeWidth))
    put(p, "dash", s.dash)
  }
  return fills && s.fill !== undefined
}

/**
 * Every mark painted from its style, but for the fields the type `draws` itself: text takes `color`, a shape or line
 * its `fill` and `stroke` as drawn, every mark `opacity`. A mark whose style hides it is left out, an unseen one kept
 * as it is, and words on a part whose shape a rule fills read on it (`ink`) unless a rule sets their colour.
 */
export const paint = (
  scene: Scene.Scene,
  styles: Resolved,
  look: Look.Look,
  draws: ReadonlyArray<keyof Look.Style>,
  sink?: Observe.Sink
): Scene.Scene => {
  if (styles.rules.length === 0 && !styles.owned) return scene
  if (sink !== undefined && (sink.mask & Observe.MATCH) !== 0) traceRules(sink, scene.marks, styles, look, draws)
  const skip = Array.filter(draws, (f) => !Array.some(SHAPING, (k) => k === f))
  const own = (m: Scene.Mark): Look.Style => {
    const s = styles(m.part, m.role)
    if (skip.length === 0 || s === NONE) return s
    const kept = Struct.omit(s, skip)
    return Struct.keys(kept).length === 0 ? NONE : kept
  }
  const bodies = new Map<string | undefined, Array<Scene.Mark>>()
  const painted = Array.flatMap(scene.marks, (m): Array<Scene.Mark> => {
    const s = own(m)
    if (s.hidden === true) return []
    if (s === NONE || unseen(m)) return [m]
    const p: Record<string, unknown> = { ...m.paint }
    put(p, "opacity", s.opacity)
    const mark = { ...m, paint: p }
    const body = isShape(m) && !KEPT.has(m.role) && shape(m, p, s, look.metrics)
    if (body && m.part !== undefined) {
      const shapes = bodies.get(m.part)
      if (shapes === undefined) bodies.set(m.part, [mark])
      else shapes.push(mark)
    }
    return [mark]
  })
  // A colour chosen for the rule's fill stays off words beside that fill where it would not read (a rail's label).
  const words = (m: Scene.Mark): Scene.Mark => {
    const s = own(m)
    const on = bodies.get(m.part) ?? []
    const off = s.color !== undefined && s.fill !== undefined && !reads(look, s.color) && !lies(m, on)
    const color = off ? undefined : s.color
    const ink = color === undefined && on.length > 0 && (m.paint?.fill === undefined || m.paint.fill === "text")
    return color === undefined && !ink ? m : { ...m, paint: { ...m.paint, fill: color ?? "ink" } }
  }
  return { ...scene, marks: Array.map(painted, (m) => (isText(m) ? words(m) : m)) }
}

// ── What the cascade gave each mark, told to a sink ──────────────────────────

/**
 * The rules that pick a part's marks of one role, by their place in `styles.rules`, in the order the cascade takes
 * them (`styler`'s test): a part's, every rule of its role or none that picks the part; a chrome mark's, the rules
 * that name its role and no part.
 */
const pickersOf = (styles: Resolved, part: string | undefined, role: string): Array<number> => {
  const type = styles.type ?? ""
  const out: Array<number> = []
  for (const [k, r] of styles.rules.entries()) {
    const w = r.when
    const on = part === undefined
      ? w.role === role && partless(w) && (w.type ?? type) === type
      : (w.role === undefined || w.role === role) && Part.picks(w, type, ...split(part), styles.parts?.get(part))
    if (on) out.push(k)
  }
  return out
}

/** The fields the rule at `k` sets: those it gives a value. */
const setBy = (rules: ReadonlyArray<Look.Rule>, k: number): ReadonlyArray<keyof Look.Style> => {
  const set = rules[k]?.set ?? NONE
  return Array.filter(Struct.keys(set), (f) => set[f] !== undefined)
}

/**
 * One mark's say from each rule that picks it, told as `RuleEval`s: for each field, the last rule to set it is the
 * one the mark kept (`applied`, or `unhonored` for a shaping field the type does not draw) and each earlier one lost
 * to it (`overridden`, `by` it). The rules that lost a field are counted in `overridden`.
 */
const traceMark = (
  sink: Observe.Sink,
  m: Scene.Mark,
  pickers: ReadonlyArray<number>,
  rules: ReadonlyArray<Look.Rule>,
  names: ReadonlyArray<string>,
  draws: ReadonlyArray<keyof Look.Style>,
  overridden: Array<number>
): void => {
  const last = new Map<keyof Look.Style, number>()
  for (const k of pickers) for (const f of setBy(rules, k)) last.set(f, k)
  const lost = new Set<number>()
  for (const k of pickers) {
    const rule = names[k] ?? ""
    for (const f of setBy(rules, k)) {
      const won = last.get(f) ?? k
      if (won !== k) {
        lost.add(k)
        sink.emit({ _tag: "RuleEval", rule, target: m.id, property: f, outcome: "overridden", by: names[won] ?? "" })
      } else {
        const honored = !Array.contains(SHAPING, f) || Array.contains(draws, f)
        sink.emit({ _tag: "RuleEval", rule, target: m.id, property: f, outcome: honored ? "applied" : "unhonored" })
      }
    }
  }
  for (const k of lost) overridden[k] = (overridden[k] ?? 0) + 1
}

/**
 * What the cascade gave each of a paint's marks, told to `sink`: each mark's `RuleEval`s (`traceMark`), then one
 * `MatchStat` a rule (subsystem `look`): the marks it picked (`matched`), the others (`missed`), and those on which a
 * later rule set a field it sets again (`overridden`). A rule is named by its place in the look painted with
 * (`/rules/3`), or in the cascade (`cascade/3`) when that look does not hold it. The cascade is no rule's own work
 * (each part's style is made once and kept), so a rule's time is not told.
 *
 * Each say is the cascade's: which rule's value a field of a mark takes, for every mark handed to the paint, whatever
 * the paint then does with it. A mark a rule hides is left out of the painted scene, and says `hidden` `applied` by
 * that rule (why it is gone) beside every other field it was given; an unseen mark (opacity 0, a shape with neither
 * fill nor stroke) is kept as drawn, and a field the paint does not set on a mark of its kind (a stroke on words, a
 * fill on a line, a halo's) is left as drawn, yet each says what the cascade gave it. `applied` is never a claim that
 * the paint changed the mark; `unhonored` is the one outcome the type decides (a shaping field it does not draw), and
 * `missed` is not said here.
 */
const traceRules = (
  sink: Observe.Sink,
  marks: ReadonlyArray<Scene.Mark>,
  styles: Resolved,
  look: Look.Look,
  draws: ReadonlyArray<keyof Look.Style>
): void => {
  const rules = styles.rules
  const names = Array.map(rules, (r, k) =>
    Option.match(Array.findFirstIndex(look.rules, (o) => o === r), {
      onNone: () => `cascade/${k}`,
      onSome: (i) => `/rules/${i}`
    }))
  const matched = Array.map(rules, () => 0)
  const overridden = Array.map(rules, () => 0)
  const picked = new Map<string, Array<number>>()
  for (const m of marks) {
    const key = `${m.role}\u0000${m.part ?? ""}`
    const pickers = picked.get(key) ?? pickersOf(styles, m.part, m.role)
    picked.set(key, pickers)
    for (const k of pickers) matched[k] = (matched[k] ?? 0) + 1
    traceMark(sink, m, pickers, rules, names, draws, overridden)
  }
  Array.forEach(names, (rule, k) => {
    const hits = matched[k] ?? 0
    sink.emit({
      _tag: "MatchStat",
      subsystem: "look",
      rule,
      matched: hits,
      missed: marks.length - hits,
      overridden: overridden[k] ?? 0
    })
  })
}

/**
 * Each field a rule sets that the type does not draw, as `unhonored` with a fix where the model's own look holds the
 * rule (`own`, by path): a shaping field the drawing does not read (`draws`), and for a type with no parts, any rule
 * for it. A rule that picks no part says nothing.
 */
export const unhonored = (
  styles: Resolved,
  type: string,
  draws: ReadonlyArray<keyof Look.Style>,
  own: ReadonlyArray<readonly [rule: Look.Rule, at: string]>,
  scoped: ReadonlyArray<Look.Rule> = [],
  marks: ReadonlyArray<Scene.Mark> = []
): Array<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const say = (at: string, message: string) => out.push(Problem.removable("unhonored", at, message))
  const pathOf = (r: Look.Rule) =>
    pipe(Array.findFirst(own, ([o]) => o === r), Option.map(([, at]) => at), Option.getOrElse(() => ""))
  for (const r of styles.rules) {
    const isChrome = partless(r.when) && r.when.role !== undefined && (r.when.type ?? type) === type &&
      Array.some(marks, (m) => m.part === undefined && m.role === r.when.role)
    if (!styles.parted && !isChrome) {
      const at = pathOf(r)
      if ((r.when.type ?? (at === "" && !scoped.includes(r) ? undefined : type)) === type) {
        say(at, `a ${type} diagram has no parts, so a look rule for it sets nothing`)
      }
      continue
    }
    const undrawn = Array.filter(SHAPING, (f) => r.set[f] !== undefined && !Array.contains(draws, f))
    if (undrawn.length === 0 || (!isChrome && !styles.picks(r))) continue
    const at = pathOf(r)
    for (const f of undrawn) say(at === "" ? "" : `${at}/set/${f}`, `${type} does not draw a look rule's ${f}`)
  }
  return out
}

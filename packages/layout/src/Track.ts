/**
 * Tracks: named lines on each axis, the one local layout relation. Items sit on a line or span between two; the
 * distance between neighbouring lines is the least that fits every item (a longest path over the lines). Sequence
 * lifelines and message rows, gantt rows, kanban columns, timeline periods, journey stages, ER attribute rows and
 * table columns are all tracks, honouring `Order`, `Size`, `Gap` and `Nudge`; others come back as `unhonored`.
 *
 * Two steps: every rule is read once into what it asks of the lines and the items (`solve`), then each axis is solved on
 * its own by one function (`along`), as the two never meet but in an item's box.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Layout from "./internal/layout/layoutTypes.ts"
import {
  clampSize,
  isGap,
  isNudge,
  isOrder,
  isSize,
  pushMap,
  reorder,
  resize,
  type RuleOf,
  type SizeRule,
  targetIds,
  v
} from "./internal/layout/place.ts"

/** Where an item sits on one axis: on a line (centred, or beside it) or between two lines. */
export type Span =
  | {
    readonly on: string
    readonly side?: "center" | "before" | "after" | undefined
    readonly gap?: number | undefined
  }
  | { readonly from: string; readonly to: string; readonly align?: "start" | "center" | "end" | "stretch" | undefined }

export interface Item {
  readonly id: string
  readonly x: Span
  readonly y: Span
  readonly width: number
  readonly height: number
}

export interface Tracks {
  readonly x: ReadonlyArray<string>
  readonly y: ReadonlyArray<string>
  readonly gap: { readonly x: number; readonly y: number }
}

/** How `solve` reads rules written against the model. */
export interface Options {
  /** A rule's targets (part ids or a selector) as line and item names; default, the ids as given. */
  readonly names?: ((targets: Layout.Targets) => ReadonlyArray<string>) | undefined
  /** Px per em, for `Nudge` offsets; default 16. */
  readonly em?: number | undefined
  /** Which track axis counts as `flow` for `Order.axis`; default `"x"`. */
  readonly flow?: "x" | "y" | undefined
}

/** Line positions and item boxes, plus the rules it could not honour or meet, each with its index in `rules`. */
export interface Solved {
  readonly lines: { readonly x: ReadonlyMap<string, number>; readonly y: ReadonlyMap<string, number> }
  readonly boxes: ReadonlyMap<
    string,
    { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  >
  readonly width: number
  readonly height: number
  readonly unhonored: ReadonlyArray<{ readonly rule: Layout.Rule; readonly index: number }>
  readonly unmet: ReadonlyArray<{ readonly rule: Layout.Rule; readonly index: number }>
}

/** The side of a box along each axis. */
const SIDE = { x: "width", y: "height" } as const
const AXES = ["x", "y"] as const

/** Room asked for between two lines, by their places in the order: at least `length` px from `a` to `b`. */
interface Need {
  readonly a: number
  readonly b: number
  readonly length: number
}

/** An item along one axis, its lines found: on one (`a` is `b`), `start` px past it; or between two, by `align`. */
interface Seat extends Need {
  readonly start: number
  readonly side?: "center" | "before" | "after" | undefined
  readonly align?: "start" | "center" | "end" | "stretch" | undefined
}

/** An item's seat on an axis; undefined where a line it names is not there. */
const seatOf = (span: Span, length: number, index: ReadonlyMap<string, number>): Seat | undefined => {
  if ("on" in span) {
    const a = index.get(span.on)
    const { gap = 0, side } = span
    const start = side === "after" ? gap : side === "before" ? -gap - length : -length / 2
    return a === undefined ? undefined : { a, b: a, length, start, side }
  }
  const i = index.get(span.from)
  const j = index.get(span.to)
  if (i === undefined || j === undefined) return undefined
  return { a: Math.min(i, j), b: Math.max(i, j), length, start: -length / 2, align: span.align }
}

/** Each of `n` lines as far along as its neighbours' reaches and the room across it need, and where the last ends. */
const spread = (n: number, gap: number, seats: ReadonlyArray<Seat | undefined>, needs: ReadonlyArray<Need>) => {
  const before = new Float64Array(n)
  const after = new Float64Array(n)
  const wide = [...needs]
  for (const s of seats) {
    if (s === undefined) continue
    // An item beside a line takes room on that side alone, though a gap below 0 pulls it back over the line.
    if (s.a !== s.b) wide.push(s)
    else if (s.side !== "after") before[s.a] = Math.max(v(before, s.a), -s.start)
    if (s.a === s.b && s.side !== "before") after[s.a] = Math.max(v(after, s.a), s.start + s.length)
  }
  const pos = new Float64Array(n)
  for (let j = 0; j < n; j++) pos[j] = v(pos, j - 1) + v(after, j - 1) + v(before, j) + (j && gap)
  // Room too short is widened evenly over the steps in it, and every line past it moves on by the whole of it.
  for (const { a, b, length } of wide.sort((p, q) => p.b - q.b || q.a - p.a)) {
    const short = length - (v(pos, b) - v(pos, a))
    for (let k = a + 1; short > 0 && k < n; k++) pos[k] = v(pos, k) + (short * Math.min(k - a, b - a)) / (b - a)
  }
  return { pos, size: v(pos, n - 1) + v(after, n - 1) }
}

/** Where a seated item starts once its lines are placed, and how long it is there. */
const extentOf = (
  { a, align, b, length, start }: Seat,
  pos: Float64Array
): readonly [start: number, length: number] => {
  if (a === b) return [v(pos, a) + start, length]
  const lo = Math.min(v(pos, a), v(pos, b))
  const hi = Math.max(v(pos, a), v(pos, b))
  if (align === "stretch") return [lo, Math.max(length, hi - lo)]
  return [align === "center" ? (lo + hi - length) / 2 : align === "end" ? hi - length : lo, length]
}

const finiteOr = (n: number | undefined, or: number): number =>
  n !== undefined && globalThis.Number.isFinite(n) ? n : or

/** Solves tracks: rules read once, every `Order` before a `Gap`. Plain; linear in items and lines plus crossed spans. */
export const solve = (
  tracks: Tracks,
  items: ReadonlyArray<Item>,
  rules: ReadonlyArray<Layout.Rule> = [],
  options: Options = {}
): Solved => {
  const { flow = "x", names = targetIds } = options
  const em = finiteOr(options.em, 16)
  const on = { x: new Set(tracks.x), y: new Set(tracks.y) }
  const lines = { x: [...on.x], y: [...on.y] }
  const isOn = (span: Span, axis: Layout.Axis) =>
    "on" in span ? on[axis].has(span.on) : on[axis].has(span.from) && on[axis].has(span.to)
  const placed = new Set(Array.map(Array.filter(items, (it) => isOn(it.x, "x") && isOn(it.y, "y")), (it) => it.id))
  /** What a rule names, each once, of what `has` it. */
  const named = (targets: Layout.Targets, has: (name: string) => boolean) => [
    ...new Set(Array.filter(names(targets), has))
  ]

  // What the rules ask: the lines' order, each item's sizes, room between lines, and moves in px. Each reader says
  // whether its rule named what it can use.
  const sizes = new Map<string, Array<SizeRule>>()
  const needs: Record<Layout.Axis, Array<Need>> = { x: [], y: [] }
  const nudges: Array<{ readonly name: string; readonly x: number; readonly y: number }> = []
  const order = ({ axis, targets }: RuleOf<"Order">): boolean => {
    const asked = Array.filter(AXES, (a) => axis === undefined || (axis === "flow") === (a === flow))
    const found = Array.filter(asked, (a) => named(targets, (name) => on[a].has(name)).length > 1)
    for (const a of found) reorder(lines[a], names(targets))
    return found.length > 0
  }
  const size = (rule: SizeRule): boolean => {
    const found = named(rule.targets, (name) => placed.has(name))
    for (const name of found) pushMap(sizes, name, rule)
    return found.length > 0
  }
  const gap = ({ axis, from, min, to }: RuleOf<"Gap">): boolean => {
    const [a = -1, b = -1] = Array.map([from, to], (id) => lines[axis].indexOf(names([id])[0] ?? id))
    const met = a >= 0 && b > a && min >= 0 && min < Infinity
    if (met) needs[axis].push({ a, b, length: min })
    return met
  }
  const nudge = ({ dx, dy, targets }: RuleOf<"Nudge">): boolean => {
    const found = named(targets, (name) => placed.has(name) || on.x.has(name) || on.y.has(name))
    for (const name of found) nudges.push({ name, x: finiteOr(dx, 0) * em, y: finiteOr(dy, 0) * em })
    return found.length > 0
  }
  // Every order first: a gap reads the lines' places once they are final.
  const ordered = Array.map(rules, (r) => (isOrder(r) && r.by === undefined ? order(r) : undefined))
  const met = Array.map(
    rules,
    (r, i) => ordered[i] ?? (isSize(r) ? size(r) : isGap(r) ? gap(r) : isNudge(r) ? nudge(r) : undefined)
  )
  const said = (how: boolean | undefined) =>
    Array.flatMap(rules, (rule, index) => (met[index] === how ? [{ rule, index }] : []))

  const dims = Array.map(
    items,
    ({ height, id, width }) =>
      Array.reduce(
        sizes.get(id) ?? [],
        { width: clampSize(width), height: clampSize(height) },
        (at, r) => resize(r, at)
      )
  )
  /** One axis solved: where its lines are, how far it reaches, and where each item starts there and how long it is. */
  const along = (axis: Layout.Axis) => {
    const index = new Map(Array.map(lines[axis], (name, i) => [name, i] as const))
    const seats = Array.map(items, (it, i) => seatOf(it[axis], dims[i]?.[SIDE[axis]] ?? 0, index))
    const { pos, size } = spread(index.size, Math.max(0, finiteOr(tracks.gap[axis], 0)), seats, needs[axis])
    // A nudge moves the line of its name, with what is on it; an item that is no line here moves alone.
    const alone = new Map<string, number>()
    for (const { name, [axis]: by } of nudges) {
      const i = index.get(name)
      if (i === undefined) alone.set(name, (alone.get(name) ?? 0) + by)
      else pos[i] = v(pos, i) + by
    }
    const at = new Map(Array.map(lines[axis], (name, i) => [name, v(pos, i)] as const))
    const extents = Array.map(seats, (s, i) => {
      if (s === undefined) return undefined
      const [start, length] = extentOf(s, pos)
      return { start: start + (alone.get(items[i]?.id ?? "") ?? 0), length }
    })
    return { at, extents, size }
  }
  const x = along("x")
  const y = along("y")
  const boxes = new Map<string, { x: number; y: number; width: number; height: number }>()
  Array.forEach(items, ({ id }, i) => {
    const h = x.extents[i]
    const k = y.extents[i]
    if (h && k) boxes.set(id, { x: h.start, y: k.start, width: h.length, height: k.length })
  })
  /** How far an axis reaches: as solved, or read again off its lines and the boxes once a nudge moved some. */
  const reach = (axis: Layout.Axis, { at, size }: ReturnType<typeof along>) =>
    nudges.length === 0
      ? size
      : Number.ReducerMax.combineAll([
        0,
        ...at.values(),
        ...Array.map([...boxes.values()], (b) => b[axis] + b[SIDE[axis]])
      ])
  return {
    lines: { x: x.at, y: y.at },
    boxes,
    width: reach("x", x),
    height: reach("y", y),
    unhonored: said(undefined),
    unmet: said(false)
  }
}

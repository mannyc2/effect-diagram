/**
 * Tracks: named lines on each axis, the one local layout relation. Items sit on a line or span between two; the
 * distance between neighbouring lines is the least that fits every item (a longest path over the lines). Sequence
 * lifelines and message rows, gantt rows, kanban columns, timeline periods, journey stages, ER attribute rows and
 * table columns are all tracks, honouring `Order`, `Size`, `Gap` and `Nudge`; others come back as `unhonored`.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import { clampSize } from "./internal/layout/place.ts"
import type * as Layout from "./internal/layout/layoutTypes.ts"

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

type Axis = "x" | "y"
interface SizeSpec {
  width?: number | undefined
  height?: number | undefined
  minWidth?: number | undefined
  aspect?: number | undefined
}
interface Need {
  readonly a: number
  readonly b: number
  readonly w: number
}

const safeGap = (g: number): number => (Number.isFinite(g) && g > 0 ? g : 0)
const hasSpan = (span: Span, lines: ReadonlySet<string>): boolean =>
  "on" in span ? lines.has(span.on) : lines.has(span.from) && lines.has(span.to)

/** Positions for one axis: each line as far along as its neighbours' reaches and the spans across it need. */
const place = (
  lines: ReadonlyArray<string>,
  gap: number,
  items: ReadonlyArray<readonly [Span, number]>,
  extra: ReadonlyArray<Need>
) => {
  const index = new Map(Array.map(lines, (name, i) => [name, i] as const))
  const n = lines.length
  const [before, after] = [new Float64Array(n), new Float64Array(n)]
  const reach = (i: number, b: number, a: number) => {
    before[i] = Math.max(before[i] ?? 0, b)
    after[i] = Math.max(after[i] ?? 0, a)
  }
  const spans: Array<Need> = [...extra]
  for (const [span, w] of items) {
    if ("on" in span) {
      const i = index.get(span.on)
      const g = (span.gap ?? 0) + w
      const [b, a] = span.side === "before" ? [g, 0] : span.side === "after" ? [0, g] : [w / 2, w / 2]
      if (i !== undefined) reach(i, b, a)
      continue
    }
    const [i, j] = [index.get(span.from), index.get(span.to)]
    if (i === undefined || j === undefined) continue
    if (i === j) reach(i, w / 2, w / 2)
    else spans.push({ a: Math.min(i, j), b: Math.max(i, j), w })
  }
  const pos = new Float64Array(n)
  for (let j = 0; j < n; j++) pos[j] = (pos[j - 1] ?? 0) + (after[j - 1] ?? 0) + (before[j] ?? 0) + (j && gap)
  Array.forEach(spans.sort((p, q) => p.b - q.b || q.a - p.a), (s) => {
    const short = s.w - ((pos[s.b] ?? 0) - (pos[s.a] ?? 0))
    if (short <= 0) return
    for (let k = s.a + 1; k < n; k++) pos[k] = (pos[k] ?? 0) + (short * Math.min(k - s.a, s.b - s.a)) / (s.b - s.a)
  })
  return { pos, index, size: (pos[n - 1] ?? 0) + (after[n - 1] ?? 0) }
}

/** Where an item's box starts on one axis, and how long it is. */
const extent = (
  span: Span,
  w: number,
  pos: Float64Array,
  index: ReadonlyMap<string, number>
): readonly [number, number] | undefined => {
  if ("on" in span) {
    const i = index.get(span.on)
    if (i === undefined) return undefined
    const [p, g] = [pos[i] ?? 0, span.gap ?? 0]
    return [span.side === "after" ? p + g : span.side === "before" ? p - g - w : p - w / 2, w]
  }
  const [i, j] = [index.get(span.from), index.get(span.to)]
  if (i === undefined || j === undefined) return undefined
  const [pi, pj] = [pos[i] ?? 0, pos[j] ?? 0]
  if (i === j) return [pi - w / 2, w]
  const [a, b] = [Math.min(pi, pj), Math.max(pi, pj)]
  const align = span.align
  return [
    align === "center" ? (a + b - w) / 2 : align === "end" ? b - w : a,
    align === "stretch" ? Math.max(w, b - a) : w
  ]
}

const finiteOr = (v: number | undefined, scale = 1, fallback = 0): number =>
  v !== undefined && Number.isFinite(v) ? v * scale : fallback

const mergeSize = (cur: SizeSpec, rule: Extract<Layout.Rule, { readonly _tag: "Size" }>): SizeSpec => {
  if (rule.width !== undefined && Number.isFinite(rule.width)) cur.width = rule.width
  if (rule.minWidth !== undefined && Number.isFinite(rule.minWidth)) {
    cur.minWidth = Math.max(cur.minWidth ?? -Infinity, rule.minWidth)
  }
  if (rule.height !== undefined && Number.isFinite(rule.height)) cur.height = rule.height
  else if (rule.aspect !== undefined && Number.isFinite(rule.aspect)) {
    ;[cur.aspect, cur.height] = [rule.aspect, undefined]
  }
  return cur
}

/** Solves tracks with 2-pass `Order` before `Gap`. Plain; linear in items and lines plus crossed spans. */
export const solve = (
  tracks: Tracks,
  items: ReadonlyArray<Item>,
  rules: ReadonlyArray<Layout.Rule> = [],
  options: Options = {}
): Solved => {
  const names = options.names ?? ((t: Layout.Targets) => ("length" in t ? t : t.ids ?? []))
  const [em, flow] = [finiteOr(options.em, 1, 16), options.flow ?? "x"]
  const unhonored: Array<{ rule: Layout.Rule; index: number }> = []
  const unmet: Array<{ rule: Layout.Rule; index: number }> = []
  const axes: Record<Axis, Array<string>> = { x: [...new Set(tracks.x)], y: [...new Set(tracks.y)] }
  const lineSet: Record<Axis, ReadonlySet<string>> = { x: new Set(axes.x), y: new Set(axes.y) }
  const placedIds = new Set(
    Array.map(Array.filter(items, (it) => hasSpan(it.x, lineSet.x) && hasSpan(it.y, lineSet.y)), (it) => it.id)
  )
  const sized = new Map<string, SizeSpec>()
  const needs: Record<Axis, Array<Need>> = { x: [], y: [] }
  const nudges: Array<{ readonly names: ReadonlyArray<string>; readonly dx: number; readonly dy: number }> = []
  // Pass 1: resolve all `Order` rules before `Gap` reads numeric line indices.
  Array.forEach(rules, (rule, index) => {
    if (rule._tag !== "Order" || rule.by !== undefined) return
    const named = names(rule.targets)
    const which: ReadonlyArray<Axis> = rule.axis === undefined
      ? ["x", "y"]
      : [rule.axis === "flow" ? flow : flow === "x" ? "y" : "x"]
    let used = false
    for (const axis of which) {
      const wanted = [...new Set(Array.filter(named, (n) => lineSet[axis].has(n)))]
      if (wanted.length < 2) continue
      const pick = new Set(wanted)
      let k = 0
      axes[axis] = Array.map(axes[axis], (n) => (pick.has(n) ? wanted[k++] ?? n : n))
      used = true
    }
    if (!used) unmet.push({ rule, index })
  })
  // Pass 2: Size (merged), Gap (against final line order), Nudge (deduped), and unhonored rules.
  Array.forEach(rules, (rule, index) => {
    if (rule._tag === "Order" && rule.by === undefined) return
    const named = "targets" in rule ? names(rule.targets) : []
    const entry = { rule, index }
    if (rule._tag === "Size") {
      const hit = [...new Set(Array.filter(named, (n) => placedIds.has(n)))]
      if (hit.length === 0) unmet.push(entry)
      for (const n of hit) sized.set(n, mergeSize(sized.get(n) ?? {}, rule))
    } else if (rule._tag === "Gap") {
      const list = axes[rule.axis]
      const at = (id: string) => list.indexOf(names([id])[0] ?? id)
      const [a, b] = [at(rule.from), at(rule.to)]
      if (a < 0 || b <= a || !Number.isFinite(rule.min) || rule.min < 0) unmet.push(entry)
      else needs[rule.axis].push({ a, b, w: rule.min })
    } else if (rule._tag === "Nudge") {
      const hit = [...new Set(Array.filter(named, (n) => placedIds.has(n) || lineSet.x.has(n) || lineSet.y.has(n)))]
      if (hit.length === 0) unmet.push(entry)
      else nudges.push({ names: hit, dx: finiteOr(rule.dx, em), dy: finiteOr(rule.dy, em) })
    } else unhonored.push(entry)
  })
  unmet.sort((p, q) => p.index - q.index)
  const dims = Array.map(items, (item): readonly [number, number] => {
    const s = sized.get(item.id)
    if (s === undefined) return [clampSize(item.width), clampSize(item.height)]
    const w = clampSize(Math.max(s.width ?? item.width, s.minWidth ?? 0))
    const aspect = s.aspect ?? 0
    const h = clampSize(s.height ?? (aspect > 0 && Number.isFinite(aspect) ? w / aspect : item.height))
    return [w, h]
  })
  const X = place(
    axes.x,
    safeGap(tracks.gap.x),
    Array.map(items, (it, i) => [it.x, dims[i]?.[0] ?? 0] as const),
    needs.x
  )
  const Y = place(
    axes.y,
    safeGap(tracks.gap.y),
    Array.map(items, (it, i) => [it.y, dims[i]?.[1] ?? 0] as const),
    needs.y
  )
  const itemShift = new Map<string, [number, number]>()
  for (const { dx, dy, names: hit } of nudges) {
    for (const name of hit) {
      const [ix, iy] = [X.index.get(name), Y.index.get(name)]
      if (ix !== undefined) X.pos[ix] = (X.pos[ix] ?? 0) + dx
      if (iy !== undefined) Y.pos[iy] = (Y.pos[iy] ?? 0) + dy
      if ((ix === undefined || iy === undefined) && placedIds.has(name)) {
        const cur = itemShift.get(name) ?? [0, 0]
        if (ix === undefined) cur[0] += dx
        if (iy === undefined) cur[1] += dy
        itemShift.set(name, cur)
      }
    }
  }
  const boxes = new Map<string, { x: number; y: number; width: number; height: number }>()
  Array.forEach(items, (it, i) => {
    const [w, h] = dims[i] ?? [0, 0]
    const [ex, ey] = [extent(it.x, w, X.pos, X.index), extent(it.y, h, Y.pos, Y.index)]
    if (ex === undefined || ey === undefined) return
    const sh = itemShift.get(it.id)
    boxes.set(it.id, { x: ex[0] + (sh?.[0] ?? 0), y: ey[0] + (sh?.[1] ?? 0), width: ex[1], height: ey[1] })
  })
  let [width, height] = [X.size, Y.size]
  if (nudges.length > 0) {
    ;[width, height] = [Math.max(0, ...X.pos), Math.max(0, ...Y.pos)]
    for (const b of boxes.values()) [width, height] = [Math.max(width, b.x + b.width), Math.max(height, b.y + b.height)]
  }
  const lineMap = (axis: Axis, pos: Float64Array) => new Map(Array.map(axes[axis], (n, i) => [n, pos[i] ?? 0] as const))
  return { lines: { x: lineMap("x", X.pos), y: lineMap("y", Y.pos) }, boxes, width, height, unhonored, unmet }
}

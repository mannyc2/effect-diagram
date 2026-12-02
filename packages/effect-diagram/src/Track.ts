/**
 * Tracks: named lines on each axis, the one local layout relation. Items sit on a line or span between two; the
 * distance between neighbouring lines is the least that fits every item (a longest path over the lines). Sequence
 * lifelines and message rows, gantt rows, kanban columns, timeline periods, journey stages, ER attribute rows and
 * table columns are all tracks, so those types honour the same rules: `Order` reorders lines, `Size` and `Gap`
 * widen them, `Nudge` moves lines and items after placement (the items on a nudged line move with it); others come
 * back as `unhonored`.
 *
 * Rules name parts: `names` turns a rule's targets into line and item names, and `em` turns `Nudge`'s em into px,
 * so a type passes its rules as the author wrote them. A rule that names nothing here is `unmet`.
 *
 * @since 1.0.0
 */
import type * as Layout from "./Layout.ts"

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
type Size = Extract<Layout.Rule, { readonly _tag: "Size" }>

/** The room between two lines a span or a `Gap` asks for. */
interface Need {
  readonly a: number
  readonly b: number
  readonly w: number
}

/** Positions for one axis: each line as far along as its neighbours' reaches and the spans across it need. */
const place = (
  lines: ReadonlyArray<string>,
  gap: number,
  items: ReadonlyArray<readonly [Span, number]>,
  extra: ReadonlyArray<Need>
) => {
  const index = new Map(lines.map((name, i) => [name, i] as const))
  const n = lines.length
  const before = new Float64Array(n)
  const after = new Float64Array(n)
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
    const i = index.get(span.from)
    const j = index.get(span.to)
    if (i === undefined || j === undefined) continue
    if (i === j) reach(i, w / 2, w / 2)
    else spans.push({ a: Math.min(i, j), b: Math.max(i, j), w })
  }
  const pos = new Float64Array(n)
  for (let j = 0; j < n; j++) {
    pos[j] = (pos[j - 1] ?? 0) + (after[j - 1] ?? 0) + (before[j] ?? 0) + (j && gap)
  }
  // Spans by their far line: a span short of room widens the gaps it crosses evenly; later lines move with them.
  spans.sort((p, q) => p.b - q.b)
  for (const s of spans) {
    const short = s.w - ((pos[s.b] ?? 0) - (pos[s.a] ?? 0))
    if (short <= 0) continue
    for (let k = s.a + 1; k < n; k++) pos[k] = (pos[k] ?? 0) + (short * Math.min(k - s.a, s.b - s.a)) / (s.b - s.a)
  }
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
    const p = pos[i] ?? 0
    const g = span.gap ?? 0
    return [span.side === "after" ? p + g : span.side === "before" ? p - g - w : p - w / 2, w]
  }
  const i = index.get(span.from)
  const j = index.get(span.to)
  if (i === undefined || j === undefined) return undefined
  const a = pos[Math.min(i, j)] ?? 0
  const b = pos[Math.max(i, j)] ?? 0
  const { align } = span
  if (i === j) return [a - w / 2, w]
  return [
    align === "center" ? (a + b - w) / 2 : align === "end" ? b - w : a,
    align === "stretch" ? Math.max(w, b - a) : w
  ]
}

/** Solves tracks in one pass. Plain; linear in items and lines, plus the lines each span crosses. */
export const solve = (
  tracks: Tracks,
  items: ReadonlyArray<Item>,
  rules: ReadonlyArray<Layout.Rule> = [],
  options: Options = {}
): Solved => {
  const names = options.names ?? ((t: Layout.Targets) => ("length" in t ? t : t.ids ?? []))
  const em = options.em ?? 16
  const unhonored: Array<{ rule: Layout.Rule; index: number }> = []
  const unmet: Array<{ rule: Layout.Rule; index: number }> = []
  const axes: Record<Axis, Array<string>> = { x: [...tracks.x], y: [...tracks.y] }
  const ids = new Set(items.map((i) => i.id))
  const sized = new Map<string, Size>()
  const needs: Record<Axis, Array<Need>> = { x: [], y: [] }
  const nudges: Array<{ readonly names: ReadonlyArray<string>; readonly dx: number; readonly dy: number }> = []
  rules.forEach((rule, index) => {
    const named = "targets" in rule ? names(rule.targets) : []
    const entry = { rule, index }
    if (rule._tag === "Order" && rule.by === undefined) {
      let used = false
      for (const axis of ["x", "y"] as const) {
        const wanted = named.filter((n, i) => axes[axis].includes(n) && named.indexOf(n) === i)
        if (wanted.length < 2) continue
        let k = 0
        axes[axis] = axes[axis].map((n) => (wanted.includes(n) ? wanted[k++] ?? n : n))
        used = true
      }
      if (!used) unmet.push(entry)
    } else if (rule._tag === "Size") {
      const hit = named.filter((n) => ids.has(n))
      if (hit.length === 0) unmet.push(entry)
      for (const n of hit) sized.set(n, rule)
    } else if (rule._tag === "Gap") {
      const list = axes[rule.axis]
      const at = (id: string) => list.indexOf(names([id])[0] ?? id)
      const [a, b] = [at(rule.from), at(rule.to)]
      if (a < 0 || b <= a) unmet.push(entry)
      else needs[rule.axis].push({ a, b, w: rule.min })
    } else if (rule._tag === "Nudge") {
      const hit = named.filter((n) => ids.has(n) || axes.x.includes(n) || axes.y.includes(n))
      if (hit.length === 0) unmet.push(entry)
      else nudges.push({ names: hit, dx: (rule.dx ?? 0) * em, dy: (rule.dy ?? 0) * em })
    } else unhonored.push(entry)
  })
  const dims = items.map((item): readonly [number, number] => {
    const s = sized.get(item.id)
    if (s === undefined) return [item.width, item.height]
    const w = Math.max(s.width ?? item.width, s.minWidth ?? 0)
    const aspect = s.aspect ?? 0
    return [w, s.height ?? (aspect > 0 ? w / aspect : item.height)]
  })
  const X = place(axes.x, tracks.gap.x, items.map((it, i) => [it.x, dims[i]?.[0] ?? 0] as const), needs.x)
  const Y = place(axes.y, tracks.gap.y, items.map((it, i) => [it.y, dims[i]?.[1] ?? 0] as const), needs.y)
  const boxes = new Map<string, { x: number; y: number; width: number; height: number }>()
  items.forEach((it, i) => {
    const [w, h] = dims[i] ?? [0, 0]
    const ex = extent(it.x, w, X.pos, X.index)
    const ey = extent(it.y, h, Y.pos, Y.index)
    if (ex !== undefined && ey !== undefined) boxes.set(it.id, { x: ex[0], y: ey[0], width: ex[1], height: ey[1] })
  })
  // Nudges after placement: a line moves with the items on it; an item that is no line moves itself.
  for (const { dx, dy, names: hit } of nudges) {
    for (const name of hit) {
      let line = false
      for (const [axis, d, P] of [["x", dx, X], ["y", dy, Y]] as const) {
        const at = axes[axis].indexOf(name)
        if (at < 0) continue
        line = true
        P.pos[at] = (P.pos[at] ?? 0) + d
        for (const it of items) {
          const span = it[axis]
          const b = boxes.get(it.id)
          if (b !== undefined && "on" in span && span.on === name) b[axis] += d
        }
      }
      const b = boxes.get(name)
      if (line || b === undefined) continue
      b.x += dx
      b.y += dy
    }
  }
  const lineMap = (axis: Axis, pos: Float64Array) => new Map(axes[axis].map((n, i) => [n, pos[i] ?? 0] as const))
  return {
    lines: { x: lineMap("x", X.pos), y: lineMap("y", Y.pos) },
    boxes,
    width: X.size,
    height: Y.size,
    unhonored,
    unmet
  }
}

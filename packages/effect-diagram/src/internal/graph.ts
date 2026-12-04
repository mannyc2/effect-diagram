/**
 * The drawing kit for graph-family types (flowchart first; state, class, ER, C4, architecture, block, requirement
 * and mind map share it). It measures every label once, sizes each shape round its label from the look's outline,
 * builds a `Layout.Graph` keyed by part keys (groups as nested boxes, rules with ids and selectors expanded), runs
 * the chosen engine as one resumable run, applies `Nudge`, and paints with the look's tokens: cards with 1 px
 * borders, 1.5 px lines with heads whose tips sit on the target's outline, labels on a canvas halo placed clear of
 * nodes and of each other (a parallel line bows aside and a self loop's label sits outside its loop), groups as
 * tinted boxes with captions. Edge labels go inline, or as numbered notes under the drawing. Layout problems are
 * deduplicated by code and `at`. Schema-free.
 */
import type * as Diagram from "../Diagram.ts"
import { flowOrder } from "../engines/layered.ts"
import type * as Fit from "../Fit.ts"
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"
import * as Compose from "./compose.ts"
import { picks } from "./keys.ts"
import * as Looks from "./look.ts"
import * as Run from "./run.ts"
import * as Scenes from "./scene.ts"

/** A part to draw: its key (`nodes/review`), its id, and the model element, for selectors and look rules. */
interface Part {
  readonly key: string
  readonly id: string
  readonly element: unknown
}
export interface NodeSpec extends Part {
  readonly label: string
  readonly shape: string
  readonly group?: string | undefined
  readonly link?: string | undefined
  /**
   * Compartments under the label, each a list of rows, each row its cells set in columns, left-aligned: a class's
   * attributes and methods, an entity's attributes. The node is a box; an empty compartment keeps a thin band.
   */
  readonly sections?: ReadonlyArray<ReadonlyArray<ReadonlyArray<string>>> | undefined
  /** The type's own style for the node, under the look's rules: a fork's filled bar, an interface's open ring. */
  readonly style?: Look.Style | undefined
  /** The shape drawn this wide and high above the label, not round it: an actor's figure. */
  readonly figure?: readonly [number, number] | undefined
}
export interface EdgeSpec extends Part {
  /** Part keys of the ends: a node or a group. */
  readonly from: string
  readonly to: string
  readonly label?: string | undefined
  readonly line: "solid" | "dotted" | "thick" | "invisible"
  readonly head: string
  readonly tail: string
  readonly length?: number | undefined
  /** Labels beside the ends (a class relation's multiplicities), placed clear of nodes and other labels. */
  readonly fromLabel?: string | undefined
  readonly toLabel?: string | undefined
  /** The part its marks belong to when the line is not a part itself (a note's line to what it is for). */
  readonly part?: string | undefined
}
export interface GroupSpec extends Part {
  readonly label?: string | undefined
  readonly parent?: string | undefined
  /** A shape drawn as line art before the caption, a line of it high: an architecture group's icon. */
  readonly icon?: string | undefined
}
export interface Spec {
  readonly type: string
  readonly title: string | undefined
  readonly description: string
  readonly nodes: ReadonlyArray<NodeSpec>
  readonly edges: ReadonlyArray<EdgeSpec>
  readonly groups: ReadonlyArray<GroupSpec>
  /** The type's own shapes and line ends (a class's triangle and diamonds), under the look's. */
  readonly shapes?: Readonly<Record<string, Look.ShapeDef>> | undefined
  readonly markers?: Readonly<Record<string, Look.MarkerDef>> | undefined
  /** What the type found before drawing (a line to no node), listed first. */
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
  /**
   * Narrow, in px (swimlane's lanes in its narrow form, each its share of the room): each node's words and each
   * group's caption wrap at this width, or at their longest word where that is wider, never inside one; a node pads
   * its words 6 px at the sides, and a group pads 4 px.
   */
  readonly narrow?: number | undefined
}

type Box = readonly [x: number, y: number, w: number, h: number]
type Pt = readonly [x: number, y: number]
interface Sub {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

/** Shapes drawn without path data: boxes, circles and bare text. */
const NATIVE: ReadonlyArray<string> = [
  "box",
  "round",
  "stadium",
  "circle",
  "dbl-circ",
  "text",
  "sm-circ",
  "f-circ",
  "fr-circ"
]
/** Small round marks with their label underneath. */
const DOTS: ReadonlyArray<string> = ["sm-circ", "f-circ", "fr-circ", "cross-circ", "hourglass", "bolt"]
/** Outlines parsed, flattened, and the box each holds (it does not depend on the text), by path: drawings reuse them. */
const PARSED = /*#__PURE__*/ new Map<string, ReadonlyArray<Sub>>()
const FLAT = /*#__PURE__*/ new Map<string, ReadonlyArray<number>>()
const FITS = /*#__PURE__*/ new Map<string, { bx: number; by: number; cx: number; cy: number }>()
const once = <A>(cache: Map<string, A>, key: string, make: (key: string) => A): A => {
  const hit = cache.get(key) ?? make(key)
  cache.set(key, hit)
  return hit
}
/** The room a group's icon takes before its caption: a line of the caption, and 4 px. */
const icon = (g: { readonly icon?: string | undefined; readonly text?: Text.Box | undefined }): number =>
  g.icon === undefined || g.text === undefined ? 0 : g.text.height + 4
/** Shapes whose lines end at their box, not at an outline. */
const SQUARE: ReadonlyArray<string> = ["box", "rail", "text", "round", "stadium"]
const CIRCLE = "M0.5 0C0.78 0 1 0.22 1 0.5C1 0.78 0.78 1 0.5 1C0.22 1 0 0.78 0 0.5C0 0.22 0.22 0 0.5 0Z"
const v = (a: ArrayLike<number> | undefined, i: number): number => a?.[i] ?? 0
/** A look's own marker or shape: `toString` names none. */
const own = <T>(r: Readonly<Record<string, T>>, k: string) => (Object.hasOwn(r, k) ? r[k] : undefined)
const hits = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]

/** SVG path data with M, L, C and Z in a unit box, as subpaths of flat cubics; a leading `!` strokes only. */
const parse = (d: string): ReadonlyArray<Sub> => {
  const out: Array<Sub> = []
  let cur: Array<number> = []
  let start: Pt = [0, 0]
  const tokens = d.replace(/^!/, "").match(/[MLCZ]|-?[\d.]+(?:e-?\d+)?/gi) ?? []
  for (let i = 0; i < tokens.length;) {
    const c = tokens[i++]?.toUpperCase()
    const n = (k: number) => tokens.slice(i, i += k).map(Number)
    if (c === "M") {
      if (cur.length > 2) out.push({ points: cur, closed: false })
      const [sx = 0, sy = 0] = n(2)
      start = [sx, sy]
      cur = [...start]
    } else if (c === "L") {
      const [x = 0, y = 0] = n(2)
      Scenes.line(cur, x, y)
    } else if (c === "C") cur.push(...n(6))
    else if (c === "Z") {
      if (cur.at(-2) !== start[0] || cur.at(-1) !== start[1]) Scenes.line(cur, ...start)
      out.push({ points: cur, closed: !d.startsWith("!") })
      cur = []
    }
  }
  if (cur.length > 2) out.push({ points: cur, closed: false })
  return out
}

/** The point at `u` on the cubic whose four points start at index `i` of a flat chain. */
const bezier = (p: ReadonlyArray<number>, i: number, u: number): Pt => {
  const [a, b, c, d] = [(1 - u) ** 3, 3 * (1 - u) ** 2 * u, 3 * (1 - u) * u * u, u ** 3]
  const at = (j: number) => a * v(p, i + j) + b * v(p, i + j + 2) + c * v(p, i + j + 4) + d * v(p, i + j + 6)
  return [at(0), at(1)]
}

/** A cubic chain's points sampled as a polyline. */
const flatten = (p: ReadonlyArray<number>, steps = 8): Array<number> => {
  const out = [v(p, 0), v(p, 1)]
  for (let i = 0; i + 7 < p.length; i += 6) for (let k = 1; k <= steps; k++) out.push(...bezier(p, i, k / steps))
  return out
}

/** Where a closed polyline crosses the horizontal line at `y` (or the vertical one at `x` when `vertical`). */
const crossings = (poly: ReadonlyArray<number>, at: number, vertical: boolean): Array<number> => {
  const out: Array<number> = []
  const [a, b] = vertical ? [0, 1] : [1, 0]
  for (let i = 0; i + 3 < poly.length; i += 2) {
    const [p, q] = [v(poly, i + a), v(poly, i + 2 + a)]
    if ((p <= at && q > at) || (q <= at && p > at)) {
      out.push(v(poly, i + b) + ((at - p) / (q - p)) * (v(poly, i + 2 + b) - v(poly, i + b)))
    }
  }
  return out
}

/**
 * A shape's size round a text box (padding included) and the text's centre in unit coordinates: the largest box
 * (by area) centred there that the outline holds at every sampled row, kept off the stroked details along the
 * shape's edges. The text sits mid-way between the details; an outline that narrows to a point (a triangle) puts it
 * at the centroid's height instead, low in a triangle and high in a flipped one.
 */
const sizeOf = (subs: ReadonlyArray<Sub>) => {
  const outline = flatten(subs[0]?.points ?? [0, 0, 1, 0, 1, 1, 0, 1, 0, 0])
  const closed = subs[0]?.closed === true
  let [l, r, t, b] = [0, 1, 0, 1]
  for (const sub of subs.slice(1)) {
    const p = flatten(sub.points)
    const xs = p.filter((_, i) => i % 2 === 0)
    const ys = p.filter((_, i) => i % 2 === 1)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    if (y1 <= 0.4) t = Math.max(t, y1 + 0.03)
    else if (y0 >= 0.6) b = Math.min(b, y0 - 0.03)
    else if (x1 <= 0.4) l = Math.max(l, x1 + 0.03)
    else if (x0 >= 0.6) r = Math.min(r, x0 - 0.03)
  }
  const across = (at: number) => crossings(outline, at, false)
  const span = (at: number) => Math.max(0, ...across(at)) - Math.min(1, ...across(at))
  const apex = subs.length === 1 && closed && Math.min(span(0.02), span(0.98)) < 0.2
  const [cx, cy] = [(l + r) / 2, apex ? centroid(outline)[1] : (t + b) / 2]
  // Half the room across at a height: to the nearest crossing on each side; an open outline is open on the far side.
  const room = (at: number) => {
    const xs = across(at)
    const left = Math.min(...xs.filter((x) => x <= cx).map((x) => cx - x), closed ? Infinity : 0.5)
    const right = Math.min(...xs.filter((x) => x >= cx).map((x) => x - cx), closed ? Infinity : 0.5)
    return Number.isFinite(left) && Number.isFinite(right) ? Math.min(left, right) : 0
  }
  let [bx, by] = [(r - l) / 2, (b - t) / 2]
  let best = 0
  for (let k = 1; k <= 24; k++) {
    const hy = (Math.min(cy - t, b - cy) * k) / 24
    let hx = Math.min(cx - l, r - cx)
    for (let j = 0; j <= 6; j++) hx = Math.min(hx, room(cy + ((2 * j) / 6 - 1) * hy * 0.999))
    if (hx * hy > best) [best, bx, by] = [hx * hy, hx, hy]
  }
  return { bx, by, cx, cy }
}

/** A closed polyline's centroid, or the box's centre when it encloses nothing. */
const centroid = (p: ReadonlyArray<number>): Pt => {
  let [a, x, y] = [0, 0, 0]
  for (let i = 0; i + 3 < p.length; i += 2) {
    const c = v(p, i) * v(p, i + 3) - v(p, i + 2) * v(p, i + 1)
    a += c
    x += (v(p, i) + v(p, i + 2)) * c
    y += (v(p, i + 1) + v(p, i + 3)) * c
  }
  return Math.abs(a) < 1e-6 ? [0.5, 0.5] : [x / (3 * a), y / (3 * a)]
}

/** Markdown emphasis as the words it marks: the drawing shows the text, not the markers. */
const words = (s: string) =>
  s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=$|[\s).,!?:;])/g, "$1$2")

/** A path's tangent at its end (`end`) or start, as a unit vector pointing out of the line. */
const tangent = (p: ReadonlyArray<number>, end: boolean): Pt => {
  const n = p.length
  for (let k = 2; k < n; k += 2) {
    const [ax, ay, bx, by] = end
      ? [v(p, n - 2), v(p, n - 1), v(p, n - 2 - k), v(p, n - 1 - k)]
      : [v(p, 0), v(p, 1), v(p, k), v(p, k + 1)]
    const len = Math.hypot(ax - bx, ay - by)
    if (len > 0.5) return [(ax - bx) / len, (ay - by) / len]
  }
  return [1, 0]
}

/** A point at fraction `t` along a cubic chain, by segment. */
const along = (p: ReadonlyArray<number>, t: number): Pt => {
  const segs = Math.max(1, (p.length - 2) / 6)
  const s = Math.min(segs - 1, Math.floor(t * segs))
  return bezier(p, s * 6, t * segs - s)
}

/** Whether a handle at (hx, hy) leaves (x, y) across (true), along (false), or neither clearly. */
const across = (hx: number, hy: number, x: number, y: number): boolean | undefined =>
  Math.abs(hx - x) > Math.abs(hy - y) + 0.5 ? true : Math.abs(hy - y) > Math.abs(hx - x) + 0.5 ? false : undefined

/**
 * A route restyled: straight segments between its joints, or right angles that leave and enter each joint the way
 * its handles do (a side port's line leaves across), else down the flow.
 */
const restyle = (p: ArrayLike<number>, routes: string, tb: boolean): Array<number> => {
  if (routes === "curved" || p.length < 8) return Array.from(p)
  const out = [v(p, 0), v(p, 1)]
  for (let i = 2; i + 5 < p.length; i += 6) {
    const [x, y] = [v(p, i + 4), v(p, i + 5)]
    const [x0 = 0, y0 = 0] = out.slice(-2)
    if (routes === "orthogonal" && Math.abs(x - x0) > 1 && Math.abs(y - y0) > 1) {
      const leaves = across(v(p, i), v(p, i + 1), x0, y0) ?? !tb
      const enters = across(v(p, i + 2), v(p, i + 3), x, y) ?? !tb
      const mid: ReadonlyArray<Pt> = leaves && enters
        ? [[(x0 + x) / 2, y0], [(x0 + x) / 2, y]]
        : leaves || enters
        ? [leaves ? [x, y0] : [x0, y]]
        : [[x0, (y0 + y) / 2], [x, (y0 + y) / 2]]
      for (const [mx, my] of mid) Scenes.line(out, mx, my)
    }
    Scenes.line(out, x, y)
  }
  return out
}

/** Moves a route's end (`end`) or start by `d` back along its tangent, its handle with it. */
const shorten = (p: Array<number>, end: boolean, d: number) => {
  const [tx, ty] = tangent(p, end)
  const [i, j] = end ? [p.length - 2, p.length - 4] : [0, 2]
  for (const k of [i, j]) {
    p[k] = v(p, k) - tx * d
    p[k + 1] = v(p, k + 1) - ty * d
  }
}

/** The style the look's rules give a part's marks of one role. */
type Styler = (collection: string, key: string, element: unknown, role: string) => Look.Style

const isList = (t: Layout.Targets): t is ReadonlyArray<string> => Array.isArray(t)
/** A part key's collection: `nodes` in `nodes/review`. */
const coll = (key: string): string => key.slice(0, key.indexOf("/"))

const strokeOf = (m: Look.Metrics, s: Look.Style, fallback: number): number =>
  typeof s.strokeWidth === "number" ? s.strokeWidth : s.strokeWidth === undefined ? fallback : m.stroke[s.strokeWidth]

/** A label centred on `x`, its first line's top at `top`; a caller overrides `role` or `anchor` by spreading. */
const textAt = (id: string, part: string, box: Text.Box, font: Text.Font, x: number, top: number, fill = "text") =>
  ({
    _tag: "Text",
    id,
    role: "label",
    part,
    x,
    y: top + box.ascent,
    lines: box.lines,
    widths: box.widths,
    font,
    anchor: "middle",
    paint: { fill }
  }) satisfies Scene.Text

/** A rectangle over a box, with its corner radius `r`. */
const rect = (id: string, part: string, role: Scene.Role, [x, y, width, height]: Box, paint: Scene.Paint, r = 0) =>
  ({ _tag: "Rect", id, role, part, x, y, width, height, paint, ...(r > 0 && { radius: r }) }) satisfies Scene.Mark

type Outline = { readonly points: ReadonlyArray<number>; readonly closed: boolean }
/** An outline of flat cubics. */
const path = (id: string, part: string, role: Scene.Role, outline: Outline, paint: Scene.Paint) =>
  ({ _tag: "Path", id, role, part, outline, paint }) satisfies Scene.Mark

/** Words in lines as wide as `max`; narrow, as the narrow width, or the longest word where that is wider. */
const wrapIn = (
  measure: (text: string, font: Text.Font, maxWidth: number) => ReturnType<Text.Measure>,
  narrow: number | undefined
) =>
(text: string, font: Text.Font, max: number) => {
  if (narrow === undefined) return measure(text, font, max)
  const longest = Math.max(1, ...words(text).split(/\s+/).map((w) => measure(w, font, Infinity).width))
  return measure(text, font, Math.max(Math.min(max, narrow), longest))
}

/**
 * The stacked form's order. Each level of groups is laid out on its own, so it is each level's members along its
 * lines (a line to a part inside a member, to that member), a group followed by its own.
 */
const stackOrder = (spec: Spec): Array<string> => {
  const parentOf = new Map([
    ...spec.nodes.map((n) => [n.key, n.group] as const),
    ...spec.groups.map((g) => [g.key, g.parent] as const)
  ])
  const memberOf = (x: string, at: string | undefined): string | undefined => {
    for (let y: string | undefined = x, n = 0; y !== undefined && n <= parentOf.size; y = parentOf.get(y), n++) {
      if (parentOf.get(y) === at) return y
    }
    return undefined
  }
  const along = (at: string | undefined): Array<string> => {
    const members = [...parentOf.keys()].filter((k) => parentOf.get(k) === at)
    const edges = spec.edges.flatMap((e) => {
      const [from, to] = [memberOf(e.from, at), memberOf(e.to, at)]
      return from === undefined || to === undefined || from === to ? [] : [{ id: e.key, from, to }]
    })
    const sized = members.map((id) => ({ id, width: 0, height: 0 }))
    return flowOrder({ direction: "TB", nodes: sized, edges, groups: [], rules: [] })
      .flatMap((k) => (spec.groups.some((g) => g.key === k) ? [k, ...along(k)] : [k]))
  }
  return along(undefined)
}

/**
 * Each part's centre in the last scene (Fit gives it to the attempt that drew it), in the engine's coordinates (the
 * scene's less its margin and title, `at`), by key: a group's box's, a node's named point. A part nudged now is
 * left out, its nudge not the engine's; none at all is undefined.
 */
const recalled = (
  last: Scene.Scene | undefined,
  parts: ReadonlyArray<{ readonly key: string }>,
  nudged: ReadonlySet<string>,
  at: Scene.Point
): ReadonlyMap<string, Scene.Point> | undefined => {
  if (last === undefined) return undefined
  const boxes = new Map<string, Scene.Point>()
  for (const b of last.marks) {
    if (b._tag === "Rect" && b.role === "group") boxes.set(b.id, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  }
  const previous = new Map<string, Scene.Point>()
  for (const { key } of parts) {
    const q = boxes.get(key) ?? last.points[key]
    if (q !== undefined && !nudged.has(key)) previous.set(key, { x: q.x - at.x, y: q.y - at.y })
  }
  return previous.size > 0 ? previous : undefined
}

/**
 * Measures every label, sizes every shape round its label, and builds the engine's graph keyed by part keys; a form
 * that says what it needs before layout (`Fit.Form.needs`) reads its sizes from here.
 */
export const prepare = (spec: Spec, context: Diagram.Context) => {
  const { settings, width: room } = context
  const look = spec.shapes === undefined && spec.markers === undefined ? context.look : {
    ...context.look,
    shapes: { ...spec.shapes, ...context.look.shapes },
    markers: { ...spec.markers, ...context.look.markers }
  }
  const m = look.metrics
  const style: Styler = Looks.styler(look, spec.type)
  const rail = settings.engine === "rail"
  const notes = settings.edgeLabels === "notes"
  const tb = (settings.direction ?? "TB") === "TB" || settings.direction === "BT"
  const em = m.font.size
  const wrap = rail
    ? Math.max(10 * em, (room ?? 400) - 72)
    : (settings.direction === undefined || !tb ? m.label.wrap : 10) * em
  const fontOf = (s: Look.Style, step: keyof Look.Metrics["type"]): Text.Font => {
    const t = m.type[s.size ?? step]
    return {
      ...(s.font === "mono" ? m.mono : m.font),
      size: t.size,
      lineHeight: t.line / t.size,
      weight: s.weight ?? t.weight
    }
  }
  const measure = (text: string, font: Text.Font, maxWidth = wrap) =>
    context.measure({ text: words(text), font, maxWidth })
  const wrapped = wrapIn(measure, spec.narrow)
  const pb = m.space.nodePadding[0]
  const pi = spec.narrow === undefined ? m.space.nodePadding[1] : Math.min(6, m.space.nodePadding[1])
  /** The look's outline for a shape, when it draws anything: a path with no subpath is no shape, drawn as a box. */
  const ownPath = (shape: string) => {
    const d = own(look.shapes, shape)?.path
    return d !== undefined && once(PARSED, d, parse).length > 0 ? d : undefined
  }
  const pathOf = (shape: string) => ownPath(shape) ?? "M0 0L1 0L1 1L0 1Z"
  const unit = (shape: string) => once(PARSED, pathOf(shape), parse)
  const problems: Array<Problem.Problem> = [...(spec.problems ?? [])]
  const say = (code: Problem.Code, at: string, message: string) =>
    problems.push({ code, severity: code === "moved-label" ? "info" : "warning", at: `/${at}`, message })

  const nodes = spec.nodes.map((n) => {
    const s = { ...n.style, ...style(coll(n.key), n.id, n.element, "node") }
    const font = fontOf(s, n.sections === undefined ? "body" : "label")
    const known = NATIVE.includes(n.shape) || ownPath(n.shape) !== undefined
    const why = own(look.shapes, n.shape) === undefined ? "is not in the look" : "draws nothing"
    if (!known) say("unknown-shape", n.key, `the shape ${n.shape} ${why}; ${n.id} is drawn as a box`)
    const shape = rail ? "rail" : n.sections !== undefined ? "box" : known ? n.shape : "box"
    // Compartments: cells measured once, set in columns one em apart; a band is its rows and 4 px above and below.
    const rowFont = fontOf(s, "body")
    const rows = n.sections?.map((sec) =>
      sec.map((row) => row.map((t) => measure(t, rowFont, Math.max(wrap, 20 * em))))
    )
    const cols: Array<number> = []
    for (const row of rows?.flat() ?? []) row.forEach((t, k) => (cols[k] = Math.max(cols[k] ?? 0, t.width)))
    const inner = cols.reduce((a, b) => a + b + em, -em)
    // A box with compartments is as wide as its widest row: its name wraps no narrower.
    const text = wrapped(n.label, font, Math.max(wrap, inner))
    const [tw, th] = [text.width + 2 * pi, text.height + 2 * pb]
    const bands = rows?.map((sec) => sec.reduce((h, row) => h + Math.max(0, ...row.map((t) => t.height)), 8)) ?? []
    let size: { w: number; h: number; cx: number; cy: number }
    if (shape === "rail") size = { w: text.width + 28, h: Math.max(20, text.height + 4), cx: 0, cy: 0 }
    else if (rows !== undefined) {
      const h = th + bands.reduce((a, b) => a + b, 0)
      size = { w: Math.max(tw, inner + 2 * pi), h, cx: 0.5, cy: th / 2 / h }
    } else if (n.figure !== undefined) {
      // No words: the figure alone, a junction's dot.
      const under = n.label === "" ? 0 : 4 + text.height
      size = { w: Math.max(n.figure[0], text.width), h: n.figure[1] + under, cx: 0.5, cy: 1 }
    } else if (DOTS.includes(shape)) size = { w: Math.max(20, text.width), h: 24 + text.height, cx: 0.5, cy: 1 }
    else if (shape === "circle" || shape === "dbl-circ") {
      const d = Math.hypot(tw, th) + (shape === "dbl-circ" ? 8 : 0)
      size = { w: d, h: d, cx: 0.5, cy: 0.5 }
    } else if (NATIVE.includes(shape)) size = { w: tw + (shape === "stadium" ? th / 2 : 0), h: th, cx: 0.5, cy: 0.5 }
    else {
      const f = once(FITS, pathOf(shape), () => sizeOf(unit(shape)))
      size = { w: tw / 2 / f.bx, h: th / 2 / f.by, cx: f.cx, cy: f.cy }
    }
    const [w, h] = [Math.ceil(size.w), Math.ceil(size.h)]
    return { ...n, s, font, text, shape, w, h, cx: size.cx, cy: size.cy, rows, rowFont, cols, bands, head: th }
  })
  const edgeFont = (e: EdgeSpec) => fontOf(style(coll(e.key), e.id, e.element, "label"), "body")
  const numbered = notes ? spec.edges.filter((e) => e.label !== undefined && e.line !== "invisible") : []
  const edges = spec.edges.map((e) => {
    const font = edgeFont(e)
    const n = numbered.indexOf(e)
    const text = e.label === undefined || e.line === "invisible"
      ? undefined
      : measure(n >= 0 ? String(n + 1) : e.label, font, rail ? Math.max(6 * em, wrap / 2) : 10 * em)
    if (e.label !== undefined && e.line === "invisible") {
      say("omitted", e.key, `the invisible line ${e.id} draws no label`)
    }
    const [fromText, toText] = [e.fromLabel, e.toLabel].map((t) =>
      t === undefined || e.line === "invisible" ? undefined : measure(t, font, 10 * em)
    )
    const s = style(coll(e.key), e.id, e.element, "edge")
    return { ...e, part: e.part ?? e.key, s, font, text, fromText, toText }
  })
  const groups = spec.groups.map((g) => {
    const s = style(coll(g.key), g.id, g.element, "group")
    const font = fontOf(s, "label")
    return { ...g, s, font, text: g.label === undefined ? undefined : wrapped(g.label, font, Math.max(wrap, 12 * em)) }
  })
  if (numbered.length > 0) {
    say("moved-label", "edges", `${numbered.length} line labels are numbered notes under the drawing`)
  }

  // Rules name parts by id or select them; the engine sees part keys.
  const all: ReadonlyArray<Part> = [...spec.nodes, ...spec.edges, ...spec.groups]
  const keyOf = (id: string) => all.find((p) => p.key === id)?.key ?? all.find((p) => p.id === id)?.key ?? id
  const targets = (t: Layout.Targets): Array<string> =>
    isList(t) ? t.map(keyOf) : all.filter((p) => picks(t, spec.type, coll(p.key), p.id, p.element)).map((p) => p.key)
  const authored = (settings.rules ?? []).filter((r) => !STACKED.includes(r))
  const picked = Compose.pick(context.engines, { ...settings, rules: authored }, context.engines[0] ?? Compose.layered)
  // The stacked form's rules, for the layered engine only: every node and group in one column, but the nodes the
  // author pinned across, in an order along the flow.
  const pinned = new Set(authored.flatMap((r) => (r._tag === "Pin" && r.x !== undefined ? [keyOf(r.part)] : [])))
  const stacked = (r: Layout.Rule): Layout.Rule => {
    const free = [...spec.nodes, ...spec.groups].map((p) => p.key).filter((k) => !pinned.has(k))
    return r._tag === "Align" ? { ...r, targets: free } : r._tag === "Order" ? { ...r, targets: stackOrder(spec) } : r
  }
  // Each of the author's rules by its place in `settings.rules`, for problems at their pointers.
  const ruleAt = new Map<Layout.Rule, number>()
  const stack = (r: Layout.Rule): Layout.Rule => {
    const out = stacked(r)
    ruleAt.set(out, -1)
    return out
  }
  const rules = (settings.rules ?? []).flatMap((r, i): Array<Layout.Rule> => {
    if (STACKED.includes(r)) return picked.engine === Compose.layered ? [stack(r)] : []
    // The author's, by its place; a form's own is met where it can be, and said nowhere.
    const out: Layout.Rule = r._tag === "Pin"
      ? { ...r, part: keyOf(r.part) }
      : r._tag === "Gap"
      ? { ...r, from: keyOf(r.from), to: keyOf(r.to) }
      : r._tag === "Port"
      ? { ...r, lines: targets(r.lines) }
      : r._tag === "Group"
      ? { ...r, group: keyOf(r.group) }
      : { ...r, targets: targets(r.targets) }
    ruleAt.set(out, i)
    return [out]
  })
  // A Size rule sizes a node's box as drawn and placed (the card a page measured, `Board.resize`).
  for (const r of rules) {
    if (r._tag !== "Size" || !isList(r.targets)) continue
    for (const n of nodes) {
      if (!r.targets.includes(n.key)) continue
      n.w = Math.max(r.width ?? n.w, r.minWidth ?? 0)
      n.h = r.height ?? (r.aspect === undefined ? n.h : n.w / r.aspect)
    }
  }
  const nudges = (settings.rules ?? []).flatMap((r, i) =>
    r._tag === "Nudge" ? [{ i, dx: (r.dx ?? 0) * em, dy: (r.dy ?? 0) * em, keys: targets(r.targets) }] : []
  )
  // A line's label rides the engine's half rank; end labels widen that room along the line, one at each end.
  const labelRoom = (e: (typeof edges)[number]) => {
    const ends = [e.fromText, e.toText].flatMap((t) => (t === undefined ? [] : [(tb ? t.height : t.width) + 12]))
    if (e.text === undefined && ends.length === 0) return {}
    const [w, h, more] = [(e.text?.width ?? 0) + 8, (e.text?.height ?? 0) + 4, 2 * Math.max(0, ...ends)]
    return { label: tb ? { width: Math.max(1, w), height: h + more } : { width: w + more, height: Math.max(1, h) } }
  }
  const margin = room !== undefined && room < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  const t = m.type.title
  const titleFont = { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: t.weight }
  const title = spec.title === undefined || spec.title === ""
    ? undefined
    : measure(spec.title, titleFont, Math.max(wrap, (room ?? 800) - 2 * margin))
  const top = margin + (title === undefined ? 0 : title.height + 12)
  const nudged = new Set(nudges.flatMap((r) => r.keys))
  const previous = recalled(context.previous, [...nodes, ...groups], nudged, { x: margin, y: top })
  const graph: Layout.Graph = {
    direction: settings.direction ?? "TB",
    nodes: nodes.map((n) => ({ id: n.key, width: n.w, height: n.h, group: n.group })),
    edges: edges.map((e) => ({
      id: e.key,
      from: e.from,
      to: e.to,
      ...labelRoom(e),
      ...(e.length === undefined ? {} : { minlen: e.length })
    })),
    groups: groups.map((g) => ({
      id: g.key,
      parent: g.parent,
      padding: spec.narrow !== undefined ? 4 : m.space.groupPadding / 2 + 4,
      ...(g.text === undefined ? {} : { label: { width: g.text.width + 12 + icon(g), height: g.text.height + 4 } })
    })),
    rules,
    form: undefined,
    ...(previous !== undefined && { previous })
  }
  // An author's spacing is held between none and 1,000 px: past that a layout's sums leave the finite numbers.
  const gap = (v: number | undefined, or: number) => Math.min(Math.max(v ?? or, 0), 1000)
  const spacing = { node: gap(settings.spacing?.node, 24), rank: gap(settings.spacing?.rank, 48), edge: 12 }
  // dprint-ignore
  return { spec, look, m, room, settings, rail, tb, wrap, measure, unit, problems, say, nodes, edges, groups, numbered, edgeFont, nudges, graph, picked, spacing, margin, titleFont, title, top, pathOf, ruleAt }
}
type Prep = ReturnType<typeof prepare>
export type Prepared = Prep
/** What a type settles once its parts are measured, before layout: sizes to grow nodes to, and rules by part key. */
export interface Arranged {
  readonly sizes?: ReadonlyMap<string, readonly [number, number]> | undefined
  readonly rules?: ReadonlyArray<Layout.Rule> | undefined
}
/** Each node grown to at least the size `a` gives it, and `a`'s rules ahead of the author's. */
const arranged = (p: Prep, a: Arranged): Prep => {
  const nodes = p.nodes.map((n) => {
    const [w, h] = a.sizes?.get(n.key) ?? [0, 0]
    return w > n.w || h > n.h ? { ...n, w: Math.max(n.w, w), h: Math.max(n.h, h) } : n
  })
  const sized = p.graph.nodes.map((g, i) => ({ ...g, width: nodes[i]?.w ?? g.width, height: nodes[i]?.h ?? g.height }))
  return { ...p, nodes, graph: { ...p.graph, nodes: sized, rules: [...(a.rules ?? []), ...p.graph.rules] } }
}

/**
 * The engine's places from the margin and below the title, nudged, with repeated pairs bowed apart and line ends
 * clipped to non-rectangular outlines.
 */
const place = (p: Prep, placed: Layout.Placed) => {
  const { nodes, edges, groups, pathOf, margin: ox, top: oy } = p
  const shift = (q: number, i: number) => q + (i % 2 === 0 ? ox : oy)
  const x = Float64Array.from(placed.x, (q) => q + ox)
  const y = Float64Array.from(placed.y, (q) => q + oy)
  const labels = Float64Array.from(placed.labels ?? [], shift)
  const index = new Map(nodes.map((n, i) => [n.key, i] as const))
  const gIndex = new Map(groups.map((g, i) => [g.key, i] as const))
  const moveEnd = (r: Array<number>, js: ReadonlyArray<number>, dx: number, dy: number) => {
    for (const j of js) {
      r[j] = v(r, j) + dx
      r[j + 1] = v(r, j + 1) + dy
    }
  }
  // A square line that meets a figure from the side meets the figure, not the box its words widen: at its middle.
  // (A curve that did would cut across the words under it.)
  const square = (p.settings.routes ?? p.m.curve) === "orthogonal"
  const meet = (r: Array<number>, end: boolean, key: string): Array<number> => {
    const i = index.get(key) ?? -1
    const n = nodes[i]
    const [j, k] = end ? [r.length - 2, r.length - 4] : [0, 2]
    const side = !square || n?.figure === undefined || n.label === "" || r.length < 8 ? undefined : n.figure
    if (side === undefined || !across(v(r, k), v(r, k + 1), v(r, j), v(r, j + 1))) return r
    const at = v(x, i) + (Math.sign(v(r, j) - v(x, i)) * side[0]) / 2
    moveEnd(r, [j, k], at - v(r, j), v(y, i) - (n?.h ?? 0) / 2 + side[1] / 2 - v(r, j + 1))
    return r
  }
  const routes = placed.routes.map((r, k) =>
    restyle(
      meet(meet(Array.from(r, shift), false, edges[k]?.from ?? ""), true, edges[k]?.to ?? ""),
      p.settings.routes ?? p.m.curve,
      edges[k]?.from === edges[k]?.to || p.tb
    )
  )
  // Nudge, in em, after layout (no engine applies it): nodes move with their lines' ends, labels move alone.
  for (const { dx, dy, keys } of p.nudges) {
    for (const key of keys) {
      const i = index.get(key)
      if (i !== undefined) {
        x[i] = v(x, i) + dx
        y[i] = v(y, i) + dy
      }
      edges.forEach((e, k) => {
        const r = routes[k] ?? []
        if (e.key === key) {
          labels[k * 2] = v(labels, k * 2) + dx
          labels[k * 2 + 1] = v(labels, k * 2 + 1) + dy
        }
        if (r.length < 4) return
        if (e.from === key) moveEnd(r, [0, 2], dx, dy)
        if (e.to === key) moveEnd(r, [r.length - 4, r.length - 2], dx, dy)
      })
    }
  }
  const boxOf = (key: string): Box | undefined => {
    const i = index.get(key)
    const n = i === undefined ? undefined : nodes[i]
    if (i !== undefined && n !== undefined) return [v(x, i) - n.w / 2, v(y, i) - n.h / 2, n.w, n.h]
    const g = gIndex.get(key)
    const G = placed.groups
    return g === undefined ? undefined : [v(G, g * 4) + ox, v(G, g * 4 + 1) + oy, v(G, g * 4 + 2), v(G, g * 4 + 3)]
  }
  // A repeated pair bows aside so each line shows, and gets its own label place.
  // Only a line the engine laid over an earlier one of its pair (straight-line engines) moves.
  const pairs = new Map<string, Array<Pt>>()
  const lone = (k: number, e = edges[k], r = routes[k]) =>
    r === undefined || r.length < 8 || e === undefined || e.from === e.to ? undefined : [e.from, e.to].sort().join(" ")
  // A pair's middles are found only when it is repeated: seen at an earlier line.
  const [seen, repeated] = [new Set<string>(), new Set<string>()]
  for (let k = 0; k < edges.length; k++) {
    const pair = lone(k)
    if (pair !== undefined) (seen.has(pair) ? repeated : seen).add(pair)
  }
  edges.forEach((_, k) => {
    const [r, pair] = [routes[k], lone(k)]
    if (r === undefined || pair === undefined || !repeated.has(pair)) return
    const mids = pairs.get(pair) ?? []
    const [mx, my] = along(r, 0.5)
    const n = mids.filter(([qx, qy]) => Math.hypot(qx - mx, qy - my) < 6).length
    pairs.set(pair, [...mids, [mx, my]])
    if (n === 0) return
    const [ax, ay, bx, by] = [v(r, 0), v(r, 1), v(r, r.length - 2), v(r, r.length - 1)]
    const len = Math.hypot(bx - ax, by - ay) || 1
    const off = Math.ceil(n / 2) * 14 * (n % 2 === 1 ? 1 : -1)
    for (let j = 2; j < r.length - 2; j += 2) {
      r[j] = v(r, j) + (-(by - ay) / len) * off
      r[j + 1] = v(r, j + 1) + ((bx - ax) / len) * off
    }
    labels[k * 2] = NaN
  })
  // Ends on the outline: a line meeting a non-rectangular shape stops at its border.
  const outlines = new Map<number, Array<number> | undefined>()
  const outlineOf = (i: number) => (outlines.has(i) ? outlines.get(i) : outlines.set(i, shapeOf(i)).get(i))
  const shapeOf = (i: number) => {
    const n = nodes[i]
    // A figure with words ends its lines at its box; one without (a junction's dot) at its outline.
    if (n === undefined || SQUARE.includes(n.shape) || DOTS.includes(n.shape) || (n.figure && n.label !== "")) {
      return undefined
    }
    const d = n.shape === "circle" || n.shape === "dbl-circ" ? CIRCLE : pathOf(n.shape)
    const pts = once(FLAT, d, () => flatten(once(PARSED, d, parse)[0]?.points ?? []))
    const [bx, by] = [v(x, i) - n.w / 2, v(y, i) - n.h / 2]
    return pts.map((q, j) => (j % 2 === 0 ? bx + q * n.w : by + q * n.h))
  }
  const clip = (r: Array<number>, end: boolean, key: string) => {
    const i = index.get(key)
    const poly = i === undefined ? undefined : outlineOf(i)
    if (poly === undefined || i === undefined || r.length < 4) return
    const [ex, ey] = end ? [v(r, r.length - 2), v(r, r.length - 1)] : [v(r, 0), v(r, 1)]
    const [cx, cy] = [v(x, i), v(y, i)]
    let best = Infinity
    for (let j = 0; j + 3 < poly.length; j += 2) {
      const [ax, ay, bx, by] = [v(poly, j), v(poly, j + 1), v(poly, j + 2), v(poly, j + 3)]
      const den = (ex - cx) * (by - ay) - (ey - cy) * (bx - ax)
      if (den === 0) continue
      const t = ((ax - cx) * (by - ay) - (ay - cy) * (bx - ax)) / den
      const u = ((ax - cx) * (ey - cy) - (ay - cy) * (ex - cx)) / den
      if (u >= 0 && u <= 1 && t > 0 && t < best) best = t
    }
    if (best === Infinity || best >= 1) return
    moveEnd(r, end ? [r.length - 2, r.length - 4] : [0, 2], (cx + (ex - cx) * best) - ex, (cy + (ey - cy) * best) - ey)
  }
  return { placed, x, y, labels, routes, boxOf, clip }
}
type Placed = ReturnType<typeof place>

/** Marks painted under the labels (`marks`), labels and their backings (`late`), and boxes labels keep clear of. */
interface Canvas {
  readonly marks: Array<Scene.Mark>
  readonly late: Array<Scene.Mark>
  readonly blocked: Array<Box>
}

/** Groups outermost first, with captions; then lines and their ends. */
const paintGroupsAndLines = (p: Prep, at: Placed, c: Canvas) => {
  const { m, look, spec, groups, edges } = p
  const depth = (g: GroupSpec): number =>
    g.parent === undefined ? 0 : 1 + depth(spec.groups.find((q) => q.key === g.parent) ?? { ...g, parent: undefined })
  for (const g of [...groups].sort((a, b) => depth(a) - depth(b))) {
    const b = at.boxOf(g.key)
    if (g.s.hidden === true) continue
    if (b === undefined || !(b[2] > 0)) {
      p.say("omitted", g.key, `the group ${g.id} holds nothing; it is not drawn`)
      continue
    }
    // A group inside a group takes the next tint, so the inner box shows.
    const tint = g.s.fill ?? (depth(g) % 2 === 0 ? "subtle" : "muted")
    const edge = g.s.stroke === undefined ? {} : { stroke: g.s.stroke, strokeWidth: strokeOf(m, g.s, m.stroke.border) }
    // A group with no caption is named by its id, as a node with no label is.
    const box = rect(g.key, g.key, "group", b, { fill: tint, ...edge }, m.radius.group)
    c.marks.push(g.text === undefined ? { ...box, label: g.id } : box)
    if (g.text === undefined) continue
    const [ink, h, wide] = [g.s.color ?? "text2", g.text.height, g.text.width + icon(g)]
    // The caption starts at the left, or after the lines that pass down through its corner.
    const passing = at.routes.flatMap((r) => {
      const xs: Array<number> = []
      for (let i = 0; i + 7 < r.length; i += 6) {
        for (let t = 0; t <= 1; t += 0.125) {
          const [qx, qy] = bezier(r, i, t)
          if (qx > b[0] && qx < b[0] + b[2] && qy > b[1] && qy < b[1] + h + 8) xs.push(qx)
        }
      }
      return xs
    }).sort((p, q) => p - q)
    let start = b[0] + 8
    for (const q of [...passing, b[0] + b[2] - 4]) {
      if (q - 6 - start >= wide) break
      start = Math.max(start, q + 6)
    }
    if (start + wide > b[0] + b[2] - 4) start = b[0] + 8
    const cap: Box = [start + icon(g), b[1] + 4, g.text.width, h]
    c.blocked.push([start, cap[1], wide, h])
    for (const [j, sub] of (g.icon === undefined ? [] : p.unit(g.icon)).entries()) {
      const points = sub.points.map((q, k) => (k % 2 === 0 ? start + q * h : cap[1] + q * h))
      c.late.push(
        path(`${g.key}#icon${j}`, g.key, "decoration", { points, closed: false }, { stroke: ink, fill: "none" })
      )
    }
    const caption = textAt(`${g.key}#label`, g.key, g.text, g.font, cap[0], cap[1], ink)
    c.late.push(rect(`${g.key}#back`, g.key, "label", [cap[0] - 2, cap[1], cap[2] + 4, cap[3]], { fill: tint }))
    c.late.push({ ...caption, anchor: "start" })
  }
  edges.forEach((e, k) => {
    const r = at.routes[k] ?? []
    if (e.line === "invisible" || e.s.hidden === true) return
    if (r.length < 4) {
      p.say("omitted", e.key, `the engine gave the line ${e.id} no route; it is not drawn`)
      return
    }
    at.clip(r, true, e.to)
    at.clip(r, false, e.from)
    const w = strokeOf(m, e.s, e.line === "thick" ? m.stroke.emphasis * 1.5 : m.stroke.edge)
    const color = e.s.stroke ?? "edge"
    const ends: Array<Scene.Mark> = []
    for (const [end, name] of [[true, e.s.head ?? e.head], [false, e.s.tail ?? e.tail]] as const) {
      const def = name === "none" ? undefined : own(look.markers, name) ?? look.markers["arrow"]
      if (def === undefined) continue
      if (own(look.markers, name) === undefined) {
        p.say("unknown-marker", e.key, `the line end ${name} is not in the look; drawn as an arrow`)
      }
      const len = Math.min(24, Math.max(0, def.size ?? 6)) * Math.max(1, w * 0.8)
      const [tx, ty] = tangent(r, end)
      const [ex, ey] = end ? [v(r, r.length - 2), v(r, r.length - 1)] : [v(r, 0), v(r, 1)]
      for (const [j, sub] of once(PARSED, def.path, parse).entries()) {
        const pts = sub.points.map((q, i) => {
          const [u, s] = i % 2 === 0 ? [q, v(sub.points, i + 1)] : [v(sub.points, i - 1), q]
          const [a, b] = [(u - 1) * len, (s - 0.5) * len]
          return i % 2 === 0 ? ex + tx * a - ty * b : ey + ty * a + tx * b
        })
        // An unfilled closed end (a hollow triangle or diamond) is backed by the canvas, so the line stops at it.
        const filled = def.filled !== false && sub.closed
        const ink = filled ? { fill: color } : { fill: sub.closed ? "canvas" : "none", stroke: color, strokeWidth: w }
        ends.push(
          path(`${e.key}#${end ? "head" : "tail"}${j}`, e.part, "edge", { points: pts, closed: sub.closed }, ink)
        )
      }
      if (def.filled !== false) shorten(r, end, len * 0.8)
    }
    const dash = e.s.dash ?? (e.line === "dotted" ? [3 * w, 2.5 * w] : undefined)
    const fade = e.s.opacity === undefined ? {} : { opacity: e.s.opacity }
    const ink = { fill: "none", stroke: color, strokeWidth: w, ...(dash && { dash }), ...fade }
    c.marks.push(path(e.key, e.part, "edge", { points: r, closed: false }, ink), ...ends)
  })
}

/** Nodes: outline, details and label. */
const paintNodes = (p: Prep, at: Placed, c: Canvas) => {
  const { m, look, unit, rail } = p
  const { x, y } = at
  p.nodes.forEach((n, i) => {
    const [bx, by] = [v(x, i) - n.w / 2, v(y, i) - n.h / 2]
    c.blocked.push([bx, by, n.w, n.h])
    if (n.s.hidden === true) return
    const paint: Scene.Paint = {
      fill: n.s.fill ?? (n.shape === "f-circ" ? "strong" : "surface"),
      stroke: n.s.stroke ?? (n.shape === "diamond" ? "strong" : "border"),
      strokeWidth: strokeOf(m, n.s, n.shape === "diamond" ? m.stroke.edge : m.stroke.border),
      ...(n.s.dash === undefined ? {} : { dash: n.s.dash }),
      ...(n.s.opacity === undefined ? {} : { opacity: n.s.opacity })
    }
    const detail = { fill: "none", stroke: paint.stroke, strokeWidth: paint.strokeWidth }
    const base = { role: "node" as const, part: n.key, paint, ...(n.link === undefined ? {} : { link: n.link }) }
    const ring = (id: string, cx: number, cy: number, r: number, over: Partial<Scene.Paint> = {}): Scene.Mark => {
      const role = id === n.key ? "node" : "decoration"
      return { ...base, _tag: "Ellipse", id, role, cx, cy, rx: r, ry: r, paint: { ...paint, ...over } }
    }
    // The look's outline for the shape in a box; later subpaths are stroked details.
    const outline = ([ox, oy, ow, oh]: Box) => {
      const open = (own(look.shapes, n.shape)?.path ?? "").startsWith("!")
      unit(n.shape).forEach((sub, j) => {
        const points = sub.points.map((q, k) => (k % 2 === 0 ? ox + q * ow : oy + q * oh))
        const fill = j === 0 && !open && sub.closed
        const id = j === 0 ? n.key : `${n.key}#${j}`
        c.marks.push({
          ...base,
          ...path(id, n.key, j === 0 ? "node" : "decoration", { points, closed: fill }, fill ? paint : detail)
        })
      })
    }
    if (n.shape === "rail") {
      c.marks.push(ring(n.key, bx + 10, by + 10, 5, { fill: n.s.fill ?? "edge", stroke: "canvas" }))
    } else if (n.figure !== undefined) outline([v(x, i) - n.figure[0] / 2, by, n.figure[0], n.figure[1]])
    else if (DOTS.includes(n.shape)) {
      if (!NATIVE.includes(n.shape)) outline([v(x, i) - 9, by + 1, 18, 18])
      else c.marks.push(ring(n.key, v(x, i), by + 10, 9, n.shape === "sm-circ" ? { fill: n.s.fill ?? "strong" } : {}))
      if (n.shape === "fr-circ") {
        c.marks.push(ring(`${n.key}#inner`, v(x, i), by + 10, 5, { fill: n.s.stroke ?? "strong", stroke: "none" }))
      }
    } else if (n.shape === "circle" || n.shape === "dbl-circ") {
      const r = Math.min(n.w, n.h) / 2
      c.marks.push(ring(n.key, v(x, i), v(y, i), r))
      if (n.shape === "dbl-circ") c.marks.push(ring(`${n.key}#inner`, v(x, i), v(y, i), r - 4, { fill: "none" }))
    } else if (n.shape === "text") {
      c.marks.push({ ...base, ...rect(n.key, n.key, "node", [bx, by, n.w, n.h], { fill: "canvas", stroke: "none" }) })
    } else if (NATIVE.includes(n.shape)) {
      const radius = n.shape === "stadium" ? n.h / 2 : n.shape === "round" ? m.radius.group : m.radius.bar
      c.marks.push({ ...base, ...rect(n.key, n.key, "node", [bx, by, n.w, n.h], paint, radius) })
    } else outline([bx, by, n.w, n.h])
    // `ink` on a fill the author chose: the paint picks the look's text that reads on it, in each scheme. The rail form
    // draws no fill behind the label.
    const ink = rail && n.s.fill !== undefined ? "text" : n.s.color ?? (n.s.fill === undefined ? "text" : "ink")
    const top = rail
      ? by + (n.h - n.text.height) / 2
      : by + (DOTS.includes(n.shape) ? 24 : n.figure === undefined ? n.cy * n.h - n.text.height / 2 : n.figure[1] + 4)
    const cx = rail ? bx + 24 + n.text.width / 2 : bx + n.cx * n.w
    if (n.label !== "") c.late.push(textAt(`${n.key}#label`, n.key, n.text, n.font, cx, top, ink))
    // Compartments: a rule above each, its rows' cells in columns from the left padding.
    let y0 = by + n.head
    n.rows?.forEach((sec, k) => {
      const rule = [bx, y0]
      Scenes.line(rule, bx + n.w, y0)
      c.marks.push(path(`${n.key}#rule${k}`, n.key, "decoration", { points: rule, closed: false }, detail))
      let ry = y0 + 4
      sec.forEach((row, j) => {
        let rx = bx + m.space.nodePadding[1]
        row.forEach((t, q) => {
          c.late.push({ ...textAt(`${n.key}#${k}.${j}.${q}`, n.key, t, n.rowFont, rx, ry, ink), anchor: "start" })
          rx += (n.cols[q] ?? 0) + m.font.size
        })
        ry += Math.max(0, ...row.map((t) => t.height))
      })
      y0 += n.bands[k] ?? 0
    })
  })
}

/** Edge labels: the engine's place first, then along the line and beside it, clear of nodes and each other. */
const placeLabels = (p: Prep, at: Placed, c: Canvas) => {
  const placedLabels: Array<Box> = []
  const free = (b: Box) => !c.blocked.some((o) => hits(b, o)) && !placedLabels.some((o) => hits(b, o))
  // End labels first, beside the line and its end mark, on whichever side is clear; the line's label then keeps
  // clear of them.
  p.edges.forEach((e, k) => {
    const r = at.routes[k] ?? []
    for (const [end, t] of [[false, e.fromText], [true, e.toText]] as const) {
      if (t === undefined || e.s.hidden === true || r.length < 4) continue
      const [w, h] = [t.width + 6, t.height + 2]
      const [tx, ty] = tangent(r, end)
      const [ex, ey] = end ? [v(r, r.length - 2), v(r, r.length - 1)] : [v(r, 0), v(r, 1)]
      const flat = Math.abs(tx) > Math.abs(ty)
      const boxes = [4, 16, 30].flatMap((d) =>
        [1, -1].map((side): Box => {
          const [along, off] = [d + (flat ? w : h) / 2, side * ((flat ? h : w) / 2 + 8)]
          return [ex - tx * along - ty * off - w / 2, ey - ty * along + tx * off - h / 2, w, h]
        })
      )
      const box = boxes.find(free) ?? boxes[0] ?? [ex, ey, w, h]
      placedLabels.push(box)
      const id = `${e.key}#${end ? "to" : "from"}`
      const label = textAt(id, e.part, t, e.font, box[0] + w / 2, box[1] + 1)
      c.late.push(rect(`${id}-back`, e.part, "label", box, { fill: "canvas" }, 3), label)
    }
  })
  p.edges.forEach((e, k) => {
    const r = at.routes[k] ?? []
    if (e.text === undefined || e.s.hidden === true || r.length < 4) return
    const [w, h] = [e.text.width + 8, e.text.height + 4]
    const tries: Array<Pt> = Number.isNaN(v(at.labels, k * 2)) || at.labels.length <= k * 2
      ? []
      : [[v(at.labels, k * 2), v(at.labels, k * 2 + 1)]]
    const loop = e.from === e.to
    for (const t of loop ? [0.5] : [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const [px, py] = along(r, t)
      // A loop's normal points out of it, from the middle of its ends through its own middle: the label beside it.
      const [ox, oy] = tangent([(v(r, 0) + v(r, r.length - 2)) / 2, (v(r, 1) + v(r, r.length - 1)) / 2, px, py], true)
      const [tx, ty] = loop ? [oy, -ox] : tangent(r, true)
      const side = Math.abs(tx) > Math.abs(ty) ? h / 2 + 4 : w / 2 + 6
      tries.push([px, py], [px - ty * side, py + tx * side], [px + ty * side, py - tx * side])
    }
    const boxAt = (q: Pt): Box => [q[0] - w / 2, q[1] - h / 2, w, h]
    const clear = (q: Pt) => free(boxAt(q))
    // Crowded (a rail's short segment, a bundle of lines): side by side from the first place, then below it.
    const [fx, fy] = tries[0] ?? [0, 0]
    for (let s = 1; s <= 8; s++) tries.push([fx + s * (w + 4), fy], [fx, fy + s * (h + 2)])
    const q = tries.find(clear) ?? tries[0] ?? [0, 0]
    const box = boxAt(q)
    placedLabels.push(box)
    const label = textAt(`${e.key}#label`, e.part, e.text, e.font, q[0], box[1] + 2)
    c.late.push(rect(`${e.key}#back`, e.part, "label", box, { fill: "canvas" }, 3), label)
  })
}

/** What a drawing's margins give when it passes its room by rounding: its parts' sizes are whole pixels. */
const ROUNDING = 2

/** The frame: the title above, the notes below, points and problems; a mark past the margin shifts everything. */
const frame = (p: Prep, at: Placed, c: Canvas): Scene.Scene => {
  const { room, spec, wrap, measure, margin, titleFont, title, top } = p
  const placed = at.placed
  const all = [...c.marks, ...c.late]
  // Painted from the margin: only a mark the engine's box does not hold (a loop, a head, a label) moves the rest.
  const bounds = all.length === 0 ? { x: margin, y: top, width: 0, height: 0 } : Scenes.bounds(all)
  const [dx, dy] = [Math.max(0, margin - bounds.x), Math.max(0, top - bounds.y)]
  let width = Math.max(placed.width + margin, bounds.x + bounds.width) + dx + margin
  let bottom = Math.max(placed.height + top, bounds.y + bounds.height) + dy
  const out = dx === 0 && dy === 0
    ? all
    : [...Scenes.translate({ ...Scenes.empty(0, 0), marks: all }, { x: dx, y: dy }).marks]
  if (title !== undefined) {
    width = Math.max(width, title.width + 2 * margin)
    out.unshift({
      ...textAt("title", "", title, titleFont, margin, margin),
      role: "title",
      anchor: "start",
      part: undefined
    })
  }
  p.numbered.forEach((e, n) => {
    const font = p.edgeFont(e)
    const box = measure(`${n + 1}  ${e.label ?? ""}`, font, Math.max(wrap, (room ?? 800) - 2 * margin))
    out.push({
      ...textAt(`${e.key}#note`, e.part ?? e.key, box, font, margin, bottom + 8),
      role: "note",
      anchor: "start"
    })
    bottom += box.height + 8
    width = Math.max(width, box.width + 2 * margin)
  })
  // A drawing past its room by no more than ROUNDING (its parts' sizes rounded up to whole pixels) takes the excess
  // from its margins: rounding never passes the room, so it never scales a drawing. Past that, the ladder tightens.
  const give = room !== undefined && width > room && width - room <= ROUNDING ? (width - room) / 2 : 0
  const marks = give === 0
    ? out
    : [...Scenes.translate({ ...Scenes.empty(0, 0), marks: out }, { x: -give, y: 0 }).marks]
  width -= 2 * give
  const points: Record<string, Scene.Point> = { center: { x: width / 2, y: (bottom + margin) / 2 } }
  p.nodes.forEach((n, i) => {
    points[n.key] = { x: v(at.x, i) + dx - give, y: v(at.y, i) + dy }
  })
  // A rule at its index among the author's (the type's own, `arrange`'s, and a form's have none).
  const ruleAt = (r: Layout.Rule | undefined) => {
    const i = r === undefined ? undefined : p.ruleAt.get(r)
    return i === undefined || i < 0 ? "/layout/rules" : `/layout/rules/${i}`
  }
  const form = (r: Layout.Rule | undefined) => r !== undefined && p.ruleAt.get(r) === -1
  const unmet = placed.unmet.flatMap((r): Array<Problem.Problem> => {
    if (form(r)) return []
    return [{
      code: "unmet",
      severity: "warning",
      at: ruleAt(r),
      message: `the engine could not meet a ${r._tag} rule`
    }]
  })
  // The composer's, at the graph's rules: moved to the author's.
  const authored = (at: string) => at.replace(/^\/layout\/rules\/(\d+)/, (_, i) => ruleAt(p.graph.rules[Number(i)]))
  const graphRule = (at: string) => p.graph.rules[Number(/^\/layout\/rules\/(\d+)/.exec(at)?.[1] ?? NaN)]
  const composed = (placed.problems ?? []).filter((q) => !form(graphRule(q.at))).map((q): Problem.Problem => ({
    ...q,
    at: authored(q.at),
    ...(q.related && { related: q.related.map(authored) }),
    ...(q.fix && { fix: q.fix.map((op) => ({ ...op, path: authored(op.path) })) })
  }))
  // A nudge moves nodes and line labels: a group it names stays where it is, said.
  const still = p.nudges.flatMap(({ i, keys }): Array<Problem.Problem> =>
    keys.some((k) => p.groups.some((g) => g.key === k))
      ? [{ code: "unmet", severity: "warning", at: `/layout/rules/${i}`, message: "a nudge moves no group" }]
      : []
  )
  const layout = [...p.picked.problems, ...composed, ...unmet, ...still].filter((q, i, all) =>
    all.findIndex((o) => o.code === q.code && o.at === q.at) === i
  )
  const base = Scenes.empty(width, bottom + margin)
  return {
    ...base,
    type: spec.type,
    title: spec.title ?? "",
    description: spec.description,
    marks,
    engine: p.picked.engine.name,
    layout,
    points,
    fit: { ...base.fit, problems: p.problems }
  }
}

/**
 * Draws a graph spec: measure and size, lay out as one resumable run, place, paint, frame. `arrange` sees the
 * measured parts and the engine picked, and may grow nodes and add rules before layout (block's cells). `prepared`:
 * the spec already measured in this context, as a form's `needs` measured it.
 */
export const draw = (
  spec: Spec,
  context: Diagram.Context,
  arrange?: (p: Prepared) => Arranged,
  prepared?: Prepared
): Run.Run<Scene.Scene> => {
  const first = prepared ?? prepare(spec, context)
  const p = arrange === undefined ? first : arranged(first, arrange(first))
  return Run.map(p.picked.engine.run(p.graph, p.spacing), (placed) => {
    const at = place(p, placed)
    const c: Canvas = { marks: [], late: [], blocked: [] }
    paintGroupsAndLines(p, at, c)
    paintNodes(p, at, c)
    placeLabels(p, at, c)
    return frame(p, at, c)
  })
}

/**
 * The stacked form's rules, known by identity: `prepare` gives the order every node and group, sources first, and
 * the align every group and every node the author did not pin across; with an engine other than layered, they are
 * left out.
 */
const STACKED: ReadonlyArray<Layout.Rule> = [{ _tag: "Order", targets: [], axis: "flow" }, {
  _tag: "Align",
  targets: [],
  axis: "x"
}]

/**
 * A graph's forms, each filling only what the author left unset: tall, wide, narrow (labels as notes), and stacked
 * (as narrow, one box a row in one column, groups one under another in it, a line past the next box routed beside
 * the column) where boxes side by side would scroll.
 */
export const forms: ReadonlyArray<Fit.Form<unknown>> = [
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }) },
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }) },
  { name: "stacked", settings: () => ({ direction: "TB", edgeLabels: "notes", rules: STACKED }) }
]

/**
 * A graph's engines: layered first (the default), then manual. Grid is the host's to offer by name
 * (`Layout.provide([Layout.grid])`) for a model that names it, so a class diagram never loads it; the types that run
 * it (architecture, block, c4, swimlane, flowchart) list it themselves.
 */
export const engines: ReadonlyArray<Layout.Engine> = [Compose.layered, Compose.manual]

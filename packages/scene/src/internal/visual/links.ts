/**
 * Links drawn in Stage 2: each connector's route rubber-banded to where its ends are now, its label set along it
 * (Fletcher's `labelPos`, `labelSide`, `labelSep`), a gap cut under it where it crosses others; each callout's content
 * centred on its anchor with a leader to its target.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Look from "../look/lookTypes.ts"
import * as Ids from "../scene/ids.ts"
import { ID, one, polyline, times } from "../scene/outline.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import * as Anchors from "./anchors.ts"
import { reach, unit } from "./arrange.ts"
import type { Laid } from "./laid.ts"
import { paintOf } from "./leaf.ts"
import { marked } from "./markers.ts"
import type * as N from "./node.ts"
import { band, cutEnds } from "./route.ts"
import type { EvaluateOptions, Ref } from "./visualTypes.ts"

type Point = Scene.Point

/** Where every node is at rest, and the maps of those posed. */
export interface Live {
  readonly boxes: Map<Laid, Scene.Box>
  readonly matrices: Map<Laid, Scene.Matrix>
}

/** A link met on the way down, drawn once every node is placed. */
export interface Drawn {
  readonly l: Laid
  readonly group: string | undefined
  /** The map of the frame the link is drawn in (the poses of the groups around it): none when nothing poses them. */
  readonly frame: Scene.Matrix | undefined
}

/** Where marks go, and the ids the tree gives, which a mark drawn beside a node's own steps aside from. */
export interface Sink {
  readonly marks: Array<Scene.Mark>
  readonly live: Live
  readonly taken: ReadonlySet<string>
}

/** Marks drawn beside a node's own (its markers), each under the id `Ids.apart` gives it. */
export const beside = (taken: ReadonlySet<string>, marks: ReadonlyArray<Scene.Mark>): ReadonlyArray<Scene.Mark> =>
  Array.map(marks, (m) => {
    const id = Ids.apart(taken, m.id)
    return id === m.id ? m : { ...m, id }
  })

/** Draws a subtree with its top-left at a point, in a group whose frame has the given map. */
export type VisitAt<S extends Sink> = (
  l: Laid,
  x: number,
  y: number,
  group: string | undefined,
  frame: Scene.Matrix | undefined,
  o: EvaluateOptions,
  out: S
) => void

/**
 * A node as anchors see it from a frame, where it is now: its map is the scene's (every pose above it) taken back
 * through the frame's inverse, so a link drawn in a posed group finds its ends in the group's own coordinates and the
 * group's pose, applied when the scene is drawn, puts them on the nodes once.
 */
export const targetOf = (live: Live, l: Laid, back?: Scene.Matrix): Anchors.Target => {
  const own = live.matrices.get(l)
  return {
    box: live.boxes.get(l) ?? { x: 0, y: 0, width: 0, height: 0 },
    shape: Anchors.shapeOf(l),
    matrix: back === undefined ? own : times(back, own ?? ID)
  }
}

const lookupIn = (live: Live, d: Drawn) => {
  const back = d.frame === undefined ? undefined : Anchors.invert(d.frame)
  return (ref: Ref): Anchors.Target => {
    const t = d.l.targets?.get(ref.id)
    return t === undefined
      ? { box: { x: 0, y: 0, width: 0, height: 0 }, shape: { _tag: "Box" } }
      : targetOf(live, t, back)
  }
}

const cubicAt = (p: ReadonlyArray<Point>, t: number): Point => {
  const a = p[0]
  const b = p[1]
  const c = p[2]
  const d = p[3]
  if (a === undefined || b === undefined || c === undefined || d === undefined) return a ?? { x: 0, y: 0 }
  const u = 1 - t
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y
  }
}

/** A route as a polyline: a curve sampled. */
const samples = (pts: ReadonlyArray<Point>, curved: boolean): ReadonlyArray<Point> =>
  curved ? Array.makeBy(25, (i) => cubicAt(pts, i / 24)) : pts

/** The point at a share of a polyline's length, and the direction there. */
export const along = (pts: ReadonlyArray<Point>, share: number): { readonly at: Point; readonly dir: Point } => {
  const lengths = Array.makeBy(Number.max(0, pts.length - 1), (i) => {
    const a = pts[i]
    const b = pts[i + 1]
    return a === undefined || b === undefined ? 0 : Math.hypot(b.x - a.x, b.y - a.y)
  })
  const total = Number.sumAll(lengths)
  let left = Number.clamp(share, { minimum: 0, maximum: 1 }) * total
  for (let i = 0; i < lengths.length; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const len = lengths[i] ?? 0
    if (a === undefined || b === undefined) continue
    if (left <= len || i === lengths.length - 1) {
      const t = len === 0 ? 0 : Number.min(1, left / len)
      const [ux, uy] = unit({ x: b.x - a.x, y: b.y - a.y })
      return { at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, dir: { x: ux, y: uy } }
    }
    left -= len
  }
  return { at: pts[0] ?? { x: 0, y: 0 }, dir: { x: 1, y: 0 } }
}

const outlineOf = (pts: ReadonlyArray<Point>, curved: boolean): Scene.Outline =>
  curved && pts.length === 4 ? one(Array.flatMap(pts, (p) => [p.x, p.y]), false) : polyline(pts)

const ends = (arrow: N.ConnectNode["options"]["arrow"], o: N.ConnectNode["options"]) => {
  const a = arrow ?? "end"
  const head = o.head ?? (a === "end" || a === "both" ? "arrow" : undefined)
  const tail = o.tail ?? (a === "start" || a === "both" ? "arrow" : undefined)
  return { ...(head === undefined ? {} : { head }), ...(tail === undefined ? {} : { tail }) }
}

/** A line's path and its end markers. */
const stroked = (
  out: Sink,
  id: string,
  outline: Scene.Outline,
  paint: Scene.Paint,
  marks: { readonly head?: string | undefined; readonly tail?: string | undefined },
  look: Look.Look,
  base: { readonly role: Scene.Role; readonly group?: string | undefined }
): void => {
  const ink = { color: paint.stroke ?? "edge", width: paint.strokeWidth ?? 1 }
  const drawn = marked(id, outline, marks, look, ink, base)
  out.marks.push({ ...base, _tag: "Path", id, outline: drawn.outline, paint }, ...beside(out.taken, drawn.marks))
}

/** The centre of a label beside a path at `at`, going `dir`, on a side, `sep` away. */
const labelCentre = (
  at: Point,
  dir: Point,
  side: "auto" | "left" | "right" | "center",
  sep: number,
  w: number,
  h: number
): Point => {
  if (side === "center") return at
  const left = { x: dir.y, y: -dir.x }
  const flip = side === "right" || (side === "auto" && (left.y > 1e-9 || (Math.abs(left.y) <= 1e-9 && left.x < 0)))
  const n = flip ? { x: -left.x, y: -left.y } : left
  const d = sep + reach(w, h, n.x, n.y)
  return { x: at.x + n.x * d, y: at.y + n.y * d }
}

const connector = <S extends Sink>(
  d: Drawn,
  node: N.ConnectNode,
  look: Look.Look,
  o: EvaluateOptions,
  out: S,
  visitAt: VisitAt<S>
) => {
  const { group, l } = d
  const r = l.route
  if (r === undefined) return
  const lookup = lookupIn(out.live, d)
  const snap = node.options.snapTo ?? "outline"
  const b0 = Anchors.point(node.from, lookup, snap)
  const b1 = Anchors.point(node.to, lookup, snap)
  const pts = cutEnds(band(r, b0, b1), node.from, node.to, node.options, lookup)
  const curved = r.kind === "curved"
  const outline = outlineOf(pts, curved)
  // By its id, else by the id it was given: one given twice is drawn apart (`c#2`), and a paint for `c` finds both.
  const own = o.paints?.get(l.id) ?? (l.ownId === undefined ? undefined : o.paints?.get(l.ownId))
  const base = paintOf(node.options, { stroke: "edge", strokeWidth: look.metrics.stroke.edge })
  const paint = own === undefined ? base : { ...base, ...own }
  const g = group === undefined ? {} : { group }
  if (node.options.crossing === "gap") {
    const halo = { stroke: "canvas", strokeWidth: (paint.strokeWidth ?? 1) + 6 }
    out.marks.push({
      _tag: "Path",
      id: Ids.apart(out.taken, Ids.sub(l.id, "gap")),
      role: "decoration",
      outline,
      paint: halo,
      ...g
    })
  }
  stroked(out, l.id, outline, paint, ends(node.options.arrow, node.options), look, {
    role: node.options.role ?? "edge",
    ...g
  })
  const label = l.children[0]
  if (label === undefined) return
  const { at, dir } = along(samples(pts, curved), node.options.labelPos ?? 0.5)
  const side = node.options.labelSide ?? "auto"
  const c = labelCentre(at, dir, side, node.options.labelSep ?? 6, label.width, label.height)
  const x = c.x - label.width / 2
  const y = c.y - label.height / 2
  if (side === "center") {
    out.marks.push({
      _tag: "Rect",
      id: Ids.apart(out.taken, Ids.sub(l.id, "label-bg")),
      role: "decoration",
      x: x - 2,
      y: y - 1,
      width: label.width + 4,
      height: label.height + 2,
      paint: { fill: "canvas" },
      ...g
    })
  }
  visitAt(label, x, y, group, d.frame, o, out)
}

const leaderOf = (
  kind: "straight" | "elbow" | "curved",
  s: Point,
  t: Point
): { readonly pts: ReadonlyArray<Point>; readonly curved: boolean } => {
  if (kind === "straight") return { pts: [s, t], curved: false }
  if (kind === "elbow") {
    const upright = Math.abs(t.y - s.y) >= Math.abs(t.x - s.x)
    return { pts: [s, upright ? { x: s.x, y: t.y } : { x: t.x, y: s.y }, t], curved: false }
  }
  return { pts: [s, { x: s.x, y: (s.y + t.y) / 2 }, { x: (s.x + t.x) / 2, y: t.y }, t], curved: true }
}

const callout = <S extends Sink>(
  d: Drawn,
  node: N.CalloutNode,
  look: Look.Look,
  o: EvaluateOptions,
  out: S,
  visitAt: VisitAt<S>
) => {
  const { group, l } = d
  const content = l.children[0]
  if (content === undefined) return
  const lookup = lookupIn(out.live, d)
  const t = Anchors.point(node.target, lookup)
  const a = node.options.anchor
  const centre = a === undefined
    ? { x: t.x, y: t.y - content.height / 2 - 24 }
    : "_tag" in a
    ? Anchors.point(a, lookup)
    : a
  const x = centre.x - content.width / 2
  const y = centre.y - content.height / 2
  const kind = node.options.leader ?? "straight"
  if (kind !== "none") {
    const s = Anchors.trace(
      { box: { x, y, width: content.width, height: content.height }, shape: { _tag: "Box" } },
      t,
      true
    )
    const { curved, pts } = leaderOf(kind, s, t)
    const paint = paintOf(node.options, { stroke: "edge", strokeWidth: look.metrics.stroke.edge })
    const head = node.options.arrow === "target" ? { head: "arrow" } : {}
    stroked(out, l.id, outlineOf(pts, curved), paint, head, look, {
      role: node.options.role ?? "note",
      ...(group === undefined ? {} : { group })
    })
  }
  visitAt(content, x, y, group, d.frame, o, out)
}

/** A link drawn: a connector or a callout. */
export const drawLink = <S extends Sink>(
  d: Drawn,
  look: Look.Look,
  o: EvaluateOptions,
  out: S,
  visitAt: VisitAt<S>
): void => {
  const node = d.l.node
  if (node._tag === "Connect") connector(d, node, look, o, out, visitAt)
  else if (node._tag === "Callout") callout(d, node, look, o, out, visitAt)
}

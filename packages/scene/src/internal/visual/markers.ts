/**
 * Line ends drawn as marks: a look's marker (SVG path data in a unit box, tip at x = 1) set at a path's end along its
 * tangent, scaled with the stroke, the path shortened under a filled one so the line stops at it. The scene's paint
 * names a marker; this is what draws it, as the graph types draw theirs.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type * as Look from "../look/lookTypes.ts"
import { line, one } from "../scene/outline.ts"
import type * as Scene from "../scene/sceneTypes.ts"

interface Sub {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

const parsed = /*#__PURE__*/ new Map<string, ReadonlyArray<Sub>>()

/** SVG path data with M, L, C and Z, as subpaths of flat cubics. */
const parse = (d: string): ReadonlyArray<Sub> => {
  const known = parsed.get(d)
  if (known !== undefined) return known
  const tokens = Option.getOrElse(String.match(d, /[MLCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi), () => [])
  const out: Array<Sub> = []
  let cur: Array<number> = []
  let start: readonly [number, number] = [0, 0]
  let i = 0
  const take = (k: number) => Array.map(tokens.slice(i, i += k), (t) => globalThis.Number(t))
  while (i < tokens.length) {
    const c = String.toUpperCase(tokens[i++] ?? "")
    if (c === "M") {
      if (cur.length > 2) out.push({ points: cur, closed: false })
      const [x = 0, y = 0] = take(2)
      start = [x, y]
      cur = [x, y]
    } else if (c === "L") {
      const [x = 0, y = 0] = take(2)
      line(cur, x, y)
    } else if (c === "C") cur.push(...take(6))
    else if (c === "Z") {
      if (cur.at(-2) !== start[0] || cur.at(-1) !== start[1]) line(cur, start[0], start[1])
      out.push({ points: cur, closed: true })
      cur = []
    }
  }
  if (cur.length > 2) out.push({ points: cur, closed: false })
  parsed.set(d, out)
  return out
}

const tangentAt = (p: ReadonlyArray<number>, end: boolean): readonly [number, number] => {
  const n = p.length
  const [x0, y0, x1, y1] = end
    ? [p[n - 4] ?? 0, p[n - 3] ?? 0, p[n - 2] ?? 0, p[n - 1] ?? 0]
    : [p[2] ?? 0, p[3] ?? 0, p[0] ?? 0, p[1] ?? 0]
  const d = Math.hypot(x1 - x0, y1 - y0)
  return d === 0 ? [1, 0] : [(x1 - x0) / d, (y1 - y0) / d]
}

/**
 * A path with its ends marked: the marks of its head and tail, and its outline shortened under filled ones. An
 * unknown marker name draws as the look's arrow.
 */
export const marked = (
  id: string,
  outline: Scene.Outline,
  ends: { readonly head?: string | undefined; readonly tail?: string | undefined },
  look: Look.Look,
  stroke: { readonly color: string; readonly width: number },
  base: Omit<Scene.Path, "_tag" | "id" | "outline" | "paint">
): { readonly outline: Scene.Outline; readonly marks: ReadonlyArray<Scene.Mark> } => {
  const first = outline.contours[0]
  const points = [...(first?.points ?? [])]
  const marks: Array<Scene.Mark> = []
  const add = (end: boolean, name: string | undefined) => {
    if (name === undefined || name === "none" || points.length < 4) return
    const def = look.markers[name] ?? look.markers["arrow"]
    if (def === undefined) return
    const len = Number.clamp(def.size ?? 6, { minimum: 0, maximum: 24 }) * Number.max(1, stroke.width * 0.8)
    const [tx, ty] = tangentAt(points, end)
    const n = points.length
    const [ex, ey] = end ? [points[n - 2] ?? 0, points[n - 1] ?? 0] : [points[0] ?? 0, points[1] ?? 0]
    Array.forEach(parse(def.path), (sub, j) => {
      const pts = Array.map(sub.points, (q, i) => {
        const [u, s] = i % 2 === 0 ? [q, sub.points[i + 1] ?? 0] : [sub.points[i - 1] ?? 0, q]
        const [a, b] = [(u - 1) * len, (s - 0.5) * len]
        return i % 2 === 0 ? ex + tx * a - ty * b : ey + ty * a + tx * b
      })
      const filled = def.filled !== false && sub.closed
      const paint = filled
        ? { fill: stroke.color }
        : { fill: sub.closed ? "canvas" : "none", stroke: stroke.color, strokeWidth: stroke.width }
      marks.push({
        ...base,
        _tag: "Path",
        id: `${id}.${end ? "head" : "tail"}${j}`,
        outline: one(pts, sub.closed),
        paint
      })
    })
    if (def.filled === false) return
    const cut = len * 0.8
    if (end) {
      points[n - 2] = ex - tx * cut
      points[n - 1] = ey - ty * cut
    } else {
      points[0] = ex - tx * cut
      points[1] = ey - ty * cut
    }
  }
  add(true, ends.head)
  add(false, ends.tail)
  return {
    outline: {
      contours: [{ points, closed: first?.closed ?? false }, ...Array.drop(outline.contours, 1)],
      fillRule: outline.fillRule
    },
    marks
  }
}

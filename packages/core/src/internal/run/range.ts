/**
 * What SVG draws of a scene. SVG promises single precision only (SVG 1.1, basic data types): a number past
 * ±3.4028235e38 draws in no viewer one can count on, as NaN and the infinities draw in none. A path with no segment
 * draws nothing anywhere, but for a point closed under a round or square cap, which is a dot.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Record from "effect/Record"

const RANGE = 3.4028235e38
/** Whether SVG draws a number (an absent one is none). */
// pattern-exception: PAT-04 — every number of every mark of every scene drawn (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
export const holds = (n: number | undefined) => n === undefined || (n >= -RANGE && n <= RANGE)
/** `name` when SVG can't draw a number, else "". */
const out = (name: string, n: number | undefined) => (holds(n) ? "" : name)
/** `name` when SVG can't draw a number of a list, else "": by index (`every` costs three times as much). */
const outs = (name: string, ns: ReadonlyArray<number> | undefined) => {
  for (let i = 0; ns !== undefined && i < ns.length; i++) if (!holds(ns[i])) return name
  return ""
}
/** `x` or `y` when SVG can't draw a mark's place, else "". */
const place = (m: Scene.Rect | Scene.Image | Scene.Text | Scene.Icon) => out("x", m.x) || out("y", m.y)

/** A box's field holding a number SVG can't draw, its place's first, else "". */
const box = (m: Scene.Rect | Scene.Image) =>
  place(m) || out("width", m.width) || out("height", m.height) || out("radius", m.radius)
/** The field of a mark's own kind holding a number SVG can't draw, else "". A kind added fails to compile here. */
const own: (m: Scene.Mark) => string = /*#__PURE__*/ Scene.matchMark({
  Rect: box,
  Image: box,
  Ellipse: (m) => out("cx", m.cx) || out("cy", m.cy) || out("rx", m.rx) || out("ry", m.ry),
  Path: (m) => (Array.some(m.outline.contours, (c) => outs("outline", c.points) !== "") ? "outline" : ""),
  Text: (m) =>
    place(m) || outs("text width", m.widths) || out("font size", m.font.size) || out("font weight", m.font.weight) ||
    out("line height", m.font.lineHeight),
  Icon: (m) => place(m) || out("size", m.size)
})
/** The field of a mark holding a number SVG can't draw, its paint's first, else "". */
const outside = (m: Scene.Mark): string =>
  out("stroke width", m.paint?.strokeWidth) || out("opacity", m.paint?.opacity) || outs("dash", m.paint?.dash) ||
  outs("transform", m.transform) || out("row", m.row) || own(m)
/** Whether SVG draws a named point. */
const held = (q: Scene.Point) => holds(q.x) && holds(q.y)

/**
 * What SVG draws of a scene: the marks and named points it can draw, and its size, or where that is past the range,
 * the size of the marks kept (0 with none).
 */
const drawable = (s: Scene.Scene): Scene.Scene => {
  const marks = Array.filter(s.marks, (m) => outside(m) === "")
  const box = Scene.bounds(marks)
  const edge = (size: number, far: number) => (holds(size) ? size : Number.clamp(far, { minimum: 0, maximum: RANGE }))
  const points = Record.fromEntries(Array.filter(Record.toEntries(s.points), ([, q]) => held(q)))
  return { ...s, marks, points, width: edge(s.width, box.x + box.width), height: edge(s.height, box.y + box.height) }
}

/** Whether a mark is a path that draws nothing: an outline is a start, then three points a segment, not a line's two ends. */
const isBlank = (m: Scene.Mark): boolean => {
  if (!Scene.isPath(m)) return false
  const dots = (m.paint?.cap ?? "butt") !== "butt"
  return Array.every(
    m.outline.contours,
    ({ closed, points }) => points.length < 8 && !(dots && closed && points.length === 2)
  )
}

/** A mark that is not drawn, and why: `omitted` at each part it draws or shows (the id a pointer token). */
const unseen = (why: (m: Scene.Mark) => string) => (m: Scene.Mark): Array<Problem.Problem> => {
  const message = `${m.id} is not drawn: its ${why(m)}`
  // pattern-exception: PAT-04 — the id after a part's slash as one pointer token (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const at = (part = "") => part && `/${part.replace(/(?<=\/).*/s, JsonPointer.escapeToken)}`
  return Array.map([m.part, ...m.parts ?? []], (part) => Problem.make("omitted", at(part), message))
}

const unheld = /*#__PURE__*/ unseen((m) => `${outside(m)} is out of SVG's range`)
const unmade = /*#__PURE__*/ unseen(() => "outline has no segment; Scene.polyline makes one through points")

/** A scene as SVG draws it, itself where SVG holds all of it, and a problem for each mark left out or with no segment. */
export const inRange = (s: Scene.Scene): readonly [Scene.Scene, ReadonlyArray<Problem.Problem>] => {
  const lost = Array.filter(s.marks, (m) => outside(m) !== "")
  const whole = lost.length === 0 && holds(s.width) && holds(s.height) && Array.every(Record.values(s.points), held)
  const problems = [...Array.flatMap(lost, unheld), ...Array.flatMap(Array.filter(s.marks, isBlank), unmade)]
  return [whole ? s : drawable(s), problems]
}

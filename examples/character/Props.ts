/**
 * Props: what the box brings out of itself, chosen by what the action means, as the Gloria clip's stamp, wire and
 * scissors are. A prop is drawn in its own units, the character's size, y up, with its grip at the origin, placed
 * where its placing says: rising out of the box's opening as the flaps throw open, or set down on the floor. It needs
 * no hand, though a pose with the mittens out can hold one the same way. Each is a few marks in the character's style
 * with a fixed count of segments, so two frames of a prop blend: a stamp, a magnifier, a keyboard, a rope drawn through
 * the points it passes, and any image or picture the caller gives, such as a page's element lifted off it.
 *
 * @since 0.1.0
 */
import type { Mark } from "../../src/index.ts"
import * as Shapes from "./Shapes.ts"
import * as Style from "./Style.ts"

type Segments = ReadonlyArray<Mark.Segment>

/**
 * A prop: one of the kit's, or a picture the caller brings. An image is an address drawn in a box `width` by `height`
 * units of the character's size; a picture is marks of the caller's, drawn from its `box` into the same.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Prop =
  | Readonly<{ kind: "stamp" }>
  | Readonly<{ kind: "magnifier" }>
  | Readonly<{ kind: "keyboard" }>
  | Readonly<{ kind: "rope" }>
  | Readonly<{ kind: "image"; href: string; width: number; height: number }>
  | Readonly<{ kind: "picture"; picture: Mark.Picture; box: Mark.Box; width: number; height: number }>

/**
 * The kit's own props, in the order a sheet shows them.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const KINDS: ReadonlyArray<Prop["kind"]> = ["stamp", "magnifier", "keyboard", "rope", "image", "picture"]

/**
 * Where a prop is: its grip's point in the frame drawn in, the way its up points, in radians turned to the left from
 * the frame's up, and how many of the frame's pixels a unit of the character's size is.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Placing = Readonly<{ at: Mark.Point; angle: number; unit: number }>

/**
 * The point of a prop that does its work, in its own units: a stamp's rubber face, a magnifier's lens, a keyboard's
 * keys, a rope's end, and an image's middle.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const workOf = (prop: Prop): Mark.Point => {
  switch (prop.kind) {
    case "stamp":
      return { x: 0, y: 0.97 }
    case "magnifier":
      return { x: 0, y: 0.72 }
    case "keyboard":
      return { x: 0, y: 0.3 }
    case "rope":
      return { x: 0, y: 0 }
    case "image":
    case "picture":
      return { x: 0, y: 0.12 + prop.height / 2 }
  }
}

/**
 * A point of a prop, in its own units, on the frame it is placed in.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toFrame = (placing: Placing) => {
  const [c, s] = [Math.cos(placing.angle), Math.sin(placing.angle)]
  return (p: Mark.Point): Mark.Point => ({ x: placing.at.x + (p.x * c - p.y * s) * placing.unit, y: placing.at.y - (p.x * s + p.y * c) * placing.unit })
}

/**
 * Where a hand's palm goes so a prop held in it, turned by `angle`, puts its working point on a point of the frame.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const gripFor = (prop: Prop, point: Mark.Point, angle: number, unit: number): Mark.Point => {
  const work = toFrame({ at: { x: 0, y: 0 }, angle, unit })(workOf(prop))
  return { x: point.x - work.x, y: point.y - work.y }
}

const rect = (cx: number, cy: number, a: number, b: number, r: number): Segments => Shapes.mapped(Shapes.roundedRect(a, b, [r, r, r, r], 0), (p) => ({ x: cx + p.x, y: cy + p.y }))

/** Twenty-four key caps in three rows, as one path of fixed segments. */
const keys = (): Segments =>
  [0, 1, 2].flatMap((row) =>
    Array.from({ length: 8 }, (_, at): Segments => {
      const x = -0.78 + at * 0.223 + (row === 1 ? 0.06 : row === 2 ? 0.12 : 0)
      const y = 0.31 - row * 0.105
      return [["M", x - 0.085, y + 0.04], ["L", x + 0.085, y + 0.04], ["L", x + 0.085, y - 0.04], ["L", x - 0.085, y - 0.04], ["Z"]]
    }).flat()
  )

/**
 * A rope through the points given in the frame, as a path of twelve curves whatever their count, so it blends from
 * frame to frame: a Catmull-Rom curve through the points, sampled evenly along them.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const ropePath = (points: ReadonlyArray<Mark.Point>): Segments => {
  const first = points[0] ?? { x: 0, y: 0 }
  const at = (u: number): Mark.Point => {
    if (points.length < 2) return first
    const span = u * (points.length - 1)
    const i = Math.min(points.length - 2, Math.floor(span))
    const k = span - i
    const p0 = points[Math.max(0, i - 1)] ?? first
    const p1 = points[i] ?? first
    const p2 = points[i + 1] ?? p1
    const p3 = points[Math.min(points.length - 1, i + 2)] ?? p2
    const [k2, k3] = [k * k, k * k * k]
    const blend = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (c - a) * k + (2 * a - 5 * b + 4 * c - d) * k2 + (3 * b - a - 3 * c + d) * k3)
    return { x: blend(p0.x, p1.x, p2.x, p3.x), y: blend(p0.y, p1.y, p2.y, p3.y) }
  }
  const steps = Array.from({ length: 13 }, (_, i) => at(i / 12))
  const start = steps[0] ?? first
  return [["M", start.x, start.y], ...steps.slice(1).map((p): Mark.Segment => ["L", p.x, p.y])]
}

/** A picture's marks moved from its box into a box of the frame, each point mapped and its lines scaled. */
const fitted = (picture: Mark.Picture, from: Mark.Box, into: (p: Mark.Point) => Mark.Point, scale: number, id: string): ReadonlyArray<Mark.Mark> =>
  picture.marks.flatMap((mark): ReadonlyArray<Mark.Mark> => {
    const local = (p: Mark.Point): Mark.Point => into({ x: (p.x - from.x) / from.width - 0.5, y: 0.5 - (p.y - from.y) / from.height })
    const shape = mark.shape
    const strokeWidth = mark.strokeWidth === undefined ? {} : { strokeWidth: mark.strokeWidth * scale }
    const base = { ...mark, id: `${id}.${mark.id}`, role: "prop", ...strokeWidth }
    switch (shape.type) {
      case "path":
        return [{ ...base, shape: { type: "path", segments: Shapes.mapped(shape.segments, local) } }]
      case "box": {
        const corners = [local({ x: shape.x, y: shape.y }), local({ x: shape.x + shape.width, y: shape.y }), local({ x: shape.x + shape.width, y: shape.y + shape.height }), local({ x: shape.x, y: shape.y + shape.height })]
        const [a = { x: 0, y: 0 }, b = a, c = a, d = a] = corners
        return [{ ...base, shape: { type: "path", segments: [["M", a.x, a.y], ["L", b.x, b.y], ["L", c.x, c.y], ["L", d.x, d.y], ["Z"]] } }]
      }
      case "ellipse":
        return [{ ...base, shape: { type: "path", segments: Shapes.mapped(Shapes.ellipse({ x: shape.cx, y: shape.cy }, shape.rx, shape.ry), local) } }]
      case "text":
        return []
    }
  })

/**
 * A prop's marks, placed and drawn in a style: ids under `id`, role `prop`. A rope is drawn through `through`, the
 * points it passes in the frame, and its placing is ignored.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const draw = (prop: Prop, style: Style.Style, placing: Placing, id: string, through: ReadonlyArray<Mark.Point> = []): ReadonlyArray<Mark.Mark> => {
  const place = toFrame(placing)
  const put = (segments: Segments): Mark.Shape => ({ type: "path", segments: Shapes.mapped(segments, place) })
  const width = style.width * 0.85 * (placing.unit / 80)
  const line = { stroke: style.line, strokeWidth: width, ...Style.effectsOf(style) }
  const of = ["prop", prop.kind]
  switch (prop.kind) {
    case "stamp":
      return [
        { id: `${id}.knob`, role: "prop", of, shape: put(Shapes.ellipse({ x: 0, y: -0.2 }, 0.17, 0.14)), fill: style.side, ...line },
        { id: `${id}.stem`, role: "prop", of, shape: put(Shapes.capsule({ x: 0, y: -0.1 }, { x: 0, y: 0.64 }, 0.08)), fill: style.side, ...line },
        { id: `${id}.block`, role: "prop", of, shape: put(rect(0, 0.76, 0.44, 0.14, 0.05)), fill: style.stamp, ...line },
        { id: `${id}.rubber`, role: "prop", of, shape: put(rect(0, 0.93, 0.4, 0.045, 0.02)), fill: style.ink, ...line }
      ]
    case "magnifier":
      return [
        { id: `${id}.handle`, role: "prop", of, shape: put(Shapes.capsule({ x: 0, y: -0.22 }, { x: 0, y: 0.38 }, 0.075)), fill: style.side, ...line },
        { id: `${id}.lens`, role: "prop", of, shape: put(Shapes.ellipse({ x: 0, y: 0.72 }, 0.36, 0.36)), fill: style.paper, opacity: 0.55, ...line, strokeWidth: width * 1.6 },
        { id: `${id}.glint`, role: "prop", of, shape: put(Shapes.capsule({ x: -0.16, y: 0.8 }, { x: -0.04, y: 0.92 }, 0.035)), fill: style.glint }
      ]
    case "keyboard":
      return [
        { id: `${id}.case`, role: "prop", of, shape: put(rect(0, 0.2, 0.98, 0.22, 0.06)), fill: style.top, ...line },
        { id: `${id}.keys`, role: "prop", of, shape: put(keys()), fill: style.paper, ...line, strokeWidth: width * 0.6 }
      ]
    case "rope":
      return [
        { id: `${id}.rope`, role: "prop", of, shape: { type: "path", segments: ropePath(through) }, fill: "none", stroke: style.line, strokeWidth: Math.max(2, placing.unit * 0.075) },
        { id: `${id}.twist`, role: "prop", of, shape: { type: "path", segments: ropePath(through) }, fill: "none", stroke: style.top, strokeWidth: Math.max(1, placing.unit * 0.04), dash: "dashed" }
      ]
    case "image": {
      const cy = workOf(prop).y
      const corners = [place({ x: -prop.width / 2, y: cy + prop.height / 2 }), place({ x: prop.width / 2, y: cy - prop.height / 2 })]
      const [a = placing.at, b = placing.at] = corners
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
      return [{ id: `${id}.image`, role: "prop", of, shape: { type: "box", ...box }, fill: style.paper, ...line, image: { href: prop.href, fit: "fill" } }]
    }
    case "picture": {
      const cy = workOf(prop).y
      const into = (p: Mark.Point): Mark.Point => place({ x: p.x * prop.width, y: cy + p.y * prop.height })
      return fitted(prop.picture, prop.box, into, placing.unit / 80, id)
    }
  }
}

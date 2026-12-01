/**
 * One picture put in another, and what a figure stands on and reaches for there: where a guest's anchor point lands in
 * its host, how big and how turned, with both maps, so a hand aimed at a point of the host is aimed in the guest's
 * own space; a part's anchor, by its side; the floor under a point; and layers stacked, each seen through a view of
 * its own, as a page scrolls under a screen that holds still. A put picture's marks keep their ids under a prefix, so
 * two frames of it still blend by id.
 *
 * @since 0.1.0
 */
import { Function, Schema } from "effect"
import { isPicture } from "../../internal/model/IsPicture.ts"
import { closed, inside, runsOf } from "../../internal/drag/Outline.ts"
import * as Mark from "../../model/Mark.ts"
import type { Box, Picture, Point } from "../../model/Mark.ts"
import { Point as PointSchema } from "../../internal/score/Schemas.ts"

/**
 * Where a guest picture goes in its host: the host's point its `anchor` lands on, the guest's own point, its top left
 * corner by default; how big it is drawn there, `scale`, 1 by default; and its `turn` in degrees, clockwise about the
 * anchor.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Put = Schema.Struct({
  at: PointSchema.annotate({ description: "The host's point the anchor lands on" }),
  anchor: Schema.optional(PointSchema.annotate({ description: "The guest's own point that lands on at; its top left corner where none is given" })),
  scale: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0)).annotate({ description: "How big the guest is drawn; 1 where none is given" })),
  turn: Schema.optional(Schema.Finite.annotate({ description: "A turn in degrees, clockwise about the anchor; none where none is given" }))
}).annotate({ title: "Put", description: "Where a guest picture goes in its host" })

/**
 * Where a guest picture goes in its host.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Put = typeof Put.Type

const ZERO: Point = { x: 0, y: 0 }

/** A put's scale, its turn's cosine and sine, and its anchor. */
const partsOf = (put: Put) => {
  const angle = ((put.turn ?? 0) * Math.PI) / 180
  return { s: put.scale ?? 1, cos: Math.cos(angle), sin: Math.sin(angle), anchor: put.anchor ?? ZERO }
}

/**
 * A point of the guest's own drawing where it lands in the host.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toHost: {
  (point: Point): (put: Put) => Point
  (put: Put, point: Point): Point
} = /* @__PURE__ */ Function.dual(2, (put: Put, point: Point): Point => {
  const { s, cos, sin, anchor } = partsOf(put)
  const [dx, dy] = [(point.x - anchor.x) * s, (point.y - anchor.y) * s]
  return { x: put.at.x + dx * cos - dy * sin, y: put.at.y + dx * sin + dy * cos }
})

/**
 * A point of the host in the guest's own drawing: where to aim a part of the guest so that it lands on that point.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toOwn: {
  (point: Point): (put: Put) => Point
  (put: Put, point: Point): Point
} = /* @__PURE__ */ Function.dual(2, (put: Put, point: Point): Point => {
  const { s, cos, sin, anchor } = partsOf(put)
  const [dx, dy] = [point.x - put.at.x, point.y - put.at.y]
  return { x: anchor.x + (dx * cos + dy * sin) / s, y: anchor.y + (dy * cos - dx * sin) / s }
})

/** An angle in degrees from -180 to 180, none where it is a whole turn. */
const angleOf = (degrees: number): number => {
  const turned = ((((degrees + 180) % 360) + 360) % 360) - 180
  return Math.abs(turned) < 1e-9 ? 0 : turned
}

/**
 * A mark of the guest as the host draws it, under its new id: a path's every point carried over, and a box, an
 * ellipse or words grown about their middle, which lands where the put and the mark's own turn and scale take it, and
 * turned there by both turns at once, so the picture is the same however the put turns it. Its stroke, blur, glow and
 * words grow with it.
 */
const carried = (put: Put, mark: Mark.Mark, id: string): Mark.Mark => {
  const s = (put.scale ?? 1) * (mark.scale?.by ?? 1)
  const angle = angleOf((put.turn ?? 0) + (mark.turn?.angle ?? 0))
  const f = (point: Point): Point => toHost(put, Mark.place(mark, point))
  const { turn: _turn, scale: _scale, ...rest } = mark
  const grown = {
    ...rest,
    id,
    ...(mark.strokeWidth === undefined ? {} : { strokeWidth: mark.strokeWidth * s }),
    ...(mark.blur === undefined ? {} : { blur: mark.blur * s }),
    ...(mark.glow === undefined ? {} : { glow: { ...mark.glow, blur: mark.glow.blur * s } }),
    ...(mark.words === undefined ? {} : { words: { ...mark.words, size: mark.words.size * s, lineHeight: mark.words.lineHeight * s, width: mark.words.width * s, height: mark.words.height * s, lines: mark.words.lines.map((line) => ({ ...line, width: line.width * s, baseline: line.baseline * s })) } })
  }
  const shape = mark.shape
  if (shape.type === "path") {
    return { ...grown, shape: { type: "path", segments: shape.segments.map((segment): Mark.Segment => {
      if (segment[0] === "Z") return segment
      if (segment[0] === "C") {
        const [a, b, c] = [f({ x: segment[1], y: segment[2] }), f({ x: segment[3], y: segment[4] }), f({ x: segment[5], y: segment[6] })]
        return ["C", a.x, a.y, b.x, b.y, c.x, c.y]
      }
      const to = f({ x: segment[1], y: segment[2] })
      return [segment[0], to.x, to.y]
    }) } }
  }
  const middle = shape.type === "ellipse" ? { x: shape.cx, y: shape.cy } : { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }
  const at = f(middle)
  const turned = angle === 0 ? {} : { turn: { angle, x: at.x, y: at.y } }
  if (shape.type === "ellipse") return { ...grown, shape: { type: "ellipse", cx: at.x, cy: at.y, rx: shape.rx * s, ry: shape.ry * s }, ...turned }
  const [width, height] = [shape.width * s, shape.height * s]
  const box = { x: at.x - width / 2, y: at.y - height / 2, width, height }
  if (shape.type === "text") return { ...grown, shape: { type: "text", ...box }, ...turned }
  return { ...grown, shape: { type: "box", ...box, ...(shape.radius === undefined ? {} : { radius: shape.radius * s }) }, ...turned }
}

/**
 * How a guest is put: where, and the prefix its marks' ids take, `prefix.id`; and which of its marks go, every one by
 * default, so a figure's own ground can stay behind.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Into = Put & Readonly<{ prefix: string; keep?: ((mark: Mark.Mark) => boolean) | undefined }>

/**
 * The guest's marks as the host draws them, each under the prefix: what `into` draws over the host, for a caller that
 * puts them in an order of its own.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const marks: {
  (into: Into): (guest: Picture) => ReadonlyArray<Mark.Mark>
  (guest: Picture, into: Into): ReadonlyArray<Mark.Mark>
} = /* @__PURE__ */ Function.dual(2, (guest: Picture, into: Into): ReadonlyArray<Mark.Mark> =>
  guest.marks.flatMap((mark) => (into.keep === undefined || into.keep(mark) ? [carried(into, mark, `${into.prefix}.${mark.id}`)] : [])))

/**
 * The host with the guest put in it, drawn over the host's own marks. Data-first, or in a pipe from the host.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const into: {
  (guest: Picture, into: Into): (host: Picture) => Picture
  (host: Picture, guest: Picture, into: Into): Picture
} = /* @__PURE__ */ Function.dual(3, (host: Picture, guest: Picture, options: Into): Picture => ({ ...host, marks: [...host.marks, ...marks(guest, options)] }))

/**
 * A side of a box an anchor sits on: its middle, the middle of an edge, or a corner.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Side = "middle" | "top" | "bottom" | "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right"

/** Whether a mark's id is the part's, or names a mark of it: `parcel.hand.right` and `node:a:label` are parts of `parcel` and `node:a`. */
const isOf = (part: string) => (mark: Mark.Mark): boolean => mark.id === part || mark.id.startsWith(`${part}.`) || mark.id.startsWith(`${part}:`)

/** The box every mark of a part takes, its turn and scale applied, or none where no mark draws it. */
const boxOf = (picture: Picture, part: string): Box | undefined => {
  const of = picture.marks.filter(isOf(part)).map(Mark.bounds)
  if (of.length === 0) return undefined
  const [left, top] = [Math.min(...of.map((box) => box.x)), Math.min(...of.map((box) => box.y))]
  return { x: left, y: top, width: Math.max(...of.map((box) => box.x + box.width)) - left, height: Math.max(...of.map((box) => box.y + box.height)) - top }
}

/**
 * The point on a side of a part's box, every mark of the part counted: the part by a mark's id, as `node:payment`, or
 * the start of several, as `parcel.hand.right` for the marks of a hand. None where no mark draws it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const anchor: {
  (part: string, side?: Side): (picture: Picture) => Point | undefined
  (picture: Picture, part: string, side?: Side): Point | undefined
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, part: string, side: Side = "middle"): Point | undefined => {
  const box = boxOf(picture, part)
  if (box === undefined) return undefined
  const across = side.endsWith("left") ? 0 : side.endsWith("right") ? 1 : 0.5
  const down = side.startsWith("top") ? 0 : side.startsWith("bottom") ? 1 : 0.5
  return { x: box.x + box.width * across, y: box.y + box.height * down }
})

/**
 * A floor found under a point: how far down it is, and the mark whose edge it is.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Floor = Readonly<{ y: number; mark: Mark.Mark }>

/**
 * The floor under a point: the nearest edge at or below it, straight down, with its shape below it, as a box's top and
 * not its bottom, or a line drawn alone, so a figure stands on an element, a node or the ground. Only the marks
 * `accept` takes count, every one by default. None where nothing is under the point.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const floor: {
  (point: Point, accept?: (mark: Mark.Mark) => boolean): (picture: Picture) => Floor | undefined
  (picture: Picture, point: Point, accept?: (mark: Mark.Mark) => boolean): Floor | undefined
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, point: Point, accept: (mark: Mark.Mark) => boolean = () => true): Floor | undefined => {
  let best: Floor | undefined
  for (const mark of picture.marks) {
    if (!accept(mark)) continue
    const runs = runsOf(mark)
    const shut = runs.filter(closed)
    for (const run of runs) {
      for (let i = 1; i < run.length; i++) {
        const [a, b] = [run[i - 1], run[i]]
        if (a === undefined || b === undefined || a.x === b.x || point.x < Math.min(a.x, b.x) || point.x > Math.max(a.x, b.x)) continue
        const y = a.y + ((point.x - a.x) / (b.x - a.x)) * (b.y - a.y)
        if (y < point.y - 1e-6 || (best !== undefined && y >= best.y)) continue
        if (closed(run) && !inside({ x: point.x, y: y + 0.5 }, shut)) continue
        best = { y, mark }
      }
    }
  }
  return best
})

/**
 * A layer of a stack: its name, which its marks' ids start with and their `layer` is; its picture; and the view of it
 * the stack shows, all of it by default, as a page's layer is seen through its scroll.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Layer = Readonly<{ name: string; picture: Picture; view?: Box | undefined }>

/**
 * Layers drawn one over the next in a room, each through its own view, its view's width filling the room's: a page
 * that scrolls under a figure that holds still, as a stack at each time with the page's view at that time's scroll.
 * Data-first, or in a pipe from the layers.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const stack: {
  (room: Readonly<{ width: number; height: number }>): (layers: ReadonlyArray<Layer>) => Picture
  (layers: ReadonlyArray<Layer>, room: Readonly<{ width: number; height: number }>): Picture
} = /* @__PURE__ */ Function.dual((args) => Array.isArray(args[0]), (layers: ReadonlyArray<Layer>, room: Readonly<{ width: number; height: number }>): Picture => ({
  width: room.width,
  height: room.height,
  marks: layers.flatMap((layer) => {
    const view = layer.view ?? { x: 0, y: 0, width: layer.picture.width, height: layer.picture.height }
    const put = { at: ZERO, anchor: { x: view.x, y: view.y }, scale: view.width === 0 ? 1 : room.width / view.width }
    return marks(layer.picture, { ...put, prefix: layer.name }).map((mark) => ({ ...mark, layer: layer.name }))
  })
}))

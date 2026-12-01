/**
 * A view: a box of a picture, in the picture's own pixels, that a still or a board shows of it. `Svg.render` fits
 * one into the size it writes, and a board's zoom is the scale and the offset that show one in the plane's room,
 * so zooming to a part is data a test reads with no browser.
 *
 * @since 0.1.0
 */
import { Function, Predicate } from "effect"
import type { Box, Picture } from "../model/Mark.ts"
import { isPicture } from "../internal/model/IsPicture.ts"
import { bounds } from "./Picture.ts"

/**
 * A box of a picture, in the picture's own pixels, that a still or a board shows of it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type View = Box

/**
 * A width and a height a view is shown in: an SVG's size, or a board's room.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Room = Readonly<{ width: number; height: number }>

/**
 * The scale a view is shown at, and where the picture's corner lands in the room: what a board keeps as its zoom.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Zoom = Readonly<{ scale: number; x: number; y: number }>

/** Whether a value is a view, which has a corner, and not a room, which has only a size: what makes a zoom's call data-first. */
const isView = (value: unknown): value is View => Predicate.hasProperty(value, "x")

/**
 * The whole picture.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const whole = (picture: Picture): View => ({ x: 0, y: 0, width: picture.width, height: picture.height })

/** Whether a mark's id is one of these, or names a part of one: `node:queue:label` is a part of `node:queue`. */
const isOf = (ids: ReadonlyArray<string>, id: string): boolean => ids.some((part) => id === part || id.startsWith(`${part}:`))

/**
 * The box around the marks with these ids and their parts, `pad` pixels wider on each side, such as one part of a
 * drawing shown alone. None where no mark has one of the ids.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const around: {
  (ids: ReadonlyArray<string>, pad?: number): (picture: Picture) => View | undefined
  (picture: Picture, ids: ReadonlyArray<string>, pad?: number): View | undefined
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, ids: ReadonlyArray<string>, pad = 16): View | undefined => {
  const marks = picture.marks.filter((mark) => isOf(ids, mark.id))
  if (marks.length === 0) return undefined
  const box = bounds({ ...picture, marks })
  return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 }
})

/**
 * The most a view grows by and still fits the room across and down. A side the room doesn't give doesn't limit it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const fit: {
  (room: Readonly<{ width?: number | undefined; height?: number | undefined }>): (view: View) => number
  (view: View, room: Readonly<{ width?: number | undefined; height?: number | undefined }>): number
} = /* @__PURE__ */ Function.dual(2, (view: View, room: Readonly<{ width?: number | undefined; height?: number | undefined }>): number =>
  Math.min((room.width ?? Infinity) / view.width, (room.height ?? Infinity) / view.height))

/**
 * The zoom that shows the view at `scale` times its size with its middle at the room's middle: fitted when no scale is given.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const zoom: {
  (room: Room, scale?: number): (view: View) => Zoom
  (view: View, room: Room, scale?: number): Zoom
} = /* @__PURE__ */ Function.dual((args) => isView(args[0]), (view: View, room: Room, scale = fit(view, room)): Zoom => ({
  scale,
  x: room.width / 2 - scale * (view.x + view.width / 2),
  y: room.height / 2 - scale * (view.y + view.height / 2)
}))

/**
 * How a shot frames a body: `share` of the room's height for the body, the boxes it works on (`with`) kept in view
 * with `pad` pixels of the picture around them all, and `within`, a box the view stays inside where it can.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Shot = Readonly<{ share?: number | undefined; with?: ReadonlyArray<Box> | undefined; pad?: number | undefined; within?: Box | undefined }>

/**
 * The view a camera takes of a body at work, shown in a room the room's shape: the body `share` of the room's height,
 * 0.4 when not given, as a character fills a shot; where the body and what it works on don't fit at that size, the
 * most that fits. Its middle is the middle of them all, moved as little as it takes to stay inside `within`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const shot: {
  (room: Room, options?: Shot): (body: Box) => View
  (body: Box, room: Room, options?: Shot): View
} = /* @__PURE__ */ Function.dual((args) => isView(args[0]), (body: Box, room: Room, options: Shot = {}): View => {
  const boxes = [body, ...(options.with ?? [])]
  const pad = options.pad ?? 16
  const x0 = Math.min(...boxes.map((each) => each.x)) - pad
  const y0 = Math.min(...boxes.map((each) => each.y)) - pad
  const all = { x: x0, y: y0, width: Math.max(...boxes.map((each) => each.x + each.width)) + pad - x0, height: Math.max(...boxes.map((each) => each.y + each.height)) + pad - y0 }
  const scale = Math.min(((options.share ?? 0.4) * room.height) / Math.max(body.height, 1e-9), fit(all, room))
  const [width, height] = [room.width / scale, room.height / scale]
  const inside = (middle: number, size: number, from: number | undefined, span: number | undefined): number =>
    from === undefined || span === undefined ? middle - size / 2
    : size >= span ? from + span / 2 - size / 2
    : Math.max(from, Math.min(from + span - size, middle - size / 2))
  return {
    x: inside(all.x + all.width / 2, width, options.within?.x, options.within?.width),
    y: inside(all.y + all.height / 2, height, options.within?.y, options.within?.height),
    width,
    height
  }
})

/**
 * What a zoom shows of the picture in a room of this size.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const shown = (at: Zoom, room: Room): View => ({ x: -at.x / at.scale, y: -at.y / at.scale, width: room.width / at.scale, height: room.height / at.scale })

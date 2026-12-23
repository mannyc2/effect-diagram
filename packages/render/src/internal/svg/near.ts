/**
 * What of a drawing to write for a renderer that draws in layers and keeps only what of them lies near its canvas, as
 * resvg does. Whatever is faded, cut to a clip, filtered or blended, resvg draws in a picture of its own, a layer, and
 * lays that on the layer around it. Of a layer it keeps what falls within two canvases of the corner of the one around
 * it, wherever that corner is. Under a camera that zooms in, a group may start many canvases before the canvas, and
 * then a layer in it that shows is cut short, or crashes resvg when all of it is past what is kept (its WASM throws, its
 * native module aborts the process).
 *
 * So the writer, told where it is on the canvas (`Place`), leaves out of a layer each mark that draws nothing on the
 * canvas. And where layers nest, it has each start and end within half a canvas of the canvas, so that resvg keeps all of
 * one in another: a mark that would not is cut to what may show, by a filter that draws what it reads, and so is the
 * region of a mark's or a group's own effects. A filter's region is all that resvg counts of what the filter reads, so
 * the layers around are near the canvas too, and the picture is the same. Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { isImage, isText } from "./tags.ts"

type Box = Scene.Box
type Matrix = Scene.Matrix

/** How far apart two layers may start, one in the other, in canvases: less than the two that resvg keeps. */
const APART = 1.95

/** Where nodes are written, for a renderer that draws in layers. */
export interface Place {
  /** The canvas, in the units of the drawing's view box, and how many device pixels a unit of it is drawn in. */
  readonly canvas: Scene.Size
  readonly scale: number
  /** The maps from the space that holds the nodes to the canvas's, the innermost first; and the one they make. */
  readonly maps: ReadonlyArray<Matrix>
  readonly map: Matrix
  /** What layers are around them: none, one that holds no other, or layers that nest. */
  readonly layers: "none" | "one" | "nested"
  /** How far what may show reaches, in canvases about the canvas's middle: 1, and more as effects around read past it. */
  readonly span: number
  /** What may show, in the canvas's space. */
  readonly shown: Box
  /** The box around it in the space that holds the nodes; none when a map flattens that. */
  readonly view: Box | undefined
}

/** A box through a map: the box around its four corners. */
export const through = (b: Box, m: Matrix): Box => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
    const px = m[0] * (x ?? 0) + m[2] * (y ?? 0) + m[4]
    const py = m[1] * (x ?? 0) + m[3] * (y ?? 0) + m[5]
    x0 = Math.min(x0, px)
    y0 = Math.min(y0, py)
    x1 = Math.max(x1, px)
    y1 = Math.max(y1, py)
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** A box on the canvas as resvg measures it: the box around it in each space on the way, larger at each turn. */
const measured = (maps: ReadonlyArray<Matrix>, box: Box): Box => Array.reduce(maps, box, through)

/** A box scaled about its middle. */
const scaled = (b: Box, by: number): Box => ({
  x: b.x - (b.width * (by - 1)) / 2,
  y: b.y - (b.height * (by - 1)) / 2,
  width: b.width * by,
  height: b.height * by
})

/**
 * `span` canvases about the canvas's middle and a pixel or two, in the canvas's space and in the place's. Where layers
 * nest, no more than has a layer that starts at its end kept in one that starts at its start, which resvg measures
 * larger under maps that turn. That is still all of a canvas up to twice as wide as high (or as high as wide), but may
 * leave out the edges of a wider one, or under turns in turns.
 */
const around = (p: Omit<Place, "shown" | "view">, span: number): Pick<Place, "shown" | "view"> => {
  const { height, width } = p.canvas
  const all = { x: 0, y: 0, width, height }
  const some = span + 4 / Math.min(width, height)
  const back = Geometry.invert(p.map)
  if (back === undefined) return { shown: scaled(all, some), view: undefined }
  const own = through(all, back)
  const at = measured(p.maps, own)
  const most = p.layers === "nested" ? (2 * APART) / (1 + Math.max(at.width / width, at.height / height)) : Infinity
  const by = Math.min(some, most)
  return { shown: scaled(all, by), view: scaled(own, by) }
}

const placeOf = (p: Omit<Place, "shown" | "view">): Place => ({ ...p, ...around(p, p.span) })

/** The place a scene's own nodes are written at, for a canvas drawn at `scale`. */
export const canvasOf = (scene: Scene.Scene, scale: number): Place =>
  placeOf({
    canvas: { width: scene.width, height: scene.height },
    scale,
    maps: [],
    map: Geometry.ID,
    layers: "none",
    span: 1
  })

/** The place inside an element with a map of its own. */
export const mapped = (p: Place, m: Matrix | undefined): Place =>
  m === undefined ? p : placeOf({ ...p, maps: [m, ...p.maps], map: Geometry.times(p.map, m) })

/** The place inside a layer whose effects read as far as `reach` past what they draw; `holds` when it holds others. */
export const layerIn = (p: Place, reach: number, holds: boolean): Place => {
  const layers = holds || p.layers === "nested" ? "nested" : "one"
  const read = measured(p.maps, { x: 0, y: 0, width: reach, height: reach })
  const span = p.span + 2 * Math.max(read.width / p.canvas.width, read.height / p.canvas.height)
  return placeOf({ ...p, layers, span })
}

/** A mark's box where its element is written: as resvg measures it, and what of it may show. */
export interface Drawn {
  readonly whole: Box
  readonly seen: Box
}

/** The part of a box in another, no smaller than nothing. */
const meet = (a: Box, b: Box): Box => {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  }
}

/** A mark as its element's own box tells it: a picture where it is placed, and nothing cut off it. */
export const uncut = (m: Scene.Mark): Scene.Mark =>
  isImage(m)
    ? { ...m, ...Scene.placeImage(m).rect, radius: undefined, clip: undefined }
    : m.clip === undefined
    ? m
    : { ...m, clip: undefined }

/** A mark as what shows of it tells it: a picture where it is placed, cropped to its box. */
export const cropped = (m: Scene.Mark): Scene.Mark =>
  isImage(m) ? { ...m, ...meet(Scene.placeImage(m).rect, m), radius: undefined } : m

/**
 * What a mark's element draws where it is written, its lines `stroke` wide; none when none of it may show. It may when
 * its box and what may show meet in both their spaces, which for two boxes tells it exactly; what draws in a box that
 * is not finite is taken to. Text draws as far as half its size past its lines' box.
 */
export const drawnAt = (p: Place, m: Scene.Mark, stroke: number): Drawn | undefined => {
  const past = stroke / 2 + (isText(m) ? m.font.size / 2 : 0) + 1
  const own = (of: Scene.Mark): Box => Geometry.inflate(Scene.bounds([{ ...of, transform: undefined }]), past)
  const at = (box: Box): Box => m.transform === undefined ? box : through(box, m.transform)
  const seen = own(cropped(m))
  if (Geometry.isFiniteBox(seen)) {
    const map = m.transform === undefined ? p.map : Geometry.times(p.map, m.transform)
    const back = Geometry.invert(map)
    const meets = back !== undefined && Geometry.overlaps(through(seen, map), p.shown) &&
      Geometry.overlaps(seen, through(p.shown, back))
    if (!meets) return undefined
  }
  return { whole: at(own(uncut(m))), seen: at(seen) }
}

/** Whether a box lies in another. */
const within = (a: Box, b: Box): boolean =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height

/**
 * What to cut a layer to, in the space it is written in; none when it may be written as it is. It may when it ends by
 * the canvas's end and starts near the canvas; and in no other layer, when it ends in what resvg keeps. Its end is
 * asked, not its start, as glyphs may start far into their line's box.
 */
export const cutOf = (p: Place, drawn: Drawn): Box | undefined => {
  if (p.view === undefined || !Geometry.isFiniteBox(drawn.whole)) return undefined
  const { height, width } = p.canvas
  const at = measured(p.maps, drawn.whole)
  const nested = p.layers === "nested"
  const ends = nested ? 1 : 2
  if (at.x + at.width <= ends * width && at.y + at.height <= ends * height) {
    const near = nested ? around(p, Infinity).view : undefined
    if (near === undefined || within(drawn.whole, near)) return undefined
  }
  return meet(drawn.seen, p.view)
}

/** Whether a mark's own element is a layer: faded, or a picture cropped to its box or to its round corners. */
export const isLayer = (m: Scene.Mark): boolean =>
  (m.paint?.opacity !== undefined && m.paint.opacity < 1) ||
  (isImage(m) && Scene.placeImage(m).clip !== undefined)

/** Whether a line of a text is so tall that its glyphs may start past what resvg keeps, where its box does not. */
export const isGiant = (p: Place, m: Scene.Mark): boolean => {
  if (!isText(m)) return false
  const line = measured(p.maps, { x: 0, y: 0, width: 0, height: m.font.size * (m.font.lineHeight ?? 1.25) })
  return Math.hypot(line.width, line.height) > Math.min(p.canvas.width, p.canvas.height) / 2
}

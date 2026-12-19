/**
 * One mark's geometry blended across weighted peers: a box, an ellipse, an outline of as many points, an icon's
 * place and size, a text's drawn box (across the peers that are one text with it), an image's box, corners and focus.
 * Each mark is read once into the numbers its kind is drawn by (`geometryOf`), so a frame only takes their means.
 * Paint and transforms are blended apart (`paint.ts`, `matrix.ts`); texts that are not one text cross-fade
 * (`text.ts`). Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import { constFalse, constTrue } from "effect/Function"
import * as Number from "effect/Number"

type Mark = Scene.Mark

/** A mark's kinds (Scene's union), told apart by tag: `matchMark` over every kind, a guard for one. */
const { $is: isKind, $match: matchMark } = /*#__PURE__*/ Data.taggedEnum<Mark>()

/** A box. */
export const isRect = /*#__PURE__*/ isKind("Rect")

/** An ellipse. */
export const isEllipse = /*#__PURE__*/ isKind("Ellipse")

/** A mark drawn by an outline. */
export const isPath = /*#__PURE__*/ isKind("Path")

/** A text. */
export const isText = /*#__PURE__*/ isKind("Text")

/** An icon. */
export const isIcon = /*#__PURE__*/ isKind("Icon")

/** A picture. */
export const isImage = /*#__PURE__*/ isKind("Image")

/** Whether two outlines have as many contours, each with as many numbers. */
export const sameCounts = (a: Scene.Outline, b: Scene.Outline): boolean =>
  a.contours.length === b.contours.length &&
  Array.every(a.contours, (c, k) => c.points.length === (b.contours[k]?.points.length ?? -1))

/** Where a text's anchor sits along its widest line: 0 at its start, a half at its middle, 1 at its end. */
const along = (t: Scene.Text) => (t.anchor === "start" ? 0 : t.anchor === "middle" ? 0.5 : 1)

/** A text's widest line, as its box measures it: never under 0. */
export const widest = (t: Scene.Text): number => Math.max(0, Number.ReducerMax.combineAll(t.widths))

/**
 * Whether two texts are one text through a mix: the same words in the same face (family, weight, style and file),
 * laid out alike, so that only their box differs. An anchor lays one line out alike wherever it sits; two or more it
 * lays out otherwise, a short line at the start, the middle or the end of the box.
 */
export const sameText = (a: Scene.Text, b: Scene.Text): boolean =>
  a === b ||
  (a.font.family === b.font.family && (a.font.weight ?? 400) === (b.font.weight ?? 400) &&
    (a.font.style ?? "normal") === (b.font.style ?? "normal") && a.font.src === b.font.src &&
    a.lines.length === b.lines.length && (a.anchor === b.anchor || a.lines.length <= 1) &&
    Array.every(a.lines, (line, i) => line === b.lines[i]))

/** Whether two texts that are one text have one box but for its place: one anchor, size, line height and widths. */
const sameBox = (a: Scene.Text, b: Scene.Text): boolean =>
  a === b ||
  (a.anchor === b.anchor && a.font.size === b.font.size && a.font.lineHeight === b.font.lineHeight &&
    a.widths.length === b.widths.length && Array.every(a.widths, (w, i) => w === b.widths[i]))

/** Scene's line height where a font gives none, as a share of its size (a text's box). */
const LINE_HEIGHT = 1.25

/** A box or a picture with no size or corner under 0. */
const boxFloored = <M extends Scene.Rect | Scene.Image>(m: M): M => ({
  ...m,
  width: Math.max(0, m.width),
  height: Math.max(0, m.height),
  ...(m.radius !== undefined && { radius: Math.max(0, m.radius) })
})

/**
 * A mark with no size under 0: a box, a corner, an ellipse, an icon or a text (its lines' widths, its size and its line
 * height) a curve shrinks past nothing stays nothing.
 */
const floored: (m: Mark) => Mark = /*#__PURE__*/ matchMark({
  Rect: boxFloored,
  Image: boxFloored,
  Ellipse: (m) => ({ ...m, rx: Math.max(0, m.rx), ry: Math.max(0, m.ry) }),
  Icon: (m) => ({ ...m, size: Math.max(0, m.size) }),
  Text: (m) => ({
    ...m,
    widths: Array.map(m.widths, (w) => Math.max(0, w)),
    font: {
      ...m.font,
      size: Math.max(0, m.font.size),
      ...(m.font.lineHeight !== undefined && { lineHeight: Math.max(0, m.font.lineHeight) })
    }
  }),
  Path: (m) => m
})

/** A shape: a mark with an outline any other shape can morph into. */
export type Shape = Scene.Rect | Scene.Ellipse | Scene.Path

/** Whether a mark's kind is a shape's, read off its tag once. */
const shapeKind: (m: Mark) => boolean = /*#__PURE__*/ matchMark({
  Rect: constTrue,
  Ellipse: constTrue,
  Path: constTrue,
  Text: constFalse,
  Icon: constFalse,
  Image: constFalse
})

/** Whether a mark is a shape. */
export const isShape = (m: Mark): m is Shape => shapeKind(m)

/** A shape, matched by its kind. */
const { $match: matchShape } = /*#__PURE__*/ Data.taggedEnum<Shape>()

/** A shape's fields but its kind and geometry: what a path it morphs into keeps. */
export const identity = /*#__PURE__*/ matchShape({
  Rect: ({ _tag: _t, height: _h, radius: _r, width: _w, x: _x, y: _y, ...rest }) => rest,
  Ellipse: ({ _tag: _t, cx: _x, cy: _y, rx: _w, ry: _h, ...rest }) => rest,
  Path: ({ _tag: _t, outline: _o, ...rest }) => rest
})

/** A mark's geometry read to be blended at any weights, one for each mark it was read from (those it can blend with). */
export interface Geometry {
  /** The base laid at the weighted mean of those marks' geometry; the base itself where none of it changes. */
  readonly at: (weights: ReadonlyArray<number>) => Mark
}

/** The marks `is` holds for, each with its place among them all. */
const peersOf = <M extends Mark>(
  marks: ReadonlyArray<Mark>,
  is: (m: Mark) => m is M
): readonly [peers: ReadonlyArray<M>, places: ReadonlyArray<number>] => {
  const peers: Array<M> = []
  const places: Array<number> = []
  for (const [j, m] of marks.entries()) {
    if (!is(m)) continue
    peers.push(m)
    places.push(j)
  }
  return [peers, places]
}

/** Lists of as many numbers alike. */
export const sameNumbers = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean =>
  a === b || (a.length === b.length && Array.every(a, (v, i) => v === b[i]))

/**
 * Lists of as many numbers averaged by the weights at their `places`, number by number: `own`, the base's, when those
 * weights sum to nothing.
 */
export const meanOf = (
  lists: ReadonlyArray<ReadonlyArray<number>>,
  places: ReadonlyArray<number>,
  weights: ReadonlyArray<number>,
  own: ReadonlyArray<number>
): ReadonlyArray<number> => {
  // Plain loops: per number of every mark of every frame (bench/micro `stage2`, "a frame").
  let total = 0
  for (const j of places) total += weights[j] ?? 0
  if (total === 0) return own
  const out: Array<number> = []
  for (let i = 0; i < own.length; i++) {
    let sum = 0
    for (let k = 0; k < lists.length; k++) sum += (lists[k]?.[i] ?? 0) * (weights[places[k] ?? 0] ?? 0)
    // Weights that sum to one divide by nothing, so either end lands on its own numbers exactly.
    out.push(total === 1 ? sum : sum / total)
  }
  return out
}

/** The geometry of `peers`, each read into numbers by `read`, laid on the base by `lay`. */
const numeric = <M extends Mark>(
  base: M,
  [peers, places]: readonly [peers: ReadonlyArray<M>, places: ReadonlyArray<number>],
  read: (m: M) => ReadonlyArray<number>,
  lay: (v: ReadonlyArray<number>) => Mark
): Geometry => {
  const own = read(base)
  const lists = Array.map(peers, read)
  if (Array.every(lists, (l) => sameNumbers(l, own))) return { at: () => base }
  return {
    at: (weights) => {
      const m = lay(meanOf(lists, places, weights, own))
      // Only a curve past an end, a weight under 0, can take a size under 0.
      for (const w of weights) if (w < 0) return floored(m)
      return m
    }
  }
}

/** A path's points, contour by contour across the paths of its counts; a contour that does not change is kept. */
const pathGeometry = (base: Scene.Path, marks: ReadonlyArray<Mark>): Geometry => {
  const [peers, places] = peersOf(
    marks,
    (m): m is Scene.Path => isPath(m) && sameCounts(m.outline, base.outline)
  )
  const contours = Array.map(base.outline.contours, (c, k) => {
    const lists = Array.map(peers, (o) => o.outline.contours[k]?.points ?? c.points)
    return { c, lists, still: Array.every(lists, (l) => sameNumbers(l, c.points)) }
  })
  if (Array.every(contours, (c) => c.still)) return { at: () => base }
  return {
    at: (weights) => ({
      ...base,
      outline: {
        ...base.outline,
        contours: Array.map(
          contours,
          ({ c, lists, still }) => still ? c : { ...c, points: meanOf(lists, places, weights, c.points) }
        )
      }
    })
  }
}

/**
 * A text across the texts that are one text with it (`sameText`): moved, where they have one box (`sameBox`); else its
 * drawn box mixed (its left edge and width, its baseline, its size, its line height in px and each line's width, each
 * by weight) and anchored as `base` is, at its anchor's place across that box, so it slides and grows, drawn once.
 * Where `base`'s anchor goes over to another (one line: `sameText`), the box it is drawn in stays put.
 */
const textGeometry = (base: Scene.Text, marks: ReadonlyArray<Mark>): Geometry => {
  const held = peersOf(marks, (m): m is Scene.Text => isText(m) && sameText(m, base))
  if (Array.every(held[0], (o) => sameBox(o, base))) {
    return numeric(base, held, (o) => [o.x, o.y], (v) => ({ ...base, x: v[0] ?? base.x, y: v[1] ?? base.y }))
  }
  const spaced = Array.some(held[0], (o) => o.font.lineHeight !== undefined)
  return numeric(
    base,
    held,
    (o) => [
      o.x - along(o) * widest(o),
      widest(o),
      o.y,
      o.font.size,
      (o.font.lineHeight ?? LINE_HEIGHT) * o.font.size,
      ...Array.map(base.widths, (w, i) => o.widths[i] ?? w)
    ],
    (v) => {
      const size = v[3] ?? base.font.size
      return {
        ...base,
        x: (v[0] ?? 0) + along(base) * (v[1] ?? 0),
        y: v[2] ?? base.y,
        widths: Array.drop(v, 5),
        font: { ...base.font, size, ...(spaced && size > 0 && { lineHeight: (v[4] ?? 0) / size }) }
      }
    }
  )
}

/** A box and its corners across the boxes. */
const rectGeometry = (base: Scene.Rect, marks: ReadonlyArray<Mark>): Geometry => {
  const held = peersOf(marks, isRect)
  const rounded = Array.some(held[0], (o) => o.radius !== undefined)
  return numeric(base, held, (o) => [o.x, o.y, o.width, o.height, o.radius ?? 0], (v) => ({
    ...base,
    x: v[0] ?? base.x,
    y: v[1] ?? base.y,
    width: v[2] ?? base.width,
    height: v[3] ?? base.height,
    ...(rounded && { radius: v[4] ?? 0 })
  }))
}

/** An image's box, corners and focus across the images: the focus pans. */
const imageGeometry = (base: Scene.Image, marks: ReadonlyArray<Mark>): Geometry => {
  const held = peersOf(marks, isImage)
  const rounded = Array.some(held[0], (o) => o.radius !== undefined)
  const aimed = Array.some(held[0], (o) => o.focus !== undefined)
  return numeric(
    base,
    held,
    (o) => [o.x, o.y, o.width, o.height, o.radius ?? 0, o.focus?.[0] ?? 0.5, o.focus?.[1] ?? 0.5],
    (v) => ({
      ...base,
      x: v[0] ?? base.x,
      y: v[1] ?? base.y,
      width: v[2] ?? base.width,
      height: v[3] ?? base.height,
      ...(rounded && { radius: v[4] ?? 0 }),
      ...(aimed && { focus: [v[5] ?? 0.5, v[6] ?? 0.5] as const })
    })
  )
}

/** An ellipse's centre and radii across the ellipses. */
const ellipseGeometry = (base: Scene.Ellipse, marks: ReadonlyArray<Mark>): Geometry =>
  numeric(base, peersOf(marks, isEllipse), (o) => [o.cx, o.cy, o.rx, o.ry], (v) => ({
    ...base,
    cx: v[0] ?? base.cx,
    cy: v[1] ?? base.cy,
    rx: v[2] ?? base.rx,
    ry: v[3] ?? base.ry
  }))

/** An icon's place and size across the icons. */
const iconGeometry = (base: Scene.Icon, marks: ReadonlyArray<Mark>): Geometry =>
  numeric(
    base,
    peersOf(marks, isIcon),
    (o) => [o.x, o.y, o.size],
    (v) => ({ ...base, x: v[0] ?? base.x, y: v[1] ?? base.y, size: v[2] ?? base.size })
  )

/** `base`'s geometry across `marks` (itself among them), each mark read once (its transform is blended apart). */
export const geometryOf = (base: Mark, marks: ReadonlyArray<Mark>): Geometry => {
  if (isRect(base)) return rectGeometry(base, marks)
  if (isEllipse(base)) return ellipseGeometry(base, marks)
  if (isPath(base)) return pathGeometry(base, marks)
  if (isIcon(base)) return iconGeometry(base, marks)
  if (isImage(base)) return imageGeometry(base, marks)
  return textGeometry(base satisfies Scene.Text, marks)
}

/**
 * `o` with no key written undefined: itself when it has none. A key a drawing writes undefined is a key left out, and a
 * scene's Schema refuses it written.
 */
export const defined = <A extends object>(o: A): A => {
  let out: A | undefined
  for (const k in o) {
    if (o[k] === undefined) Reflect.deleteProperty(out ??= { ...o }, k)
  }
  return out ?? o
}

/** A mark with no key written undefined (`defined`), nor its paint, pose, clip or font one; itself when none is. */
export const tidy = (mark: Mark): Mark => {
  const m = defined(mark)
  const paint = m.paint === undefined ? undefined : defined(m.paint)
  const pose = m.pose === undefined ? undefined : defined(m.pose)
  const clip = m.clip === undefined ? undefined : defined(m.clip)
  const own: Mark = paint === m.paint && pose === m.pose && clip === m.clip
    ? m
    : { ...m, ...(paint && { paint }), ...(pose && { pose }), ...(clip && { clip }) }
  if (!isText(own)) return own
  const font = defined(own.font)
  return font === own.font ? own : { ...own, font }
}

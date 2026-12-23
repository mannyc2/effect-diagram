/**
 * One mark's geometry blended across weighted peers: a box, an ellipse, an outline of as many points, an icon's
 * place and size, a text's drawn box (across the peers that are one text with it), an image's box, corners and focus.
 * Each mark is read once into the numbers its kind is drawn by (`geometryOf`), so a frame only takes their means.
 * Paint and transforms are blended apart (`paint.ts`, `held.ts`); texts that are not one text cross-fade
 * (`text.ts`). Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import { meanAt, meansOf, type Numbers } from "./mean.ts"

type Mark = Scene.Mark

/** A mark's kinds (Scene's union), told apart by tag. */
const { $is: isKind } = /*#__PURE__*/ Data.taggedEnum<Mark>()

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

/** A size a blend gives: a curve past an end, a weight under 0, shrinks it to nothing, no further. */
const size = (v = 0): number => Math.max(0, v)

/** A shape: a mark with an outline any other shape can morph into. */
export type Shape = Scene.Rect | Scene.Ellipse | Scene.Path

/** Whether a mark is a shape. */
export const isShape = (m: Mark): m is Shape => isRect(m) || isEllipse(m) || isPath(m)

/** A shape, matched by its kind. */
const { $match: matchShape } = /*#__PURE__*/ Data.taggedEnum<Shape>()

/** A shape's fields but its kind and geometry: what a path it morphs into keeps. */
export const identity = /*#__PURE__*/ matchShape({
  Rect: ({ _tag: _t, height: _h, radius: _r, width: _w, x: _x, y: _y, ...rest }) => rest,
  Ellipse: ({ _tag: _t, cx: _x, cy: _y, rx: _w, ry: _h, ...rest }) => rest,
  Path: ({ _tag: _t, outline: _o, ...rest }) => rest
})

/** A mark's geometry at any weights, one for each mark it was read from: the base itself where none of it changes. */
export type Geometry = (weights: Numbers) => Mark

/**
 * `base`'s geometry across the `marks` it blends with (those `is` holds for, itself among them): each read into numbers
 * by `read`, their mean laid on the base by `lay`.
 */
const laid = <M extends Mark>(
  base: M,
  marks: ReadonlyArray<Mark>,
  is: (m: Mark) => m is M,
  read: (m: M) => Numbers,
  lay: (v: Numbers) => Mark
): Geometry => {
  const places = Array.flatMap(marks, (m, j) => is(m) ? [j] : [])
  const means = meansOf(Array.map(Array.filter(marks, is), read), read(base), places)
  return means.still ? () => base : (weights) => lay(meanAt(means, weights))
}

/** A box, its corners and an image's focus (which pans) across the boxes or the images. */
const boxGeometry = (base: Scene.Rect | Scene.Image, marks: ReadonlyArray<Mark>): Geometry => {
  const isPeer = (m: Mark): m is Scene.Rect | Scene.Image =>
    (isRect(m) || isImage(m)) && Predicate.isTagged(m, base._tag)
  const peers = Array.filter(marks, isPeer)
  const rounded = Array.some(peers, (o) => o.radius !== undefined)
  const aimed = Array.some(peers, (o) => isImage(o) && o.focus !== undefined)
  return laid(
    base,
    marks,
    isPeer,
    (o) => [o.x, o.y, o.width, o.height, o.radius ?? 0, ...((isImage(o) ? o.focus : undefined) ?? [0.5, 0.5])],
    (v) => ({
      ...base,
      x: v[0] ?? 0,
      y: v[1] ?? 0,
      width: size(v[2]),
      height: size(v[3]),
      ...(rounded && { radius: size(v[4]) }),
      ...(aimed && { focus: [v[5] ?? 0.5, v[6] ?? 0.5] as const })
    })
  )
}

/** A path's points, contour by contour across the paths of its counts; a contour that does not change is kept. */
const pathGeometry = (base: Scene.Path, marks: ReadonlyArray<Mark>): Geometry => {
  const isPeer = (m: Mark): m is Scene.Path => isPath(m) && sameCounts(m.outline, base.outline)
  const peers = Array.filter(marks, isPeer)
  const places = Array.flatMap(marks, (m, j) => isPeer(m) ? [j] : [])
  const contours = Array.map(base.outline.contours, (c, k) => ({
    c,
    means: meansOf(Array.map(peers, (o) => o.outline.contours[k]?.points ?? c.points), c.points, places)
  }))
  if (Array.every(contours, ({ means }) => means.still)) return () => base
  return (weights) => ({
    ...base,
    outline: {
      ...base.outline,
      contours: Array.map(contours, ({ c, means }) => means.still ? c : { ...c, points: meanAt(means, weights) })
    }
  })
}

/**
 * A text across the texts that are one text with it (`sameText`): moved, where they have one box (`sameBox`); else its
 * drawn box mixed (its left edge and width, its baseline, its size, its line height in px and each line's width, each
 * by weight) and anchored as `base` is, at its anchor's place across that box, so it slides and grows, drawn once.
 * Where `base`'s anchor goes over to another (one line: `sameText`), the box it is drawn in stays put.
 */
const textGeometry = (base: Scene.Text, marks: ReadonlyArray<Mark>): Geometry => {
  const isPeer = (m: Mark): m is Scene.Text => isText(m) && sameText(m, base)
  const peers = Array.filter(marks, isPeer)
  if (Array.every(peers, (o) => sameBox(o, base))) {
    return laid(base, marks, isPeer, (o) => [o.x, o.y], (v) => ({ ...base, x: v[0] ?? 0, y: v[1] ?? 0 }))
  }
  const spaced = Array.some(peers, (o) => o.font.lineHeight !== undefined)
  return laid(
    base,
    marks,
    isPeer,
    (o) => [
      o.x - along(o) * widest(o),
      widest(o),
      o.y,
      o.font.size,
      (o.font.lineHeight ?? LINE_HEIGHT) * o.font.size,
      ...Array.map(base.widths, (w, i) => o.widths[i] ?? w)
    ],
    ([left = 0, width = 0, y = 0, tall, line, ...widths]) => {
      const em = size(tall)
      return {
        ...base,
        x: left + along(base) * width,
        y,
        widths: Array.map(widths, size),
        font: { ...base.font, size: em, ...(spaced && em > 0 && { lineHeight: size(line) / em }) }
      }
    }
  )
}

/** `base`'s geometry across `marks` (itself among them), each mark read once (its transform is blended apart). */
export const geometryOf = (base: Mark, marks: ReadonlyArray<Mark>): Geometry => {
  if (isRect(base) || isImage(base)) return boxGeometry(base, marks)
  if (isPath(base)) return pathGeometry(base, marks)
  if (isText(base)) return textGeometry(base, marks)
  return isIcon(base)
    ? laid(
      base,
      marks,
      isIcon,
      (o) => [o.x, o.y, o.size],
      (v) => ({ ...base, x: v[0] ?? 0, y: v[1] ?? 0, size: size(v[2]) })
    )
    : laid(
      base satisfies Scene.Ellipse,
      marks,
      isEllipse,
      (o) => [o.cx, o.cy, o.rx, o.ry],
      (v) => ({ ...base, cx: v[0] ?? 0, cy: v[1] ?? 0, rx: size(v[2]), ry: size(v[3]) })
    )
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

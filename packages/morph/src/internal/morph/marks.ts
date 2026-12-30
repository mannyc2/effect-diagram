/**
 * One mark's geometry blended across weighted peers: a box, an ellipse, an outline of as many points, an icon's
 * place and size, a text's drawn box (across the peers that are one text with it), an image's box, corners and focus.
 * Each mark is read once into the numbers its kind is drawn by (`geometryOf`), so a frame only takes their means.
 * Paint and transforms are blended apart (`paint.ts`, `held.ts`); texts that are not one text cross-fade
 * (`text.ts`). Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import { meanAt, meansOf, type Numbers } from "./mean.ts"

type Mark = Scene.Mark

/** Whether two outlines have as many contours, each with as many numbers. */
export const sameCounts = (a: Scene.Outline, b: Scene.Outline): boolean =>
  a.contours.length === b.contours.length &&
  Array.every(a.contours, (c, k) => c.points.length === (b.contours[k]?.points.length ?? -1))

/** Where a text's anchor sits along its widest line: 0 at its start, a half at its middle, 1 at its end. */
const along = (t: Scene.Text) => (t.anchor === "start" ? 0 : t.anchor === "middle" ? 0.5 : 1)

/** A text's widest line, as its box measures it: never under 0. */
export const widest = (t: Scene.Text): number => Math.max(0, Number.ReducerMax.combineAll(t.widths))

/** A shape: a mark with an outline any other shape can morph into. */
export type Shape = Scene.Rect | Scene.Ellipse | Scene.Path

/** A shape, matched by its kind. */
const { $match: matchShape } = /*#__PURE__*/ Data.taggedEnum<Shape>()

/** A shape's fields but its kind and geometry: what a path it morphs into keeps. */
export const identity = /*#__PURE__*/ matchShape({
  Rect: ({ _tag: _t, height: _h, radius: _r, width: _w, x: _x, y: _y, ...rest }) => rest,
  Ellipse: ({ _tag: _t, cx: _x, cy: _y, rx: _w, ry: _h, ...rest }) => rest,
  Path: ({ _tag: _t, outline: _o, ...rest }) => rest
})

/** A text's pieces, line after line; none for a text that is all set one way, and any other mark. */
export const piecesOf = (m: Mark): NonNullable<Scene.Text["pieces"]>[number] =>
  Scene.isText(m) ? Array.flatten(m.pieces ?? []) : []

/** `m` with each of its pieces (`piecesOf`) in the colour `fillOf` gives it, told what it names and its place. */
export const refilled = (m: Mark, fillOf: (named: string | undefined, k: number) => string | undefined): Mark => {
  if (!Scene.isText(m) || m.pieces === undefined) return m
  let k = 0
  const pieces = Array.map(m.pieces, (line) =>
    Array.map(line, (piece) => {
      const fill = fillOf(piece.fill, k++)
      return fill === piece.fill ? piece : { ...piece, fill }
    }))
  return { ...m, pieces }
}

/** A mark's geometry at any weights, one for each mark it was read from: the base itself where none of it changes. */
export type Geometry = (weights: Numbers) => Mark

/** Whether a mark's numbers mix with `base`'s: a path's of as many points, a text's where the two are one text. */
const mixes = (base: Mark, m: Mark): boolean =>
  Scene.isPath(base)
    ? Scene.isPath(m) && sameCounts(m.outline, base.outline)
    : Predicate.isTagged(m, base._tag) && (!Scene.isText(base) || Scene.alike(base, m))

/**
 * A mark's numbers as `base` mixes with them: a text's place is that of `base`'s anchor across its widest line, so its
 * drawn box slides and grows through a mix, and stays put where one anchor goes over to another.
 */
const beside = (base: Mark, m: Mark): Scene.Numbers => {
  const own = Scene.numbersOf(m)
  return Scene.isText(base) && Scene.isText(m) && m.anchor !== base.anchor
    ? { ...own, places: [[m.x + (along(base) - along(m)) * widest(m), m.y]] }
    : own
}

/**
 * `base`'s geometry across the `marks` it mixes with, itself among them, each read once (its transform is blended apart):
 * every number the mean of theirs by weight.
 */
export const geometryOf = (base: Mark, marks: ReadonlyArray<Mark>): Geometry => {
  if (marks.length < 2) return () => base
  const at = Array.flatMap(marks, (m, j) => mixes(base, m) ? [j] : [])
  const peers = Array.flatMap(marks, (m) => mixes(base, m) ? [beside(base, m)] : [])
  const own = Scene.numbersOf(base)
  const places = Array.map(own.places, (run, k) => meansOf(Array.map(peers, (p) => p.places[k] ?? run), run, at))
  const sizes = meansOf(Array.map(peers, (p) => p.sizes), own.sizes, at)
  if (sizes.still && Array.every(places, (run) => run.still)) return () => base
  return (weights) =>
    Scene.drawnBy(base, {
      places: Array.map(places, (run) => meanAt(run, weights)),
      sizes: sizes.still ? undefined : meanAt(sizes, weights)
    })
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
  if (!Scene.isText(own)) return own
  const font = defined(own.font)
  return font === own.font ? own : { ...own, font }
}

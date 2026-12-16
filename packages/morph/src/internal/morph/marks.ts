/**
 * One mark's geometry blended across weighted peers: a box, an ellipse, an outline of as many points, an icon's
 * place and size, a text's drawn box (across the peers that are one text with it), an image's box, corners and focus.
 * Paint and transforms are blended apart (`paint.ts`, `matrix.ts`); texts that are not one text cross-fade
 * (`text.ts`). Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"

type Mark = Scene.Mark

/** A weighted mean of what `get` reads off each peer, `fb` when none has it. */
export const avg = <A>(list: ReadonlyArray<readonly [A, number]>, get: (x: A) => number | undefined, fb: number) => {
  let sum = 0
  let ws = 0
  for (const [o, w] of list) {
    const v = get(o)
    if (v !== undefined) {
      sum = sum + v * w
      ws = ws + w
    }
  }
  return Option.getOrElse(Number.divide(sum, ws), () => fb)
}

/** Whether two outlines have as many contours, each with as many numbers. */
export const sameCounts = (a: Scene.Outline, b: Scene.Outline): boolean =>
  a.contours.length === b.contours.length &&
  Array.every(a.contours, (c, k) => c.points.length === (b.contours[k]?.points.length ?? -1))

/** An image's box, corners and focus across its peers that are images: the focus pans. */
const imageMix = (base: Scene.Image, peers: ReadonlyArray<readonly [Mark, number]>): Scene.Image => {
  const is = Array.filter(peers, (e): e is readonly [Scene.Image, number] => e[0]._tag === "Image")
  const f = (k: "x" | "y" | "width" | "height") => avg(is, (o) => o[k], base[k])
  const has = (k: "radius" | "focus") => base[k] !== undefined || Array.some(is, ([o]) => o[k] !== undefined)
  const focus = (k: 0 | 1) => avg(is, (o) => o.focus?.[k] ?? 0.5, base.focus?.[k] ?? 0.5)
  return {
    ...base,
    x: f("x"),
    y: f("y"),
    width: f("width"),
    height: f("height"),
    ...(has("radius") && { radius: avg(is, (o) => o.radius ?? 0, base.radius ?? 0) }),
    ...(has("focus") && { focus: [focus(0), focus(1)] })
  }
}

/** A path's points averaged across its peers that are paths of the same counts. */
const pathMix = (base: Scene.Path, peers: ReadonlyArray<readonly [Mark, number]>): Scene.Path => {
  // pattern-exception: PAT-04 — once per mark of every frame a transition makes (bench: frames of the motion bench's flowchart morph, 1440 to 390 px, 7.4% slower than 3f516fe6 through Effect's Array.filter and Array.some, 3.3% native)
  /* oxlint-disable effecttsgo/prefer-effect-array */
  const ps = peers.filter(
    (e): e is readonly [Scene.Path, number] => e[0]._tag === "Path" && sameCounts(e[0].outline, base.outline)
  )
  return {
    ...base,
    outline: {
      ...base.outline,
      contours: base.outline.contours.map((c, k) => ({
        ...c,
        points: c.points.map((v, i) => avg(ps, (o) => o.outline.contours[k]?.points[i], v))
      }))
    }
  }
  /* oxlint-enable effecttsgo/prefer-effect-array */
}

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

/**
 * A text across peers that are one text with it (`sameText`) in other boxes: its drawn box mixed (its left edge and
 * width, its baseline, each line's width, its size and its line height in px, each by weight) and anchored as `base`
 * is, at its anchor's place across that box, so it slides and grows, drawn once. Where `base`'s anchor goes over to
 * another (one line: `sameText`), the box it is drawn in stays put.
 */
const textMix = (base: Scene.Text, ts: ReadonlyArray<readonly [Scene.Text, number]>): Scene.Text => {
  const size = avg(ts, (o) => o.font.size, base.font.size)
  const px = (o: Scene.Text) => (o.font.lineHeight ?? LINE_HEIGHT) * o.font.size
  const lineHeight = Array.some(ts, ([o]) => o.font.lineHeight !== undefined) && size > 0
    ? { lineHeight: avg(ts, px, px(base)) / size }
    : undefined
  const left = avg(ts, (o) => o.x - along(o) * widest(o), base.x - along(base) * widest(base))
  return {
    ...base,
    x: left + along(base) * avg(ts, widest, widest(base)),
    y: avg(ts, (o) => o.y, base.y),
    widths: Array.map(base.widths, (w, i) => avg(ts, (o) => o.widths[i], w)),
    font: { ...base.font, size, ...lineHeight }
  }
}

/** Blends one mark's numeric geometry across weighted peers (its transform is blended apart). */
export const mixMarks = (base: Mark, peers: ReadonlyArray<readonly [Mark, number]>): Mark => {
  // pattern-exception: PAT-04 — once per mark of every frame a transition makes (bench: frames of the motion bench's flowchart morph, 1440 to 390 px, 7.4% slower than 3f516fe6 through Effect's Array.filter and Array.some, 3.3% native)
  /* oxlint-disable effecttsgo/prefer-effect-array */
  switch (base._tag) {
    case "Rect": {
      const rs = peers.filter((e): e is readonly [Scene.Rect, number] => e[0]._tag === "Rect")
      const f = (k: "x" | "y" | "width" | "height") => avg(rs, (o) => o[k], base[k])
      const hasR = base.radius !== undefined || rs.some(([o]) => o.radius !== undefined)
      return {
        ...base,
        x: f("x"),
        y: f("y"),
        width: f("width"),
        height: f("height"),
        ...(hasR && { radius: avg(rs, (o) => o.radius ?? 0, base.radius ?? 0) })
      }
    }
    case "Image":
      return imageMix(base, peers)
    case "Ellipse": {
      const es = peers.filter((e): e is readonly [Scene.Ellipse, number] => e[0]._tag === "Ellipse")
      const f = (k: "cx" | "cy" | "rx" | "ry") => avg(es, (o) => o[k], base[k])
      return { ...base, cx: f("cx"), cy: f("cy"), rx: f("rx"), ry: f("ry") }
    }
    case "Path":
      return pathMix(base, peers)
    case "Icon": {
      const is = peers.filter((e): e is readonly [Scene.Icon, number] => e[0]._tag === "Icon")
      return {
        ...base,
        x: avg(is, (o) => o.x, base.x),
        y: avg(is, (o) => o.y, base.y),
        size: avg(is, (o) => o.size, base.size)
      }
    }
    case "Text": {
      const ts = peers.filter((e): e is readonly [Scene.Text, number] => e[0]._tag === "Text" && sameText(e[0], base))
      return ts.every(([o]) => sameBox(o, base))
        ? { ...base, x: avg(ts, (o) => o.x, base.x), y: avg(ts, (o) => o.y, base.y) }
        : textMix(base, ts)
    }
    default:
      return base satisfies never
  }
  /* oxlint-enable effecttsgo/prefer-effect-array */
}

/**
 * A mark with no size under 0: a box, a corner, an ellipse, an icon or a text (its lines' widths, its size and its line
 * height) a curve shrinks past nothing stays nothing.
 */
export const floored = (m: Mark): Mark => {
  switch (m._tag) {
    case "Rect":
    case "Image":
      return {
        ...m,
        width: Math.max(0, m.width),
        height: Math.max(0, m.height),
        ...(m.radius !== undefined && { radius: Math.max(0, m.radius) })
      }
    case "Ellipse":
      return { ...m, rx: Math.max(0, m.rx), ry: Math.max(0, m.ry) }
    case "Icon":
      return { ...m, size: Math.max(0, m.size) }
    case "Text":
      return {
        ...m,
        widths: Array.map(m.widths, (w) => Math.max(0, w)),
        font: {
          ...m.font,
          size: Math.max(0, m.font.size),
          ...(m.font.lineHeight !== undefined && { lineHeight: Math.max(0, m.font.lineHeight) })
        }
      }
    default:
      return m
  }
}

/** A shape: a mark with an outline any other shape can morph into. */
export type Shape = Scene.Rect | Scene.Ellipse | Scene.Path

/** Whether a mark is a shape. */
export const isShape = (m: Mark): m is Shape => m._tag === "Rect" || m._tag === "Ellipse" || m._tag === "Path"

/** A shape's fields but its kind and geometry: what a path it morphs into keeps. */
export const identity = (m: Shape) => {
  switch (m._tag) {
    case "Rect": {
      const { _tag: _t, height: _h, radius: _r, width: _w, x: _x, y: _y, ...rest } = m
      return rest
    }
    case "Ellipse": {
      const { _tag: _t, cx: _x, cy: _y, rx: _w, ry: _h, ...rest } = m
      return rest
    }
    case "Path": {
      const { _tag: _t, outline: _o, ...rest } = m
      return rest
    }
  }
}

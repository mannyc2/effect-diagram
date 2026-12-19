/**
 * A mark as the element the writer draws it with, before its paint is written (`describeMark`), and an outline as path
 * data: sink-agnostic, so the SVG writer and a renderer of one's own (the live board's views) draw the same geometry.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { num } from "./escape.ts"
import { isImage, matchDrawn } from "./tags.ts"

/**
 * A mark as the element the writer draws it with, before its paint is written: the element's `tag`, its geometry and
 * type as `attrs` (each number in `num`'s format, an attribute left out where it is undefined), the `paint` it is
 * drawn with, and `fill`, the token it fills with when its paint names none. A text's lines are `spans` (`<tspan>`)
 * and its `family` the face it asks for; an icon draws its `text`. A picture is drawn at `rect`, cut to `clip` when
 * it is cropped or round-cornered (in its own space); a picture the writer cannot load is a `placeholder`, its box
 * round-cornered and drawn in a dashed line. Text in `text` and `spans` is as the scene holds it: a writer escapes it.
 * @stability unstable
 */
export type DescribedMark =
  | {
    readonly tag: "rect" | "ellipse" | "path"
    readonly fill: "none"
    readonly attrs: Record<string, string | undefined>
    readonly paint: Scene.Paint | undefined
  }
  | {
    readonly tag: "icon"
    readonly fill: "text2"
    readonly attrs: Record<string, string | undefined>
    readonly paint: Scene.Paint | undefined
    readonly text: string
  }
  | {
    readonly tag: "text"
    readonly fill: "text"
    readonly attrs: Record<string, string | undefined>
    readonly paint: Scene.Paint | undefined
    readonly family: string
    readonly spans: ReadonlyArray<{ readonly attrs: Record<string, string | undefined>; readonly text: string }>
  }
  | {
    readonly tag: "image"
    readonly fill: undefined
    readonly attrs: Record<string, string | undefined>
    /** A picture's opacity alone: it takes no fill or stroke. */
    readonly paint: Scene.Paint | undefined
    /** The box the picture is cut to, in the image's own space, with its corners; none when it is not cut. */
    readonly clip: Scene.Placed["clip"]
    /** Where the picture is drawn. */
    readonly rect: Scene.Box
  }
  | {
    /** A picture the writer could not load: its box, round-cornered. */
    readonly tag: "placeholder"
    readonly fill: "none"
    readonly attrs: Record<string, string | undefined>
    /** A thin dashed line, half seen, in the first quiet ink the palette has. */
    readonly paint: Scene.Paint
  }

const ASSET = /^asset:/i

/** The address of an image as a writer with no `Assets` loads it: as it is, when that is safe and names no asset. */
export const loadAsIs = (href: string): string | undefined =>
  Option.isNone(Scene.safeImageHref(href)) || ASSET.test(href) ? undefined : href

/** A missing picture's paint: a thin dashed line, half seen, in the first quiet ink the palette has. */
const placeholderPaint = (palette: Scene.Scene["palette"], m: Scene.Mark): Scene.Paint => ({
  fill: "none",
  stroke: Record.has(palette, "border")
    ? "border"
    : Record.has(palette, "text2")
    ? "text2"
    : Record.has(palette, "text")
    ? "text"
    : "currentColor",
  strokeWidth: 1,
  dash: [4, 4],
  opacity: (m.paint?.opacity ?? 1) / 2
})

/** An image's paint: its opacity alone, as a picture takes no fill or stroke. */
const picturePaint = (p: Scene.Paint | undefined): Scene.Paint | undefined =>
  p?.opacity === undefined ? undefined : { opacity: p.opacity }

/** An image as `describeMark` gives it: placed by `Scene.placeImage`, or, with no address to load, a placeholder. */
const describeImage = (m: Scene.Image, href: string | undefined, palette: Scene.Scene["palette"]): DescribedMark => {
  const w = Math.max(0, m.width)
  const h = Math.max(0, m.height)
  if (href === undefined) {
    const rx = m.radius && m.radius > 0 ? num(Math.min(m.radius, w / 2, h / 2)) : undefined
    return {
      tag: "placeholder",
      fill: "none",
      attrs: { x: num(m.x), y: num(m.y), width: num(w), height: num(h), rx },
      paint: placeholderPaint(palette, m)
    }
  }
  const { aspect, clip, rect } = Scene.placeImage(m)
  return {
    tag: "image",
    fill: undefined,
    paint: picturePaint(m.paint),
    clip,
    rect,
    attrs: {
      x: num(rect.x),
      y: num(rect.y),
      width: num(rect.width),
      height: num(rect.height),
      href,
      preserveAspectRatio: aspect === "xMidYMid meet" ? undefined : aspect,
      "aria-label": m.alt
    }
  }
}

/**
 * Sink-agnostic geometry & typography description for one mark, clamping negative dimensions, with the paint it is
 * drawn with (a missing picture's from `palette`). `load` gives an image's address as the writer loads it (`loadAsIs`
 * without `Assets`); with none, the image is a placeholder.
 */
export const describeMark = (
  m: Scene.Mark,
  palette: Scene.Scene["palette"],
  load: (href: string) => string | undefined = loadAsIs
): DescribedMark => (isImage(m) ? describeImage(m, load(m.href), palette) : drawnOf(m))

/** Each mark but a picture as its element: a matcher, as the writer describes every mark it draws. */
const drawnOf: (m: Exclude<Scene.Mark, Scene.Image>) => DescribedMark = /*#__PURE__*/ matchDrawn({
  Rect: (m): DescribedMark => {
    const w = Math.max(0, m.width)
    const h = Math.max(0, m.height)
    return {
      tag: "rect",
      fill: "none",
      attrs: {
        x: num(m.x),
        y: num(m.y),
        width: num(w),
        height: num(h),
        rx: m.radius && m.radius > 0 ? num(Math.min(m.radius, w / 2, h / 2)) : undefined
      },
      paint: m.paint
    }
  },
  Ellipse: (m): DescribedMark => ({
    tag: "ellipse",
    fill: "none",
    attrs: { cx: num(m.cx), cy: num(m.cy), rx: num(Math.max(0, m.rx)), ry: num(Math.max(0, m.ry)) },
    paint: m.paint
  }),
  Path: (m): DescribedMark => ({
    tag: "path",
    fill: "none",
    attrs: { d: pathData(m.outline), "fill-rule": m.outline.fillRule === "evenodd" ? "evenodd" : undefined },
    paint: m.paint
  }),
  Icon: (m): DescribedMark => {
    const size = Math.max(0, m.size)
    return {
      tag: "icon",
      fill: "text2",
      attrs: { x: num(m.x), y: num(m.y + size * 0.8), "font-size": num(size) },
      paint: m.paint,
      text: m.name
    }
  },
  Text: (m): DescribedMark => {
    const f = m.font
    const size = Math.max(0, f.size)
    const lh = (f.lineHeight ?? 1.25) * size
    return {
      tag: "text",
      fill: "text",
      family: f.family,
      attrs: {
        "font-size": num(size),
        "font-weight": f.weight && f.weight !== 400 ? num(f.weight) : undefined,
        "font-style": f.style === "italic" ? f.style : undefined,
        "text-anchor": m.anchor === "start" ? undefined : m.anchor
      },
      paint: m.paint,
      spans: Array.map(m.lines, (text, i) => {
        const w = m.widths[i] ?? 0
        return {
          text,
          attrs: {
            x: num(m.x),
            y: num(m.y + i * lh),
            textLength: w > 0 ? num(w) : undefined,
            lengthAdjust: w > 0 ? "spacingAndGlyphs" : undefined
          }
        }
      })
    }
  }
})

/** Path data for one contour; a cubic whose handles lie on its chord is written as a line. */
const contourData = ({ closed, points: p }: Scene.Contour): string => {
  const v = (i: number) => p[i] ?? 0
  let d = p.length < 2 ? "" : `M${num(v(0))} ${num(v(1))}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const x0 = v(i - 2)
    const y0 = v(i - 1)
    const x1 = v(i + 4)
    const y1 = v(i + 5)
    const off = (j: number) =>
      Math.abs((x1 - x0) * (v(j + 1) - y0) - (y1 - y0) * (v(j) - x0)) > 0.01 * Math.max(1, Math.hypot(x1 - x0, y1 - y0))
    // Written out, not mapped: through Effect's Array.map and join per segment, a morph's frames wrote a tenth slower.
    d += off(i) || off(i + 2)
      ? `C${num(v(i))} ${num(v(i + 1))} ${num(v(i + 2))} ${num(v(i + 3))} ${num(x1)} ${num(y1)}`
      : `L${num(x1)} ${num(y1)}`
  }
  return closed && d !== "" ? d + "Z" : d
}

/** Path data for an outline: each contour a subpath of its own, closed with `Z` when it closes. */
export const pathData = (o: Scene.Outline): string =>
  o.contours.length === 1 ? contourData(o.contours[0] ?? { points: [], closed: false }) : joined(o.contours)

const joined = (contours: ReadonlyArray<Scene.Contour>): string => {
  let d = ""
  for (const c of contours) d += contourData(c)
  return d
}

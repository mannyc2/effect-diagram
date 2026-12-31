/**
 * What a drawing is made of, for any writer: elements with their geometry, their colours as the scene names them, and
 * the definitions they name. `markOf` gives a mark's own element, `elements.ts` the whole scene's.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { fixed, fontStack, isMonospaced, num, safeCssValue } from "./escape.ts"
import { matchDrawn } from "./tags.ts"

/**
 * A colour an element paints: the property it sets, and a palette token, a CSS colour or `none`.
 * @stability unstable
 */
export interface Colour {
  readonly property: "fill" | "stroke" | "stop-color" | "flood-color"
  readonly value: string
}

/**
 * An element a scene is drawn with, or a part of a definition. A writer writes its numbers through `num`, each colour
 * its own way (a class, a style, a value), and what `refs` name once in its `<defs>`, under an id of its own.
 * @stability unstable
 */
export interface Element {
  readonly tag: string
  /** Its attributes; one left out where it is undefined. */
  readonly attrs: Readonly<Record<string, string | number | undefined>>
  readonly colours?: ReadonlyArray<Colour> | undefined
  /** Attributes that name a definition: a gradient it is painted with, what it is cut to, filtered through or repeats. */
  readonly refs?: Readonly<Record<string, Element | undefined>> | undefined
  readonly children?: ReadonlyArray<Element | string> | undefined
  /** The mark it draws. */
  readonly mark?: Scene.Mark | undefined
  /** Its name among its siblings: its mark's id, or its group's, layer's or camera's. */
  readonly key?: string | undefined
}

/** What marks are drawn with: palette, gradients and patterns, face, and an image's address as written, if it is. */
export interface Drawing {
  readonly palette: Scene.Scene["palette"]
  readonly fills: ReadonlyMap<string, Element>
  readonly face: string
  readonly load: (href: string) => string | undefined
}

/** A box, its corners no rounder than half its shorter side. */
export const rectOf = (b: Scene.Box, radius = 0): Element["attrs"] => {
  const width = Math.max(0, b.width)
  const height = Math.max(0, b.height)
  return { x: b.x, y: b.y, width, height, rx: radius > 0 ? Math.min(radius, width / 2, height / 2) : undefined }
}

/** An ellipse as its element takes it: no radius under 0. */
export const ellipseOf = (e: Pick<Scene.Ellipse, "cx" | "cy" | "rx" | "ry">): Element["attrs"] => ({
  cx: e.cx,
  cy: e.cy,
  rx: Math.max(0, e.rx),
  ry: Math.max(0, e.ry)
})

/** A map's turn and scale to a millionth: at a hundredth, a zoom of 0.8439 drew at 0.84, 4 px off at 1000 px. */
const part = /*#__PURE__*/ fixed(6)

/**
 * A map as `transform` takes it: its turn and scale to a millionth, its move to a hundredth of a px. Plain.
 * @stability unstable
 */
export const matrix = (t: Scene.Matrix): string =>
  `matrix(${part(t[0])} ${part(t[1])} ${part(t[2])} ${part(t[3])} ${num(t[4])} ${num(t[5])})`

const ASSET = /^asset:/i

/** The address of an image as a writer with no `Assets` loads it: as it is, when that is safe and names no asset. */
export const loadAsIs = (href: string): string | undefined =>
  Option.isNone(Scene.safeImageHref(href)) || ASSET.test(href) ? undefined : href

/** A mark before its paint is written: its element, the paint it is drawn with, and what it fills with by default. */
interface Shape extends Pick<Element, "tag" | "attrs" | "refs" | "children"> {
  readonly paint: Scene.Paint | undefined
  readonly fill?: string | undefined
}

/** A picture placed in its box and cut to it; with no address to load, the box in a dashed line, half seen. */
const pictureOf = (d: Drawing, m: Scene.Image): Shape => {
  const opacity = m.paint?.opacity
  const href = d.load(m.href)
  if (href === undefined) {
    const stroke = Array.findFirst(["border", "text2", "text"], (ink) => Record.has(d.palette, ink))
    const paint = { strokeWidth: 1, dash: [4, 4], opacity: (opacity ?? 1) / 2 }
    return {
      tag: "rect",
      attrs: rectOf(m, m.radius),
      paint: { ...paint, stroke: Option.getOrElse(stroke, () => "currentColor") },
      fill: "none"
    }
  }
  const { aspect, clip, rect } = Scene.placeImage(m)
  const preserveAspectRatio = aspect === "xMidYMid meet" ? undefined : aspect
  return {
    tag: "image",
    attrs: { ...rectOf(rect), href, preserveAspectRatio, "aria-label": m.alt },
    refs: clip && {
      "clip-path": { tag: "clipPath", attrs: {}, children: [{ tag: "rect", attrs: rectOf(clip.box, clip.radius) }] }
    },
    paint: { opacity }
  }
}

/** A family and what stands in for it, as a style: that outranks the drawing's own rule where an attribute does not. */
const familyOf = (family: string, fallback?: ReadonlyArray<string>): string =>
  `font-family:${String.replaceAll(fontStack(family, fallback), "\"", "'")}`

/**
 * A text's characters, with those `before` and `after` it in its line: SVG shows a run of spaces as one, and none at a
 * line's ends; a tab is measured as four.
 */
const spaced = (text: string, before = "", after = ""): string => {
  if (!/^\s|\s$| {2}|\t/.test(text)) return text
  const shown = String.replaceAll(text, "\t", "    ")
  const among = `${String.takeRight(before, 1) || " "}${shown}${String.takeLeft(after, 1) || " "}`
  return String.slice(1, -1)(String.replace(among, / (?=[ \t])|(?<=[ \t]) /g, "\u00a0"))
}

const NONE = [0, 0] as const

/** The scripts read from the right: Hebrew, Arabic and those between and after them, with Arabic's forms. */
const FROM_RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u

/** A piece of a line of a text set in `font`: its characters, and what it changes of that font and of the colour. */
const pieceOf = (d: Drawing, font: Text.Font, { fill, font: own = {} }: Text.Piece, text: string): Element => {
  const { fallback = font.fallback, family = font.family, size, style, weight } = own
  const face = own.family === undefined && own.fallback === undefined ? undefined : familyOf(family, fallback)
  return {
    tag: "tspan",
    attrs: { "font-size": size, "font-weight": weight, "font-style": style, style: face },
    children: [text],
    ...painted(d, fill)
  }
}

/** Each line of a text as a `tspan` a piece, one for a line all set one way, at the widths they were measured to take. */
const linesOf = (d: Drawing, m: Scene.Text): Array<Element> => {
  const { anchor, font, lines, pieces, widths, x } = m
  const step = Scene.leading({ ...font, size: Math.max(0, font.size) })
  const over = Scene.overLeading(m)
  // The first line stands at the text's own baseline, whatever room it takes above it.
  let lower = -(over[0] ?? 0)
  // Code keeps its letters' shapes where another face stands in for its own, as in a PNG: only the gaps give.
  const lengthAdjust = isMonospaced(font.family) ? "spacing" : "spacingAndGlyphs"
  return Array.flatMap(lines, (line, i) => {
    const whole = widths[i] ?? 0
    lower += over[i] ?? 0
    const y = m.y + i * step + lower
    const placed = (across: number, width: number): Element["attrs"] => ({
      x: across,
      y,
      textLength: width > 0 ? width : undefined,
      lengthAdjust: width > 0 ? lengthAdjust : undefined
    })
    const own = pieces?.[i]
    // Words changed since they were measured are set one way.
    if (own === undefined || Array.join(Array.map(own, (p) => p.text), "") !== line) {
      return [{ tag: "tspan", attrs: placed(x, whole), children: [spaced(line)] }]
    }
    const drawn = Array.map(
      own,
      (piece, k) => pieceOf(d, font, piece, spaced(piece.text, own[k - 1]?.text, own[k + 1]?.text))
    )
    // A browser orders words read from the right, and only those with no place of their own: the line alone has one.
    if (FROM_RIGHT.test(line)) return [{ tag: "tspan", attrs: placed(x, whole), children: drawn }]
    const measured = Array.reduce(own, 0, (sum, { pad: [a, b] = NONE, width }) => sum + a + width + b)
    const scale = measured > 0 ? whole / measured : 1
    // Each piece is anchored as its text is, so in its own middle where that is anchored in the middle.
    const [start, middle] = anchor === "start" ? [0, 0] : anchor === "end" ? [-whole, 1] : [-whole / 2, 0.5]
    let at = x + start
    return Array.zipWith(own, drawn, ({ pad: [before, after] = NONE, width }, element) => {
      const w = width * scale
      const left = at + before * scale
      at = left + w + after * scale
      return { ...element, attrs: { ...placed(left + w * middle, w), ...element.attrs } }
    })
  })
}

/** Words in their font, their lines anchored where the mark is. */
const wordsOf = (d: Drawing, m: Scene.Text): Shape => {
  const { size, style, weight } = m.font
  return {
    tag: "text",
    attrs: {
      "font-size": Math.max(0, size),
      "font-weight": weight && weight !== 400 ? weight : undefined,
      "font-style": style === "italic" ? style : undefined,
      "text-anchor": m.anchor === "start" ? undefined : m.anchor
    },
    paint: m.paint,
    fill: "text",
    children: linesOf(d, m)
  }
}

/** Each other mark: a matcher, as every one drawn goes through it. */
const shapeOf: (m: Exclude<Scene.Mark, Scene.Image | Scene.Text>) => Shape = /*#__PURE__*/ matchDrawn({
  Rect: (m): Shape => ({ tag: "rect", attrs: rectOf(m, m.radius), paint: m.paint, fill: "none" }),
  Ellipse: (m): Shape => ({ tag: "ellipse", attrs: ellipseOf(m), paint: m.paint, fill: "none" }),
  Path: (m): Shape => ({
    tag: "path",
    attrs: { d: pathData(m.outline), "fill-rule": m.outline.fillRule === "evenodd" ? "evenodd" : undefined },
    paint: m.paint,
    fill: "none"
  }),
  Icon: (m): Shape => {
    const size = Math.max(0, m.size)
    const attrs = { x: m.x, y: m.y + size * 0.8, "font-size": size }
    return { tag: "text", attrs, paint: m.paint, fill: "text2", children: [m.name] }
  }
})

/**
 * The face a text asks for when it is not the drawing's, or names what stands in for it: a style, as the drawing's own
 * rule outranks an attribute.
 */
const faceOf = (d: Drawing, m: Scene.Mark): string | undefined => {
  if (!Scene.isText(m)) return undefined
  const { fallback, family } = m.font
  return family === "" || (family === d.face && fallback === undefined) ? undefined : familyOf(family, fallback)
}

/** What an element is painted with: each colour as it is, or the gradient or pattern it names. */
export const painted = (
  d: Drawing,
  fill: string | undefined,
  stroke?: string,
  refs?: Element["refs"]
): Pick<Element, "colours" | "refs"> => {
  const colours: Array<Colour> = []
  let named = refs
  const ink = (property: "fill" | "stroke", value: string | undefined) => {
    const def = value === undefined ? undefined : d.fills.get(value)
    if (def !== undefined) named = { ...named, [property]: def }
    else if (value !== undefined) colours.push({ property, value })
  }
  ink("fill", fill)
  ink("stroke", stroke)
  return { colours, refs: named }
}

/** Whether a colour is written at all: one the drawing defines, a palette token, or a safe CSS value. */
const isInk = (d: Drawing, value: string): boolean =>
  d.fills.has(value) || Record.has(d.palette, value) || safeCssValue(value)

/**
 * The gradient a mark's stroke of `width` takes. One spans the mark's box, and SVG draws none where that box has no width
 * or no height (a level or an upright line): there it is laid out in px, over the box with that side as wide as the stroke.
 */
const strokeDef = (def: Element, m: Scene.Mark, width: number): Element => {
  const box = Scene.bounds([{ ...m, transform: undefined, clip: undefined }])
  const w = box.width < 0.01 ? width : box.width
  const h = box.height < 0.01 ? width : box.height
  if (def.tag === "pattern" || (w === box.width && h === box.height)) return def
  // Shares of the box unless given; in px their defaults would be shares of the whole drawing.
  const { cx = 0.5, cy = 0.5, r = 0.5 } = def.attrs
  return {
    ...def,
    attrs: {
      ...(def.tag === "radialGradient" ? { cx, cy, r } : def.attrs),
      gradientUnits: "userSpaceOnUse",
      gradientTransform: matrix([w, 0, 0, h, box.x + (box.width - w) / 2, box.y + (box.height - h) / 2])
    }
  }
}

/**
 * A shape's attributes, and with them those of its line, its fade, its map and its face. Most marks have few: each one
 * named and unset would be passed over again for every mark written.
 */
const withLine = (
  d: Drawing,
  m: Scene.Mark,
  attrs: Element["attrs"],
  p: Scene.Paint,
  width: number | undefined
): Element["attrs"] => {
  const all: Record<string, string | number | undefined> = { ...attrs }
  const face = faceOf(d, m)
  if (width !== undefined) all["stroke-width"] = width
  if (p.dash !== undefined && p.dash.length > 0) all["stroke-dasharray"] = Array.join(Array.map(p.dash, num), " ")
  if (p.dashOffset !== undefined) all["stroke-dashoffset"] = p.dashOffset
  if (p.cap !== undefined) all["stroke-linecap"] = p.cap
  if (p.strokeScaling === "fixed") all["vector-effect"] = "non-scaling-stroke"
  if (p.opacity !== undefined) all["opacity"] = p.opacity
  if (m.transform !== undefined) all["transform"] = matrix(m.transform)
  if (face !== undefined) all["style"] = face
  return all
}

/** A mark's own element: its shape, its colours and lines, its map. A stroke whose colour is refused has no width. */
export const markOf = (d: Drawing, m: Scene.Mark): Element => {
  const { attrs, children, fill, paint: p = {}, refs, tag } = Scene.isImage(m)
    ? pictureOf(d, m)
    : Scene.isText(m)
    ? wordsOf(d, m)
    : shapeOf(m)
  const own = p.fill ?? (fill === "none" || (fill !== undefined && Record.has(d.palette, fill)) ? fill : undefined)
  const stroke = p.stroke === undefined || p.stroke === "none" || !isInk(d, p.stroke) ? undefined : p.stroke
  const width = stroke === undefined ? undefined : p.strokeWidth ?? 1
  const paint = painted(d, own, stroke, refs)
  const { stroke: named } = paint.refs ?? {}
  return {
    colours: paint.colours,
    refs: named === undefined || width === undefined
      ? paint.refs
      : { ...paint.refs, stroke: strokeDef(named, m, width) },
    tag,
    attrs: withLine(d, m, attrs, p, width),
    children,
    mark: m,
    key: m.id
  }
}

/** Path data for one contour; a cubic whose handles lie on its chord, between its ends, is written as a line. */
const contourData = ({ closed, points: p }: Scene.Contour): string => {
  const v = (i: number) => p[i] ?? 0
  let d = p.length < 2 ? "" : `M${num(v(0))} ${num(v(1))}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const x0 = v(i - 2)
    const y0 = v(i - 1)
    const x1 = v(i + 4)
    const y1 = v(i + 5)
    const dx = x1 - x0
    const dy = y1 - y0
    /** Whether a handle is more than 0.01 px from the nearest point of the chord. */
    const off = (j: number) => {
      const hx = v(j) - x0
      const hy = v(j + 1) - y0
      const along = hx * dx + hy * dy
      const t = along > 0 ? Math.min(1, along / (dx * dx + dy * dy)) : 0
      return (hx - t * dx) ** 2 + (hy - t * dy) ** 2 > 1e-4
    }
    // Written out, not mapped: through Effect's Array.map and join per segment, a morph's frames wrote a tenth slower.
    d += off(i) || off(i + 2)
      ? `C${num(v(i))} ${num(v(i + 1))} ${num(v(i + 2))} ${num(v(i + 3))} ${num(x1)} ${num(y1)}`
      : `L${num(x1)} ${num(y1)}`
  }
  return closed && d !== "" ? d + "Z" : d
}

/** Path data for an outline: each contour a subpath of its own, closed with `Z` when it closes. */
export const pathData = (o: Scene.Outline): string => {
  let d = ""
  for (const c of o.contours) d += contourData(c)
  return d
}

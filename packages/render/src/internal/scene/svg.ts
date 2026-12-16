/**
 * The SVG writer's pieces: hardened CSS/font-src/XML escaping, injective identifier escaping, container-query rules,
 * and a sink-agnostic mark descriptor. `Svg.ts` writes text with them, and makes them public for a renderer of one's
 * own (the live board's views among them).
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"

const SANS = "system-ui, sans-serif"
const MONO = "ui-monospace, monospace"

const SAFE_CHARS = /^[\w#%(),./ +-]+$/
const URL_CALL = /(?:url|expression)\s*\(/i
// oxlint-disable-next-line no-control-regex
const BAD_SRC_WS = /[\s\\\u007f-\u009f]/
const FONT_URL = /^(?:https?:\/\/.+|data:font\/(?:woff2|woff|ttf|otf|sfnt);base64,[A-Za-z0-9+/]+={0,2})$/i
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/
// oxlint-disable-next-line no-control-regex
const BAD_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF]/
/** What XML 1.0 forbids: C0 controls but tab, line feed and return, U+FFFE, U+FFFF and lone UTF-16 surrogates. */
const BAD_XMLS =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
/** What text escapes or drops: what XML forbids, `&<>"`, and a return (which XML reads back as a line feed). */
// oxlint-disable-next-line no-control-regex
const MARKUP = /[\u0000-\u0008\u000b-\u001f\uD800-\uDFFF\uFFFE\uFFFF&<>"]/
/** What an attribute escapes or drops: as text, and tab and line feed too, which XML reads back as spaces there. */
// oxlint-disable-next-line no-control-regex
const ATTR_MARKUP = /[\u0000-\u001f\uD800-\uDFFF\uFFFE\uFFFF&<>"]/
// oxlint-disable-next-line no-control-regex
const BAD_QUOTE = /&#\d+;|['\\;{}\r\n\f\u007f]/g
const ESCAPES = /*#__PURE__*/ Array.makeBy(128, (c) => `_${c.toString(16)}_`)
/** Each of `&<>"` and a return, and the character reference it is written as, `&` first. */
const ENTITIES: ReadonlyArray<readonly [string, string]> = [
  ["&", "&#38;"],
  ["<", "&#60;"],
  [">", "&#62;"],
  ["\"", "&#34;"],
  ["\r", "&#13;"]
]
/** In an attribute, tab and line feed as well. */
const ATTR_ENTITIES: ReadonlyArray<readonly [string, string]> = [
  ["&", "&#38;"],
  ["<", "&#60;"],
  [">", "&#62;"],
  ["\"", "&#34;"],
  ["\r", "&#13;"],
  ["\t", "&#9;"],
  ["\n", "&#10;"]
]

/**
 * Text as a DOM takes it from the writer: what XML 1.0 forbids dropped (C0 controls but tab, line feed and return,
 * U+FFFE, U+FFFF and lone UTF-16 surrogates), `&<>"` kept, which the DOM escapes itself. Plain.
 * @stability unstable
 */
export const safeText = (s: string): string => (BAD_XML.test(s) ? String.replace(s, BAD_XMLS, "") : s)

/**
 * Text for XML 1.0 that reads back as it was: escapes `&<>"` and a return, and drops forbidden C0 controls,
 * U+FFFE/U+FFFF, and lone UTF-16 surrogates.
 */
export const xml = (s: string): string => {
  if (!MARKUP.test(s)) return s
  let out = safeText(s)
  for (const [c, ref] of ENTITIES) out = String.replaceAll(out, c, ref)
  return out
}

/** An attribute's value, as `xml` writes text, with tab and line feed escaped too: XML reads them back as spaces. */
export const xmlAttr = (s: string): string => {
  if (!ATTR_MARKUP.test(s)) return s
  let out = safeText(s)
  for (const [c, ref] of ATTR_ENTITIES) out = String.replaceAll(out, c, ref)
  return out
}

/**
 * Whether a CSS value cannot leave its declaration: non-empty, no `url(`, balanced `()`, `/` allowed. The writer
 * writes a colour only when it passes. Plain.
 * @stability unstable
 */
export const safeCssValue = (value: string): boolean => {
  if (String.trim(value) === "" || !SAFE_CHARS.test(value) || URL_CALL.test(value)) return false
  let depth = 0
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (c === "(") depth++
    else if (c === ")" && --depth < 0) return false
  }
  return depth === 0
}

/**
 * A font source URL safe inside `@font-face { src: url("...") }`: http(s), relative path, or base64 font data; never a
 * bare fragment (`#…`), which names no font file.
 */
export const safeFontSrc = (src: string): boolean =>
  src !== "" && !String.startsWith(src, "#") && !BAD_SRC_WS.test(src) && xml(src) === src &&
  (FONT_URL.test(src) || (!String.startsWith(src, "//") && !SCHEME.test(src)))

// pattern-exception: PAT-04 — a loop per UTF-16 unit of every id and class name (bench: 2,000 ids, 38 ns an id native, 211 ns with String.charCodeAt's Option)
/* oxlint-disable effecttsgo/prefer-effect-string */
const escapeOutside = (dot: boolean) => (s: string): string => {
  let [out, from] = ["", 0]
  for (let i = 0, c = 0; i < s.length; i++) {
    if ((((c = s.charCodeAt(i)) | 32) - 97) >>> 0 < 26 || (c - 48) >>> 0 < 10 || c === 45 || (dot && c === 46)) continue
    out += s.slice(from, i) + (ESCAPES[c] ?? `_${c.toString(16)}_`)
    from = i + 1
  }
  return from === 0 ? s : out + s.slice(from)
}
/* oxlint-enable effecttsgo/prefer-effect-string */

export const ident: (s: string) => string = /*#__PURE__*/ escapeOutside(false)
export const idOf: (s: string) => string = /*#__PURE__*/ escapeOutside(true)
export const quoted = (name: string): string => `"${String.replace(xml(name), BAD_QUOTE, "")}"`
/**
 * The `font-family` the writer gives a face: the family quoted, then the system's monospace stack for a family named
 * mono, code or courier and its sans stack for the rest; the sans stack alone for `""`. Plain.
 * @stability unstable
 */
export const fontStack = (name: string): string =>
  name === "" ? SANS : `${quoted(name)}, ${/mono|code|courier/i.test(name) ? MONO : SANS}`
/**
 * The CSS custom property a palette token is written as: `--ed-` and the token, escaped as an identifier
 * (`cssVariable("accent")` is `--ed-accent`), which a page sets to rebrand a drawing. Plain.
 * @stability unstable
 */
export const cssVariable = (token: string): string => `--ed-${ident(token)}`

/** Drawings by the width each starts at. */
const BY_FROM: Order.Order<{ readonly from: number }> = /*#__PURE__*/ Order.mapInput(Order.Number, (d) => d.from)

/**
 * Container-query rules for drawings by the width each starts at (`from`), as `responsive` writes them: each
 * drawing once (the last of a width), sorted, with its class from `nameOf` and the rule that shows it alone in its
 * range, in CSS ranges (`width < Xpx`) so no subpixel width falls between two; `css` holds every rule. Plain.
 * @stability unstable
 */
export const containerRules = <T extends { readonly from: number }>(
  drawings: ReadonlyArray<T>,
  nameOf: (query: string, index: number, sorted: ReadonlyArray<T>) => string
) => {
  const byFrom = Array.sort(drawings, BY_FROM)
  const sorted = Array.filter(byFrom, (d, i) => byFrom[i + 1]?.from !== d.from)
  const entries = Array.map(sorted, (item, i) => {
    const next = sorted[i + 1]
    const bounds = [i > 0 && `(min-width:${num(item.from)}px)`, next && `(width < ${num(next.from)}px)`]
    const q = Array.join(Array.filter(bounds, Predicate.isString), " and ") || "(min-width:0px)"
    const name = nameOf(q, i, sorted)
    return { item, name, rule: `.${name}{display:none}@container ${q}{.${name}{display:block}}` }
  })
  return { entries, css: Array.join(Array.map(entries, (e) => e.rule), "") }
}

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
  const [w, h] = [Math.max(0, m.width), Math.max(0, m.height)]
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
): DescribedMark => {
  switch (m._tag) {
    case "Rect": {
      const [w, h] = [Math.max(0, m.width), Math.max(0, m.height)]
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
    }
    case "Ellipse":
      return {
        tag: "ellipse",
        fill: "none",
        attrs: { cx: num(m.cx), cy: num(m.cy), rx: num(Math.max(0, m.rx)), ry: num(Math.max(0, m.ry)) },
        paint: m.paint
      }
    case "Path":
      return {
        tag: "path",
        fill: "none",
        attrs: { d: pathData(m.outline), "fill-rule": m.outline.fillRule === "evenodd" ? "evenodd" : undefined },
        paint: m.paint
      }
    case "Icon": {
      const size = Math.max(0, m.size)
      return {
        tag: "icon",
        fill: "text2",
        attrs: { x: num(m.x), y: num(m.y + size * 0.8), "font-size": num(size) },
        paint: m.paint,
        text: m.name
      }
    }
    case "Text": {
      const f = m.font, size = Math.max(0, f.size), lh = (f.lineHeight ?? 1.25) * size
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
    case "Image":
      return describeImage(m, load(m.href), palette)
    default:
      return m satisfies never
  }
}

/**
 * The writer's one number format, to `places` decimals: no negative zero, and `0` for what is not finite, so no
 * attribute ever reads `Infinity` or `NaN`.
 */
export const fixed = (places: number) => (v: number): string => {
  const r = Number.round(v, places)
  return globalThis.Number.isFinite(r) ? `${r || 0}` : "0"
}

/**
 * A number as the writer writes it, in every attribute and style: to a hundredth, no negative zero, `0` for what is
 * not finite. Plain.
 * @stability unstable
 */
export const num: (v: number) => string = /*#__PURE__*/ fixed(2)

/**
 * A link's address as the writer writes it, if it is http, https, mailto, tel or relative; none otherwise, and the
 * mark is drawn unlinked. Controls are stripped, spaces kept. Plain.
 * @stability unstable
 */
export const safeHref = (href: string): string | undefined => {
  // oxlint-disable-next-line no-control-regex
  const h = String.trim(String.replace(href, /[\u0000-\u001f\u007f]/g, ""))
  if (h === "" || /^(\/\/|\/\\|\\)/.test(h)) return undefined
  return /^(https?:|mailto:|tel:|(?![a-z][a-z0-9+.-]*:))/i.test(h) ? h : undefined
}

/** Path data for one contour; a cubic whose handles lie on its chord is written as a line. */
const contourData = ({ closed, points: p }: Scene.Contour): string => {
  const v = (i: number) => p[i] ?? 0
  let d = p.length < 2 ? "" : `M${num(v(0))} ${num(v(1))}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const [x0, y0, x1, y1] = [v(i - 2), v(i - 1), v(i + 4), v(i + 5)]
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

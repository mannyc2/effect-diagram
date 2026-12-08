/**
 * Shared SVG helpers for `Svg.ts` and `ui/BoardView.ts`: hardened CSS/font-src/XML escaping, injective identifier
 * escaping, container-query rules, layer grouping, and a sink-agnostic mark descriptor.
 */
import type * as Scene from "../../Scene.ts"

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
// oxlint-disable-next-line no-control-regex
const BAD_XMLS = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF]/g
// oxlint-disable-next-line no-control-regex
const MARKUP = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF&<>"]/
// oxlint-disable-next-line no-control-regex
const MARKUPS = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF&<>"]/g
// oxlint-disable-next-line no-control-regex
const BAD_QUOTE = /&#\d+;|['\\;{}\r\n\f\u007f]/g
const ESCAPES = /*#__PURE__*/ Array.from({ length: 128 }, (_, c) => `_${c.toString(16)}_`)

/** Strips XML 1.0 forbidden C0 controls, U+FFFE/U+FFFF, and lone UTF-16 surrogates (keeps `&<>"` for DOM escaping). */
export const safeText = (s: string): string =>
  BAD_XML.test(s) ? s.replace(BAD_XMLS, (c) => (c.length === 2 ? c : "")) : s

/** Text for XML 1.0: escapes `&<>"` and drops forbidden C0 controls, U+FFFE/U+FFFF, and lone UTF-16 surrogates. */
export const xml = (s: string): string =>
  MARKUP.test(s)
    ? s.replace(MARKUPS, (c) => {
      if (c.length === 2) return c
      const k = c.charCodeAt(0)
      return k === 38 || k === 60 || k === 62 || k === 34 ? `&#${k};` : ""
    })
    : s

/** A CSS value that cannot leave its declaration: non-empty, no `url(`, balanced `()`, allows `/`. */
export const safeCssValue = (value: string): boolean => {
  if (value.trim() === "" || !SAFE_CHARS.test(value) || URL_CALL.test(value)) return false
  let depth = 0
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    if (c === 40) depth++
    else if (c === 41 && --depth < 0) return false
  }
  return depth === 0
}

/** A font source URL safe inside `@font-face { src: url("...") }`: http(s), relative path, or base64 font data. */
export const safeFontSrc = (src: string): boolean =>
  src !== "" && !BAD_SRC_WS.test(src) && xml(src) === src &&
  (FONT_URL.test(src) || (!src.startsWith("//") && !SCHEME.test(src)))

const escapeOutside = (dot: boolean) => (s: string): string => {
  let [out, from] = ["", 0]
  for (let i = 0, c = 0; i < s.length; i++) {
    if ((((c = s.charCodeAt(i)) | 32) - 97) >>> 0 < 26 || (c - 48) >>> 0 < 10 || c === 45 || (dot && c === 46)) continue
    out += s.slice(from, i) + (ESCAPES[c] ?? `_${c.toString(16)}_`)
    from = i + 1
  }
  return from === 0 ? s : out + s.slice(from)
}

export const ident: (s: string) => string = /*#__PURE__*/ escapeOutside(false)
export const idOf: (s: string) => string = /*#__PURE__*/ escapeOutside(true)
export const quoted = (name: string): string => `"${xml(name).replace(BAD_QUOTE, "")}"`
export const stack = (name: string): string =>
  name === "" ? SANS : `${quoted(name)}, ${/mono|code|courier/i.test(name) ? MONO : SANS}`

/** Sorted, deduplicated container-query rules using CSS range `(width < Xpx)` to avoid subpixel gaps. */
export const containerRules = <T extends { readonly from: number }>(
  drawings: ReadonlyArray<T>,
  nameOf: (query: string, index: number, sorted: ReadonlyArray<T>) => string
) => {
  const sorted = [...drawings].sort((a, b) => a.from - b.from).filter((d, i, xs) => xs[i + 1]?.from !== d.from)
  const entries = sorted.map((item, i) => {
    const next = sorted[i + 1]
    const q = [i > 0 && `(min-width:${num(item.from)}px)`, next && `(width < ${num(next.from)}px)`]
      .filter(Boolean).join(" and ") || "(min-width:0px)"
    const name = nameOf(q, i, sorted)
    return { item, name, rule: `.${name}{display:none}@container ${q}{.${name}{display:block}}` }
  })
  return { entries, css: entries.map((e) => e.rule).join("") }
}

/** Consecutive marks grouped by `layer`. */
export const groupLayers = (marks: ReadonlyArray<Scene.Mark>) => {
  const out: Array<{ readonly layer: string | undefined; readonly marks: Array<Scene.Mark> }> = []
  for (const m of marks) {
    const last = out[out.length - 1]
    if (last !== undefined && last.layer === m.layer) last.marks.push(m)
    else out.push({ layer: m.layer, marks: [m] })
  }
  return out
}

type DescribedMark =
  | {
    readonly tag: "rect" | "ellipse" | "path"
    readonly fill: "none"
    readonly attrs: Record<string, string | undefined>
  }
  | {
    readonly tag: "icon"
    readonly fill: "text2"
    readonly attrs: Record<string, string | undefined>
    readonly text: string
  }
  | {
    readonly tag: "text"
    readonly fill: "text"
    readonly attrs: Record<string, string | undefined>
    readonly family: string
    readonly spans: ReadonlyArray<{ readonly attrs: Record<string, string | undefined>; readonly text: string }>
  }

/** Sink-agnostic geometry & typography description for one mark, clamping negative dimensions. */
export const describeMark = (m: Scene.Mark): DescribedMark => {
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
        }
      }
    }
    case "Ellipse":
      return {
        tag: "ellipse",
        fill: "none",
        attrs: { cx: num(m.cx), cy: num(m.cy), rx: num(Math.max(0, m.rx)), ry: num(Math.max(0, m.ry)) }
      }
    case "Path":
      return { tag: "path", fill: "none", attrs: { d: pathData(m.outline) } }
    case "Icon": {
      const size = Math.max(0, m.size)
      return {
        tag: "icon",
        fill: "text2",
        attrs: { x: num(m.x), y: num(m.y + size * 0.8), "font-size": num(size) },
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
        spans: m.lines.map((text, i) => {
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
    default:
      return m satisfies never
  }
}

/** One plain number format: two decimals at most, no negative zero, finite only. */
export const num = (v: number): string => {
  const r = Math.round(v * 100) / 100
  return Number.isFinite(r) ? String(r || 0) : "0"
}

/** A link's address if it is http, https, mailto, tel or relative; otherwise none. Controls are stripped, spaces kept. */
export const safeHref = (href: string): string | undefined => {
  // oxlint-disable-next-line no-control-regex
  const h = href.replace(/[\u0000-\u001f\u007f]/g, "").trim()
  if (h === "" || /^(\/\/|\/\\|\\)/.test(h)) return undefined
  return /^(https?:|mailto:|tel:|(?![a-z][a-z0-9+.-]*:))/i.test(h) ? h : undefined
}

/** Path data for an outline; a cubic whose handles lie on its chord is written as a line. */
export const pathData = ({ closed, points: p }: Scene.Outline): string => {
  const v = (i: number) => p[i] ?? 0
  let d = p.length < 2 ? "" : `M${num(v(0))} ${num(v(1))}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const [x0, y0, x1, y1] = [v(i - 2), v(i - 1), v(i + 4), v(i + 5)]
    const off = (j: number) =>
      Math.abs((x1 - x0) * (v(j + 1) - y0) - (y1 - y0) * (v(j) - x0)) > 0.01 * Math.max(1, Math.hypot(x1 - x0, y1 - y0))
    d += off(i) || off(i + 2) ? `C${p.slice(i, i + 6).map(num).join(" ")}` : `L${num(x1)} ${num(y1)}`
  }
  return closed && d !== "" ? d + "Z" : d
}

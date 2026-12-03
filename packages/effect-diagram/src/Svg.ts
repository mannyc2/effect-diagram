/**
 * SVG from a scene. Plain string building; no DOM.
 *
 * - The look travels: the palette is written as CSS custom properties (`--ed-accent`) on the drawing's own palette
 *   class, so a page can rebrand without redrawing. `scheme` picks one palette, both switched by `data-theme` on an
 *   ancestor ("attribute"), or both switched by the OS ("auto", only when asked). The default is "light".
 * - Many drawings share a page: a class is named by what it sets, property and token (`ed-f-accent`), or by a
 *   short hash of a literal value. A token's rule only names its variable (`fill: var(--ed-accent)`), even in a
 *   light-only drawing, so one class name is one rule on any page. Each drawing's palette class, named by its
 *   hash, carries every token it uses, tints included (`Look.tint`), and the face as `--ed-face`, which
 *   `.ed-root text { font-family: var(--ed-face) }` reads. Ids start with `idPrefix`, by default a short hash of
 *   the drawing, so the same scene drawn twice on one page needs a prefix per copy.
 * - The font travels when the page asks: font data the page imports (`effect-diagram/fonts/geist`) is inlined with
 *   `@font-face`; otherwise `"link"` points at the font's URL, or `"none"` leaves it to the page. Every text line
 *   carries `textLength`, so a substituted font still fits. `writeWithFonts` embeds through the `Fonts` service.
 * - Accessible: `<title>` and `<desc>` (from the scene's description) with ids `<prefix>:title` and
 *   `<prefix>:desc`, `role="img"`. Each element carries `data-mark` with its mark id; its `id` is the prefix and the
 *   mark id in `[A-Za-z0-9_.-]`, so it never meets the drawing's own.
 * - Links and halos: a mark with a `link` is wrapped in `<a href rel="noopener">` for http, https, mailto, tel and
 *   relative addresses (the reader and the drawing refuse others with a warning); a text halo is a `paint-order`
 *   stroke.
 * - No hit bands: interactive pages hit-test in code (`Scene.hit`).
 *
 * `responsive` writes one SVG per form range and switches between them with container queries, so a static page
 * re-forms at 390 px instead of shrinking.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import { digest, hash } from "./internal/hash.ts"
import type * as Look from "./Look.ts"
import type * as Scene from "./Scene.ts"
import * as Text from "./Text.ts"

export interface Options {
  readonly scheme?: Look.Scheme | undefined
  /**
   * How the font travels: `"link"` (`@font-face` pointing at each font's `src`), `"none"`, or font data the page
   * imports itself (`effect-diagram/fonts/geist`), embedded so that only pages that embed pay for its bytes.
   * Default: `"link"` when the scene's font has a URL, otherwise `"none"`.
   */
  readonly font?: "link" | "none" | Text.FontFace | ReadonlyArray<Text.FontFace> | undefined
  /** Width attribute: the scene's width (default), `"100%"` with a viewBox, or none. */
  readonly size?: "natural" | "fill" | "none" | undefined
  /**
   * A prefix for ids, so several drawings share a page. Default: a short hash of the scene (deterministic). Drawing
   * the same scene twice on one page needs an `idPrefix` per copy; DiagramView and the docs pass one.
   */
  readonly idPrefix?: string | undefined
}

type Palette = Scene.Scene["palette"]
/** A drawing's palette and rules, and each colour's class by property (`fill`, `stroke`), each found once. */
interface Writer extends Readonly<Record<"fill" | "stroke", Map<string, string>>> {
  readonly palette: Palette
  readonly rules: Map<string, string>
}

const SANS = "system-ui, sans-serif"
const MONO = "ui-monospace, monospace"
/** A CSS value that cannot leave its declaration: no `;`, braces, quotes, angle brackets or backslashes. */
const SAFE = /^[\w#%(),./ +-]*$/
/** Stands for the id prefix until the drawing's hash is known; control characters never reach the output. */
const PREFIX = "\u0001"

// oxlint-disable-next-line no-control-regex
const MARKUP = /[\u0000-\u0008\u000b\u000c\u000e-\u001f&<>"]/
const MARKUPS = /*#__PURE__*/ new RegExp(MARKUP, "g")

/** Text for XML: markup characters as character references, characters XML 1.0 forbids dropped. Most text has none. */
const xml = (s: string): string =>
  MARKUP.test(s) ? s.replace(MARKUPS, (c) => (c < " " ? "" : `&#${c.charCodeAt(0)};`)) : s

/** One plain number format: two decimals at most, no negative zero. */
const num = (v: number): string => String(Math.round(v * 100) / 100 || 0)

/** Injective escapes: every character outside the kept set becomes `_<hex>_`, so `"a b"` and `"a-b"` stay apart. */
const escapeOutside = (dot: boolean) => (s: string): string => {
  let [out, from] = ["", 0]
  for (let i = 0, c = 0; i < s.length; i++) {
    if ((((c = s.charCodeAt(i)) | 32) - 97) >>> 0 < 26 || (c - 48) >>> 0 < 10 || c === 45 || (dot && c === 46)) continue
    out += s.slice(from, i) + (ESCAPES[c] ?? `_${c.toString(16)}_`)
    from = i + 1
  }
  return from === 0 ? s : out + s.slice(from)
}
const ESCAPES = /*#__PURE__*/ Array.from({ length: 128 }, (_, c) => `_${c.toString(16)}_`)
const ident = /*#__PURE__*/ escapeOutside(false)
const idOf = /*#__PURE__*/ escapeOutside(true)

/** A link's address if it is http, https, mailto, tel or relative; otherwise none. Spaces and controls are dropped. */
const safeHref = (href: string): string | undefined => {
  // oxlint-disable-next-line no-control-regex
  const h = href.replace(/[\u0000-\u0020\u007f]/g, "")
  return /^(https?:|mailto:|tel:|(?![a-z][a-z0-9+.-]*:))/i.test(h) ? h : undefined
}

/** A family name quoted for CSS, with nothing that could leave the string, then its fallbacks. */
// oxlint-disable-next-line no-control-regex
const quoted = (name: string) => `"${name.replace(/["'\\<>&;{}\u0000-\u001f]/g, "")}"`
const stack = (name: string) => `${quoted(name)}, ${/mono|code|courier/i.test(name) ? MONO : SANS}`

const css = (palette: Palette, scheme: Look.Scheme, at = ".ed-root", extra = ""): string => {
  const block = (dark: boolean) =>
    `{${
      Object.entries(palette).flatMap(([k, v]) => {
        const c = dark ? v.dark ?? v.light : v.light
        return SAFE.test(c) ? [`--ed-${ident(k)}:${c}`] : []
      }).concat(extra === "" ? [] : [extra]).join(";")
    }}`
  return scheme === "attribute"
    ? `${at}${block(false)}[data-theme="dark"] ${at},${at}[data-theme="dark"]${block(true)}`
    : scheme === "auto"
    ? `${at}${block(false)}@media (prefers-color-scheme:dark){${at}${block(true)}}`
    : at + block(scheme === "dark")
}

/** The palette as custom properties for a scheme, for pages that style live views (on `.ed-root` by default). Plain. */
export const toCss: (palette: Scene.Scene["palette"], scheme: Look.Scheme, prefix?: string) => string = css

/** A face's `@font-face`; none for an address that could leave `url("...")`. */
const face = (f: Text.FontFace): string =>
  /^[^"\\<>&\s]+$/.test(f.src)
    ? `@font-face{font-family:${quoted(f.family)};src:url("${f.src}");font-weight:${
      [f.weight].flat().map(num).join(" ")
    };font-style:${f.style};font-display:block}`
    : ""

const fontsOf = (scene: Scene.Scene) => scene.marks.flatMap((m) => (m._tag === "Text" ? [m.font] : []))

/** One face per family and file, with the weights drawn. */
const facesOf = (fonts: ReadonlyArray<Text.Font>): Array<Text.FontFace> => {
  const by = new Map<string, Text.FontFace>()
  for (const f of fonts) {
    if (f.src === undefined) continue
    const key = `${f.family}\n${f.src}`
    const w = [f.weight ?? 400, by.get(key)?.weight ?? []].flat()
    by.set(key, { family: f.family, weight: [Math.min(...w), Math.max(...w)], style: f.style ?? "normal", src: f.src })
  }
  return [...by.values()]
}

/** A colour as a class: a token's names its variable; a literal's is named by a hash of its rule. */
const paintClass = (w: Writer, property: "fill" | "stroke", value: string | undefined): string => {
  if (value === undefined || value === "none") return ""
  const known = w[property].get(value)
  if (known !== undefined) return known
  const token = Object.hasOwn(w.palette, value)
  const rule = `{${property}:${token ? `var(--ed-${ident(value)})` : value}}`
  const name = token || SAFE.test(value) ? `ed-${property[0]}${token ? `-${ident(value)}` : hash(rule)}` : ""
  if (name !== "") w.rules.set(name, rule)
  w[property].set(value, name)
  return name
}

/** An attribute, none when unset: a number in the one format, a string escaped. */
const attr = (k: string, v: string | number | undefined): string =>
  v === undefined ? "" : ` ${k}="${typeof v === "number" ? num(v) : xml(v)}"`
const at = (x: number, y: number): string => attr("x", x) + attr("y", y)

/** A mark's id, paint and transform; `fill` is its colour when its paint names none. */
const attrs = (w: Writer, m: Scene.Mark, fill: string | undefined, faceOf: string): string => {
  const p = m.paint
  const [f, s] = [p?.fill ?? fill, p?.stroke === "none" ? undefined : p?.stroke]
  const classes = `${paintClass(w, "fill", f)} ${paintClass(w, "stroke", s)}`.trim()
  const family = m._tag === "Text" && m.font.family !== faceOf ? m.font.family : undefined
  // Class names are made of letters, digits, `-` and `_`: nothing to escape.
  return ` id="${PREFIX}${idOf(m.id)}"${attr("data-mark", m.id)}${classes && ` class="${classes}"`}` +
    attr("fill", f === "none" ? f : undefined) +
    attr("stroke-width", s === undefined ? undefined : p?.strokeWidth ?? 1) +
    attr("stroke-dasharray", p?.dash?.map(num).join(" ") || undefined) + attr("opacity", p?.opacity) +
    attr("transform", m.transform && `matrix(${m.transform.map(num).join(" ")})`) +
    attr("style", family && `font-family:${stack(family).replace(/"/g, "'")}`)
}

/** Path data for an outline; a cubic whose handles lie on its chord is written as a line. */
const pathData = ({ points: p, closed }: Scene.Outline): string => {
  const v = (i: number) => p[i] ?? 0
  let d = p.length < 2 ? "" : `M${num(v(0))} ${num(v(1))}`
  for (let i = 2; i + 5 < p.length; i += 6) {
    const [x0, y0, x1, y1] = [v(i - 2), v(i - 1), v(i + 4), v(i + 5)]
    const off = (j: number) =>
      Math.abs((x1 - x0) * (v(j + 1) - y0) - (y1 - y0) * (v(j) - x0)) > 0.01 * Math.max(1, Math.hypot(x1 - x0, y1 - y0))
    d += off(i) || off(i + 2)
      ? `C${p.slice(i, i + 6).map(num).join(" ")}`
      : `L${num(x1)} ${num(y1)}`
  }
  return closed && d !== "" ? d + "Z" : d
}

const element = (w: Writer, m: Scene.Mark, faceOf: string): string => {
  const a = (fill: string) => attrs(w, m, fill === "none" || Object.hasOwn(w.palette, fill) ? fill : undefined, faceOf)
  switch (m._tag) {
    case "Rect": {
      const rx = m.radius === undefined || m.radius <= 0 ? undefined : Math.min(m.radius, m.width / 2, m.height / 2)
      return `<rect${at(m.x, m.y)}${attr("width", m.width)}${attr("height", m.height)}${attr("rx", rx)}${a("none")}/>`
    }
    case "Ellipse":
      return `<ellipse${attr("cx", m.cx)}${attr("cy", m.cy)}${attr("rx", m.rx)}${attr("ry", m.ry)}${a("none")}/>`
    case "Path":
      return `<path d="${pathData(m.outline)}"${a("none")}/>`
    case "Icon":
      return `<text${at(m.x, m.y + m.size * 0.8)}${attr("font-size", m.size)}${a("text2")}>${xml(m.name)}</text>`
    case "Text": {
      const f = m.font
      const lh = (f.lineHeight ?? 1.25) * f.size
      const spans = m.lines.map((line, i) => {
        const width = (m.widths[i] ?? 0) > 0 ? m.widths[i] : undefined
        const fit = attr("textLength", width) + attr("lengthAdjust", width && "spacingAndGlyphs")
        return `<tspan${at(m.x, m.y + i * lh)}${fit}>${xml(line)}</tspan>`
      })
      const style = attr("font-style", f.style === "italic" ? f.style : undefined)
      return `<text${attr("font-size", f.size)}${attr("font-weight", f.weight === 400 ? undefined : f.weight)}${style}${
        attr("text-anchor", m.anchor === "start" ? undefined : m.anchor)
      }${a("text")}>${spans.join("")}</text>`
    }
  }
}

/** The SVG text. Plain. */
export const write = (scene: Scene.Scene, options: Options = {}): string => {
  const w: Writer = { palette: scene.palette, rules: new Map(), fill: new Map(), stroke: new Map() }
  const fonts = fontsOf(scene)
  const faceOf = fonts[0]?.family ?? ""
  let body = ""
  let layer: string | undefined
  for (const m of scene.marks) {
    if (m.layer !== layer) {
      body += (layer === undefined ? "" : "</g>") + (m.layer === undefined ? "" : `<g data-layer="${xml(m.layer)}">`)
    }
    layer = m.layer
    const href = m.link === undefined ? undefined : safeHref(m.link)
    const drawn = element(w, m, faceOf)
    body += href === undefined ? drawn : `<a href="${xml(href)}" rel="noopener">${drawn}</a>`
  }
  if (layer !== undefined) body += "</g>"
  const canvas = Object.hasOwn(scene.palette, "canvas") ? paintClass(w, "fill", "canvas") : ""
  const font = options.font ?? (fonts.some((f) => f.src !== undefined && !f.src.startsWith("data:")) ? "link" : "none")
  const faces = font === "none" ? [] : font === "link" ? facesOf(fonts) : "src" in font ? [font] : font
  const own = css(scene.palette, options.scheme ?? "light", "&", `--ed-face:${stack(faceOf)}`)
  const palette = `ed-p${hash(own)}`
  const style = faces.map(face).join("") +
    ".ed-root text{font-family:var(--ed-face);paint-order:stroke}.ed-root *{stroke-linejoin:round}" +
    own.replaceAll("&", `.${palette}`) +
    [...w.rules].map(([k, v]) => `.${k}${v}`).sort().join("")
  const desc = scene.description === "" ? "" : `<desc id="${PREFIX}:desc">${xml(scene.description)}</desc>`
  const size = options.size === "none"
    ? ""
    : options.size === "fill"
    ? ` width="100%"`
    : ` width="${num(scene.width * scene.fit.scale)}" height="${num(scene.height * scene.fit.scale)}"`
  const inner = `<title id="${PREFIX}:title">${xml(scene.title || scene.type)}</title>${desc}<style>${style}</style>${
    canvas === "" ? "" : `<rect width="100%" height="100%" class="${canvas}"/>`
  }${body}`
  const labels = `${PREFIX}:title${desc === "" ? "" : ` ${PREFIX}:desc`}`
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ed-root ${palette}"${size} viewBox="0 0 ${num(scene.width)} ${
    num(scene.height)
  }" role="img" aria-labelledby="${labels}">${inner}</svg>`.replaceAll(
    PREFIX,
    idOf(options.idPrefix ?? `ed${digest(inner)}-`)
  )
}

/** The SVG text with every font embedded as `@font-face`, read through the `Fonts` service. */
export const writeWithFonts = (
  scene: Scene.Scene,
  options: Omit<Options, "font"> = {}
): Effect.Effect<string, Text.FontError, Text.Fonts> =>
  Effect.gen(function*() {
    const fonts = yield* Text.Fonts
    const used = fontsOf(scene)
    const src = new Map<string, string | undefined>()
    for (const f of used) if (!src.has(f.family)) src.set(f.family, (yield* fonts.inline(f)).src)
    return write(scene, { ...options, font: facesOf(used.map((f) => ({ ...f, src: src.get(f.family) }))) })
  })

/** One element holding a drawing per form range, switched by container queries on its own width. Plain. */
export const responsive = (
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  options: Options = {}
): string => {
  const sorted = [...drawings].sort((a, b) => a.from - b.from)
  let [rules, parts] = ["", ""]
  for (const [i, d] of sorted.entries()) {
    const next = sorted[i + 1]
    const q = [i === 0 ? "" : `(min-width:${num(d.from)}px)`, next ? `(max-width:${num(next.from - 0.02)}px)` : ""]
      .filter((c) => c !== "").join(" and ") || "(min-width:0px)"
    const name = `ed-r${hash(q)}`
    const prefix = options.idPrefix === undefined ? undefined : `${options.idPrefix}${i}-`
    rules += `.${name}{display:none}@container ${q}{.${name}{display:block}}`
    parts += `<div class="${name}">${write(d.scene, { ...options, size: "fill", idPrefix: prefix })}</div>`
  }
  return `<div class="ed-responsive" style="container-type:inline-size"><style>${rules}</style>${parts}</div>`
}

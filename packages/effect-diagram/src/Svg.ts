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
 * - Groups as drawn: each run of a group's marks is one `<g data-group>` with the group's map and opacity, so a
 *   see-through group fades as one; the runs the camera moves sit in one `<g data-camera>` with the camera's map,
 *   and those pinned to the viewport outside it (`Scene.nested`).
 * - Pictures: an image is an `<image>` placed by `Scene.placeImage`, cut by a `<clipPath>` (its id the mark's
 *   with `:clip`) when it is cropped exactly or has round corners. `write` keeps each address as it is; an `asset:`
 *   id, or an address the `images` option or `Scene.safeImageHref` refuses, is a dashed placeholder.
 *   `writeSelfContained` inlines every picture through `Assets`.
 *
 * `responsive` writes one SVG per form range and switches between them with container queries, so a static page
 * re-forms at 390 px instead of shrinking.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Assets from "./Assets.ts"
import * as Digest from "./Digest.ts"
import { num, safeHref } from "./internal/scene/svg.ts"
import {
  containerRules,
  describeMark,
  ident,
  idOf,
  loadAsIs,
  placeholderPaint,
  quoted,
  safeCssValue,
  safeFontSrc,
  stack,
  xml
} from "./internal/scene/svg.ts"
import type { DescribedMark } from "./internal/scene/svg.ts"
import type * as Look from "./Look.ts"
import * as Scene from "./Scene.ts"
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
  /**
   * Each image's address as written, or none for a dashed placeholder; what it gives must still pass
   * `Scene.safeImageHref` and name no asset. By default an address is written as it is; a page may map `asset:` ids
   * to its own URLs here.
   */
  readonly images?: ((href: string) => string | undefined) | undefined
}

type Palette = Scene.Scene["palette"]
/** A drawing's palette and rules, and each colour's class by property (`fill`, `stroke`), each found once. */
interface Writer extends Readonly<Record<"fill" | "stroke", Map<string, string>>> {
  readonly palette: Palette
  readonly rules: Map<string, string>
  /** An image's address as written, none for a placeholder. */
  readonly load: (href: string) => string | undefined
}

type Pictured = Extract<DescribedMark, { readonly tag: "image" | "placeholder" }>

/** Stands for the id prefix until the drawing's hash is known; control characters never reach the output. */
const PREFIX = "\u0001"

const css = (palette: Palette, scheme: Look.Scheme, at = ".ed-root", extra = ""): string => {
  const block = (dark: boolean) => {
    const vars = Array.flatMap(Record.toEntries(palette), ([k, v]) => {
      const c = dark ? v.dark ?? v.light : v.light
      return safeCssValue(c) ? [`--ed-${ident(k)}:${c}`] : []
    })
    return `{${Array.join(extra === "" ? vars : Array.append(vars, extra), ";")}}`
  }
  return scheme === "attribute"
    ? `${at}${block(false)}[data-theme="dark"] ${at},${at}[data-theme="dark"]${block(true)}`
    : scheme === "auto"
    ? `${at}${block(false)}@media (prefers-color-scheme:dark){${at}${block(true)}}`
    : at + block(scheme === "dark")
}

/** The palette as custom properties for a scheme, for pages that style live views (on `.ed-root` by default). Plain. */
export const toCss: (palette: Scene.Scene["palette"], scheme: Look.Scheme, prefix?: string) => string = css

/** A face's `@font-face`; none for an address outside http(s), safe relative paths, or base64 font data. */
const face = (f: Text.FontFace): string => {
  if (!safeFontSrc(f.src)) return ""
  const style = f.style === "italic" ? "italic" : "normal"
  return `@font-face{font-family:${quoted(f.family)};src:url("${f.src}");font-weight:${
    Array.join(Array.map([f.weight].flat(), num), " ")
  };font-style:${style};font-display:block}`
}

const fontsOf = (scene: Scene.Scene) => Array.flatMap(scene.marks, (m) => (m._tag === "Text" ? [m.font] : []))

/** One face per family, style and file, with the weights drawn. */
const facesOf = (fonts: ReadonlyArray<Text.Font>): Array<Text.FontFace> => {
  const by = new Map<string, Text.FontFace>()
  for (const f of fonts) {
    if (f.src === undefined) continue
    const style = f.style ?? "normal"
    const key = `${f.family}\n${style}\n${f.src}`
    const w = [f.weight ?? 400, by.get(key)?.weight ?? []].flat()
    by.set(key, { family: f.family, weight: [Math.min(...w), Math.max(...w)], style, src: f.src })
  }
  return [...by.values()]
}

/** A colour as a class: a token's names its variable; a literal's is named by a hash of its rule. */
const paintClass = (w: Writer, property: "fill" | "stroke", value: string | undefined): string => {
  if (value === undefined || value === "none") return ""
  const known = w[property].get(value)
  if (known !== undefined) return known
  const token = Record.has(w.palette, value)
  const rule = `{${property}:${token ? `var(--ed-${ident(value)})` : value}}`
  const name = token || safeCssValue(value) ? `ed-${property[0]}${token ? `-${ident(value)}` : Digest.of(rule)}` : ""
  if (name !== "") w.rules.set(name, rule)
  w[property].set(value, name)
  return name
}

/** An attribute, none when unset: a number in the one format, a string escaped. */
const attr = (k: string, v: string | number | undefined): string =>
  v === undefined ? "" : ` ${k}="${typeof v === "number" ? num(v) : xml(v)}"`

const attrMap = (map: Readonly<Record<string, string | undefined>>): string => {
  let out = ""
  for (const k in map) out += attr(k, map[k])
  return out
}

/** A mark's id, paint and transform; `def` is its colour when its paint names none. */
const attrs = (w: Writer, m: Scene.Mark, def: string, fam: string): string => {
  const p = m.paint ?? {}
  const f = p.fill ?? (def === "none" || Record.has(w.palette, def) ? def : undefined)
  const s = p.stroke === "none" ? undefined : p.stroke
  const strokeCls = paintClass(w, "stroke", s)
  const classes = String.trim(`${paintClass(w, "fill", f)} ${strokeCls}`)
  const family = m._tag === "Text" && m.font.family !== fam && m.font.family !== "" ? m.font.family : undefined
  // Class names are made of letters, digits, `-` and `_`: nothing to escape.
  return ` id="${PREFIX}${idOf(m.id)}"${attr("data-mark", m.id)}${classes && ` class="${classes}"`}` +
    attr("fill", f === "none" ? f : undefined) +
    attr("stroke-width", strokeCls === "" ? undefined : p.strokeWidth ?? 1) +
    attr("stroke-dasharray", p.dash === undefined ? undefined : Array.join(Array.map(p.dash, num), " ") || undefined) +
    attr("opacity", p.opacity) +
    attr("transform", m.transform && matrix(m.transform)) +
    attr("style", family === undefined ? undefined : `font-family:${String.replace(stack(family), /"/g, "'")}`)
}

const matrix = (t: Scene.Matrix): string => `matrix(${Array.join(Array.map(t, num), " ")})`

/** A picture, cut by a `<clipPath>` named for its mark when it is cropped or round-cornered; or its placeholder. */
const picture = (w: Writer, m: Scene.Mark, d: Pictured, fam: string): string => {
  if (d.tag === "placeholder") {
    return `<rect${attrMap(d.attrs)}${attrs(w, { ...m, paint: placeholderPaint(w.palette, m) }, d.fill, fam)}/>`
  }
  // A picture takes no fill, stroke or font: its id, opacity and map are all it carries.
  const common = ` id="${PREFIX}${idOf(m.id)}"${attr("data-mark", m.id)}${attr("opacity", m.paint?.opacity)}${
    attr("transform", m.transform && matrix(m.transform))
  }`
  if (d.clip === undefined) return `<image${attrMap(d.attrs)}${common}/>`
  const [id, b, r] = [`${PREFIX}${idOf(m.id)}:clip`, d.clip.box, d.clip.radius]
  const box = {
    x: num(b.x),
    y: num(b.y),
    width: num(b.width),
    height: num(b.height),
    rx: r > 0 ? num(r) : undefined
  }
  return `<clipPath id="${id}"><rect${attrMap(box)}/></clipPath><image${
    attrMap(d.attrs)
  }${common} clip-path="url(#${id})"/>`
}

const element = (w: Writer, m: Scene.Mark, fam: string): string => {
  const d = describeMark(m, w.load)
  switch (d.tag) {
    case "rect":
    case "ellipse":
    case "path":
      return `<${d.tag}${attrMap(d.attrs)}${attrs(w, m, d.fill, fam)}/>`
    case "icon":
      return `<text${attrMap(d.attrs)}${attrs(w, m, d.fill, fam)}>${xml(d.text)}</text>`
    case "text":
      return `<text${attrMap(d.attrs)}${attrs(w, m, d.fill, fam)}>${
        Array.join(Array.map(d.spans, (s) => `<tspan${attrMap(s.attrs)}>${xml(s.text)}</tspan>`), "")
      }</text>`
    case "image":
    case "placeholder":
      return picture(w, m, d, fam)
    default:
      return d satisfies never
  }
}

const linked = (w: Writer, m: Scene.Mark, fam: string): string => {
  const href = m.link === undefined ? undefined : safeHref(m.link), drawn = element(w, m, fam)
  return href === undefined ? drawn : `<a href="${xml(href)}" rel="noopener">${drawn}</a>`
}

/** The scene's nodes as SVG: the camera, each group's run and each layer's a `<g>`; a posed mark with its own map. */
const nodes = (w: Writer, all: ReadonlyArray<Scene.Nested>, fam: string): string =>
  Array.join(
    Array.map(all, (n) => {
      switch (n._tag) {
        case "Camera":
          return `<g data-camera=""${attr("transform", matrix(n.transform))}>${nodes(w, n.children, fam)}</g>`
        case "Group":
          return `<g data-group="${xml(n.id)}"${attr("transform", n.transform && matrix(n.transform))}${
            attr("opacity", n.opacity)
          }>${nodes(w, n.children, fam)}</g>`
        case "Layer":
          return `<g data-layer="${xml(n.id)}">${nodes(w, n.children, fam)}</g>`
        case "Posed":
          return linked(w, { ...n.mark, transform: n.transform }, fam)
        default:
          return linked(w, n, fam)
      }
    }),
    ""
  )

const writeSvg = (scene: Scene.Scene, options: Options, suffix: string): string => {
  const images = options.images
  const load = images === undefined ? loadAsIs : (href: string) => {
    const to = images(href)
    return to === undefined ? undefined : loadAsIs(to)
  }
  const w: Writer = { palette: scene.palette, rules: new Map(), fill: new Map(), stroke: new Map(), load }
  const fonts = fontsOf(scene), faceOf = fonts[0]?.family ?? ""
  const body = nodes(w, Scene.nested(scene), faceOf)
  const canvas = Record.has(scene.palette, "canvas") ? paintClass(w, "fill", "canvas") : ""
  const font = options.font ??
    (Array.some(fonts, (f) => f.src !== undefined && safeFontSrc(f.src) && !String.startsWith(f.src, "data:"))
      ? "link"
      : "none")
  const faces = font === "none" ? [] : font === "link" ? facesOf(fonts) : "src" in font ? [font] : font
  const own = css(scene.palette, options.scheme ?? "light", "&", `--ed-face:${stack(faceOf)}`)
  const palette = `ed-p${Digest.of(own)}`
  const style = Array.join(Array.map(faces, face), "") +
    ".ed-root text{font-family:var(--ed-face);paint-order:stroke}.ed-root *{stroke-linejoin:round}" +
    String.replaceAll(own, "&", `.${palette}`) +
    Array.join(Array.sort(Array.map([...w.rules], ([k, v]) => `.${k}${v}`), Order.String), "")
  const desc = scene.description === "" ? "" : `<desc id="${PREFIX}:desc">${xml(scene.description)}</desc>`
  const size = options.size === "none" ? "" : options.size === "fill" ?
    ` width="100%"`
    : ` width="${num(scene.width * scene.fit.scale)}" height="${num(scene.height * scene.fit.scale)}"`
  const inner = `<title id="${PREFIX}:title">${xml(scene.title || scene.type)}</title>${desc}<style>${style}</style>${
    canvas === "" ? "" : `<rect width="100%" height="100%" class="${canvas}"/>`
  }${body}`
  const labels = `${PREFIX}:title${desc === "" ? "" : ` ${PREFIX}:desc`}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="ed-root ${palette}"${size} viewBox="0 0 ${
    num(scene.width)
  } ${num(scene.height)}" role="img" aria-labelledby="${labels}">${inner}</svg>`
  return String.replaceAll(svg, PREFIX, idOf(options.idPrefix ?? `ed${Digest.ofLong(inner)}${suffix}-`))
}

/** The SVG text. Plain. */
export const write = (scene: Scene.Scene, options: Options = {}): string => writeSvg(scene, options, "")

/** The SVG text with every font embedded as `@font-face`, read through the `Fonts` service. */
export const writeWithFonts: (
  scene: Scene.Scene,
  options?: Omit<Options, "font">
) => Effect.Effect<string, Text.FontError, Text.Fonts> = /*#__PURE__*/ Effect.fn("effect-diagram/Svg/writeWithFonts")(
  function*(scene, options = {}) {
    const fonts = yield* Text.Fonts, used = fontsOf(scene), src = new Map<string, string | undefined>()
    const keyOf = (f: Text.Font) => `${f.family}\n${f.weight ?? 400}\n${f.style ?? "normal"}`
    for (const f of used) {
      const k = keyOf(f)
      if (!src.has(k)) src.set(k, (yield* fonts.inline(f)).src)
    }
    return write(scene, { ...options, font: facesOf(Array.map(used, (f) => ({ ...f, src: src.get(keyOf(f)) }))) })
  }
)

/**
 * The SVG text standing alone: every font embedded through `Text.Fonts`, and every picture inlined as a data URL,
 * read through `Assets` when the program has one (raster data URLs need none). A picture nothing resolves is a
 * dashed placeholder, and a warning says which and why.
 */
export const writeSelfContained: (
  scene: Scene.Scene,
  options?: Omit<Options, "font" | "images">
) => Effect.Effect<string, Text.FontError, Text.Fonts> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Svg/writeSelfContained"
)(function*(scene, options = {}) {
  const pictures = yield* Assets.pictures(scene)
  const inlined = new Map<string, string>()
  const images = (href: string) => {
    const known = inlined.get(href)
    if (known !== undefined) return known
    const r = pictures.get(href)
    if (r === undefined) return undefined
    const data = `data:${r.mime};base64,${Base64.encode(r.bytes)}`
    inlined.set(href, data)
    return data
  }
  return yield* writeWithFonts(scene, { ...options, images })
})

/** One element holding a drawing per form range, switched by container queries on its own width. Plain. */
export const responsive = (
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  options: Options = {}
): string => {
  const { css: rules, entries } = containerRules(drawings, (q) => `ed-r${Digest.of(q)}`)
  const parts = Array.join(
    Array.map(entries, ({ item, name }, i) => {
      const idPrefix = options.idPrefix === undefined ? undefined : `${options.idPrefix}${i}-`
      return `<div class="${name}">${writeSvg(item.scene, { ...options, size: "fill", idPrefix }, `-${i}`)}</div>`
    }),
    ""
  )
  return `<div class="ed-responsive" style="container-type:inline-size"><style>${rules}</style>${parts}</div>`
}

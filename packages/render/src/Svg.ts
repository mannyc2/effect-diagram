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
 *   mark id in `[A-Za-z0-9_.-]`, so it never meets the drawing's own, which all hold a `:` (`<prefix>:fx-…`,
 *   `<prefix>:noise-…`, a mark's `<prefix><id>:clip`).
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
 * - Paints and effects: each gradient, pattern, filter and clip the scene's defs give a mark or a group is written
 *   once in the drawing's `<defs>`, its id the prefix and a hash of what it draws, its colours in classes as a mark's
 *   are. A mark or group cut to a clip, with effects or a blend, sits in a `<g>` for its clip inside one for its
 *   filter and `mix-blend-mode`, so its effects fall on what the clip leaves. A scene with none is written as before.
 *
 * `responsive` writes one SVG per form range and switches between them with container queries, so a static page
 * re-forms at 390 px instead of shrinking.
 *
 * A renderer of one's own (a DOM, a canvas, a virtual DOM) draws what `write` writes with the writer's pieces, all
 * unstable: `describeMark` gives each mark's element, geometry and paint; `styledMark` says which marks sit in a
 * `<g>` for a clip, effects or a blend; `markFilter`, `groupFilter`, `fillNode` and `clipNode` give what the
 * drawing defines, as `DefNode`s that `writeNode` writes; `num`, `fontStack` and `cssVariable` write numbers, faces
 * and tokens as `write` does; `safeText`, `safeHref` and `safeCssValue` check what it writes. The live board's
 * views draw with them, each colour inline.
 *
 * @since 1.0.0
 */
import * as Digest from "@effect-diagram/doc/Digest"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Assets from "./internal/render/assets.ts"
import {
  containerRules,
  cssVariable,
  describeMark as describeWith,
  fontStack,
  ident,
  idOf,
  loadAsIs,
  num,
  quoted,
  safeCssValue,
  safeFontSrc,
  safeHref as safeHrefOf,
  xml,
  xmlAttr
} from "./internal/scene/svg.ts"
import type { DescribedMark } from "./internal/scene/svg.ts"
import {
  clipNode,
  fillNode,
  fillOf,
  groupFilter as groupFilterWith,
  markFilter as markFilterWith,
  styledMark,
  TILE,
  writeNode as writeNodeWith
} from "./internal/scene/svgDefs.ts"
import type { DefColour, DefNode, Noise } from "./internal/scene/svgDefs.ts"

export { containerRules, cssVariable, fontStack, num, safeCssValue, safeText } from "./internal/scene/svg.ts"
export type { DescribedMark } from "./internal/scene/svg.ts"
export { clipNode, fillNode, styledMark } from "./internal/scene/svgDefs.ts"
export type { DefColour, DefNode } from "./internal/scene/svgDefs.ts"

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
  /**
   * What shows behind the marks: the palette's `"canvas"` (the default; none when the palette has no canvas),
   * nothing (`"transparent"`, for a picture with an alpha channel), or a token or a CSS colour.
   */
  readonly background?: "canvas" | "transparent" | (string & {}) | undefined
  /**
   * How colours are written: as classes that read the palette's custom properties (`"variables"`, the default, so a
   * page can rebrand without redrawing), or as the scheme's values in each element's attributes (`"literal"`), for
   * renderers that read no custom properties (resvg). Literal colours take one scheme: `"dark"`'s or the light one.
   */
  readonly colorMode?: "variables" | "literal" | undefined
  /**
   * A seamless tile of the noise grain of `size` and `seed` draws, as an image address (a data URL): grain then
   * repeats the tile instead of computing its noise in the filter, which is cheaper for a renderer that draws many
   * frames. `Frames` makes each tile once per video.
   */
  readonly noise?: ((size: number, seed: number) => string | undefined) | undefined
}

type Palette = Scene.Scene["palette"]
/**
 * A drawing's palette and rules, and each colour's class by property (`fill`, `stroke`), each found once; a fill
 * that names a gradient or a pattern finds its definition's class there. With literal colours, the maps hold each
 * colour's value instead (a fill naming a gradient or a pattern, its `url()`), and there are no rules.
 */
interface Writer extends Readonly<Record<"fill" | "stroke", Map<string, string>>> {
  readonly palette: Palette
  readonly rules: Map<string, string>
  /** An image's address as written, none for a placeholder. */
  readonly load: (href: string) => string | undefined
  /** The scene's gradients, patterns and effects. */
  readonly defs: Scene.Defs | undefined
  /** Colours as their values (`colorMode: "literal"`), in the dark scheme's when `dark`. */
  readonly literal: boolean
  readonly dark: boolean
  /** The tile grain repeats, when the writer was given tiles. */
  readonly noise: Noise | undefined
  /** What the drawing defines, made when it first defines something. */
  fx: Fx | undefined
}

/** What a drawing defines, each written once in its `<defs>`: by what it is, the hash its id takes. */
interface Fx {
  readonly ids: Map<string, string>
  readonly taken: Set<string>
  readonly out: Array<string>
  /** Each stop's and flood's colour class, by property and colour. */
  readonly colours: Map<string, string>
}

type Pictured = Extract<DescribedMark, { readonly tag: "image" | "placeholder" }>

/** Stands for the id prefix until the drawing's hash is known; control characters never reach the output. */
const PREFIX = "\u0001"
/** Stands for the id prefix as a class name takes it, with no `.`, in the class a gradient's or pattern's fill takes. */
const CLASS = "\u0002"

const css = (palette: Palette, scheme: Look.Scheme, at = ".ed-root", extra = ""): string => {
  const block = (dark: boolean) => {
    const vars = Array.flatMap(Record.toEntries(palette), ([k, v]) => {
      const c = dark ? v.dark ?? v.light : v.light
      return safeCssValue(c) ? [`${cssVariable(k)}:${c}`] : []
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
    by.set(key, {
      family: f.family,
      weight: [Number.ReducerMin.combineAll(w), Number.ReducerMax.combineAll(w)],
      style,
      src: f.src
    })
  }
  return [...by.values()]
}

/** A colour's class, made: a token's names its variable; a literal's is named by a hash of its rule. */
const classFor = (w: Writer, property: string, short: string, value: string): string => {
  const token = Record.has(w.palette, value)
  const rule = `{${property}:${token ? `var(${cssVariable(value)})` : value}}`
  const name = token || safeCssValue(value) ? `ed-${short}${token ? `-${ident(value)}` : Digest.of(rule)}` : ""
  if (name !== "") w.rules.set(name, rule)
  return name
}

/** A colour as a class, each found once. */
const paintClass = (w: Writer, property: "fill" | "stroke", value: string | undefined): string => {
  if (value === undefined || value === "none") return ""
  const known = w[property].get(value)
  if (known !== undefined) return known
  const name = classFor(w, property, property === "fill" ? "f" : "s", value)
  w[property].set(value, name)
  return name
}

/** A colour's value: a token's in the drawing's scheme, a CSS colour as it is; `""` when it is not a safe value. */
const literalOf = (w: Writer, value: string): string => {
  const token = Record.has(w.palette, value) ? w.palette[value] : undefined
  const c = token === undefined ? value : w.dark && token.dark !== undefined ? token.dark : token.light
  return safeCssValue(c) ? c : ""
}

/** A colour as its value, each found once (a fill naming a gradient or a pattern, its `url()`); `""` for none. */
const paintValue = (w: Writer, property: "fill" | "stroke", value: string | undefined): string => {
  if (value === undefined || value === "none") return ""
  const known = w[property].get(value)
  if (known !== undefined) return known
  const v = literalOf(w, value)
  w[property].set(value, v)
  return v
}

/** A definition's colour as an attribute: a tile's fill or line as a mark's, a stop's or a flood's its own class. */
const colourAttr = (w: Writer, fx: Fx, c: DefColour): string => {
  if (c.value === "none") return ` ${c.property}="none"`
  if (w.literal) {
    const fills = c.property === "fill" || c.property === "stroke"
    // A tile painted with a gradient or a pattern could name its own: it takes no paint.
    const v = !fills
      ? literalOf(w, c.value)
      : fillOf(w.defs, c.value) === undefined
      ? paintValue(w, c.property, c.value)
      : ""
    return v === "" ? "" : ` ${c.property}="${v}"`
  }
  let name = ""
  if (c.property === "fill" || c.property === "stroke") {
    // A tile painted with a gradient or a pattern could name its own: it takes no paint.
    if (fillOf(w.defs, c.value) === undefined) name = paintClass(w, c.property, c.value)
  } else {
    const key = `${c.property}\n${c.value}`
    name = fx.colours.get(key) ?? classFor(w, c.property, c.property === "stop-color" ? "sc" : "fc", c.value)
    fx.colours.set(key, name)
  }
  return name === "" ? "" : ` class="${name}"`
}

const newFx = (): Fx => ({ ids: new Map(), taken: new Set(), out: [], colours: new Map() })

/** A definition written once in the drawing's `<defs>`: the hash its id takes, of what it is. */
const define = (w: Writer, n: DefNode): string => {
  const fx = (w.fx ??= newFx())
  const body = writeNodeWith(n, (c) => colourAttr(w, fx, c))
  const known = fx.ids.get(body)
  if (known !== undefined) return known
  let [h, seed] = [Digest.of(body), 0]
  while (fx.taken.has(h)) h = Digest.of(body, ++seed)
  fx.taken.add(h)
  fx.ids.set(body, h)
  fx.out.push(`<${n.tag} id="${PREFIX}:fx-${h}"${String.slice(body, n.tag.length + 1)}`)
  return h
}

/** What `define` wrote, as `filter`, `clip-path` or `fill` names it: written as it is, as `attr` would drop the prefix. */
const url = (h: string): string => `url(#${PREFIX}:fx-${h})`

/**
 * Each gradient and pattern as the class a fill naming it takes (with literal colours, the `url()` itself), so a
 * mark's paint finds it as it finds a colour.
 */
const defineFills = (w: Writer): void => {
  const fills = w.defs?.fills
  if (fills === undefined) return
  for (const [name, def] of Record.toEntries(fills)) {
    const h = define(w, fillNode(def))
    if (w.literal) {
      w.fill.set(name, url(h))
      continue
    }
    const cls = `ed-fx-${CLASS}${h}`
    w.rules.set(cls, `{fill:${url(h)}}`)
    w.fill.set(name, cls)
  }
}

/**
 * Grain's tiles, each defined once in the drawing's `<defs>` as the image a filter repeats (`#id`), from the
 * addresses `tile` gives; none, and the noise computed, where it gives none or a refused one.
 */
const tilesOf = (tile: (size: number, seed: number) => string | undefined, add: (def: string) => void): Noise => {
  const made = new Map<string, string>()
  return (size, seed) => {
    const key = `${size} ${seed}`
    let ref = made.get(key)
    if (ref === undefined) {
      const [given, n] = [tile(size, seed), made.size]
      const href = given === undefined ? undefined : loadAsIs(given)
      ref = href === undefined ? "" : `#${PREFIX}:noise-${n}`
      if (href !== undefined) {
        add(`<image id="${PREFIX}:noise-${n}" href="${xmlAttr(href)}" width="${TILE}" height="${TILE}"/>`)
      }
      made.set(key, ref)
    }
    return ref === "" ? undefined : ref
  }
}

/** An attribute, none when unset: a number in the one format, a string escaped. */
const attr = (k: string, v: string | number | undefined): string =>
  v === undefined ? "" : ` ${k}="${typeof v === "number" ? num(v) : xmlAttr(v)}"`

const attrMap = (map: Readonly<Record<string, string | undefined>>): string => {
  let out = ""
  for (const k in map) out += attr(k, map[k])
  return out
}

/** A mark's colours and its line's width: classes, or with literal colours the values themselves. */
const paintAttrs = (w: Writer, width: number | undefined, f: string | undefined, s: string | undefined): string => {
  if (w.literal) {
    // A safe value and a `url()` hold nothing to escape, and escaping would drop a `url()`'s prefix placeholder.
    const fill = f === "none" ? f : paintValue(w, "fill", f)
    const stroke = paintValue(w, "stroke", s)
    return (fill === "" ? "" : ` fill="${fill}"`) +
      (stroke === "" ? "" : ` stroke="${stroke}"${attr("stroke-width", width ?? 1)}`)
  }
  const strokeCls = paintClass(w, "stroke", s)
  const classes = String.trim(`${paintClass(w, "fill", f)} ${strokeCls}`)
  // Class names are made of letters, digits, `-` and `_`: nothing to escape.
  return `${classes && ` class="${classes}"`}${attr("fill", f === "none" ? f : undefined)}${
    attr("stroke-width", strokeCls === "" ? undefined : width ?? 1)
  }`
}

/** A mark's id, paint and transform; `def` is its colour when its paint names none. */
const attrs = (w: Writer, m: Scene.Mark, def: string, fam: string): string => {
  const p = m.paint ?? {}
  const f = p.fill ?? (def === "none" || Record.has(w.palette, def) ? def : undefined)
  const s = p.stroke === "none" ? undefined : p.stroke
  const family = m._tag === "Text" && m.font.family !== fam && m.font.family !== "" ? m.font.family : undefined
  return ` id="${PREFIX}${idOf(m.id)}"${attr("data-mark", m.id)}${paintAttrs(w, p.strokeWidth, f, s)}` +
    attr("stroke-dasharray", p.dash === undefined ? undefined : Array.join(Array.map(p.dash, num), " ") || undefined) +
    attr("stroke-dashoffset", p.dashOffset) +
    attr("stroke-linecap", p.cap) +
    attr("vector-effect", p.strokeScaling === "fixed" ? "non-scaling-stroke" : undefined) +
    attr("opacity", p.opacity) +
    attr("transform", m.transform && matrix(m.transform)) +
    attr("style", family === undefined ? undefined : `font-family:${String.replace(fontStack(family), /"/g, "'")}`)
}

/** A map's turn and scale to a millionth: at a hundredth, a zoom of 0.8439 drew at 0.84, 4 px off at 1000 px. */
const part = (v: number): string => {
  const r = Number.round(v, 6)
  return globalThis.Number.isFinite(r) ? `${r || 0}` : "0"
}

/** A map: its turn and scale to a millionth, its move to a hundredth of a px. */
const matrix = (t: Scene.Matrix): string =>
  `matrix(${part(t[0])} ${part(t[1])} ${part(t[2])} ${part(t[3])} ${num(t[4])} ${num(t[5])})`

/** A picture, cut by a `<clipPath>` named for its mark when it is cropped or round-cornered; or its placeholder. */
const picture = (w: Writer, m: Scene.Mark, d: Pictured, fam: string): string => {
  if (d.tag === "placeholder") {
    return `<rect${attrMap(d.attrs)}${attrs(w, { ...m, paint: d.paint }, d.fill, fam)}/>`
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
  const d = describeWith(m, w.palette, w.load)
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

/**
 * A mark cut to its clip, with its effects and its blend: the clip inside its map (`<g transform clip-path>`), the
 * effects and the blend outside it (`<g filter style>`), so a shadow falls the same way however the mark turns.
 */
const styledElement = (w: Writer, m: Scene.Mark, fam: string): string => {
  const [p, clip] = [m.paint, m.clip]
  const inner = clip === undefined ?
    element(w, m, fam) :
    `<g${attr("transform", m.transform && matrix(m.transform))}${` clip-path="${url(define(w, clipNode(clip)))}"`}>${
      element(w, { ...m, transform: undefined }, fam)
    }</g>`
  return wrapped(w, inner, markFilterWith(m, w.defs, w.noise), p?.blend)
}

/** What is drawn, inside its filter and its blend when it takes either. */
const wrapped = (w: Writer, inner: string, filter: DefNode | undefined, blend: Scene.BlendMode | undefined): string =>
  filter === undefined && (blend === undefined || blend === "normal") ?
    inner :
    `<g${filter === undefined ? "" : ` filter="${url(define(w, filter))}"`}${
      attr("style", blend === undefined || blend === "normal" ? undefined : `mix-blend-mode:${blend}`)
    }>${inner}</g>`

const linked = (w: Writer, m: Scene.Mark, fam: string): string => {
  const href = m.link === undefined ? undefined : safeHrefOf(m.link)
  const drawn = styledMark(m) ? styledElement(w, m, fam) : element(w, m, fam)
  return href === undefined ? drawn : `<a href="${xmlAttr(href)}" rel="noopener">${drawn}</a>`
}

/** The scene's nodes as SVG: the camera, each group's run and each layer's a `<g>`; a posed mark with its own map. */
const nodes = (w: Writer, all: ReadonlyArray<Scene.Nested>, fam: string): string =>
  Array.join(
    Array.map(all, (n) => {
      switch (n._tag) {
        case "Camera":
          return `<g data-camera=""${attr("transform", matrix(n.transform))}>${nodes(w, n.children, fam)}</g>`
        case "Group": {
          const clip = n.clip === undefined ? "" : ` clip-path="${url(define(w, clipNode(n.clip)))}"`
          const inner = `<g data-group="${xmlAttr(n.id)}"${attr("transform", n.transform && matrix(n.transform))}${
            attr("opacity", n.opacity)
          }${clip}>${nodes(w, n.children, fam)}</g>`
          if (n.effect === undefined && n.blend === undefined) return inner
          return wrapped(w, inner, groupFilterWith(n, w.defs, w.noise), n.blend)
        }
        case "Layer":
          return `<g data-layer="${xmlAttr(n.id)}">${nodes(w, n.children, fam)}</g>`
        case "Posed":
          return linked(w, { ...n.mark, transform: n.transform }, fam)
        default:
          return linked(w, n, fam)
      }
    }),
    ""
  )

/** What shows behind the marks: a rect in its colour's class, or its colour; none when transparent or unsafe. */
const backingOf = (w: Writer, background: Options["background"]): string => {
  const back = background ?? "canvas"
  if (back === "transparent" || (back === "canvas" && !Record.has(w.palette, "canvas"))) return ""
  if (w.literal) {
    const v = paintValue(w, "fill", back)
    return v === "" ? "" : `<rect width="100%" height="100%" fill="${v}"/>`
  }
  const cls = paintClass(w, "fill", back)
  return cls === "" ? "" : `<rect width="100%" height="100%" class="${cls}"/>`
}

/** An image's address as written: as `images` maps it, then as `loadAsIs` takes it. */
const loaderOf = (images: Options["images"]): (href: string) => string | undefined =>
  images === undefined ? loadAsIs : (href) => {
    const to = images(href)
    return to === undefined ? undefined : loadAsIs(to)
  }

/**
 * The drawing's `<style>` and its palette class: faces, the text and line rules, the palette's custom properties and
 * each colour's class. Literal colours need no palette: the face is written as it is, and no rule reads a property.
 */
const styleOf = (
  w: Writer,
  options: Options,
  fonts: ReadonlyArray<Text.Font>,
  faceOf: string
): { readonly style: string; readonly palette: string } => {
  const font = options.font ??
    (Array.some(fonts, (f) => f.src !== undefined && safeFontSrc(f.src) && !String.startsWith(f.src, "data:"))
      ? "link"
      : "none")
  const faces = font === "none" ? [] : font === "link" ? facesOf(fonts) : "src" in font ? [font] : font
  const own = w.literal ? "" : css(w.palette, options.scheme ?? "light", "&", `--ed-face:${fontStack(faceOf)}`)
  const palette = w.literal ? "" : `ed-p${Digest.of(own)}`
  const style = Array.join(Array.map(faces, face), "") +
    `.ed-root text{font-family:${w.literal ? fontStack(faceOf) : "var(--ed-face)"};paint-order:stroke}` +
    ".ed-root *{stroke-linejoin:round}" +
    String.replaceAll(own, "&", `.${palette}`) +
    Array.join(Array.sort(Array.map([...w.rules], ([k, v]) => `.${k}${v}`), Order.String), "")
  return { style, palette }
}

const writeSvg = (scene: Scene.Scene, options: Options, suffix: string): string => {
  const w: Writer = {
    palette: scene.palette,
    rules: new Map(),
    fill: new Map(),
    stroke: new Map(),
    load: loaderOf(options.images),
    defs: scene.defs,
    literal: options.colorMode === "literal",
    dark: options.scheme === "dark",
    noise: options.noise === undefined ? undefined : tilesOf(options.noise, (def) => {
      ;(w.fx ??= newFx()).out.push(def)
    }),
    fx: undefined
  }
  defineFills(w)
  const fonts = fontsOf(scene), faceOf = fonts[0]?.family ?? ""
  const body = nodes(w, Scene.nested(scene), faceOf)
  const backing = backingOf(w, options.background)
  const { palette, style } = styleOf(w, options, fonts, faceOf)
  const desc = scene.description === "" ? "" : `<desc id="${PREFIX}:desc">${xml(scene.description)}</desc>`
  const size = options.size === "none" ? "" : options.size === "fill" ?
    ` width="100%"`
    : ` width="${num(scene.width * scene.fit.scale)}" height="${num(scene.height * scene.fit.scale)}"`
  const defs = w.fx === undefined ? "" : `<defs>${Array.join(w.fx.out, "")}</defs>`
  const inner = `<title id="${PREFIX}:title">${
    xml(scene.title || scene.type)
  }</title>${desc}<style>${style}</style>${defs}${backing}${body}`
  const labels = `${PREFIX}:title${desc === "" ? "" : ` ${PREFIX}:desc`}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="ed-root${
    palette === "" ? "" : ` ${palette}`
  }"${size} viewBox="0 0 ${num(scene.width)} ${
    num(scene.height)
  }" role="img" aria-labelledby="${labels}">${inner}</svg>`
  const prefix = options.idPrefix ?? `ed${Digest.ofLong(inner)}${suffix}-`
  const out = String.replaceAll(svg, PREFIX, idOf(prefix))
  return w.fx === undefined ? out : String.replaceAll(out, CLASS, ident(prefix))
}

/** Whether a dual's first argument is the scene: it carries the scene brand (`Scene.isScene`). */
const isScene = (args: IArguments): boolean => Scene.isScene(args[0])

/** The SVG text. Plain. */
export const write: {
  (options?: Options): (scene: Scene.Scene) => string
  (scene: Scene.Scene, options?: Options): string
} = /*#__PURE__*/ dual(isScene, (scene: Scene.Scene, options: Options = {}): string => writeSvg(scene, options, ""))

/** The SVG text with every font embedded as `@font-face`, read through the `Fonts` service. */
export const writeWithFonts: {
  (options?: Omit<Options, "font">): (scene: Scene.Scene) => Effect.Effect<string, Text.FontError, Text.Fonts>
  (scene: Scene.Scene, options?: Omit<Options, "font">): Effect.Effect<string, Text.FontError, Text.Fonts>
} = /*#__PURE__*/ dual(
  isScene,
  /*#__PURE__*/ Effect.fn("effect-diagram/Svg/writeWithFonts")(
    function*(scene: Scene.Scene, options: Omit<Options, "font"> = {}) {
      const fonts = yield* Text.Fonts, used = fontsOf(scene), src = new Map<string, string | undefined>()
      const keyOf = (f: Text.Font) => `${f.family}\n${f.weight ?? 400}\n${f.style ?? "normal"}`
      for (const f of used) {
        const k = keyOf(f)
        if (!src.has(k)) src.set(k, (yield* fonts.inline(f)).src)
      }
      return write(scene, { ...options, font: facesOf(Array.map(used, (f) => ({ ...f, src: src.get(keyOf(f)) }))) })
    }
  )
)

/**
 * The SVG text standing alone: every font embedded through `Text.Fonts`, and every picture inlined as a data URL,
 * read through `Assets` when the program has one (raster data URLs need none). A picture nothing resolves is a
 * dashed placeholder, and a warning says which and why.
 */
export const writeSelfContained: {
  (
    options?: Omit<Options, "font" | "images">
  ): (scene: Scene.Scene) => Effect.Effect<string, Text.FontError, Text.Fonts>
  (scene: Scene.Scene, options?: Omit<Options, "font" | "images">): Effect.Effect<string, Text.FontError, Text.Fonts>
} = /*#__PURE__*/ dual(
  isScene,
  /*#__PURE__*/ Effect.fn(
    "effect-diagram/Svg/writeSelfContained"
  )(function*(scene: Scene.Scene, options: Omit<Options, "font" | "images"> = {}) {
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
)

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

/**
 * A mark as the element `write` draws it with: its tag, its geometry and type as attributes, and the paint it is drawn
 * with, a missing picture's in the first quiet ink of `palette` (the scene's). An image's address loads as `write`
 * loads it without `images`: kept when `Scene.safeImageHref` passes it and it names no asset, a placeholder
 * otherwise, so a renderer that maps `asset:` ids maps the mark's `href` first. Plain.
 * @stability unstable
 */
export const describeMark: {
  (palette: Scene.Scene["palette"]): (mark: Scene.Mark) => DescribedMark
  (mark: Scene.Mark, palette: Scene.Scene["palette"]): DescribedMark
} = /*#__PURE__*/ dual(2, describeWith)

/**
 * The filter a mark's effects make (those `defs` defines), on the mark's box and line, as `write` defines it; none
 * when the mark takes none or they draw nothing (`Option.none`). Plain.
 * @stability unstable
 */
export const markFilter: {
  (defs: Scene.Defs | undefined): (mark: Scene.Mark) => Option.Option<DefNode>
  (mark: Scene.Mark, defs: Scene.Defs | undefined): Option.Option<DefNode>
} = /*#__PURE__*/ dual(
  2,
  (mark: Scene.Mark, defs: Scene.Defs | undefined): Option.Option<DefNode> =>
    Option.fromUndefinedOr(markFilterWith(mark, defs))
)

/**
 * The filter a group's effects make (those `defs` defines), on all its run draws at once in the space that holds it,
 * as `write` defines it; none when it takes none or they draw nothing. Plain.
 * @stability unstable
 */
export const groupFilter: {
  (
    defs: Scene.Defs | undefined
  ): (group: Extract<Scene.Nested, { readonly _tag: "Group" }>) => Option.Option<DefNode>
  (group: Extract<Scene.Nested, { readonly _tag: "Group" }>, defs: Scene.Defs | undefined): Option.Option<DefNode>
} = /*#__PURE__*/ dual(
  2,
  (group: Extract<Scene.Nested, { readonly _tag: "Group" }>, defs: Scene.Defs | undefined): Option.Option<DefNode> =>
    Option.fromUndefinedOr(groupFilterWith(group, defs))
)

/**
 * A link's address as the writer writes it, if it is http, https, mailto, tel or relative; none otherwise, and the
 * mark is drawn unlinked. Controls are stripped, spaces kept. Plain.
 * @stability unstable
 */
export const safeHref = (href: string): Option.Option<string> => Option.fromUndefinedOr(safeHrefOf(href))

/**
 * A definition as text, as `write` writes it in its `<defs>` but for its id; `paint` writes each colour it paints as
 * an attribute (a class, or a style). A renderer that names definitions by what they draw hashes it. Plain.
 * @stability unstable
 */
export const writeNode: {
  (paint: (colour: DefColour) => string): (node: DefNode) => string
  (node: DefNode, paint: (colour: DefColour) => string): string
} = /*#__PURE__*/ dual(2, writeNodeWith)

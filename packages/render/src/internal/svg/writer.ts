/**
 * The SVG writer: a scene's nodes as elements (each mark with its id, paint and map; each group, layer and the camera
 * a `<g>`), the drawing's `<style>` and `<defs>`, and its root. `Svg.write` and its kin are this, with options.
 */
import * as Digest from "@effect-diagram/doc/Digest"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { clipNode, cutNode, effectsOf, groupFilter, markFilter, reach, strokeOf, styledMark } from "./defs.ts"
import type { DefNode, GroupNode } from "./defs.ts"
import { describeMark, loadAsIs } from "./describe.ts"
import type { DescribedMark } from "./describe.ts"
import { fontStack, ident, idOf, matrix, num, safeFontSrc, safeHref, xml, xmlAttr } from "./escape.ts"
import { canvasOf, cutOf, drawnAt, isGiant, isLayer, layerIn, mapped } from "./near.ts"
import type { Place } from "./near.ts"
import { CLASS, define, defineFills, newFx, paintClass, paintValue, PREFIX, tilesOf, url } from "./paint.ts"
import type { Writer } from "./paint.ts"
import { css, face, facesOf, fontsOf } from "./style.ts"
import { isCamera, isGroup, isLayer as isLayerNode, isPosed, matchNode } from "./tags.ts"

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

type Pictured = Extract<DescribedMark, { readonly tag: "image" | "placeholder" }>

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

/**
 * A mark's id, paint and transform; `def` is its colour when its paint names none, `family` the face a text asks for
 * when it is not the drawing's.
 */
const attrs = (w: Writer, m: Scene.Mark, def: string, family?: string): string => {
  const p = m.paint ?? {}
  const f = p.fill ?? (def === "none" || Record.has(w.palette, def) ? def : undefined)
  const s = p.stroke === "none" ? undefined : p.stroke
  return ` id="${PREFIX}${idOf(m.id)}"${attr("data-mark", m.id)}${paintAttrs(w, p.strokeWidth, f, s)}` +
    attr("stroke-dasharray", p.dash === undefined ? undefined : Array.join(Array.map(p.dash, num), " ") || undefined) +
    attr("stroke-dashoffset", p.dashOffset) +
    attr("stroke-linecap", p.cap) +
    attr("vector-effect", p.strokeScaling === "fixed" ? "non-scaling-stroke" : undefined) +
    attr("opacity", p.opacity) +
    attr("transform", m.transform && matrix(m.transform)) +
    attr("style", family === undefined ? undefined : `font-family:${String.replace(fontStack(family), /"/g, "'")}`)
}

/** A picture, cut by a `<clipPath>` named for its mark when it is cropped or round-cornered; or its placeholder. */
const picture = (w: Writer, m: Scene.Mark, d: Pictured): string => {
  if (d.tag === "placeholder") return `<rect${attrMap(d.attrs)}${attrs(w, { ...m, paint: d.paint }, d.fill)}/>`
  // A picture takes no fill, stroke or font: its id, opacity and map are all it carries.
  const common = ` id="${PREFIX}${idOf(m.id)}"${attr("data-mark", m.id)}${attr("opacity", m.paint?.opacity)}${
    attr("transform", m.transform && matrix(m.transform))
  }`
  if (d.clip === undefined) return `<image${attrMap(d.attrs)}${common}/>`
  const id = `${PREFIX}${idOf(m.id)}:clip`
  const b = d.clip.box
  const r = d.clip.radius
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
  const d = describeMark(m, w.palette, w.load)
  switch (d.tag) {
    case "rect":
    case "ellipse":
    case "path":
      return `<${d.tag}${attrMap(d.attrs)}${attrs(w, m, d.fill)}/>`
    case "icon":
      return `<text${attrMap(d.attrs)}${attrs(w, m, d.fill)}>${xml(d.text)}</text>`
    case "text":
      return `<text${attrMap(d.attrs)}${
        attrs(w, m, d.fill, d.family === fam || d.family === "" ? undefined : d.family)
      }>${Array.join(Array.map(d.spans, (s) => `<tspan${attrMap(s.attrs)}>${xml(s.text)}</tspan>`), "")}</text>`
    case "image":
    case "placeholder":
      return picture(w, m, d)
    default:
      return d satisfies never
  }
}

/**
 * A mark's element where it is written (`at`, for a renderer that draws in layers): in a layer, or one of its own,
 * nothing when none of it may show, and cut to what may when it could not be kept (`cutOf`), the cut taking its fade so
 * that both are one layer.
 */
const elementAt = (w: Writer, m: Scene.Mark, fam: string, at: Place | undefined): string => {
  if (at === undefined || (at.layers === "none" && !isLayer(m))) return element(w, m, fam)
  const drawn = drawnAt(at, m, strokeOf(m))
  if (drawn === undefined) return ""
  const cut = at.layers === "one" ? undefined : cutOf(at, drawn)
  if (cut === undefined) return element(w, m, fam)
  const paint = { ...m.paint, opacity: undefined }
  return `<g filter="${url(define(w, cutNode(cut)))}"${attr("opacity", m.paint?.opacity)}>${
    element(w, { ...m, paint }, fam)
  }</g>`
}

/**
 * A mark cut to its clip, with its effects and its blend: the clip inside its map (`<g transform clip-path>`), the
 * effects and the blend outside it (`<g filter style>`), so a shadow falls the same way however the mark turns.
 */
const styledElement = (w: Writer, m: Scene.Mark, fam: string, at: Place | undefined): string => {
  const p = m.paint
  const clip = m.clip
  // One layer for its effects and blend, one for its clip, and its element's own.
  const holds = isLayer(m) || (clip !== undefined && (p?.effect !== undefined || p?.blend !== undefined))
  const inside = at && layerIn(at, reach(effectsOf(w.defs, p?.effect)), holds || at.layers !== "none")
  const drawn = clip === undefined
    ? elementAt(w, m, fam, inside)
    : elementAt(w, { ...m, transform: undefined }, fam, inside && mapped(inside, m.transform))
  if (drawn === "") return ""
  const inner = clip === undefined ?
    drawn :
    `<g${attr("transform", m.transform && matrix(m.transform))}${` clip-path="${
      url(define(w, clipNode(clip)))
    }"`}>${drawn}</g>`
  return wrapped(w, inner, markFilter(m, w.defs, w.noise, inside), p?.blend)
}

/** What is drawn, inside its filter and its blend when it takes either. */
const wrapped = (w: Writer, inner: string, filter: DefNode | undefined, blend: Scene.BlendMode | undefined): string =>
  filter === undefined && (blend === undefined || blend === "normal") ?
    inner :
    `<g${filter === undefined ? "" : ` filter="${url(define(w, filter))}"`}${
      attr("style", blend === undefined || blend === "normal" ? undefined : `mix-blend-mode:${blend}`)
    }>${inner}</g>`

const linked = (w: Writer, m: Scene.Mark, fam: string, at: Place | undefined): string => {
  const href = m.link === undefined ? undefined : safeHref(m.link)
  const drawn = styledMark(m) ? styledElement(w, m, fam, at) : elementAt(w, m, fam, at)
  return href === undefined || drawn === "" ? drawn : `<a href="${xmlAttr(href)}" rel="noopener">${drawn}</a>`
}

/** Whether a group is a layer: faded, cut to a clip, filtered or blended. */
const isLayerGroup = (n: GroupNode): boolean =>
  n.opacity !== undefined || n.clip !== undefined || n.effect !== undefined || n.blend !== undefined

/** Whether nodes written at `at` hold a layer, or words that only a layer of their own keeps (`isGiant`). */
const holdLayer = (all: ReadonlyArray<Scene.Nested>, at: Place): boolean =>
  Array.some(all, (n) => {
    if (isGroup(n)) return isLayerGroup(n) || holdLayer(n.children, at)
    if (isCamera(n) || isLayerNode(n)) return holdLayer(n.children, at)
    const m = isPosed(n) ? n.mark : n
    return styledMark(m) || isLayer(m) || isGiant(at, m)
  })

/** The place of what a group's effects read: a layer's, when it is one. */
const placeIn = (w: Writer, n: GroupNode, at: Place | undefined): Place | undefined => {
  if (at === undefined || !isLayerGroup(n)) return at
  // A group with effects or a blend that is faded or cut too is a layer in a layer. What a layer holds is asked once,
  // of the outermost.
  const two = (n.effect !== undefined || n.blend !== undefined) && (n.opacity !== undefined || n.clip !== undefined)
  const holds = at.layers !== "none" || two || holdLayer(n.children, at)
  return layerIn(at, reach(effectsOf(w.defs, n.effect)), holds)
}

/**
 * The scene's nodes as SVG: the camera, each group's run and each layer's a `<g>`; a posed mark with its own map. One
 * matcher a run, its cases holding the writer, so a node is one call and a mark takes no guard. `at` is where they are
 * written, for a renderer that draws in layers.
 */
const nodes = (w: Writer, all: ReadonlyArray<Scene.Nested>, fam: string, at: Place | undefined): string => {
  const mark = (m: Scene.Mark) => linked(w, m, fam, at)
  return Array.join(
    Array.map(
      all,
      matchNode({
        Camera: (n) =>
          `<g data-camera=""${attr("transform", matrix(n.transform))}>${
            nodes(w, n.children, fam, at && mapped(at, n.transform))
          }</g>`,
        Group: (n) => {
          const inside = placeIn(w, n, at)
          const clip = n.clip === undefined ? "" : ` clip-path="${url(define(w, clipNode(n.clip)))}"`
          const drawn = nodes(w, n.children, fam, inside && mapped(inside, n.transform))
          if (drawn === "") return ""
          const inner = `<g data-group="${xmlAttr(n.id)}"${attr("transform", n.transform && matrix(n.transform))}${
            attr("opacity", n.opacity)
          }${clip}>${drawn}</g>`
          if (n.effect === undefined && n.blend === undefined) return inner
          return wrapped(w, inner, groupFilter(n, w.defs, w.noise, inside), n.blend)
        },
        Layer: (n) => `<g data-layer="${xmlAttr(n.id)}">${nodes(w, n.children, fam, at)}</g>`,
        Posed: (n) => linked(w, { ...n.mark, transform: n.transform }, fam, at),
        Rect: mark,
        Ellipse: mark,
        Path: mark,
        Text: mark,
        Icon: mark,
        Image: mark
      })
    ),
    ""
  )
}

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
    (Array.some(fonts, (f) => f.src !== undefined && safeFontSrc(f.src) && !Text.isFontDataUrl(f.src))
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

const write = (scene: Scene.Scene, options: Options, suffix: string, at: Place | undefined): string => {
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
  const fonts = fontsOf(scene)
  const faceOf = fonts[0]?.family ?? ""
  const body = nodes(w, Scene.nested(scene), faceOf, at)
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

/** The scene as SVG, `suffix` after its default id prefix. */
export const writeSvg = (scene: Scene.Scene, options: Options, suffix: string): string =>
  write(scene, options, suffix, undefined)

/**
 * The scene as SVG for a rasterizer that draws it at `scale`: the same picture, each of its layers kept near the canvas
 * (`Place`).
 */
export const writeNear = (scene: Scene.Scene, options: Options, scale: number): string =>
  write(scene, options, "", canvasOf(scene, scale))

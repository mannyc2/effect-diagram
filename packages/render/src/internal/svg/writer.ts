/**
 * The SVG writer: a scene's elements as text, the drawing's `<style>` and `<defs>`, and its root. `Svg.write` and its
 * kin are this, with options.
 */
import * as Digest from "@effect-diagram/doc/Digest"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { type ElementOptions, elementsAt, faceOf } from "./elements.ts"
import { fontStack, idOf, num, safeFontSrc, xml } from "./escape.ts"
import { canvasOf, type Place } from "./near.ts"
import { PREFIX, write, type Writer, writerOf } from "./paint.ts"
import { css, face, facesOf } from "./style.ts"

export interface Options extends ElementOptions {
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
   * How colours are written: as classes that read the palette's custom properties (`"variables"`, the default, so a
   * page can rebrand without redrawing), or as the scheme's values in each element's attributes (`"literal"`), for
   * renderers that read no custom properties (resvg). Literal colours take one scheme: `"dark"`'s or the light one.
   */
  readonly colorMode?: "variables" | "literal" | undefined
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

/** The scene as SVG, `suffix` after its default id prefix; `at` is where a renderer that draws in layers writes it. */
export const writeSvg = (given: Scene.Scene, options: Options, suffix: string, at?: Place): string => {
  const scene = Scene.finished(given, { sheet: (options.background ?? "canvas") === "canvas" })
  const w = writerOf(scene.palette, options.colorMode === "literal", options.scheme === "dark")
  const { backing, nodes } = elementsAt(scene, options, at)
  const body = Array.join(Array.map(backing === undefined ? nodes : [backing, ...nodes], (n) => write(w, n)), "")
  const { palette, style } = styleOf(w, options, Scene.fontsOf(scene), faceOf(scene))
  const desc = scene.description === "" ? "" : `<desc id="${PREFIX}:desc">${xml(scene.description)}</desc>`
  const size = options.size === "none" ? "" : options.size === "fill" ?
    ` width="100%"`
    : ` width="${num(scene.width * scene.fit.scale)}" height="${num(scene.height * scene.fit.scale)}"`
  const defs = w.defs === "" ? "" : `<defs>${w.defs}</defs>`
  const inner = `<title id="${PREFIX}:title">${
    xml(scene.title || scene.type)
  }</title>${desc}<style>${style}</style>${defs}${body}`
  const labels = `${PREFIX}:title${desc === "" ? "" : ` ${PREFIX}:desc`}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="ed-root${
    palette === "" ? "" : ` ${palette}`
  }"${size} viewBox="0 0 ${num(scene.width)} ${
    num(scene.height)
  }" role="img" aria-labelledby="${labels}">${inner}</svg>`
  return String.replaceAll(svg, PREFIX, idOf(options.idPrefix ?? `ed${Digest.ofLong(inner)}${suffix}-`))
}

/** The scene as SVG for a rasterizer that draws it at `scale`: the same picture, each layer kept near the canvas. */
export const writeNear = (scene: Scene.Scene, options: Options, scale: number): string =>
  writeSvg(scene, options, "", canvasOf(scene, scale))

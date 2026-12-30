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
 *   mark id in `[A-Za-z0-9_.-]`, so it never meets the drawing's own, which all hold a `:` (`<prefix>:fx-…`).
 * - Links and halos: a mark with a `link` is wrapped in `<a href rel="noopener">` for http, https, mailto, tel and
 *   relative addresses (the reader and the drawing refuse others with a warning); a text halo is a `paint-order`
 *   stroke.
 * - No hit bands: interactive pages hit-test in code (`Scene.hit`).
 * - Groups as drawn: each run of a group's marks is one `<g data-group>` with the group's map and opacity, so a
 *   see-through group fades as one; the runs the camera moves sit in one `<g data-camera>` with the camera's map,
 *   and those pinned to the viewport outside it (`Scene.nested`).
 * - Pictures: an image is an `<image>` placed by `Scene.placeImage`, cut by a `<clipPath>` when it is
 *   cropped exactly or has round corners. `write` keeps each address as it is; an `asset:`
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
 * A renderer of one's own (a DOM, a canvas, a virtual DOM) draws what `write` writes from `elements`, unstable: each
 * element's tag, attributes, colours as the scene names them, and the definitions it names (a gradient, a clip, a
 * filter), which the renderer defines once each. `num`, `fontStack` and `cssVariable` write numbers, faces and tokens
 * as `write` does; `safeText`, `safeHref` and `safeCssValue` check what it writes. The live board's views draw so,
 * each colour inline.
 *
 * @since 1.0.0
 */
import * as Digest from "@effect-diagram/doc/Digest"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Assets from "./internal/render/assets.ts"
import { toDataUrl } from "./internal/render/dataUrl.ts"
import { num, safeHref as safeHrefOf } from "./internal/svg/escape.ts"
import { containerRules, css, facesOf } from "./internal/svg/style.ts"
import { writeSvg } from "./internal/svg/writer.ts"
import type { Options } from "./internal/svg/writer.ts"

export type { Colour, Element } from "./internal/svg/describe.ts"
export { matrix } from "./internal/svg/describe.ts"
export { elements, faceOf } from "./internal/svg/elements.ts"
export type { ElementOptions, Elements } from "./internal/svg/elements.ts"
export { cssVariable, fontStack, num, safeCssValue, safeText } from "./internal/svg/escape.ts"
export { containerRules } from "./internal/svg/style.ts"
export type { Options } from "./internal/svg/writer.ts"

/** The palette as custom properties for a scheme, for pages that style live views (on `.ed-root` by default). Plain. */
export const toCss: (palette: Scene.Scene["palette"], scheme: Look.Scheme, prefix?: string) => string = css

/**
 * A link's address as the writer writes it, if it is http, https, mailto, tel or relative; none otherwise, and the
 * mark is drawn unlinked. Controls are stripped, spaces kept. Plain.
 * @stability unstable
 */
export const safeHref = (href: string): Option.Option<string> => Option.fromUndefinedOr(safeHrefOf(href))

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
      const { inline } = yield* Text.Fonts
      const fonts = yield* Effect.forEach(Scene.fontsOf(scene), (f) => inline(f), { concurrency: 8 })
      return write(scene, { ...options, font: facesOf(fonts) })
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
      const data = toDataUrl(r.mime, r.bytes)
      inlined.set(href, data)
      return data
    }
    return yield* writeWithFonts(scene, { ...options, images })
  })
)

/**
 * One element holding a drawing per form range, switched by container queries on its own width: every width of a page
 * from one string, with no script. A form shrunk to the width it starts at grows with its room up to its own size,
 * and is never enlarged past it, so a phone's form keeps its words' size in the widths before the next form starts. Font data given (`font`) is
 * embedded once, for every form. Plain.
 */
export const responsive = (
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  options: Options = {}
): string => {
  const { css: rules, entries } = containerRules(drawings, (q) => `ed-r${Digest.of(q)}`)
  const later = options.font === undefined || Predicate.isString(options.font) ? options.font : "none"
  const parts = Array.join(
    Array.map(entries, ({ item, name }, i) => {
      const idPrefix = options.idPrefix === undefined ? undefined : `${options.idPrefix}${i}-`
      const font = i === 0 ? options.font : later
      const svg = writeSvg(item.scene, { ...options, font, size: "fill", idPrefix }, `-${i}`)
      return `<div class="${name}" style="max-width:${num(item.scene.width)}px">${svg}</div>`
    }),
    ""
  )
  return `<div class="ed-responsive" style="container-type:inline-size"><style>${rules}</style>${parts}</div>`
}

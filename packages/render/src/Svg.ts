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
import * as Option from "effect/Option"
import * as Assets from "./internal/render/assets.ts"
import { fontKey } from "./internal/render/faces.ts"
import {
  groupFilter as groupFilterWith,
  markFilter as markFilterWith,
  writeNode as writeNodeWith
} from "./internal/svg/defs.ts"
import type { DefColour, DefNode } from "./internal/svg/defs.ts"
import { describeMark as describeWith } from "./internal/svg/describe.ts"
import type { DescribedMark } from "./internal/svg/describe.ts"
import { safeHref as safeHrefOf } from "./internal/svg/escape.ts"
import { containerRules, css, facesOf, fontsOf } from "./internal/svg/style.ts"
import { writeSvg } from "./internal/svg/writer.ts"
import type { Options } from "./internal/svg/writer.ts"

export { clipNode, fillNode, styledMark } from "./internal/svg/defs.ts"
export type { DefColour, DefNode } from "./internal/svg/defs.ts"
export type { DescribedMark } from "./internal/svg/describe.ts"
export { cssVariable, fontStack, num, safeCssValue, safeText } from "./internal/svg/escape.ts"
export { containerRules } from "./internal/svg/style.ts"
export type { Options } from "./internal/svg/writer.ts"

/** The palette as custom properties for a scheme, for pages that style live views (on `.ed-root` by default). Plain. */
export const toCss: (palette: Scene.Scene["palette"], scheme: Look.Scheme, prefix?: string) => string = css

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
      const fonts = yield* Text.Fonts
      const used = fontsOf(scene)
      const src = new Map<string, string | undefined>()
      for (const f of used) {
        const k = fontKey(f)
        if (!src.has(k)) src.set(k, (yield* fonts.inline(f)).src)
      }
      return write(scene, { ...options, font: facesOf(Array.map(used, (f) => ({ ...f, src: src.get(fontKey(f)) }))) })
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

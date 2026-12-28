/**
 * The static views: a scene as an `svg` element (`DiagramView`), and every form of a drawing switched by container
 * queries (`Responsive`), so a page that only shows diagrams ships no script, responsive ones included.
 */
import * as Svg from "@effect-diagram/render/Svg"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type Options, SCHEME_VARIABLE, svgOf } from "./marks.ts"
import { said } from "./said.ts"

/** The views' rule for a dark `data-theme`. */
export const ATTR_DARK_CSS = `[data-theme="dark"] .ed-root,.ed-root[data-theme="dark"],` +
  `[data-theme="dark"] .ed-board,.ed-board[data-theme="dark"]{${SCHEME_VARIABLE}:dark}`
/**
 * The style that darkens a drawing under a dark `data-theme`, on an ancestor or on the drawing or board itself, for
 * the `attribute` scheme: it sets the variable the drawing's and the board's own `color-scheme` reads
 * (`ATTRIBUTE_SCHEME`), which an inline `color-scheme` would outrank.
 * @stability experimental
 */
export const attrThemeStyle = <Msg>(h: Html.H<Msg>, scheme: Look.Scheme | undefined) =>
  scheme === "attribute" ? h.el("style").children(ATTR_DARK_CSS) : undefined

/**
 * A scene as an `svg` element with title, description and a viewBox. Under the `attribute` scheme the drawing brings
 * the views' rule for a dark `data-theme` (`attrThemeStyle`), so a page that shows it alone darkens it too: the rule
 * and the `svg` sit in a `span` that draws no box of its own (`display:contents`), since a `<style>` inside the `svg`
 * fails Effect UI's hydration in happy-dom.
 * @stability experimental
 */
export const DiagramView = <Msg>(
  h: Html.H<Msg>,
  scene: Scene.Scene,
  options?: {
    readonly label?: string | undefined
    readonly scheme?: Look.Scheme | undefined
    readonly state?: ReadonlyMap<string, string> | undefined
  }
): View.Content<Msg> => {
  const svg = svgOf(h, scene, options ?? {})
  return options?.scheme === "attribute"
    ? h.span.attrs({ style: "display:contents" }).children(attrThemeStyle(h, options.scheme), svg)
    : svg
}

/**
 * The forms, each shown by a container query on the box's width; the first from no width at all.
 * @stability experimental
 */
export const forms = <Msg>(
  h: Html.H<Msg>,
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  o: Options
) => {
  const { css, entries } = Svg.containerRules(drawings, (_q, i, sorted) => {
    // Named for the drawing's breakpoints: a drawing beside it on the page with others takes none of its rules.
    const scope = Array.join(Array.map(sorted, (d) => String.replace(Svg.num(d.from), ".", "_")), "-")
    return `ed-r${i}-${scope}`
  })
  return [
    h.el("style").children(css),
    ...Array.map(
      entries,
      ({ item, name }) =>
        h.div.key(name).attrs({ class: name }).children(svgOf(h, item.scene, { ...o, fill: true, desc: false }))
    )
  ]
}

/**
 * Every form of a drawing, switched by container queries: responsive with no client script.
 * @stability experimental
 */
export const Responsive = <Msg>(
  h: Html.H<Msg>,
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  options?: { readonly label?: string | undefined; readonly scheme?: Look.Scheme | undefined }
): View.Content<Msg> => {
  const last = drawings.at(-1)
  return h.div.attrs({ class: "ed-responsive", style: "container-type:inline-size" })
    .children(forms(h, drawings, options ?? {}), attrThemeStyle(h, options?.scheme), last && said(h, last.scene))
}

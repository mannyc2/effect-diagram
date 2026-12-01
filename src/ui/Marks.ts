/**
 * Marks drawn on an Effect UI page: Paint's element tree for each mark, the one description the SVG string writes out
 * too, as a page's DOM draws it (`Paint.html`) and turned into Effect UI's view, so the page and the SVG string put
 * every mark in the same box. What makes a mark a control is the core's too, in the board's elements and a plane's.
 *
 * @since 0.1.0
 */
import type { View } from "@effect/ui"
import { type Mark, Paint } from "effect-diagram"
import * as Elements from "./internal/Elements.ts"

type MarkType = Mark.Mark
type Element = Paint.Element

/**
 * An element tree from Paint as Effect UI's view, as a page's DOM draws it (`Paint.html`): each tag through `h.el`,
 * each attribute as itself, and words placed by CSS's translate. A host resolver's markup, which Paint puts alone in
 * a `g.ed-trusted`, is that group's inner HTML; no other element is given any.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toView = <Msg>(element: Element | Paint.Trusted | string, h: View.HelperBase<Msg, unknown>): View.ContainerBuilder<Msg> | string =>
  typeof element === "string"
    ? element
    : Paint.isTrusted(element)
      ? h.el("g").attrs({ class: "ed-trusted" }).prop("innerHTML", element.markup)
      : Elements.element(Paint.html(element), h)

/**
 * One mark as Effect UI's view, as Paint describes it. Its element is keyed by the mark's id, which a picture holds
 * unique, so a new drawing, or a motion's next frame, changes the same element where it is.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const mark = <Msg>(value: MarkType, h: View.HelperBase<Msg, unknown>, options: Paint.Options = {}): View.ContainerBuilder<Msg> =>
  Elements.element({ ...Paint.html(Paint.mark(value, options)), key: value.id }, h)

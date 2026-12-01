/**
 * A picture as an SVG string, with no DOM: the still drawing for a host with no board, a file, a README, a
 * terminal's image viewer or a PNG, and a diagram's steps as one SVG that walks through them. The same picture
 * gives the same string, byte for byte.
 *
 * @since 0.1.0
 */
import { Function } from "effect"
import * as Mark from "../model/Mark.ts"
import type { Picture } from "../model/Mark.ts"
import { isPicture } from "../internal/model/IsPicture.ts"
import * as Colour from "../internal/picture/Colour.ts"
import * as Motion from "./Motion.ts"
import * as Paint from "./Paint.ts"
import type { Element } from "./Paint.ts"
import * as View from "./View.ts"
import * as Description from "../internal/text/Description.ts"

const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

/**
 * Text as markup holds it, its `&`, `<`, `>` and both quotes written as entities.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const escape = (text: string): string => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char)

/**
 * An element tree written out as markup, a resolver's trusted markup as given.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const write = (element: Element | Paint.Trusted | string): string => {
  if (typeof element === "string") return escape(element)
  if (Paint.isTrusted(element)) return element.markup
  let out = `<${element.tag}`
  for (const key in element.attrs) out += ` ${key}="${escape(element.attrs[key] ?? "")}"`
  if (element.children.length === 0) return `${out}/>`
  out += ">"
  for (const child of element.children) out += write(child)
  return `${out}</${element.tag}>`
}

/**
 * What `render` takes beside the picture: how its colours are written, its ids' prefix, the room around it, its size,
 * the box of it to show and a background.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  /**
   * How colours are written. auto writes CSS variables with light defaults and dark ones for a reader whose
   * system is dark; light and dark write the colours themselves, for a rasterizer that reads no CSS; none
   * writes the variables alone and leaves their colours to the page.
   */
  theme?: "auto" | "light" | "dark" | "none" | undefined
  /** Puts this before every id, so two drawings on one page don't share one. Defaults to `ed-`. */
  idPrefix?: string | undefined
  /** Room around the drawing, in pixels. */
  padding?: number | undefined
  /** Scales with its container, as wide as it is and no wider than its own width, instead of a fixed size. */
  responsive?: boolean | undefined
  /** A background behind the drawing, in the tone given, such as bg. */
  background?: string | undefined
  /**
   * The SVG's size in pixels, with the drawing fitted inside it and centred. A width or a height alone keeps
   * the drawing's shape. Both make a box of their own shape, with the room left over on two sides, where the
   * background goes too. The drawing's own size when left out, and where a side is 0 or less.
   */
  size?: Readonly<{ width?: number | undefined; height?: number | undefined }> | undefined
  /**
   * The box of the picture to show, in its own pixels, such as `View.around(picture, ["node:queue"])`: what is
   * outside it is cut off, the padding goes around it, and `size` fits it as it fits the whole picture. The
   * whole picture when left out.
   */
  view?: View.View | undefined
}>

/**
 * The marks' elements, each run of marks in one layer in a group of its own, `<g data-layer>`, in paint order: a mark
 * in no layer stays where it is, and a picture with none is as it was.
 */
const layered = (picture: Picture, body: ReadonlyArray<Element>): ReadonlyArray<Element> => {
  if (!picture.marks.some((mark) => mark.layer !== undefined)) return body
  // Each run of elements of one layer, or of none, in paint order.
  const runs = body.reduce<Array<{ layer: string | undefined; children: Array<Element> }>>((all, element, at) => {
    const layer = picture.marks[at]?.layer
    const last = all[all.length - 1]
    if (last !== undefined && last.layer === layer) last.children.push(element)
    else all.push({ layer, children: [element] })
    return all
  }, [])
  return runs.flatMap((run) => (run.layer === undefined ? run.children : [{ tag: "g", attrs: { "data-layer": run.layer }, children: run.children }]))
}

/**
 * The picture as an SVG document's markup.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const render: {
  (options?: Options): (picture: Picture) => string
  (picture: Picture, options?: Options): string
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, options: Options = {}): string => {
  const theme = options.theme ?? "auto"
  const resolve: Paint.Resolve = theme === "light" || theme === "dark" ? theme : undefined
  const prefix = options.idPrefix ?? "ed-"
  const pad = options.padding ?? 0
  // The view padded, where the drawing's own pixels are moved by the padding: a view's corner stays where it was.
  const shown = options.view ?? View.whole(picture)
  const own = { x: Mark.r(shown.x), y: Mark.r(shown.y), width: Mark.r(shown.width + pad * 2), height: Mark.r(shown.height + pad * 2) }
  const { width: wide = 0, height: tall = 0 } = options.size ?? {}
  const asked = { width: wide > 0 ? wide : undefined, height: tall > 0 ? tall : undefined }
  // The most the view grows by and still fits each side asked, and its own size where none is.
  const by = View.fit(own, asked)
  const scale = Number.isFinite(by) ? by : 1
  const width = asked.width ?? Mark.r(own.width * scale)
  const height = asked.height ?? Mark.r(own.height * scale)
  const view = { width: Mark.r(width / scale), height: Mark.r(height / scale) }
  const x = Mark.r(own.x + (own.width - view.width) / 2)
  const y = Mark.r(own.y + (own.height - view.height) / 2)
  const titleId = `${prefix}title`
  const descId = `${prefix}desc`
  const scope = `.${prefix}svg`
  const head: Array<Element | string> = picture.title === undefined ? [] : [{ tag: "title", attrs: { id: titleId }, children: [picture.title] }]
  // The description as plain words, which a screen reader says after the title, with no sign of its Markdown.
  if (picture.description !== undefined) head.push({ tag: "desc", attrs: { id: descId }, children: [Description.words(picture.description)] })
  // The drawing is named by its title and its description, each where it has one, and by nothing where it has neither.
  const named = [...(picture.title === undefined ? [] : [titleId]), ...(picture.description === undefined ? [] : [descId])].join(" ")
  const css = (theme === "none" ? "" : Paint.css(scope, resolve === undefined ? "auto" : "resolved")) + (picture.marks.some((mark) => mark.march !== undefined) ? Paint.MARCH : "")
  // A rasterizer reads no color-mix(), so a mix of tones is written as the colour it comes to.
  const body = layered(picture, Paint.marks(resolve === undefined ? picture : Colour.resolved(picture, resolve), { idPrefix: prefix, resolve }))
  const background: ReadonlyArray<Element> = options.background === undefined
    ? []
    : [{ tag: "rect", attrs: { x: String(x), y: String(y), width: String(view.width), height: String(view.height), fill: Paint.tone(options.background, resolve) }, children: [] }]
  const drawing: Element = pad === 0 ? { tag: "g", attrs: {}, children: body } : { tag: "g", attrs: { transform: `translate(${pad} ${pad})` }, children: body }
  const size = options.responsive === true
    ? { width: "100%", style: `max-width:${width}px;height:auto` }
    : { width: String(width), height: String(height) }
  const root: Element = {
    tag: "svg",
    attrs: {
      xmlns: "http://www.w3.org/2000/svg",
      class: prefix === "ed-" ? "ed-svg" : `${prefix}svg ed-svg`,
      viewBox: `${x} ${y} ${view.width} ${view.height}`,
      ...size,
      role: "img",
      ...(named === "" ? {} : { "aria-labelledby": named })
    },
    children: [...head, ...(css === "" ? [] : [{ tag: "style", attrs: {}, children: [css] }]), ...background, drawing]
  }
  return write(root)
})

// ---------------------------------------------------------------------------------------------- a walk

/**
 * What `walk` takes beside the pictures: `render`'s options, with how long each step shows and how it changes to the
 * next.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type WalkOptions = Options & Readonly<{
  /** How long each step shows before it changes to the next, in milliseconds: 1,200 when left out. */
  hold?: number | undefined
  /** How a step changes to the next: a fifth of a second, easing out, when left out, as a board's change takes. */
  transition?: Motion.Transition | undefined
}>

/** The CSS timing function an easing is: cubic-out as the curve it is, and elastic-out, which overshoots, as linear() through 41 of its points. */
const timing = (easing: Motion.Easing): string =>
  easing === "linear" ? "linear" : easing === "cubic-out" ? "cubic-bezier(0.3333, 1, 0.6667, 1)"
    : `linear(${Array.from({ length: 41 }, (_, at) => Math.round(Motion.ease(easing, at / 40) * 10000) / 10000).join(", ")})`

/**
 * Pictures of one drawing, such as a diagram at each of its steps (`Paint.walk(picture, steps)`), as one SVG that
 * walks through them with CSS and starts again: each mark's opacity holds at each step's and eases to the next step's,
 * by the transition. With no animation, as for a reader who asks for less motion, a rasterizer or a PNG, it is the
 * last step's still. The marks are the last picture's; a mark another picture lacks is clear in it. A walk's
 * names come from what it draws, so two walks on one page don't move each other's marks.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const walk = (pictures: readonly [Picture, ...ReadonlyArray<Picture>], options: WalkOptions = {}): string => {
  const last = pictures[pictures.length - 1] ?? pictures[0]
  const still = render(last, options)
  const { duration, easing } = options.transition ?? { duration: 200, easing: "cubic-out" }
  const [hold, change] = [Math.max(0, options.hold ?? 1200), Math.max(0, duration)]
  const total = pictures.length * (hold + change)
  const at = (time: number): string => `${Math.round((time / total) * 100000) / 1000}%`
  const prefix = options.idPrefix ?? "ed-"
  const steps = pictures.map((picture) => new Map(picture.marks.map((mark) => [mark.id, Math.round((mark.opacity ?? 1) * 1000) / 1000])))
  // Each sequence of opacities a mark takes and the marks that take it: one set of keyframes for each.
  const walks = new Map<string, Array<string>>()
  for (const mark of last.marks) {
    const values = steps.map((step) => step.get(mark.id) ?? 0)
    const key = values.join(" ")
    if (values.some((value) => value !== values[0])) walks.set(key, [...(walks.get(key) ?? []), mark.id])
  }
  if (walks.size === 0 || total <= 0) return still
  // A step holds from its start; with no change it holds until the next step's, which a step-end timing keeps.
  const frames = [...walks.keys()].map((values) => {
    const each = values.split(" ")
    const held = each.map((value, step) => `${[...new Set([at(step * (hold + change)), at(step * (hold + change) + (change > 0 ? hold : 0))])].join(",")}{opacity:${value}}`)
    return `${held.join("")}100%{opacity:${each[0]}}`
  })
  const eases = change > 0 ? timing(easing) : "step-end"
  let hash = 2166136261
  for (const char of `${frames.join("")}${total}${eases}`) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619)
  const name = `${prefix}walk-${(hash >>> 0).toString(36)}`
  const marks = [...walks.values()].map((ids) => ids.map((id) => `.${name} [data-mark="${`${prefix}${id}`.replace(/["\\]/g, "\\$&")}"]`).join(","))
  const css = frames.map((frame, index) => `@keyframes ${name}-${index}{${frame}}`).join("")
    + `@media (prefers-reduced-motion:no-preference){${marks.map((selector, index) => `${selector}{animation:${name}-${index} ${total}ms ${eases} infinite}`).join("")}}`
  // The walk's name goes after the root's own classes, which a reader takes the prefix from, and its rules at the
  // end, with only what XML text can't hold escaped, so the selectors keep their quotes.
  return `${still.replace(/^(<svg [^>]*?class="[^"]*)/, `$1 ${name}`).slice(0, -"</svg>".length)}<style>${css.replace(/[&<>]/g, (char) => ESCAPES[char] ?? char)}</style></svg>`
}

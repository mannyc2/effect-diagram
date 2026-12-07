/**
 * An example on a card: its drawing at a phone's width, its title, and its type with the type's icon, unless a
 * heading above the cards names the type already. Nothing else goes on it. A drawing much taller than wide is cut,
 * and fades where it is cut (`tall`), so one card never runs the length of the grid. With an `href` the title is a
 * link, and the whole card answers to it. With an `id`, a link to `#<id>` scrolls to the card and rings it.
 */
import type { Html } from "effect/ui/html"
import type { Key } from "../keys.ts"
import { define, type Slot } from "./Design.ts"
import { cardDrawing, isTall, playHref, samples } from "./samples.ts"
import { TypeIcon } from "./TypeIcon.ts"

export interface ExampleCardProps<M> {
  /** The card's anchor: the example's id. */
  readonly id?: string
  readonly title: string
  /** Its type, for the line under the title: the type's icon, and its name beside it. */
  readonly type?: { readonly key: Key | "custom"; readonly name: string }
  /** Where the card goes. */
  readonly href?: string
  /** The drawing is taller than a card shows whole: cut it, and fade it where it is cut. */
  readonly tall?: boolean
  /** The drawing: an SVG, or an image of one. */
  readonly children: Slot<M>
}

export const ExampleCard = <M>(
  h: Html.H<M>,
  { children, href, id, tall = false, title, type }: ExampleCardProps<M>
) =>
  h.article.attrs({ class: "example-card", ...(id === undefined ? {} : { id }) }).children(
    h.div.attrs({ class: "example-card-stage", "data-tall": `${tall}` }).children(children),
    h.div.attrs({ class: "example-card-text" }).children(
      h.h3.attrs({ class: "example-card-title" }).children(
        href === undefined ? title : h.a.attrs({ class: "example-card-link", href }).children(title)
      ),
      type === undefined ? null : h.p.attrs({ class: "example-card-type" }).children(
        TypeIcon(h, { type: type.key, size: "sm" }),
        type.name
      )
    )
  )

export const spec = define<ExampleCardProps<never>>()({
  name: "ExampleCard",
  group: "Components",
  summary: "An example on a card: its drawing, its title and its type.",
  variants: { tall: [false, true] },
  props: {
    id: { type: "string", about: "The card's anchor, the example's id: `#<id>` scrolls to it and rings it." },
    title: { type: "string", about: "The example's title: what the drawing shows." },
    type: {
      type: "{ key, name }",
      about: "Its type, with the type's icon, under the title: left out under a heading that names the type."
    },
    href: { type: "string", about: "Where the card goes: the title is the link, and the whole card answers to it." },
    tall: { default: "false", about: "Cut a drawing taller than the card shows whole, and fade it where it is cut." },
    children: { type: "content", about: "The drawing at a phone's width: an SVG, or an image of one." }
  },
  demo: (h, { tall }) => {
    const s = tall ? samples.flowchart : samples.pie
    return h.div.attrs({ class: "example-card-demo" }).children(
      ExampleCard(h, {
        title: s.title,
        type: { key: s.type, name: s.name },
        href: playHref(s),
        tall,
        children: cardDrawing(h, s)
      })
    )
  },
  examples: [{
    title: "Under its type's heading",
    about: "Where a heading above the cards names their type, as on the examples' pages, a card leaves its type out.",
    view: (h) =>
      h.div.attrs({ class: "example-card-demo" }).children(
        ExampleCard(h, {
          title: samples.pie.title,
          href: playHref(samples.pie),
          children: cardDrawing(h, samples.pie)
        })
      )
  }, {
    title: "Without a link",
    about: "A card that goes nowhere is an article with a heading, and does not lift.",
    view: (h) =>
      h.div.attrs({ class: "example-card-demo" }).children(
        ExampleCard(h, {
          title: samples.mindmap.title,
          type: { key: samples.mindmap.type, name: samples.mindmap.name },
          tall: isTall(samples.mindmap),
          children: cardDrawing(h, samples.mindmap)
        })
      )
  }]
})

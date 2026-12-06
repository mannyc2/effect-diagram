/**
 * An example on a card: its drawing at a phone's width, its title, and its type with the type's icon. Nothing else
 * goes on it. A drawing much taller than wide is cut, and fades where it is cut (`tall`), so one card never runs the
 * length of the grid. With an `href` the title is a link, and the whole card answers to it. With an `id`, a link to
 * `#<id>` scrolls to the card and rings it. The card says its type in `data-type`, for a page's script to filter by.
 */
import type { Html } from "effect/ui/html"
import type { Key } from "../keys.ts"
import { define, type Slot } from "./Design.ts"
import { cardDrawing, isTall, samples } from "./samples.ts"
import { TypeIcon } from "./TypeIcon.ts"

export interface ExampleCardProps<M> {
  /** The card's anchor: the example's id. */
  readonly id?: string
  readonly title: string
  readonly type: Key | "custom"
  /** The type's name, as the card writes it beside the icon. */
  readonly typeName: string
  /** Where the card goes. */
  readonly href?: string
  /** The drawing is taller than a card shows whole: cut it, and fade it where it is cut. */
  readonly tall?: boolean
  /** The drawing: an SVG, or an image of one. */
  readonly children: Slot<M>
}

export const ExampleCard = <M>(
  h: Html.H<M>,
  { children, href, id, tall = false, title, type, typeName }: ExampleCardProps<M>
) =>
  h.article.attrs({ class: "example-card", "data-type": type, ...(id === undefined ? {} : { id }) }).children(
    h.div.attrs({ class: "example-card-stage", "data-tall": `${tall}` }).children(children),
    h.div.attrs({ class: "example-card-text" }).children(
      h.h3.attrs({ class: "example-card-title" }).children(
        href === undefined ? title : h.a.attrs({ class: "example-card-link", href }).children(title)
      ),
      h.p.attrs({ class: "example-card-type" }).children(TypeIcon(h, { type, size: "sm" }), typeName)
    )
  )

export const spec = define<ExampleCardProps<never>>()({
  name: "ExampleCard",
  group: "Components",
  summary: "An example on a card: its drawing, its title and its type.",
  variants: { tall: [false, true] },
  data: ["type"],
  props: {
    id: { type: "string", about: "The card's anchor, the example's id: `/examples#<id>` scrolls to it and rings it." },
    title: { type: "string", about: "The example's title: what the drawing shows." },
    type: { type: "Key | \"custom\"", about: "The type it is drawn as, for its icon." },
    typeName: { type: "string", about: "The type's name, written beside the icon." },
    href: { type: "string", about: "Where the card goes: the title is the link, and the whole card answers to it." },
    tall: { default: "false", about: "Cut a drawing taller than the card shows whole, and fade it where it is cut." },
    children: { type: "content", about: "The drawing at a phone's width: an SVG, or an image of one." }
  },
  demo: (h, { tall }) => {
    const s = tall ? samples.flowchart : samples.pie
    return h.div.attrs({ class: "example-card-demo" }).children(
      ExampleCard(h, {
        title: s.title,
        type: s.type,
        typeName: s.name,
        href: `/examples#${s.id}`,
        tall,
        children: cardDrawing(h, s)
      })
    )
  },
  examples: [{
    title: "Without a link",
    about: "A card that goes nowhere is an article with a heading, and does not lift.",
    view: (h) =>
      h.div.attrs({ class: "example-card-demo" }).children(
        ExampleCard(h, {
          title: samples.mindmap.title,
          type: samples.mindmap.type,
          typeName: samples.mindmap.name,
          tall: isTall(samples.mindmap),
          children: cardDrawing(h, samples.mindmap)
        })
      )
  }]
})

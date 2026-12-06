/**
 * A part of a page under its heading: the heading, with an icon before it when what it names has one, a sentence
 * under it when it needs one, and the content. When the rest of what the section shows is on a page of its own, the
 * heading is the link to it, with an arrow after it. The sentence goes under the heading, never beside it.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"
import { Icon } from "./Icon.ts"
import { TypeIcon } from "./TypeIcon.ts"

export interface SectionProps<M> {
  /** The heading's id, for a link to the section. */
  readonly id: string
  readonly title: string
  /** An icon before the heading, such as a type's: decorative, since the heading names what it shows. */
  readonly icon?: Slot<M>
  readonly lede?: string
  /** The page with the rest of what the section shows, which the heading links to. */
  readonly href?: string
  readonly children: View.Children<M, never>
}

export const Section = <M>(
  h: Html.H<M>,
  { children, href, icon, id, lede, title }: SectionProps<M>
) => {
  const name = [icon === undefined ? null : h.span.attrs({ class: "section-icon" }).children(icon), title]
  return h.section.attrs({ class: "section", "aria-labelledby": id }).children(
    h.header.attrs({ class: "section-head" }).children(
      h.h2.attrs({ class: "section-title", id }).children(
        ...(href === undefined ? name : [
          h.a.attrs({ class: "section-link", href }).children(
            ...name,
            h.span.attrs({ class: "section-arrow" }).children(Icon(h, { name: "arrow-right", size: "lg" }))
          )
        ])
      ),
      lede === undefined ? null : h.p.attrs({ class: "section-lede" }).children(lede)
    ),
    h.div.attrs({ class: "section-body" }).children(children)
  )
}

export const spec = define<SectionProps<never>>()({
  name: "Section",
  group: "Components",
  summary: "A part of a page under its heading, with a sentence under it; the heading can link to a page of more.",
  variants: {},
  props: {
    id: { type: "string", about: "The heading's id, for a link to the section." },
    title: { type: "string", about: "The heading." },
    icon: { type: "content", about: "An icon before the heading, such as the type's a section of examples shows." },
    lede: { type: "string", about: "A sentence under the heading, when it needs one." },
    href: {
      type: "string",
      about: "The page with the rest of what the section shows: the heading links to it, with an arrow after it."
    },
    children: { type: "content", about: "What the section shows." }
  },
  stage: "stretch",
  demo: (h, _, id) =>
    Section(h, {
      id,
      title: "Every drawing re-forms to its width",
      lede: "At a phone's width a drawing changes shape instead of shrinking, so its words stay readable.",
      children: ["The section's content: a figure, a grid of cards."]
    }),
  examples: [{
    title: "With an icon and a link",
    about: "A type's examples, as the examples' pages head them: the type's icon and name, linking to the type's " +
      "page, and what it is for.",
    view: (h, id) =>
      Section(h, {
        id,
        title: "Sequence",
        icon: TypeIcon(h, { type: "sequence", size: "lg" }),
        lede: "Messages over time between participants: a request's path through services, a protocol, a conversation.",
        href: "/t/sequence",
        children: ["The type's examples, as cards."]
      })
  }]
})

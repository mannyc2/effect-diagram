/**
 * A part of a page under its heading: the heading, with an icon before it when what it names has one, a sentence
 * under it when it needs one, the content, and a link on to more. The sentence goes under the heading, never beside
 * it.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button } from "./Button.ts"
import { define, type Slot } from "./Design.ts"
import type { Link } from "./Navbar.ts"
import { TypeIcon } from "./TypeIcon.ts"

export interface SectionProps<M> {
  /** The heading's id, for a link to the section. */
  readonly id: string
  readonly title: string
  /** An icon before the heading, such as a type's: decorative, since the heading names what it shows. */
  readonly icon?: Slot<M>
  readonly lede?: string
  /** Where to go for the rest of what the section shows. */
  readonly more?: Link
  readonly children: View.Children<M, never>
}

export const Section = <M>(
  h: Html.H<M>,
  { children, icon, id, lede, more, title }: SectionProps<M>
) =>
  h.section.attrs({ class: "section", "aria-labelledby": id }).children(
    h.header.attrs({ class: "section-head" }).children(
      h.h2.attrs({ class: "section-title", id }).children(
        icon === undefined ? null : h.span.attrs({ class: "section-icon" }).children(icon),
        title
      ),
      lede === undefined ? null : h.p.attrs({ class: "section-lede" }).children(lede)
    ),
    h.div.attrs({ class: "section-body" }).children(children),
    more === undefined ? null : h.div.attrs({ class: "section-more" }).children(
      Button(h, { label: more.label, href: more.href, icon: "arrow-right", variant: "ghost" })
    )
  )

export const spec = define<SectionProps<never>>()({
  name: "Section",
  group: "Components",
  summary: "A part of a page under its heading, with a sentence under it and a link on to more.",
  variants: {},
  props: {
    id: { type: "string", about: "The heading's id, for a link to the section." },
    title: { type: "string", about: "The heading." },
    icon: { type: "content", about: "An icon before the heading, such as the type's a section of examples shows." },
    lede: { type: "string", about: "A sentence under the heading, when it needs one." },
    more: { type: "{ href, label }", about: "Where to go for the rest of what the section shows." },
    children: { type: "content", about: "What the section shows." }
  },
  stage: "stretch",
  demo: (h, _, id) =>
    Section(h, {
      id,
      title: "Every drawing re-forms to its width",
      lede: "At a phone's width a drawing changes shape instead of shrinking, so its words stay readable.",
      more: { href: "/t/flowchart", label: "See a flowchart re-form" },
      children: ["The section's content: a figure, a grid of cards."]
    }),
  examples: [{
    title: "With an icon",
    about: "A section of one type's examples, as the examples' pages head them: the type's icon, its name and use.",
    view: (h, id) =>
      Section(h, {
        id,
        title: "Sequence",
        icon: TypeIcon(h, { type: "sequence", size: "lg" }),
        lede: "Messages over time between participants: a request's path through services, a protocol, a conversation.",
        more: { href: "/t/sequence", label: "Sequence reference" },
        children: ["The type's examples, as cards."]
      })
  }]
})

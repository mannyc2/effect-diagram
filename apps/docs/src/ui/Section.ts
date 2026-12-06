/**
 * A part of a page under its heading: the heading, a sentence under it when it needs one, the content, and a link
 * on to more. The sentence goes under the heading, never beside it.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button } from "./Button.ts"
import { define } from "./Design.ts"
import type { Link } from "./Navbar.ts"

export interface SectionProps<M> {
  /** The heading's id, for a link to the section. */
  readonly id: string
  readonly title: string
  readonly lede?: string
  /** Where to go for the rest of what the section shows. */
  readonly more?: Link
  readonly children: View.Children<M, never>
}

export const Section = <M>(
  h: Html.H<M>,
  { children, id, lede, more, title }: SectionProps<M>
) =>
  h.section.attrs({ class: "section", "aria-labelledby": id }).children(
    h.header.attrs({ class: "section-head" }).children(
      h.h2.attrs({ class: "section-title", id }).children(title),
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
    })
})

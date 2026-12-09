/**
 * A guide on a card, set among example cards: in ink, the page's opposite in either scheme, with the guide's title,
 * a sentence about it, and a strip of the types it draws, joined as a path through them. It stands apart from the
 * examples beside it without words saying so.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import type { Key } from "../keys.ts"
import { define } from "./Design.ts"
import { Icon } from "./Icon.ts"
import { TypeIcon } from "./TypeIcon.ts"

/** The most types a strip holds. */
export const most = 7

export interface GuideCardProps {
  readonly href: string
  readonly title: string
  /** What the guide does, in a sentence. */
  readonly about: string
  /** The types the guide draws, in its order: at most seven. */
  readonly types: ReadonlyArray<Key | "custom">
}

export const GuideCard = <M>(h: Html.H<M>, { about, href, title, types }: GuideCardProps) => {
  if (types.length > most) throw new Error(`GuideCard ${title}: ${types.length} types, more than ${most}`)
  return h.article.attrs({ class: "guide-card" }).children(
    h.span.attrs({ class: "guide-card-icon" }).children(Icon(h, { name: "book", size: "lg" })),
    h.h3.attrs({ class: "guide-card-title" }).children(h.a.attrs({ class: "guide-card-link", href }).children(title)),
    h.p.attrs({ class: "guide-card-about" }).children(about),
    types.length === 0 ? null : h.div.attrs({ class: "guide-card-strip" }).children(
      ...Array.flatMap(types, (t, i) => [
        i === 0 ? null : h.span.key(`join-${i}`).attrs({ class: "guide-card-join" }),
        h.span.key(`${t}-${i}`).attrs({ class: "guide-card-type" }).children(TypeIcon(h, { type: t, tone: "inverse" }))
      ])
    )
  )
}

export const spec = define<GuideCardProps>()({
  name: "GuideCard",
  group: "Components",
  summary: "A guide on a card, set among examples: in ink, with the types it draws.",
  variants: {},
  props: {
    href: { type: "string", about: "The guide." },
    title: { type: "string", about: "The guide's title." },
    about: { type: "string", about: "What the guide does, in a sentence." },
    types: {
      type: "ReadonlyArray<Key | \"custom\">",
      about: `The types the guide draws, in its order: at most ${most}.`
    }
  },
  demo: (h) =>
    h.div.attrs({ class: "guide-card-demo" }).children(
      GuideCard(h, {
        href: "/guides/getting-started",
        title: "Getting started",
        about: "Install the library, read a diagram from its text, check it and draw it.",
        types: ["flowchart", "sequence", "pie", "gantt", "mindmap"]
      })
    )
})

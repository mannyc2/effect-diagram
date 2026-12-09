/**
 * Cards in columns as wide as the room allows, each card under the one above it in its column, so a tall card
 * leaves no hole in the row after it. CSS lays it out where the browser has `display: grid-lanes`; elsewhere a
 * small script (islands/masonry.ts) spans each card over as many one-pixel rows as it is tall, and the grid packs
 * each into the shortest column. Without either, it is a grid of rows.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"
import { ExampleCard } from "./ExampleCard.ts"
import { GuideCard } from "./GuideCard.ts"
import { cardDrawing, isTall, playHref, type Sample, samples } from "./samples.ts"

export interface MasonryProps<M> {
  /** What the cards are, for a screen reader's list of lists. */
  readonly label: string
  /** The cards, each keyed, in reading order. */
  readonly items: ReadonlyArray<{ readonly key: string; readonly item: Slot<M> }>
}

export const Masonry = <M>(h: Html.H<M>, { items, label }: MasonryProps<M>) =>
  h.ul.attrs({ class: "masonry", "aria-label": label }).children(
    ...Array.map(items, (i) => h.li.key(i.key).attrs({ class: "masonry-item" }).children(i.item))
  )

const card = (h: Html.H<never>, s: Sample) => ({
  key: s.id,
  item: ExampleCard(h, {
    title: s.title,
    type: { key: s.type, name: s.name },
    href: playHref(s),
    tall: isTall(s),
    children: cardDrawing(h, s)
  })
})

export const spec = define<MasonryProps<never>>()({
  name: "Masonry",
  group: "Layout",
  summary: "Cards in columns, each under the one above it, so a tall card leaves no hole.",
  variants: {},
  props: {
    label: { type: "string", about: "What the cards are, for a screen reader." },
    items: { type: "ReadonlyArray<{ key, item }>", about: "The cards, each keyed, in reading order." }
  },
  stage: "stretch",
  demo: (h) =>
    Masonry(h, {
      label: "Examples",
      items: [
        card(h, samples.pie),
        card(h, samples.flowchart),
        card(h, samples.sequence),
        {
          key: "guide",
          item: GuideCard(h, {
            href: "/guides/getting-started",
            title: "Getting started",
            about: "Install the library, read a diagram from its text, check it and draw it.",
            types: ["flowchart", "sequence", "pie", "gantt"]
          })
        },
        card(h, samples.treemap),
        card(h, samples.kanban),
        card(h, samples.timeline),
        card(h, samples.mindmap)
      ]
    })
})

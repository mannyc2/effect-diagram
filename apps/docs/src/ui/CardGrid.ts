/**
 * Cards in rows, in reading order: as many columns as the room allows, each row as tall as its tallest card. For
 * cards alike in height, such as the guides', which the masonry's columns would only stagger and reorder.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"
import { GuideCard } from "./GuideCard.ts"

export interface CardGridProps<M> {
  /** What the cards are, for a screen reader's list of lists. */
  readonly label: string
  /** The cards, each keyed, in reading order. */
  readonly items: ReadonlyArray<{ readonly key: string; readonly item: Slot<M> }>
}

export const CardGrid = <M>(h: Html.H<M>, { items, label }: CardGridProps<M>) =>
  h.ul.attrs({ class: "card-grid", "aria-label": label }).children(
    ...Array.map(items, (i) => h.li.key(i.key).attrs({ class: "card-grid-item" }).children(i.item))
  )

export const spec = define<CardGridProps<never>>()({
  name: "CardGrid",
  group: "Layout",
  summary: "Cards in rows, in reading order, each row as tall as its tallest card.",
  variants: {},
  props: {
    label: { type: "string", about: "What the cards are, for a screen reader." },
    items: { type: "ReadonlyArray<{ key, item }>", about: "The cards, each keyed, in reading order." }
  },
  stage: "stretch",
  demo: (h) =>
    CardGrid(h, {
      label: "Guides",
      items: [
        {
          key: "getting-started",
          item: GuideCard(h, {
            href: "/guides/getting-started",
            title: "Getting started",
            about: "Install the library, draw a diagram from a model and from Mermaid text, and see what a type is.",
            types: ["pie", "flowchart", "sequence", "treemap"]
          })
        },
        {
          key: "check-and-fix",
          item: GuideCard(h, {
            href: "/guides/check-and-fix",
            title: "Check and fix",
            about: "What happens to a text with a mistake in it: each problem says where it is and how to fix it, " +
              "the drawing is drawn anyway, and the fixes that can't be wrong are made for you.",
            types: ["flowchart", "gantt", "kanban"]
          })
        },
        {
          key: "own-type",
          item: GuideCard(h, {
            href: "/guides/own-type",
            title: "A type of your own",
            about: "Make a diagram type the library doesn't have: a Schema for its model, and a drawing.",
            types: ["custom"]
          })
        }
      ]
    })
})

/**
 * The top of a page: its title, a sentence or two under it, and what to do next. `home` is the homepage's, set in
 * the display size; `page` heads any other page. Nothing sits beside it.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { Button, type ButtonProps, Buttons } from "./Button.ts"
import { define } from "./Design.ts"

export const sizes = ["home", "page"] as const

export interface HeroProps {
  readonly title: string
  readonly lede: string
  readonly actions?: ReadonlyArray<ButtonProps>
  readonly size?: (typeof sizes)[number]
}

export const Hero = <M>(h: Html.H<M>, { actions = [], lede, size = "page", title }: HeroProps) =>
  h.header.attrs({ class: "hero", "data-size": size }).children(
    h.h1.attrs({ class: "hero-title" }).children(title),
    h.p.attrs({ class: "hero-lede" }).children(lede),
    actions.length === 0 ? null : h.div.attrs({ class: "hero-actions" }).children(
      Buttons(h).children(...Array.map(actions, (a) => Button(h, a)))
    )
  )

export const spec = define<HeroProps>()({
  name: "Hero",
  group: "Components",
  summary: "The top of a page: its title, a sentence or two, and what to do next.",
  variants: { size: sizes },
  props: {
    title: { type: "string", about: "The page's title: its one `h1`." },
    lede: { type: "string", about: "A sentence or two: what the page is for." },
    actions: { type: "ReadonlyArray<ButtonProps>", about: "What to do next: one primary, the rest quiet." },
    size: { default: `"page"`, about: "The homepage's display size, or any other page's." }
  },
  stage: "stretch",
  demo: (h, { size }) =>
    size === "home"
      ? Hero(h, {
        size,
        title: "Diagrams from text, drawn to fit",
        lede:
          "effect-diagram reads 33 kinds of diagram from Mermaid text, tells you what is wrong with one and how to fix it, and draws it as SVG that re-forms to the width it has.",
        actions: [
          { label: "Get started", href: "/guides/getting-started", variant: "primary" },
          { label: "Browse examples", href: "/" },
          { label: "Open the playground", href: "/play", variant: "ghost" }
        ]
      })
      : Hero(h, {
        size,
        title: "Flowchart",
        lede: "Steps and the decisions between them, read from Mermaid's flowchart syntax."
      })
})

/**
 * A whole page: the navigation bar, the page's own content in the page's column, and the footer. Every page is one,
 * so every page has the same frame. `wide` lets the content run to the page's full width, for a gallery.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"
import { Footer } from "./Footer.ts"
import { Navbar, sections } from "./Navbar.ts"

export const widths = ["page", "wide"] as const

export interface PageProps<M> {
  /** The `href` of the section the page belongs to. */
  readonly current?: string
  /** What the pages were built from, as the footer says it. */
  readonly built: string
  readonly width?: (typeof widths)[number]
  readonly children: View.Children<M, never>
}

export const Page = <M>(
  h: Html.H<M>,
  { built, children, current, width = "page" }: PageProps<M>
) =>
  h.div.attrs({ class: "page" }).children(
    Navbar(h, { links: sections, ...(current === undefined ? {} : { current }) }),
    h.main.attrs({ class: "page-main", id: "main", "data-width": width }).children(children),
    Footer(h, { links: sections, built })
  )

export const spec = define<PageProps<never>>()({
  name: "Page",
  group: "Layout",
  summary: "A whole page: the navigation bar, the page's content in its column, and the footer.",
  variants: { width: widths },
  props: {
    current: { type: "string", about: "The `href` of the section the page belongs to." },
    built: { type: "string", about: "What the pages were built from, for the footer." },
    width: { default: `"page"`, about: "The page's column, or its full width for a gallery." },
    children: { type: "content", about: "The page's own content." }
  },
  stage: "stretch",
  frame: 520,
  demo: (h, { width }) =>
    Page(h, {
      current: "/examples",
      built: "Built from commit 174ec645 on 2026-12-06.",
      width,
      children: [width === "page" ? "The page's column, 1,240 px at most." : "The page's full width."]
    })
})

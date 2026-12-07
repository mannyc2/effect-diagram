/**
 * A reading page with its section's list beside it: the list on the left, held in view as the page scrolls, and the
 * page's own content in a column of running text's width. A long page may set the list of its own sections (a `Toc`)
 * on the right, where there is room for a third column. On a phone the section's list follows the page, as what to
 * read next, so the page itself comes first.
 */
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"
import { SideNav } from "./SideNav.ts"
import { Toc } from "./Toc.ts"

export interface DocsLayoutProps<M> {
  /** The section's list: a SideNav. */
  readonly nav: Slot<M>
  /** The page's own sections, on the right where there is room: a Toc. */
  readonly aside?: Slot<M>
  readonly children: Slot<M>
}

export const DocsLayout = <M>(h: Html.H<M>, { aside, children, nav }: DocsLayoutProps<M>) =>
  h.div.attrs({ class: "docs-layout" }).children(
    h.aside.attrs({ class: "docs-layout-nav" }).children(nav),
    h.div.attrs({ class: "docs-layout-body" }).children(children),
    aside === undefined ? null : h.div.attrs({ class: "docs-layout-aside" }).children(aside)
  )

export const spec = define<DocsLayoutProps<never>>()({
  name: "DocsLayout",
  group: "Layout",
  summary: "A reading page with its section's list beside it.",
  variants: {},
  props: {
    nav: { type: "content", about: "The section's list: a SideNav." },
    aside: { type: "content", about: "The page's own sections, on the right where there is room: a Toc." },
    children: { type: "content", about: "The page's own content." }
  },
  stage: "stretch",
  demo: (h) =>
    DocsLayout(h, {
      nav: SideNav(h, {
        label: "Types",
        current: "/t/flowchart",
        groups: [{
          title: "Graphs",
          links: [{ href: "/t/flowchart", label: "Flowchart" }, { href: "/t/state", label: "State" }]
        }]
      }),
      children: h.p("The page's own content, in a column of running text's width.")
    }),
  examples: [
    {
      title: "With the page's sections",
      about: "A third column, where the page is wide enough for one.",
      view: (h) =>
        DocsLayout(h, {
          nav: SideNav(h, {
            label: "Guides",
            current: "/guides/getting-started",
            groups: [{
              title: "Start",
              links: [{ href: "/guides/getting-started", label: "Getting started" }, {
                href: "/guides/mermaid",
                label: "Coming from Mermaid"
              }]
            }]
          }),
          aside: Toc(h, {
            links: [{ href: "#install", label: "Install" }, { href: "#draw", label: "Draw a diagram from its text" }]
          }),
          children: h.p("The page's own content, in a column of running text's width.")
        })
    }
  ]
})

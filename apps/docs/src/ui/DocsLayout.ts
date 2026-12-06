/**
 * A reading page with its section's list beside it: the list on the left, held in view as the page scrolls, and the
 * page's own content in a column of running text's width. On a phone the list comes first.
 */
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"
import { SideNav } from "./SideNav.ts"

export interface DocsLayoutProps<M> {
  /** The section's list: a SideNav. */
  readonly nav: Slot<M>
  readonly children: Slot<M>
}

export const DocsLayout = <M>(h: Html.H<M>, { children, nav }: DocsLayoutProps<M>) =>
  h.div.attrs({ class: "docs-layout" }).children(
    h.aside.attrs({ class: "docs-layout-nav" }).children(nav),
    h.div.attrs({ class: "docs-layout-body" }).children(children)
  )

export const spec = define<DocsLayoutProps<never>>()({
  name: "DocsLayout",
  group: "Layout",
  summary: "A reading page with its section's list beside it.",
  variants: {},
  props: {
    nav: { type: "content", about: "The section's list: a SideNav." },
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
    })
})

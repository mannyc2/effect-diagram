/**
 * The sections of the page being read, beside it: each section's heading, linking to it, so a reader sees what a
 * long page holds and goes to a part of it. It sits beside the page where there is room, held in view as the page
 * scrolls; where there is not, it is left out, and the headings are there to read.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"
import type { Link } from "./Navbar.ts"

export interface TocProps {
  /** Each section in the page's order: `#<heading id>` and the heading's words. */
  readonly links: ReadonlyArray<Link>
}

export const Toc = <M>(h: Html.H<M>, { links }: TocProps) =>
  h.nav.attrs({ class: "toc", "aria-label": "On this page" }).children(
    h.p.attrs({ class: "toc-title" }).children("On this page"),
    h.ol.attrs({ class: "toc-list" }).children(
      ...Array.map(
        links,
        (l) => h.li.key(l.href).children(h.a.attrs({ class: "toc-link", href: l.href }).children(l.label))
      )
    )
  )

export const spec = define<TocProps>()({
  name: "Toc",
  group: "Layout",
  summary: "The sections of the page being read, beside it, each linking to its heading.",
  variants: {},
  props: {
    links: {
      type: "ReadonlyArray<{ href, label }>",
      about: "Each section in the page's order: `#<id>` and its heading."
    }
  },
  demo: (h) =>
    h.div.attrs({ class: "toc-demo" }).children(
      Toc(h, {
        links: [
          { href: "#install", label: "Install" },
          { href: "#draw", label: "Draw a diagram from its text" },
          { href: "#type", label: "What is a diagram type?" },
          { href: "#parts", label: "Where are the parts?" }
        ]
      })
    )
})

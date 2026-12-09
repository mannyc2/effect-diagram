/** The foot of every page: the name, the site's sections again, and what the pages were built from, in a sentence. */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"
import { Logo } from "./Logo.ts"
import { type Link, sections } from "./Navbar.ts"

export interface FooterProps {
  readonly links: ReadonlyArray<Link>
  /** What the pages were built from, as a sentence. */
  readonly built: string
}

export const Footer = <M>(h: Html.H<M>, { built, links }: FooterProps) =>
  h.footer.attrs({ class: "footer" }).children(
    h.div.attrs({ class: "footer-inner" }).children(
      h.a.attrs({ class: "footer-brand", href: "/" }).children(Logo(h), "effect-diagram"),
      h.nav.attrs({ class: "footer-links", "aria-label": "Sections, again" }).children(
        ...Array.map(links, (l) => h.a.key(l.href).attrs({ class: "footer-link", href: l.href }).children(l.label))
      ),
      h.p.attrs({ class: "footer-built" }).children(built)
    )
  )

export const spec = define<FooterProps>()({
  name: "Footer",
  group: "Layout",
  summary: "The foot of every page: the site's sections again, and what the pages were built from.",
  variants: {},
  props: {
    links: { type: "ReadonlyArray<{ href, label }>", about: "The site's sections." },
    built: { type: "string", about: "What the pages were built from, as a sentence." }
  },
  stage: "stretch",
  frame: 240,
  demo: (h) =>
    Footer(h, {
      links: sections,
      built:
        "Built from commit 174ec645 on 2026-12-06, with Effect 4.2.0. Every drawing on these pages is the library's."
    })
})

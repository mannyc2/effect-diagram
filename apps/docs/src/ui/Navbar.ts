/**
 * The bar at the top of every page: the name, which goes home, and the site's sections, the one the page belongs to
 * marked as current. Nothing else: no version, no switches. On a phone the links scroll sideways under the name.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"
import { Logo } from "./Logo.ts"

export interface Link {
  readonly href: string
  readonly label: string
}

/** The site's sections, in the bar's order. */
export const sections: ReadonlyArray<Link> = [
  { href: "/examples", label: "Examples" },
  { href: "/guides", label: "Guides" },
  { href: "/play", label: "Playground" }
]

export interface NavbarProps<M> {
  readonly links: ReadonlyArray<Link>
  /** The `href` of the section the page belongs to. */
  readonly current?: string
  /** What sits at the bar's end, such as a search field. */
  readonly end?: Slot<M>
}

export const Navbar = <M>(
  h: Html.H<M>,
  { current, end, links }: NavbarProps<M>
) =>
  h.header.attrs({ class: "navbar" }).children(
    h.div.attrs({ class: "navbar-inner" }).children(
      h.a.attrs({ class: "navbar-brand", href: "/" }).children(Logo(h), "effect-diagram"),
      h.nav.attrs({ class: "navbar-links", "aria-label": "Sections" }).children(
        ...Array.map(links, (l) =>
          h.a.key(l.href).attrs({
            class: "navbar-link",
            href: l.href,
            ...(l.href === current ? { "aria-current": "page" } : {})
          }).children(l.label))
      ),
      end === undefined ? null : h.div.attrs({ class: "navbar-end" }).children(end)
    )
  )

export const spec = define<NavbarProps<never>>()({
  name: "Navbar",
  group: "Layout",
  summary: "The bar at the top of every page: the name, and the site's sections.",
  variants: {},
  props: {
    links: { type: "ReadonlyArray<{ href, label }>", about: "The site's sections, `sections` in Navbar.ts." },
    current: { type: "string", about: "The `href` of the section the page belongs to, marked for the reader." },
    end: { type: "content", about: "What sits at the bar's end: a search field." }
  },
  stage: "stretch",
  frame: 160,
  demo: (h) => Navbar(h, { links: sections, current: "/examples" })
})

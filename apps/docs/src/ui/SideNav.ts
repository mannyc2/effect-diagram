/**
 * The list of a section's pages beside them: the guides, the types, /design's components. Grouped under plain
 * names, the page being read marked as current. On a phone it sits above the page's content.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"
import type { Link } from "./Navbar.ts"

export interface SideNavProps {
  /** What the list is, for a screen reader. */
  readonly label: string
  readonly groups: ReadonlyArray<{ readonly title: string; readonly links: ReadonlyArray<Link> }>
  /** The `href` of the page being read. */
  readonly current?: string
}

export const SideNav = <M>(h: Html.H<M>, { current, groups, label }: SideNavProps) =>
  h.nav.attrs({ class: "side-nav", "aria-label": label }).children(
    ...Array.map(groups, (g) =>
      h.div.key(g.title).attrs({ class: "side-nav-group" }).children(
        h.p.attrs({ class: "side-nav-title" }).children(g.title),
        h.ul.attrs({ class: "side-nav-list" }).children(
          ...Array.map(g.links, (l) =>
            h.li.key(l.href).children(
              h.a.attrs({
                class: "side-nav-link",
                href: l.href,
                ...(l.href === current ? { "aria-current": "page" } : {})
              }).children(l.label)
            ))
        )
      ))
  )

export const spec = define<SideNavProps>()({
  name: "SideNav",
  group: "Layout",
  summary: "The list of a section's pages beside them, the one being read marked.",
  variants: {},
  props: {
    label: { type: "string", about: "What the list is, for a screen reader." },
    groups: { type: "ReadonlyArray<{ title, links }>", about: "The pages, under plain names." },
    current: { type: "string", about: "The `href` of the page being read." }
  },
  demo: (h) =>
    SideNav(h, {
      label: "Guides",
      current: "/guides/getting-started",
      groups: [
        {
          title: "Start",
          links: [{ href: "/guides/getting-started", label: "Getting started" }, {
            href: "/guides/mermaid",
            label: "Coming from Mermaid"
          }]
        },
        {
          title: "Drawing",
          links: [{ href: "/guides/responsive", label: "Drawings that fit" }, {
            href: "/guides/looks",
            label: "Looks and themes"
          }]
        }
      ]
    })
})

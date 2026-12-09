/**
 * Pages that are one thing cut several ways, such as the examples by area, as a row of tabs: each tab a link to its
 * page, the current page's pressed. A tab links to its page at the tabs (`#<id>`), so moving from one to the next
 * leaves the tabs where they were and changes only what is under them. On a narrow screen they wrap rather than
 * scroll, so every tab shows, and they drop their icons.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { allPath, areaPath, areas, tabsId } from "../areas.ts"
import { define, type Slot } from "./Design.ts"
import { TypeIcon } from "./TypeIcon.ts"

export interface Tab<M> {
  readonly href: string
  readonly label: string
  /** An icon before the label. */
  readonly icon?: Slot<M>
}

export interface TabNavProps<M> {
  /** The tabs' id, which each tab's link lands on. */
  readonly id: string
  /** What the tabs choose between, for a screen reader's list of landmarks. */
  readonly label: string
  readonly tabs: ReadonlyArray<Tab<M>>
  /** The `href` of the current page's tab. */
  readonly current: string
}

export const TabNav = <M>(h: Html.H<M>, { current, id, label, tabs }: TabNavProps<M>) =>
  h.nav.attrs({ class: "tab-nav", id, "aria-label": label }).children(
    h.ul.attrs({ class: "tab-nav-list" }).children(
      ...Array.map(tabs, (t) =>
        h.li.key(t.href).children(
          h.a.attrs({
            class: "tab-nav-link",
            href: t.href,
            ...(t.href === current ? { "aria-current": "page" } : {})
          }).children(
            t.icon === undefined ? null : h.span.attrs({ class: "tab-nav-icon" }).children(t.icon),
            t.label
          )
        ))
    )
  )

/**
 * The examples' tabs, as their pages draw them (examplesPage.ts): all of them first, then each area with its first
 * type's icon.
 */
export const areaTabs = <M>(h: Html.H<M>): ReadonlyArray<Tab<M>> => [
  { href: `${allPath}#${tabsId}`, label: "All" },
  ...Array.map(areas, (a) => ({
    href: `${areaPath(a)}#${tabsId}`,
    label: a.title,
    icon: TypeIcon(h, { type: a.types[0]!, size: "sm" })
  }))
]

export const spec = define<TabNavProps<never>>()({
  name: "TabNav",
  group: "Components",
  summary: "Pages that are one thing cut several ways, as tabs: each a link to its page.",
  variants: {},
  props: {
    id: { type: "string", about: "The tabs' id: each tab links to its page at the tabs, `#<id>`." },
    label: { type: "string", about: "What the tabs choose between, for a screen reader." },
    tabs: { type: "ReadonlyArray<{ href, label, icon? }>", about: "Each page's link, its name and an icon before it." },
    current: { type: "string", about: "The `href` of the current page's tab, which is pressed." }
  },
  stage: "stretch",
  demo: (h, _, id) => TabNav(h, { id, label: "Examples by area", tabs: areaTabs(h), current: `${allPath}#${tabsId}` }),
  examples: [{
    title: "Without icons",
    about: "Words alone, for pages that have no icon of their own.",
    view: (h, id) => {
      const tabs = Array.map(areas.slice(0, 5), (a) => ({ href: `${areaPath(a)}#${tabsId}`, label: a.title }))
      return TabNav(h, { id, label: "Examples by area", tabs, current: tabs[0]!.href })
    }
  }]
})

/**
 * The examples' areas: the 33 types and the examples' own types, in eight groups by what they draw. /examples shows
 * every area's examples, and each area has a page of its own, `/examples/<slug>` (examplesPage.ts), under the tabs
 * that lead to the others. Every type is in exactly one area (test/examplesPage.test.ts).
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { Key } from "./keys.ts"

/** A type of the 33, or `custom`: an example's type of its own. */
export type TypeKey = Key | "custom"

export interface Area {
  /** The last part of its page's path. */
  readonly slug: string
  /** Its name on its tab. */
  readonly title: string
  /** Its types, in the order its page shows them. */
  readonly types: ReadonlyArray<TypeKey>
  /** The example its page draws large, above the cards: one of its types'. */
  readonly featured: string
}

export const areas: ReadonlyArray<Area> = [
  {
    slug: "flows",
    title: "Flows",
    types: ["flowchart", "swimlane", "agentflow", "journey"],
    featured: "swimlane-rfc-publication"
  },
  {
    slug: "behaviour",
    title: "Behaviour",
    types: ["sequence", "state", "usecase", "eventmodeling"],
    featured: "sequence-oauth-pkce"
  },
  {
    slug: "systems",
    title: "Systems",
    types: ["architecture", "c4", "block", "requirement"],
    featured: "c4-library-context"
  },
  {
    slug: "code",
    title: "Code & data",
    types: ["class", "er", "treeview", "packet", "railroad", "info"],
    featured: "packet-ipv4-header"
  },
  {
    slug: "charts",
    title: "Charts",
    types: ["xychart", "pie", "sankey", "treemap", "radar", "quadrant", "venn"],
    featured: "xychart-effect-downloads"
  },
  {
    slug: "plans",
    title: "Plans & timelines",
    types: ["gantt", "timeline", "kanban", "gitgraph"],
    featured: "gantt-rust-release-train"
  },
  {
    slug: "ideas",
    title: "Ideas & strategy",
    types: ["mindmap", "ishikawa", "wardley", "cynefin"],
    featured: "ishikawa-crowdstrike-2024"
  },
  { slug: "custom", title: "Custom types", types: ["custom"], featured: "custom-periodic-table" }
]

/** The page of every area's examples, the first tab. */
export const allPath = "/examples"

/** An area's page. */
export const areaPath = (area: Area): string => `${allPath}/${area.slug}`

/** The tabs' id: a tab links to its area's page at the tabs, so moving between areas keeps them in place. */
export const tabsId = "examples"

/** The area a type is in. */
export const areaOf = (type: TypeKey): Area => {
  const area = Array.findFirst(areas, (a) => a.types.includes(type))
  if (Option.isNone(area)) throw new Error(`the ${type} type is in no area`)
  return area.value
}

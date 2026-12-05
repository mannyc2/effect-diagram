import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const Budget = Schema.Struct({ name: Schema.String, budget: Schema.Finite })
const { data, value } = dataJson(
  "usaspending-fy2026.json",
  Schema.Struct({
    fiscalYear: Schema.Finite,
    agencies: Schema.Array(Schema.Struct({ code: Schema.String, abbreviation: Schema.String, ...Budget.fields })),
    subComponents: Schema.Record(Schema.String, Schema.Array(Budget))
  })
)

// The six largest agencies opened into their three largest sub-components and the rest of the agency (its other
// sub-components, and what the API assigns to none); the next nine as they are; the remaining agencies together. In
// billions of dollars, to one decimal. A look rule mutes the cells that hold a remainder, and names their text colour:
// with a token's fill alone, a treemap inks the cell in the light scheme's dark text, which the dark scheme's fill
// hides (1.02:1).
const billions = (dollars: number) => Math.round(dollars / 1e8) / 10
const short = (name: string) => name.replace(/^Department of (the )?/, "")
const opened = value.agencies.slice(0, 6)
const leaves = value.agencies.slice(6, 15)
const rest = value.agencies.slice(15)
const node = (id: string, name: string, budget: number, parent?: string, rest?: boolean) => ({
  id,
  name,
  ...(parent === undefined ? {} : { parent }),
  value: billions(budget),
  ...(rest === true ? { class: "rest" } : {})
})
const nodes = [
  ...opened.flatMap((a) => {
    const subs = value.subComponents[a.code]
    if (subs === undefined) throw new Error(`no sub-components read for ${a.name}`)
    if (subs.length <= 1) return [node(a.abbreviation.toLowerCase(), short(a.name), a.budget)]
    const top = subs.slice(0, 3)
    const id = a.abbreviation.toLowerCase()
    return [
      { id, name: short(a.name) },
      ...top.map((s, i) => node(`${id}-${i + 1}`, s.name, s.budget, id)),
      node(`${id}-rest`, `Rest of ${short(a.name)}`, a.budget - top.reduce((n, s) => n + s.budget, 0), id, true)
    ]
  }),
  ...leaves.map((a) => node(a.abbreviation.toLowerCase(), short(a.name), a.budget)),
  node("others", `The other ${rest.length} agencies`, rest.reduce((n, a) => n + a.budget, 0), undefined, true)
]
const total = billions(value.agencies.reduce((n, a) => n + a.budget, 0))

export default Example.make({
  id: "treemap-federal-agencies",
  title: `US federal budgetary resources by agency, fiscal year ${value.fiscalYear}`,
  types: ["treemap"],
  features: ["json", "look"],
  level: 2,
  source: {
    from: "data",
    cite:
      `USAspending.gov API: toptier agencies' budget authority, and sub-components' total budgetary resources for fiscal year ${value.fiscalYear}`,
    url: "https://www.usaspending.gov/explorer/agency",
    at: "2026-12-04",
    licence: "US government work, public domain"
  },
  story: `$${
    (total / 1000).toFixed(1)
  } trillion across ${value.agencies.length} agencies, in billions: Medicare and Medicaid alone outweigh every agency but Treasury, and interest on the public debt is Treasury's largest part.`,
  // A cell too small for its name cuts it short, said as `overflow`; smaller ones drop it, said as `omitted`.
  problems: ["omitted", "overflow"],
  format: "json",
  data: [data],
  text: asJson(
    {
      title: `Budgetary resources, fiscal year ${value.fiscalYear} ($ billions)`,
      valueFormat: "$,.0f",
      width: 1100,
      height: 560,
      look: { rules: [{ when: { collection: "nodes", class: "rest" }, set: { fill: "muted", color: "text" } }] },
      nodes
    }
  )
})

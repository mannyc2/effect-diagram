import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const { data, value } = dataJson(
  "mts-fy2026.json",
  Schema.Struct({
    fiscalYear: Schema.Finite,
    recordDate: Schema.String,
    fetched: Schema.String,
    rows: Schema.Array(Schema.Struct({
      classification_id: Schema.String,
      parent_id: Schema.NullOr(Schema.String),
      classification_desc: Schema.String,
      current_fytd_rcpt_outly_amt: Schema.NullOr(Schema.String),
      record_type_cd: Schema.String,
      sequence_level_nbr: Schema.String
    }))
  })
)

// Table 9's two blocks: receipts by source (level 2 under "Receipts"; social insurance as the sum of its three
// lines) and outlays by function (under "Net Outlays"). The seven largest functions are their own nodes; the rest,
// two of them negative (offsetting receipts), are netted into one, since a flow cannot be negative. The deficit is
// what the year borrowed: outlays less receipts.
const billions = (s: string | null) => Math.round(Number(s) / 1e8) / 10
const row = (desc: string) => {
  const r = value.rows.find((x) => x.classification_desc.startsWith(desc))
  if (r === undefined) throw new Error(`Table 9 has no row ${desc}`)
  return r
}
const under = (parent: string, type: string) =>
  value.rows.filter((r) => r.parent_id === row(parent).classification_id && r.record_type_cd === type)
// The API writes a line without an amount of its own (a heading over its parts) as the string "null".
const amount = (r: typeof value.rows[number]): number =>
  r.current_fytd_rcpt_outly_amt === null || r.current_fytd_rcpt_outly_amt === "null"
    ? value.rows.filter((c) => c.parent_id === r.classification_id).reduce((n, c) => n + amount(c), 0)
    : billions(r.current_fytd_rcpt_outly_amt)
const plain = (desc: string) => desc.replace(/:$/, "").replace(/ Receipts$/, "")
const receipts = under("Receipts", "RSG").map((r) => ({ name: plain(r.classification_desc), value: amount(r) }))
  .sort((a, b) => b.value - a.value)
const functions = under("Net Outlays", "F").map((r) => ({ name: r.classification_desc, value: amount(r) }))
  .sort((a, b) => b.value - a.value)
const [named, others] = [functions.slice(0, 7), functions.slice(7)]
const rest = Math.round(others.reduce((n, f) => n + f.value, 0) * 10) / 10
const total = (parent: string) => {
  const t = value.rows.find((r) => r.classification_desc === "Total" && r.parent_id === row(parent).classification_id)
  if (t === undefined) throw new Error(`Table 9 has no total under ${parent}`)
  return billions(t.current_fytd_rcpt_outly_amt)
}
const [totalIn, totalOut] = [total("Receipts"), total("Net Outlays")]
const deficit = Math.round((totalOut - totalIn) * 10) / 10
const sum = (xs: ReadonlyArray<{ readonly value: number }>) => xs.reduce((n, x) => n + x.value, 0)
if (Math.abs(sum(receipts) - totalIn) > 0.5 || Math.abs(sum(named) + rest - totalOut) > 0.5) {
  throw new Error("Table 9's lines no longer add up to its totals")
}
const budget = `Fiscal year ${value.fiscalYear}`
const restName = `${others.length} other functions, net`

export default Example.make({
  id: "sankey-federal-budget",
  title: `Federal receipts into outlays, fiscal year ${value.fiscalYear}`,
  types: ["sankey"],
  features: ["json"],
  level: 2,
  source: {
    from: "data",
    cite:
      `US Treasury, Monthly Treasury Statement Table 9 (receipts by source, outlays by function), fiscal year to date at ${value.recordDate}, through the Fiscal Data API`,
    url: "https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/",
    at: value.fetched,
    licence: "public domain (U.S. Department of the Treasury)"
  },
  story:
    `The whole fiscal year in $ billions, from the Monthly Treasury Statement that America's Finance Guide draws on: ${receipts.length} sources of receipts and the $${
      deficit.toLocaleString("en-US")
    } billion borrowed flow into the year's outlays, by function. Social Security, Medicare and net interest each pass $1 trillion; the ${others.length} smallest functions are netted into one node, since two of them are negative (offsetting receipts) and a flow cannot be.`,
  format: "json",
  // Below 1440 px the year's label, between the bands in and out, finds no clear spot, nor at 390 the estate taxes'
  // between its neighbours' labels: the overlap the library reports.
  problems: ["overlap"],
  data: [data],
  text: asJson({
    title: `Federal receipts into outlays, FY${value.fiscalYear} ($ billions)`,
    prefix: "$",
    nodes: [
      ...receipts.map((r) => ({ name: r.name })),
      { name: "Borrowing (the deficit)" },
      { name: budget },
      ...named.map((f) => ({ name: f.name })),
      { name: restName }
    ],
    links: [
      ...receipts.map((r) => ({ source: r.name, target: budget, value: r.value })),
      { source: "Borrowing (the deficit)", target: budget, value: deficit },
      ...named.map((f) => ({ source: budget, target: f.name, value: f.value })),
      { source: budget, target: restName, value: rest }
    ]
  })
})

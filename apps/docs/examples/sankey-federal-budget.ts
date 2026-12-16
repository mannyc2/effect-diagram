import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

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
const billions = (s: string | null) => Math.round(globalThis.Number(s) / 1e8) / 10
const row = (desc: string) =>
  Option.getOrThrowWith(
    Array.findFirst(value.rows, (x) => String.startsWith(x.classification_desc, desc)),
    () => new Error(`Table 9 has no row ${desc}`)
  )
const under = (parent: string, type: string) =>
  Array.filter(value.rows, (r) => r.parent_id === row(parent).classification_id && r.record_type_cd === type)
// The API writes a line without an amount of its own (a heading over its parts) as the string "null".
const amount = (r: typeof value.rows[number]): number =>
  r.current_fytd_rcpt_outly_amt === null || r.current_fytd_rcpt_outly_amt === "null"
    ? Number.sumAll(Array.map(Array.filter(value.rows, (c) => c.parent_id === r.classification_id), amount))
    : billions(r.current_fytd_rcpt_outly_amt)
const plain = (desc: string) => String.replace(String.replace(desc, /:$/, ""), / Receipts$/, "")
/** The larger value first. */
const largestFirst = Order.mapInput(Order.flip(Number.Order), (x: { readonly value: number }) => x.value)
const receipts = Array.sort(
  Array.map(under("Receipts", "RSG"), (r) => ({ name: plain(r.classification_desc), value: amount(r) })),
  largestFirst
)
const functions = Array.sort(
  Array.map(under("Net Outlays", "F"), (r) => ({ name: r.classification_desc, value: amount(r) })),
  largestFirst
)
const named = functions.slice(0, 7)
const others = functions.slice(7)
const sum = (xs: ReadonlyArray<{ readonly value: number }>) => Number.sumAll(Array.map(xs, (x) => x.value))
const rest = Number.round(sum(others), 1)
const total = (parent: string) => {
  const t = Option.getOrThrowWith(
    Array.findFirst(
      value.rows,
      (r) => r.classification_desc === "Total" && r.parent_id === row(parent).classification_id
    ),
    () => new Error(`Table 9 has no total under ${parent}`)
  )
  return billions(t.current_fytd_rcpt_outly_amt)
}
const totalIn = total("Receipts")
const totalOut = total("Net Outlays")
const deficit = Number.round(totalOut - totalIn, 1)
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
  text: Example.json({
    title: `Federal receipts into outlays, FY${value.fiscalYear} ($ billions)`,
    prefix: "$",
    nodes: [
      ...Array.map(receipts, (r) => ({ name: r.name })),
      { name: "Borrowing (the deficit)" },
      { name: budget },
      ...Array.map(named, (f) => ({ name: f.name })),
      { name: restName }
    ],
    links: [
      ...Array.map(receipts, (r) => ({ source: r.name, target: budget, value: r.value })),
      { source: "Borrowing (the deficit)", target: budget, value: deficit },
      ...Array.map(named, (f) => ({ source: budget, target: f.name, value: f.value })),
      { source: budget, target: restName, value: rest }
    ]
  })
})

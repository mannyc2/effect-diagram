import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"
import { Grid, Model } from "./code/custom-grid.ts"

const { data, value } = dataJson(
  "commits-per-day.json",
  Schema.Struct({
    at: Schema.String,
    command: Schema.String,
    days: Schema.Array(Schema.Struct({ day: Schema.String, commits: Schema.Finite }))
  })
)

// A day's place: its week (the Monday that starts it) and its weekday, Monday first.
type Day = DateTime.Utc
const date = (day: string): Day => DateTime.makeUnsafe(`${day}T00:00:00Z`)
const iso = (d: Day) => String.slice(DateTime.formatIso(d), 0, 10)
const plus = (d: Day, days: number) => DateTime.add(d, { days })
const weekday = (d: Day) => (DateTime.getPartUtc(d, "weekDay") + 6) % 7
const monday = (d: Day) => plus(d, -weekday(d))
const first = date(value.days[0]?.day ?? "2026-01-01")
const last = date(value.days.at(-1)?.day ?? "2026-01-01")
const counts = new Map(Array.map(value.days, (d) => [d.day, d.commits]))
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const month = (d: Day) => DateTime.formatUtc(d, { month: "short", locale: "en" })

const weeks: Array<Day> = []
for (let w = monday(first); DateTime.isLessThanOrEqualTo(w, last); w = plus(w, 7)) weeks.push(w)
const days: Array<Day> = []
for (let d = first; DateTime.isLessThanOrEqualTo(d, last); d = plus(d, 1)) days.push(d)

const model: Model = {
  title: "Commits per day",
  unit: "commits",
  rows: Array.map(weekdays, (label) => ({ id: String.toLowerCase(label), label })),
  // A week is named by its Monday.
  columns: Array.map(weeks, (w) => ({ id: `w${iso(w)}`, label: `${month(w)} ${DateTime.getPartUtc(w, "day")}` })),
  cells: Array.map(days, (d) => ({
    id: iso(d),
    row: String.toLowerCase(weekdays[weekday(d)]!),
    column: `w${iso(monday(d))}`,
    value: counts.get(iso(d)) ?? 0
  }))
}

export default Example.make({
  id: "custom-commit-calendar",
  title: "This repository's commits per day, as a calendar",
  types: ["custom"],
  features: ["custom-type", "look"],
  level: 2,
  source: {
    from: "own",
    cite: "this repository's history: every commit on every branch, by its author date",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts",
    at: value.at
  },
  story: `A grid type the library doesn't have, drawn from ${value.days.length} days of real activity between ${
    iso(first)
  } and ${
    iso(last)
  }: a week to a column, a weekday to a row, each day's count written in its square and its shade one step of the look's accent.`,
  format: "json",
  text: Result.getOrThrow(Schema.encodeResult(Schema.fromJsonString(Model, { space: 2 }))(model)),
  data: [data],
  code: code("custom-grid.ts"),
  diagram: Grid
})

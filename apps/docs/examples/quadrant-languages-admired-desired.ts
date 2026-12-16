import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "so-2025-languages.json",
  Schema.Struct({
    fetched: Schema.String,
    languages: Schema.Array(Schema.Struct({ language: Schema.String, desired: Schema.Finite, admired: Schema.Finite }))
  })
)

// Placed by rule: the sixteen most desired languages; each axis is centred on those sixteen's median, so the
// quadrants split there, and stretched so the farthest of them reaches the edge.
type Language = typeof value.languages[number]
const shown = [...value.languages].sort((a, b) => b.desired - a.desired).slice(0, 16)
const median = (xs: ReadonlyArray<number>) => {
  const s = Array.sort(xs, Number.Order)
  return ((s[Math.floor((s.length - 1) / 2)] ?? 0) + (s[Math.ceil((s.length - 1) / 2)] ?? 0)) / 2
}
const axis = (pick: (l: Language) => number) => {
  const mid = median(Array.map(shown, pick))
  const half = Number.ReducerMax.combineAll(Array.map(shown, (l) => Math.abs(pick(l) - mid)))
  return { mid, at: (l: Language) => Number.round(0.5 + (pick(l) - mid) / (2 * half), 2) }
}
const desired = axis((l) => l.desired)
const admired = axis((l) => l.admired)
const top = (l: Language) => desired.at(l) >= 0.5 && admired.at(l) >= 0.5
const both = Array.map(Array.filter(shown, top), (l) => l.language)

export default Example.make({
  id: "quadrant-languages-admired-desired",
  title: "Languages: admired and desired",
  types: ["quadrant"],
  features: ["json"],
  level: 2,
  source: {
    from: "data",
    cite:
      "Stack Overflow Developer Survey 2025, Technology: Admired and Desired, programming, scripting and markup languages",
    url: "https://survey.stackoverflow.co/2025/technology#admired-and-desired",
    at: value.fetched,
    licence: "Open Database License (ODbL)"
  },
  story:
    `The survey's sixteen most desired languages: across, the share of all respondents who want to use one next year; up, the share of its users who want to keep it. The splits are those sixteen's medians, ${
      desired.mid.toFixed(1)
    }% desired and ${admired.mid.toFixed(1)}% admired, and ${
      String.replace(Array.join(both, ", "), /, ([^,]+)$/, " and $1")
    } are past both.`,
  problems: ["overlap"],
  format: "json",
  data: [data],
  text: Example.json({
    title: "Admired and desired, 2025",
    xAxis: { low: "Less desired", high: "More desired" },
    yAxis: { low: "Less admired", high: "More admired" },
    quadrants: {
      topRight: "Wanted and kept",
      topLeft: "Kept, less wanted",
      bottomLeft: "Less of both",
      bottomRight: "Wanted, less kept"
    },
    points: Array.map(shown, (l) => ({ label: l.language, x: desired.at(l), y: admired.at(l) }))
  })
})

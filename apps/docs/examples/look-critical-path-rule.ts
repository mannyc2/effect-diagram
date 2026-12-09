import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"
import train from "./gantt-rust-release-train.ts"

const { data, value } = dataJson(
  "rust-release-trains.json",
  Schema.Struct({ versions: Schema.Array(Schema.Struct({ version: Schema.String, stable: Schema.String })) })
)

// The release that comes next on 4 December 2026 (the day gantt-rust-release-train draws), by releases.rs's dates:
// its nightly, its beta and its release are the path that sets that date.
const today = "2026-12-04"
const next = Option.getOrThrowWith(
  Array.findFirst(value.versions, (v) => v.stable > today),
  () => new Error("look-critical-path-rule: rust-release-trains.json has no release after today")
)
const name = String.replace(next.version, /\.0$/, "")
const day = DateTime.formatUtc(DateTime.makeUnsafe(`${next.stable}T00:00:00Z`), {
  day: "numeric",
  month: "long",
  year: "numeric",
  locale: "en-GB"
})

export default Example.make({
  id: "look-critical-path-rule",
  title: "Highlight the critical path",
  types: ["gantt"],
  features: ["look"],
  level: 2,
  source: { ...train.source, cite: `${train.source.cite} (the data of gantt-rust-release-train)` },
  story:
    `The release that comes next, ${name} on ${day}, and the path that sets its date: six weeks as nightly, six as beta, then stable. One look rule picks those tasks by their data (their name is ${name}) and keeps them whole; two more fade every other bar and grey its words. The text is gantt-rust-release-train's, unchanged: the highlight lives in the look.`,
  format: train.format,
  text: train.text,
  data: [data],
  look: {
    rules: [
      { when: { type: "gantt", collection: "tasks", role: "series" }, set: { opacity: 0.3 } },
      { when: { type: "gantt", collection: "tasks", role: "label" }, set: { color: "text2" } },
      {
        when: { type: "gantt", collection: "tasks", where: { name: { is: name } } },
        set: { opacity: 1, color: "text" }
      }
    ]
  }
})

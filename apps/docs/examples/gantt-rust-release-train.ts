import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "rust-release-trains.json",
  Schema.Struct({
    versions: Schema.Array(Schema.Struct({ version: Schema.String, beta: Schema.String, stable: Schema.String }))
  })
)

// The train, as the Rust book's appendix G tells it: a version is nightly until it branches to beta, beta for six
// weeks, then stable until the next release. Each from releases.rs's dates; a ride over by 4 December 2026 is done, the
// one that day falls in active.
const today = "2026-12-04"
const vs = value.versions
const short = (v: string) => String.replace(v, /\.0$/, "")
const status = (start: string, end: string) => (end <= today ? " done," : start <= today ? " active," : "")
const ride = (name: string, id: string, start: string, end: string) =>
  `    ${name} :${status(start, end)} ${id}, ${start}, ${end}`

export default Example.make({
  id: "gantt-rust-release-train",
  title: "Rust's release train, nightly to beta to stable",
  types: ["gantt"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "releases.rs, each version's branch-from-master and stable dates (1.97 to 1.102); The Rust Programming Language, Appendix G, How Rust is Made and \"Nightly Rust\"",
    url: "https://releases.rs/",
    at: "2026-12-04"
  },
  story:
    "Three trains at once: while one version is stable, the next rides beta and the one after is nightly. Every six weeks each moves up a track, on the dates releases.rs lists.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "gantt",
    "  title Rust 1.98 to 1.102",
    "  dateFormat YYYY-MM-DD",
    "  axisFormat %b",
    "  section Nightly",
    ...Array.map(vs.slice(1), (v, i) => ride(short(v.version), `n${i}`, vs[i]!.beta, v.beta)),
    "  section Beta",
    ...Array.map(vs.slice(1), (v, i) => ride(short(v.version), `b${i}`, v.beta, v.stable)),
    "  section Stable",
    ...Array.map(vs.slice(1, -1), (v, i) => ride(short(v.version), `s${i}`, v.stable, vs[i + 2]!.stable))
  ], "\n")
})

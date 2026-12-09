import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"
import { names } from "../src/types.ts"

const { data, value } = dataJson(
  "types-capabilities.json",
  Schema.Struct({
    at: Schema.String,
    types: Schema.Array(Schema.Struct({
      key: Schema.String,
      codes: Schema.Finite,
      lint: Schema.Finite,
      forms: Schema.Finite,
      engines: Schema.Finite,
      parts: Schema.Finite,
      refs: Schema.Finite
    }))
  })
)

// radar-types-two-files' five types and xychart, the type with the most lint checks of its own; each axis a count
// of what the type declares through its public members.
const keys = ["flowchart", "sequence", "class", "state", "gantt", "xychart"]
const axes = [
  ["codes", "Own problem codes"],
  ["lint", "Lint checks"],
  ["forms", "Forms in less room"],
  ["engines", "Layout engines"],
  ["parts", "Kinds of part"],
  ["refs", "References"]
] as const
const rows = Array.map(keys, (k) =>
  Option.getOrThrowWith(
    Array.findFirst(value.types, (x) => x.key === k),
    () => new Error(`types-capabilities.json has no ${k}`)
  ))
if (!Array.isReadonlyArrayNonEmpty(value.types)) throw new Error("types-capabilities.json has no types")
/** The first of the types with the most lint checks. */
const most = Array.max(value.types, Order.mapInput(Number.Order, (t) => t.lint))
if (most.key !== "xychart") throw new Error(`the type with the most lint checks is now ${most.key}`)
const nameOf = (key: string): string => (names as Readonly<Record<string, string>>)[key] ?? key
const of = (key: string) => Option.getOrElse(Array.findFirst(rows, (r) => r.key === key), () => rows[0])

export default Example.make({
  id: "radar-types-capabilities",
  title: "What six types declare",
  types: ["radar"],
  features: ["mermaid", "look"],
  level: 2,
  source: {
    from: "own",
    cite:
      "each type's Diagram members: codes, lint, forms, engines, and its catalog's collections and refs (apps/docs/src/types.ts's codecs)",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts",
    at: value.at
  },
  story: `Six counts per type, read off the type itself: flowchart has ${
    of("flowchart")?.forms
  } forms for less room and ${
    of("flowchart")?.engines
  } layout engines but no problem codes of its own; sequence and gantt declare ${of("sequence")?.codes} codes each, ${
    of("xychart")?.codes
  } for xychart, which also has the most lint checks (${most.lint}); class and state, on the same graph kit, nearly coincide. Radar's palette has five colours and draws a sixth curve in the first one, dashed, which the legend's swatch cannot show, so the look's one rule gives XY chart a colour of its own (dark goldenrod, 3:1 or more on both canvases). Where its outline crosses the other curves' washes it reads under 3:1, and the drawing says so.`,
  format: "mermaid",
  problems: ["low-contrast"],
  data: [data],
  text: Array.join([
    "---",
    "look:",
    "  rules:",
    "    - when: { collection: curves, ids: [\"xychart\"] }",
    "      set: { stroke: \"#b8860b\" }",
    "---",
    "radar-beta",
    "  title What six types declare",
    `  axis ${Array.join(Array.map(axes, ([id, label]) => `${id}["${label}"]`), ", ")}`,
    ...Array.map(
      rows,
      (r) => `  curve ${r.key}["${nameOf(r.key)}"]{${Array.join(Array.map(axes, ([id]) => `${r[id]}`), ", ")}}`
    ),
    "  ticks 5"
  ], "\n")
})

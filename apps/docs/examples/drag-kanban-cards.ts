import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "rewrite-lanes.json",
  Schema.Struct({
    at: Schema.String,
    command: Schema.String,
    lanes: Schema.Array(Schema.Struct({ lane: Schema.String, head: Schema.String, merged: Schema.Boolean }))
  })
)

// Step lanes first, in the plan's order (1, 2, ... 10, 10a), then the others by name.
const step = (lane: string): number => {
  const m = /^(\d+)([a-z]?)-/.exec(lane)
  if (m === null) return Infinity
  return Number(m[1]) * 10 + Option.match(String.charCodeAt(m[2]!, 0), { onNone: () => 0, onSome: (c) => c - 96 })
}
export const lanes = [...value.lanes].sort((a, b) =>
  step(a.lane) - step(b.lane) || String.localeCompare(a.lane, b.lane)
)
/** A lane's card id: the Mermaid id the board names it by. */
export const cardOf = (lane: string): string => `lane_${String.replace(lane, /-/g, "_")}`

const card = (l: (typeof lanes)[number]) => `    ${cardOf(l.lane)}["${l.lane}"]@{ ticket: '${l.head}' }`

export default Example.make({
  id: "drag-kanban-cards",
  title: "Move cards the Schema allows",
  types: ["kanban"],
  features: ["drag", "keyboard"],
  level: 1,
  source: { from: "own", cite: value.command, command: "bun apps/docs/scripts/features.ts", at: value.at },
  story:
    `The rewrite's ${lanes.length} lanes, open or merged. A card can go to any column, and to any place in its own, because the Schema says cards have a column and an order; the page is asked to keep each drop.`,
  format: "mermaid",
  text: Array.join([
    "kanban",
    "  open[\"In a lane\"]",
    ...Array.map(Array.filter(lanes, (l) => !l.merged), card),
    "  merged[\"Merged into rewrite\"]",
    ...Array.map(Array.filter(lanes, (l) => l.merged), card)
  ], "\n"),
  data: [data],
  code: code("drag-kanban-cards.ts")
})

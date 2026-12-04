import * as Schema from "effect/Schema"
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
  return m === null ? Infinity : Number(m[1]) * 10 + (m[2] === "" ? 0 : m[2]!.charCodeAt(0) - 96)
}
export const lanes = [...value.lanes].sort((a, b) => step(a.lane) - step(b.lane) || a.lane.localeCompare(b.lane))
/** A lane's card id: the Mermaid id the board names it by. */
export const cardOf = (lane: string): string => `lane_${lane.replace(/-/g, "_")}`

const card = (l: (typeof lanes)[number]) => `    ${cardOf(l.lane)}["${l.lane}"]@{ ticket: '${l.head}' }`

export default Example.make({
  id: "drag-kanban-cards",
  title: "Move cards the Schema allows",
  types: ["kanban"],
  features: ["drag", "keyboard"],
  level: 1,
  source: { from: "own", cite: value.command, command: "bun apps/docs/scripts/features.ts", at: value.at },
  story:
    `The rewrite's ${lanes.length} lanes, open or merged. A card can go to any column and any place in it, because the Schema says cards have a column and an order; the page is asked to keep each drop.`,
  format: "mermaid",
  text: [
    "kanban",
    "  open[\"In a lane\"]",
    ...lanes.filter((l) => !l.merged).map(card),
    "  merged[\"Merged into rewrite\"]",
    ...lanes.filter((l) => l.merged).map(card)
  ].join("\n"),
  data: [data],
  code: code("drag-kanban-cards.ts")
})

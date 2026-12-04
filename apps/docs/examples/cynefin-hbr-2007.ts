import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "cynefin-snowden-boone.json",
  Schema.Struct({
    fetched: Schema.String,
    url: Schema.String,
    domains: Schema.Array(Schema.Struct({ name: Schema.String, move: Schema.String, example: Schema.String })),
    shifts: Schema.Array(Schema.Struct({ from: Schema.String, to: Schema.String, label: Schema.String }))
  })
)

// Each domain with the example the account gives for it; the type writes each domain's move and practice itself.
const order = ["complex", "complicated", "clear", "chaotic", "confusion"] as const
const domain = (name: string) => {
  const d = value.domains.find((x) => x.name === name)
  if (d === undefined) throw new Error(`the account has no ${name} domain`)
  return d
}
const moves = new Map(value.domains.map((d) => [d.name, d.move]))
if (moves.get("clear") !== "sense–categorize–respond" || moves.get("chaotic") !== "act–sense–respond") {
  throw new Error("the account's moves are not the ones the type writes")
}

export default Example.make({
  id: "cynefin-hbr-2007",
  title: "The framework as first published for leaders",
  types: ["cynefin"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "Snowden and Boone, \"A Leader's Framework for Decision Making\", Harvard Business Review, November 2007, as Wikipedia's \"Cynefin framework\" gives it (the article is behind a paywall)",
    url: value.url,
    at: value.fetched,
    licence: "CC BY-SA 4.0 (Wikipedia)"
  },
  story:
    "Snowden and Boone's four contexts and the fifth at the middle, each with an example from the article, and the fall from clear into chaos that complacency brings; the type writes each domain's move (sense, categorize, respond for the clear; act, sense, respond for the chaotic), which are the article's. HBR keeps the article behind a paywall, so the examples come from Wikipedia's account of it, at a fixed revision.",
  format: "mermaid",
  data: [data],
  text: [
    "cynefin-beta",
    "  title Snowden and Boone, 2007",
    ...order.flatMap((name) => {
      const d = domain(name)
      return ["", `  ${name}`, `    "${d.example}"`]
    }),
    "",
    ...value.shifts.map((s) => `  ${s.from} --> ${s.to} : "${s.label}"`)
  ].join("\n")
})

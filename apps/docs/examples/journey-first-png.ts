import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "cli-timings.json",
  Schema.Struct({
    at: Schema.String,
    machine: Schema.String,
    steps: Schema.Array(Schema.Struct({ step: Schema.String, command: Schema.String, ms: Schema.Finite }))
  })
)

// Each step scored from its time by a stated rule: 5 under half a second, 4 under one, 3 under two, 2 under five,
// else 1.
const score = (ms: number): number => (ms < 500 ? 5 : ms < 1000 ? 4 : ms < 2000 ? 3 : ms < 5000 ? 2 : 1)
const [learn, ...draw] = value.steps

export default Example.make({
  id: "journey-first-png",
  title: "A first PNG from the command line, timed",
  types: ["journey"],
  features: ["mermaid", "cli", "png"],
  level: 1,
  source: {
    from: "own",
    cite: `each step run once with bun on ${value.machine}, timed`,
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story: "Each step scored from how long it took: 5 under half a second, down to 1 past five seconds.",
  format: "mermaid",
  data: [data],
  text: Array.join([
    "journey",
    "  title A first PNG, timed",
    "  section Learn",
    `  ${learn!.step}: ${score(learn!.ms)}: You`,
    "  section Draw",
    ...Array.map(draw, (s) => `  ${s.step}: ${score(s.ms)}: You, effect-diagram`)
  ], "\n")
})

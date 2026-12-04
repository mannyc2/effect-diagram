import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { keys } from "../src/types.ts"
import { sample, seed, wellFormed } from "./code/testing-property-models.ts"

// The first flowchart the seed gives whose strings a UTF-8 file can hold, as the docs read JSON: its type and model.
const flowcharts = Effect.runSync(sample(Flowchart))
const shown = flowcharts.find(wellFormed)
const place = flowcharts.findIndex(wellFormed) + 1

export default Example.make({
  id: "testing-property-models",
  title: "Seeded valid models for every type",
  types: ["flowchart", ...keys.filter((k) => k !== "flowchart")],
  features: ["test"],
  level: 2,
  source: {
    from: "own",
    cite: `Testing.arbitrary over each type's Schema, sampled with seed ${seed}`,
    command: "bun run test --project docs apps/docs/test/code.test.ts -t testing-property-models",
    at: "e4acdd59"
  },
  story:
    `Three random models of each of the ${keys.length} types, drawn from its Schema by Testing.arbitrary: references joined by the checker's own fixes, and only models that check kept. Sampled with seed ${seed}, the same models come every run, so a model that breaks a property is named by the seed and its place; each is drawn at 390 px and none raises an error. Drawn here: the seed's flowchart number ${place}; the ones before it hold a lone surrogate in a string, which a UTF-8 file (this page, its snapshot) cannot keep. Some samples are empty models, which are valid too.`,
  format: "json",
  text: JSON.stringify({ type: "flowchart", model: shown }, null, 2),
  code: code("testing-property-models.ts")
})

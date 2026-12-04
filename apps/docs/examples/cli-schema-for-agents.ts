import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"

export default Example.make({
  id: "cli-schema-for-agents",
  title: "A type's Schema for an agent's prompt",
  types: ["gantt"],
  features: ["cli", "mcp"],
  level: 1,
  source: {
    from: "own",
    cite: "effect-diagram guide --type gantt (src/types/gantt: its Schema, its line-form example, its codes)",
    at: "251d5841"
  },
  story:
    "effect-diagram guide --type gantt: the gantt's JSON Schema, generated from the Effect Schema the type is, every problem code it can raise, and this example in the line form, which is what is drawn here. An agent that reads the answer can write a model that checks.",
  format: "lines",
  text: `gantt "Release"
build "Build"
ship "Ship"
tasks design "Design" section=build start="2026-01-05" duration="5d"
tasks code "Code" section=build after=["design"] duration="2w"
tasks release "Release" section=ship after=["code"] duration="0d" milestone=true`,
  code: code("cli-schema-for-agents.ts")
})

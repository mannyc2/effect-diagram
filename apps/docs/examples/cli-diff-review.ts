import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const Version = Schema.Struct({ commit: Schema.String, tests: Schema.String })
const { data, value } = dataJson(
  "ready-history.json",
  Schema.Struct({ at: Schema.String, stages: Schema.Array(Schema.String), before: Version, after: Version })
)

// The ready gate's stages in order, the tests stage labelled with what it ran at each commit.
const flow = (tests: string) =>
  Array.join([
    "flowchart LR",
    ...Array.map(value.stages, (s) => `  ${s}["${s === "tests" ? `tests: ${tests}` : s}"]`),
    ...Array.map(value.stages.slice(1), (s, i) => `  ${value.stages[i]} --> ${s}`)
  ], "\n")

export const before = flow(value.before.tests)
export const after = flow(value.after.tests)

export default Example.make({
  id: "cli-diff-review",
  title: "What an edit moved, for a pull request",
  types: ["flowchart"],
  features: ["cli", "check"],
  level: 2,
  source: {
    from: "own",
    cite:
      `bench/ready.ts at ${value.before.commit} and at ${value.after.commit}: the ready gate's stages and its tests stage`,
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts",
    at: value.at
  },
  story:
    "The ready gate before and after its tests stage took in the docs project. effect-diagram diff names the one change in words, gives it as a one-operation JSON Patch, and draws both versions side by side for the review.",
  format: "mermaid",
  text: after,
  data: [data],
  also: [{ caption: `Before, at ${value.before.commit}`, text: before }],
  code: code("cli-diff-review.ts")
})

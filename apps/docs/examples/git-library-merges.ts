import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "rewrite-merges.json",
  Schema.Struct({
    at: Schema.String,
    merges: Schema.Array(
      Schema.Struct({
        lane: Schema.String,
        first: Schema.String,
        merged: Schema.String,
        commits: Schema.Finite,
        hash: Schema.String
      })
    )
  })
)

// Steps 2, 3, 4 and 6: four lanes, branched in the order their first commits were made, merged in the order they landed.
const picked = Array.map(["2-model", "3-paint", "4-layout", "6-read"], (lane) => {
  const m = Array.findFirst(value.merges, (x) => x.lane === lane)
  if (Option.isNone(m)) throw new Error(`no merge of lane/${lane}`)
  return { ...m.value, name: String.replace(lane, /^\d+-/, "") }
})
type Lane = (typeof picked)[number]
const events = [
  ...Array.map(picked, (m) => ({ at: m.first, m, kind: "branch" as const })),
  ...Array.map(picked, (m) => ({ at: m.merged, m, kind: "merge" as const }))
].sort((a, b) => String.localeCompare(a.at, b.at))
const lines = (e: { readonly m: Lane; readonly kind: "branch" | "merge" }): ReadonlyArray<string> =>
  e.kind === "branch"
    ? [`  branch ${e.m.name}`, `  commit id: "${e.m.name}, ${e.m.commits} commits"`, "  checkout main"]
    : [`  merge ${e.m.name} id: "${e.m.hash}"`]

export default Example.make({
  id: "git-library-merges",
  title: "Four lanes of the rewrite, branched and merged",
  types: ["gitgraph"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "git log --first-parent --merges rewrite",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "Model first, then paint, read and layout at once, each merge named by its commit; main here is the rewrite branch.",
  format: "mermaid",
  data: [data],
  text: Array.join(["gitGraph", "  commit id: \"step 1, Ground\"", ...Array.flatMap(events, lines)], "\n")
})

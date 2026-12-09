import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import lanes from "./swimlane-release.ts"

/** swimlane-release's steps and arrows as a flowchart: the same lines, without the lanes. */
export const flow = Array.join([
  "flowchart LR",
  ...Array.filter(
    String.split(lanes.text, "\n"),
    (l) => (String.includes(l, "[\"") && !String.startsWith(String.trim(l), "subgraph")) || String.includes(l, "-->")
  )
], "\n")

export default Example.make({
  id: "morph-flowchart-to-swimlane",
  title: "A flow gains lanes",
  types: ["flowchart", "swimlane"],
  features: ["morph"],
  level: 2,
  source: lanes.source,
  story:
    "How a release runs (swimlane-release), first as a flowchart, then with its lanes. The two read the same lines, so each step and arrow is the same part in both drawings: the morph moves every step to its lane and bends every arrow to its new route, and only the two lanes come in.",
  format: "mermaid",
  text: flow,
  also: [{ caption: "Then with lanes, as swimlane-release draws it", text: lanes.text }],
  code: code("morph-flowchart-to-swimlane.ts")
})

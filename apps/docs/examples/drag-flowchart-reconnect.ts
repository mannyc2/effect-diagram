import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import cache from "./flowchart-http-cache-reuse.ts"

export default Example.make({
  id: "drag-flowchart-reconnect",
  title: "Reconnect an edge, checked",
  types: ["flowchart"],
  features: ["drag", "check"],
  level: 2,
  source: cache.source,
  story:
    "Hold the end of an arrow and carry it to another step: the edge reconnects, and the flow lays itself out again as the pointer moves. In the code the page checks each drop first: a decision's answers must lead to different steps, so carrying the no of \"Allowed to serve stale?\" to Forward the request lands, and carrying it to Reuse, where its yes already goes, is refused.",
  format: "mermaid",
  text: cache.text,
  code: code("drag-flowchart-reconnect.ts")
})

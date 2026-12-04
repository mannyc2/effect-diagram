import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { count, text } from "./code/perf-large-sequence.ts"
import fix from "./mcp-agent-fix.ts"

export default Example.make({
  id: "perf-large-sequence",
  title: `A sequence with ${count} messages`,
  types: ["sequence"],
  features: ["perf", "stress"],
  level: 3,
  source: {
    ...fix.source,
    cite:
      `the session testing-mcp-transcript replays (examples/data/mcp-agent-fix.session.json), its eight messages repeated to ${count}`
  },
  story:
    `The recorded agent session played again and again until it is ${count} messages long, the length a long transcript reaches. Every message is laid out and drawn, narrow and wide, and no word shrinks below 14 px: the drawing grows down the page instead, and the page scrolls it.`,
  format: "mermaid",
  text,
  ...(fix.data === undefined ? {} : { data: fix.data }),
  code: code("perf-large-sequence.ts")
})

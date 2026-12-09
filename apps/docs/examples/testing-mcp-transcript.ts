import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import fix from "./mcp-agent-fix.ts"

export default Example.make({
  id: "testing-mcp-transcript",
  title: "An agent transcript as a test",
  types: ["sequence"],
  features: ["test", "mcp"],
  level: 3,
  source: { ...fix.source, cite: "the recording of mcp-agent-fix (examples/data/mcp-agent-fix.session.json)" },
  story:
    "mcp-agent-fix's recording replayed: the test makes the agent's calls again against the verbs and compares each answer with what was written down. Nothing has drifted; had the server begun to summarise its check differently, the test would fail at /2/answer/summary.",
  format: "mermaid",
  text: Array.join([
    "sequenceDiagram",
    "  participant test as The test",
    "  participant rec as The recording",
    "  participant verbs as The verbs, in memory",
    "  test->>rec: read the turns of mcp-agent-fix.session.json",
    "  rec-->>test: 4 turns: check, propose, check again, draw",
    "  test->>verbs: make the same 4 calls on a fresh board",
    "  verbs-->>test: 4 answers",
    "  test->>test: compare answer by answer, field by field",
    "  Note over test: no field drifted, and a change fails at its JSON pointer"
  ], "\n"),
  ...(fix.data === undefined ? {} : { data: fix.data }),
  code: code("testing-mcp-transcript.ts")
})

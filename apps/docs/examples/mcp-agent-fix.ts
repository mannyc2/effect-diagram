import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const Problem = Schema.Struct({ code: Schema.String, at: Schema.String })
const { data, value } = dataJson(
  "mcp-agent-fix.session.json",
  Schema.Struct({
    at: Schema.String,
    turns: Schema.Tuple([
      Schema.Struct({ answer: Schema.Struct({ ok: Schema.Boolean, problems: Schema.Array(Problem) }) }),
      Schema.Struct({ answer: Schema.Struct({ ok: Schema.Boolean, version: Schema.Finite }) }),
      Schema.Struct({ answer: Schema.Struct({ ok: Schema.Boolean, summary: Schema.String }) }),
      Schema.Struct({ answer: Schema.Struct({ words: Schema.String, png: Schema.Boolean }) })
    ])
  })
)

// The recorded session as a sequence: the agent, the verbs it called, and the page whose board took the fix.
const [checked, proposed, again, looked] = value.turns
const first = checked.answer.problems[0]
if (first === undefined || checked.answer.ok) throw new Error("the recorded session no longer finds a problem first")
const quote = (s: string) => String.replace(s, /"/g, "'")

export default Example.make({
  id: "mcp-agent-fix",
  title: "An agent fixes a diagram through MCP",
  types: ["sequence", "flowchart"],
  features: ["mcp", "check", "fix"],
  level: 2,
  source: {
    from: "own",
    cite: "a session of the agent's verbs against the ready gate's flow with laws misspelt (check-misspelt-node)",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts",
    at: value.at
  },
  story:
    "check finds the edge to lasw and hands back its fix; the agent proposes that patch to the page, checks again and looks at the picture. No model is called: the session is recorded, and replaying it must answer the same.",
  format: "mermaid",
  text: Array.join([
    "sequenceDiagram",
    "  participant agent as Agent",
    "  participant verbs as effect-diagram's verbs",
    "  participant page as The page's board",
    "  agent->>verbs: check the board's diagram",
    `  verbs-->>agent: ${first.code} at ${quote(first.at)}, with its fix`,
    "  agent->>page: propose the fix's patch",
    `  page-->>agent: ${proposed.answer.ok ? "kept" : "refused"}, now version ${proposed.answer.version}`,
    "  agent->>verbs: check again",
    `  verbs-->>agent: ${String.replace(again.answer.summary, /^flowchart, /, "")}`,
    "  agent->>verbs: draw it at 390 px",
    `  verbs-->>agent: ${looked.answer.png ? "a PNG, and the drawing in words" : "the drawing in words"}`
  ], "\n"),
  data: [data],
  code: code("mcp-agent-fix.ts")
})

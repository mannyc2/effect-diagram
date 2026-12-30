import * as Example from "../src/Example.ts"

export default Example.make({
  id: "agentflow-check-fix-look",
  title: "The loop an agent is told to follow",
  types: ["agentflow"],
  features: ["mermaid", "mcp"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src/Agent.ts, the instructions the MCP server sends",
    at: "7501d5c2"
  },
  story:
    "guide says what each type is for, the agent picks one and writes the diagram, check returns problems with fixes, edit applies one, draw returns a PNG to look at.",
  format: "mermaid",
  text: `agentflow-beta
  need["A need"]@{ shape: input }
  guide["guide"]@{ shape: tool }
  write["Write the diagram"]
  check["check"]@{ shape: tool }
  edit["edit with the fix"]@{ shape: tool }
  draw["draw as a png"]@{ shape: tool }
  look["Look at the picture"]
  flow agent["The agent"]
    write
    look
  end
  need --> guide
  guide --> write
  write --> check
  check --> edit
  edit --> draw
  draw --> look`
})

import * as Example from "../src/Example.ts"

export default Example.make({
  id: "kanban-rewrite-plan",
  title: "The rewrite's plan as a board",
  types: ["kanban"],
  features: ["mermaid", "drag", "keyboard"],
  level: 1,
  source: {
    from: "own",
    cite:
      "the plan's step table (PLAN.md, outside the repository); git log --first-parent --merges rewrite for what merged",
    at: "7501d5c2"
  },
  story:
    "Each of the plan's fifteen steps as a card, in the column of whether it has merged into the rewrite, each merged step with its merge commit.",
  format: "mermaid",
  text: `kanban
  done["Merged"]
    s1["1 Ground"]@{ ticket: '8184e555' }
    s2["2 Model"]@{ ticket: 'f6892e56' }
    s3["3 Paint"]@{ ticket: '741c04fd' }
    s4["4 Layout"]@{ ticket: '3b8a5ce6' }
    s5["5 Fit"]@{ ticket: '6039af7d' }
    s6["6 Read"]@{ ticket: 'f77ac56f' }
    s7["7 Flowchart"]@{ ticket: 'e826795c' }
    s8["8 The other 32 types, in six lanes"]@{ ticket: '561815ea' }
    s9["9 Motion"]@{ ticket: '7ed295a8' }
    s10["10 Drag and Board"]@{ ticket: 'f7b3457f' }
    s11["11 Png, Agent, Cli"]@{ ticket: '0f3f57b5' }
    s12["12 UI"]@{ ticket: '61dd384d' }
  doing["In a lane"]
    s13["13 Docs"]
  todo["Not started"]
    s14["14 Character"]
    s15["15 Release"]`
})

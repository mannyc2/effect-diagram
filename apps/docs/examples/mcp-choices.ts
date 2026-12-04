import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import issues from "./kanban-effect-issues.ts"

export default Example.make({
  id: "mcp-choices",
  title: "An agent picks a drag state",
  types: ["kanban"],
  features: ["mcp", "drag"],
  level: 3,
  source: issues.source,
  story:
    "Effect's newest open issues (kanban-effect-issues; kanban-repo-issues, the catalog's source, has no example). An agent asks moves where the newest untriaged issue can go: the answer numbers each state the card's drag can reach, in words, with its patch, into each other column or to each place in its own. The issue reports a bug, so the agent picks the move into Bug by its number and sends its patch to edit, which checks it and applies it. On the board, the same states are where the card can be dragged.",
  format: "json",
  text: issues.text,
  code: code("mcp-choices.ts")
})

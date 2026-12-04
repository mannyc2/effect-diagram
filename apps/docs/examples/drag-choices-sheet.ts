import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { boards } from "./code/drag-choices-sheet.ts"
import kanban from "./drag-kanban-cards.ts"

export default Example.make({
  id: "drag-choices-sheet",
  title: "Every state one drag can leave",
  types: ["kanban"],
  features: ["drag", "cli", "mcp"],
  level: 2,
  source: { ...kanban.source, cite: `${kanban.source.cite} (the board of drag-kanban-cards)` },
  story:
    `Where 14-character's card can go, numbered: ${boards.length} states, each with its label and patch, from the moves verb; effect-diagram moves answers the same. Each is drawn under the board.`,
  format: kanban.format,
  text: kanban.text,
  ...(kanban.data === undefined ? {} : { data: kanban.data }),
  also: boards,
  code: code("drag-choices-sheet.ts")
})

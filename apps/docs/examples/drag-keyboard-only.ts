import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import kanban from "./drag-kanban-cards.ts"

export default Example.make({
  id: "drag-keyboard-only",
  title: "Drag with Space, arrows and Enter",
  types: ["kanban"],
  features: ["drag", "keyboard", "a11y"],
  level: 2,
  source: { ...kanban.source, cite: `${kanban.source.cite} (the board of drag-kanban-cards)` },
  story:
    "drag-kanban-cards' board without a pointer: the arrows walk to the first card, Space picks it up, an arrow chooses Merged into rewrite, Space drops. The view's live region says each step for a screen reader, from 'Space picks it up' to 'Move 14-character into Merged into rewrite'.",
  format: kanban.format,
  text: kanban.text,
  ...(kanban.data === undefined ? {} : { data: kanban.data }),
  code: code("drag-keyboard-only.ts")
})

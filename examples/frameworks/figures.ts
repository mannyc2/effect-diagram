/**
 * Round 2's six examples (REWRITE.md at f57f40e5a, step 8's Gate), each a figure and the state it draws. Each look is
 * data over its type, made once here, and the page around it is in the presenter's examples, effect-diagram/ui's.
 * Four are shadcn's pies, one is React Flow's custom node and one is Kibo UI's kanban.
 */
import { Figure } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import { Flowchart, Kanban, Pie } from "../../src/types/index.ts"

/** shadcn's visitors by browser, the state of three of the pies. */
export const VISITORS = Pie.make({
  title: "Visitors",
  slices: [["Chrome", 275], ["Safari", 200], ["Firefox", 287], ["Edge", 173], ["Other", 190]]
})

/** shadcn's donut: a ring from 0.6 of the radius out, with no share written on a slice and no legend. */
const DONUT = { layout: { ring: 0.6 }, guides: { label: { shown: false }, legend: { shown: false } } } as const

/** pie-donut-text: the donut, with the visitors in all written in its hole, at the anchor its layout names center. */
export const DONUT_TEXT = Figure.make(Pie, {
  ...DONUT,
  guides: { ...DONUT.guides, notes: [{ at: { anchor: "center" }, words: "1,125 visitors" }] }
})

/** pie-active: the donut, Chrome's slice grown out past the others. */
export const DONUT_ACTIVE = Figure.make(Pie, {
  ...DONUT,
  rules: [{ select: { slice: "Chrome" }, set: { grow: 1.08 } }]
})

/** pie-label-list: the pie, each slice's name written inside it, and no legend. */
export const LABEL_LIST = Figure.make(Pie, {
  guides: { legend: { shown: false }, label: { place: "inside", words: "{label}" } }
})

/** pie-interactive: the visitors of each month, which the page's select picks among. */
export const MONTHS = Pie.make({
  title: "Visitors by month",
  slices: [["January", 186], ["February", 305], ["March", 237], ["April", 173], ["May", 209]]
})

/** pie-interactive: the donut, its month pinned by the page's select and a reader's press. */
export const DONUT_PINNED = Figure.make(Pie, DONUT)

/** The slice a month names, by its mark's id, as a pin names it. */
export const sliceOf = (month: string): string => `slice:${month}`

/** The month a slice's mark names. */
export const monthOf = (slice: string): string => slice.slice("slice:".length)

/** flow-cards: a label's life, each node drawn by the page's own card, at the size the board measures it. */
export const LABEL_FLOW = Flowchart.make({
  title: "A label's life",
  nodes: {
    printed: { label: "Label printed", note: "PC Postage" },
    scanned: { label: "First scan" },
    checked: { label: "Postage checked" }
  },
  edges: [{ from: "printed", to: "scanned" }, { from: "scanned", to: "checked", label: "at the plant" }]
})

/** flow-cards: the flowchart as it draws, its nodes' boxes the page's cards. */
export const FLOW = Figure.make(Flowchart)

/** The node a card mark draws, by its id; none for any other mark. */
export const nodeOf = (flow: Flowchart.Model, mark: string): Flowchart.Model["nodes"][number] | undefined =>
  flow.nodes.find((node) => `node:${node.id}` === mark)

/** kanban-drag: Kibo UI's board of work, whose cards a reader moves. */
export const WORK = Kanban.make({
  title: "Work",
  columns: [
    { label: "Todo", cards: [{ label: "Write" }, { label: "Test" }] },
    { label: "Done", cards: [{ label: "Ship" }] }
  ]
})

/** kanban-drag: the kanban as it draws. Its cards are its own marks, no page's card (a later round's). */
export const KANBAN = Figure.make(Kanban)

/** kanban-drag: the moves Kanban's Schema gives, a card to another place in its column or in another, made once. */
export const DRAG = Drag.of(Kanban)

/** What the page says it keeps: each column's cards in order. */
export const columnsOf = (work: Kanban.Model): string =>
  work.columns.map((column) => `${column.label}: ${column.cards.map((card) => card.label).join(", ")}`).join("; ")

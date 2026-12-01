// What a phone does to each type's words (test/phone.ts), for decision 4 of REDESIGN.md at f57f40e5a: whether the rail stays
// the board's, or becomes the flowchart's own narrow form while every other type draws in the room it's given.
// The review page draws the same table (apps/sketches/diagram-redesign/numbers.ts).
import { describe, expect, it } from "@effect/vitest"
import { join } from "node:path"
import { COLUMN, phone } from "./phone.ts"

const rows = phone(join(import.meta.dirname, ".."))

describe("each type's words in a phone's column", () => {
  it("draws every type of the corpus, all 33, in a 358-pixel column", () => {
    expect(COLUMN).toBe(358)
    expect(rows.length).toBe(33)
  })

  it("keeps 28 types' words at the size each draws them with no room given", () => {
    expect(rows.filter((row) => row.phone >= row.size).length).toBe(28)
  })

  it("shrinks five, which still draw wider than the column", () => {
    expect(rows.filter((row) => row.phone < row.size).map((row) => [row.type, row.size, row.phone])).toEqual([
      ["agentflow", 14, 9.4],
      ["packet", 10, 7.8],
      ["requirement", 12, 10.7],
      ["sankey", 12, 9],
      ["usecase", 14, 8.6]
    ])
  })

  it("gives each type's sizes, as the review page draws them", () => {
    expect(Object.fromEntries(rows.map((row) => [row.type, [row.size, row.phone]]))).toEqual({
      agentflow: [14, 9.4],
      architecture: [14, 14],
      block: [14, 14],
      c4: [12, 12],
      class: [12, 12],
      cynefin: [13, 13],
      er: [12, 12],
      eventmodeling: [12, 13],
      // The flowchart's still in a phone's room is its rail since 9134f248, at the page's size. The review page's
      // table, from 1bba588f, gives 14, the across drawing narrowed to the column.
      flowchart: [14, 15],
      gantt: [12, 13],
      gitGraph: [11, 11],
      info: [16, 16],
      ishikawa: [13, 13],
      journey: [13, 13],
      kanban: [13, 13],
      mindmap: [14, 14],
      packet: [10, 7.8],
      pie: [12, 12],
      quadrantChart: [12, 12],
      radar: [12, 12],
      railroad: [14, 14],
      requirement: [12, 10.7],
      sankey: [12, 9],
      sequence: [14, 14],
      state: [14, 14],
      swimlane: [14, 14],
      timeline: [13, 13],
      treemap: [11, 11],
      treeView: [14, 14],
      usecase: [14, 8.6],
      venn: [12, 12],
      wardley: [13, 13],
      xychart: [12, 12]
    })
  })
})

/**
 * A picture's marks as data: what an agent reads to say where a part is and what it says, with no image to look
 * at and no SVG to parse. Each mark here is made by hand, so each box is worked out from its shape.
 */
import { describe, expect, it } from "@effect/vitest"
import { type Mark, Picture } from "effect-diagram"

/** Two lines of words: "Ready" and, in two runs, "now?". */
const READY: Mark.Words = {
  size: 12,
  lineHeight: 16,
  align: "middle",
  lines: [{ runs: [{ text: "Ready" }], width: 30, baseline: 12 }, { runs: [{ text: "now" }, { text: "?", bold: true }], width: 24, baseline: 28 }],
  width: 30,
  height: 32
}

const PICTURE: Mark.Picture = {
  title: "Marks",
  width: 200,
  height: 100,
  marks: [
    { id: "node:a", role: "node", of: ["nodes", 0], shape: { type: "box", x: 10, y: 20, width: 60, height: 40 }, words: READY },
    { id: "dot", role: "marker", of: [], shape: { type: "ellipse", cx: 120, cy: 50, rx: 10, ry: 5 }, opacity: 0.55 },
    { id: "line", role: "edge", of: ["edges", 0], shape: { type: "path", segments: [["M", 70, 40], ["L", 110, 40], ["L", 110, 70]] }, opacity: 1 },
    // A box 20 by 10 turned a quarter about its middle stands 10 by 20 about the same middle, 160 by 50.
    { id: "turned", role: "node", of: [], shape: { type: "box", x: 150, y: 45, width: 20, height: 10 }, turn: { angle: 90, x: 160, y: 50 } },
    { id: "blank", role: "label", of: [], shape: { type: "text", x: 0, y: 0, width: 0, height: 0 }, words: { ...READY, lines: [] } }
  ]
}

describe("a picture's marks as data", () => {
  it("gives each mark's id, role and box on the page, its words where it has some, and how much of it shows where that's less than all", () => {
    expect(Picture.listed(PICTURE)).toEqual([
      { id: "node:a", role: "node", box: { x: 10, y: 20, width: 60, height: 40 }, words: "Ready now?" },
      { id: "dot", role: "marker", box: { x: 110, y: 45, width: 20, height: 10 }, opacity: 0.55 },
      { id: "line", role: "edge", box: { x: 70, y: 40, width: 40, height: 30 } },
      { id: "turned", role: "node", box: { x: 155, y: 40, width: 10, height: 20 } },
      { id: "blank", role: "label", box: { x: 0, y: 0, width: 0, height: 0 } }
    ])
  })

  it("rounds each box to a tenth of a pixel, as every mark is written", () => {
    const thin: Mark.Picture = { ...PICTURE, marks: [{ id: "x", role: "node", of: [], shape: { type: "box", x: 1 / 3, y: 2 / 3, width: 10.04, height: 9.96 } }] }
    expect(Picture.listed(thin)).toEqual([{ id: "x", role: "node", box: { x: 0.3, y: 0.7, width: 10, height: 10 } }])
  })
})

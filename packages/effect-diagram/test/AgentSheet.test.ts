/**
 * Drawings set side by side (`sheet`, for `draw` at several widths and `diff`'s picture): each keeps its groups, its
 * effects and its colours, whatever the others name theirs.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import { sheet } from "../../agent/src/internal/agent/read.ts"

const drawing = (width: number, tint: string): Scene.Scene => ({
  ...Scene.empty(width, 50),
  title: "t",
  palette: { ink: { light: "#000", dark: "#fff" }, tint: { light: tint, dark: tint } },
  groups: [{ id: "g", transform: [2, 0, 0, 2, 0, 0], effect: "soft" }],
  defs: { effects: { soft: { _tag: "Blur", radius: 2 } } },
  marks: [
    {
      _tag: "Rect",
      id: "a",
      role: "node",
      group: "g",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      paint: { fill: "tint", stroke: "ink" }
    }
  ]
})

describe("sheet", () => {
  it("places each drawing 24 px after the one before, its groups its own", () => {
    const both = sheet([drawing(100, "#f00"), drawing(60, "#f00")])
    expect([both.width, both.height, both.title]).toEqual([184, 50, "t"])
    expect(both.groups).toEqual([
      { id: "0", transform: [1, 0, 0, 1, 0, 0] },
      { id: "0/g", parent: "0", transform: [2, 0, 0, 2, 0, 0], effect: "soft" },
      { id: "1", transform: [1, 0, 0, 1, 124, 0] },
      { id: "1/g", parent: "1", transform: [2, 0, 0, 2, 0, 0], effect: "soft" }
    ])
    expect(Array.map(both.marks, (m) => [m.id, m.group])).toEqual([["0/a", "0/g"], ["1/a", "1/g"]])
    expect(both.defs?.effects).toEqual({ soft: { _tag: "Blur", radius: 2 } })
  })

  it("renames a colour the drawings before give another value, and no other", () => {
    const both = sheet([drawing(100, "#f00"), drawing(60, "#00f")])
    expect(Array.map(both.marks, (m) => [m.paint?.fill, m.paint?.stroke])).toEqual([["tint", "ink"], [
      "s1-tint",
      "ink"
    ]])
    expect(both.palette).toEqual({
      ink: { light: "#000", dark: "#fff" },
      tint: { light: "#f00", dark: "#f00" },
      "s1-tint": { light: "#00f", dark: "#00f" }
    })
  })
})

/**
 * The root entry's names: the core a page imports, each part of it a namespace by its name, with nothing loose
 * beside them. A name that moves into a namespace, or out of the root, moves here in the commit that moves it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Root from "effect-diagram"
import * as BoardEntry from "effect-diagram/board"

describe("the root entry", () => {
  it("gives the core as namespaces alone, a text read and drawn through `Format`", () => {
    expect(Object.keys(Root).sort()).toEqual([
      "Algorithm",
      "Channel",
      "Diff",
      "Drawer",
      "Figure",
      "Font",
      "Form",
      "Format",
      "Guide",
      "Limits",
      "Look",
      "Mark",
      "Motion",
      "Paint",
      "Panel",
      "Part",
      "Picture",
      "Problem",
      "Rule",
      "Selector",
      "Svg",
      "Type",
      "View"
    ])
  })

  it("reads and draws a text through `Format`: the formats a caller provides, the read, the drawing, and the steps they take", () => {
    expect(Object.keys(Root.Format).sort()).toEqual(["Formats", "LoadError", "entryAt", "formatOf", "loads", "read", "render"])
  })
})

describe("the board's entry", () => {
  it("gives the core's Board, a diagram on a page and what a reader does to it, as data", () => {
    expect(Object.keys(BoardEntry)).toContain("Board")
    expect([typeof BoardEntry.Board.update, typeof BoardEntry.Board.init, typeof BoardEntry.Board.shown]).toEqual(["function", "function", "function"])
    expect([typeof BoardEntry.update, typeof BoardEntry.init, typeof BoardEntry.shown]).toEqual(["function", "function", "function"])
  })
})

/**
 * How large `kit/Graph` makes a node, as its engine is given it: every shape round its words, dots and figures over them,
 * and compartments under them. A character is 7 wide and a line 20 high, and words have 14 at each side and 10 above and
 * below: `abc` in a box is 21 + 28 = 49 wide and 20 + 20 = 40 high. A size is rounded up to whole px.
 */
import type * as Kit from "@effect-diagram/core/kit/Graph"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { type Asks, node, prepared, times } from "./graphs.ts"
import { look } from "./sheets.ts"

/** Outlines of the type's own, each one simple enough to say the largest box it holds. */
const shapes: Readonly<Record<string, Look.ShapeDef>> = {
  // 0.4 of its width at half its height, and wider all the way up and down.
  waist: { path: "M0 0L1 0L0.7 0.5L1 1L0 1L0.3 0.5Z" },
  kite: { path: "M0.5 0L1 0.5L0.5 1L0 0.5Z" },
  // A box with a line down it, or across it, and what is left of it past the line and 0.03 more.
  left: { path: "M0 0L1 0L1 1L0 1Z M0.2 0L0.2 1" },
  right: { path: "M0 0L1 0L1 1L0 1Z M0.7 0L0.7 1" },
  high: { path: "M0 0L1 0L1 1L0 1Z M0 0.3L1 0.3" },
  low: { path: "M0 0L1 0L1 1L0 1Z M0 0.8L1 0.8" },
  corner: { path: "M0 0L1 0L1 1L0 1Z M0.1 0L0.1 1 M0 0.2L1 0.2" },
  middle: { path: "M0 0L1 0L1 1L0 1Z M0.1 0.5L0.9 0.5" },
  // Stroked down its left side only: open at the right.
  bracket: { path: "!M0.1 0L0.1 1" },
  void: { path: "" },
  // The look has one of this name, a triangle, which wins.
  tri: { path: "M0 0L1 0L1 1L0 1Z" }
}

const sizeOf = (own: Partial<Kit.NodeSpec>, asks?: Asks) => {
  const [n] = prepared({ shapes, nodes: [node("a", own)] }, asks).graph.nodes
  return [n?.width, n?.height]
}

describe("the size of a node round its words", () => {
  const cases: ReadonlyArray<readonly [string, Partial<Kit.NodeSpec>, size: readonly [number, number]]> = [
    ["a box is its words and their padding", { label: "abc" }, [49, 40]],
    ["a box round three lines is as wide as the widest", { label: "aaaa\nbb\ncccccc" }, [6 * 7 + 28, 3 * 20 + 20]],
    ["a box with no words keeps a line's height", { label: "" }, [28, 40]],
    ["a round box is as large as a box", { label: "abc", shape: "round" }, [49, 40]],
    ["bare words take a box's room", { label: "abc", shape: "text" }, [49, 40]],
    ["a stadium is half its height wider, for its ends", { label: "abc", shape: "stadium" }, [49 + 20, 40]],
    // Its words' room is 42 by 40, and 58 from corner to corner.
    ["a circle goes round the corners of its words' room", { label: "ab", shape: "circle" }, [58, 58]],
    ["a double circle has 4 px more all round", { label: "ab", shape: "dbl-circ" }, [66, 66]],
    // √(49² + 40²) = 63.25.
    ["a circle's size is rounded up", { label: "abc", shape: "circle" }, [64, 64]],
    // The look's diamond is cut 0.12 of its width at each corner: 49 / 0.76 = 64.5.
    ["a diamond is wider by its points", { label: "abc", shape: "diamond" }, [65, 40]],
    // 49 / 0.4 = 122.5.
    ["a shape with a waist is as wide as its words need there", { label: "abc", shape: "waist" }, [123, 40]],
    // The largest box in a rhombus is half as wide and half as high.
    ["a shape narrow at the top and the bottom grows both ways", { label: "abc", shape: "kite" }, [98, 80]],
    // The look's triangle, on its middle's height, 2/3 down: a third of its width by two thirds of its height.
    ["a look's shape wins over the type's of its name", { label: "abc", shape: "tri" }, [3 * 49, 60]],
    // 49 / (1 - 0.23) = 63.6.
    ["words stay right of a line down the left", { label: "abc", shape: "left" }, [64, 40]],
    // 49 / 0.67 = 73.1.
    ["words stay left of a line down the right", { label: "abc", shape: "right" }, [74, 40]],
    // 40 / (1 - 0.33) = 59.7.
    ["words stay under a line across the top", { label: "abc", shape: "high" }, [49, 60]],
    // 40 / 0.77 = 51.9.
    ["words stay over a line across the bottom", { label: "abc", shape: "low" }, [49, 52]],
    // 49 / 0.87 = 56.3, and 40 / 0.77.
    ["words keep off a line each way", { label: "abc", shape: "corner" }, [57, 52]],
    ["a line through the middle takes no room", { label: "abc", shape: "middle" }, [49, 40]],
    // Open at the right, it holds as much there as at the left: 49 / 0.8 = 61.25.
    ["an outline open at one side holds its words at its middle", { label: "abc", shape: "bracket" }, [62, 40]]
  ]
  for (const [name, own, size] of cases) {
    it(name, () => {
      expect(sizeOf(own)).toEqual(size)
    })
  }
})

describe("the size of a node over its words", () => {
  for (const shape of ["sm-circ", "f-circ", "fr-circ", "cross-circ", "hourglass", "bolt"]) {
    it(`${shape} is 20 by 20 and its words 4 below, with no padding`, () => {
      expect([sizeOf({ label: "a", shape }), sizeOf({ label: "abcd\nef", shape })]).toEqual([[20, 44], [28, 64]])
    })
  }

  it("a figure is as large as it is told, and its words 4 below", () => {
    const figure = [30, 50] as const
    expect([sizeOf({ label: "ab", figure }), sizeOf({ label: "abcdef", figure })]).toEqual([[30, 74], [42, 74]])
  })

  it("a figure with no words is the figure alone", () => {
    expect(sizeOf({ label: "", figure: [30, 50] })).toEqual([30, 50])
  })

  it("a look rule's shape takes the place of a figure, but the figure's own keeps it", () => {
    const as = (shape: string) => ({ rules: [Look.rule({ ids: ["a"] }, { shape })] })
    const actor: Partial<Kit.NodeSpec> = { label: "ab", shape: "person", figure: [30, 50] }
    expect([sizeOf(actor, as("circle")), sizeOf(actor, as("person"))]).toEqual([[58, 58], [30, 74]])
  })
})

describe("the size of a node with compartments", () => {
  it("is its columns and an em between two, padded, and its rows with 4 above and below each compartment", () => {
    const sections = [[["int", "x"], ["string", "name"]], [], [["f()"]]]
    // Columns of 6 and 4 characters: 42 + 14 + 28, and 28. The name's 40, then 4 + 2 · 20 + 4, 8 and 4 + 20 + 4.
    expect(sizeOf({ label: "ab", sections })).toEqual([112, 40 + 48 + 8 + 28])
  })

  it("is as wide as its name where that is wider", () => {
    expect(sizeOf({ label: "abcdefghij", sections: [[["int"]]] })).toEqual([70 + 28, 40 + 28])
  })

  it("has a row as high as its highest cell", () => {
    expect(sizeOf({ label: "ab", sections: [[["int", "a\nb"], ["x", "y"]]] })).toEqual([28 + 21 + 14 + 7, 40 + 68])
  })

  it("sets its name in one line where its rows are wide enough for it", () => {
    // A cell of 40 characters is 280 wide; a label alone wraps at 196, 28 characters.
    const name = times("abcde", 5)
    expect(sizeOf({ label: name, sections: [[[String.repeat("x", 40)]]] })).toEqual([308, 40 + 28])
    expect(sizeOf({ label: name })[1]).toBe(60)
  })

  it("wraps a cell at 20 em, wider than a label", () => {
    // 41 characters in words of 5: 287 is over 280.
    const cell = times("abcde", 7)
    expect(sizeOf({ label: "ab", sections: [[[cell]]] })[1]).toBe(40 + 48)
    expect(sizeOf({ label: "ab", sections: [[[String.takeLeft(cell, 40)]]] })[1]).toBe(40 + 28)
  })

  it("is a box, whatever its shape", () => {
    expect(sizeOf({ label: "ab", shape: "circle", sections: [[]] })).toEqual([42, 48])
  })
})

describe("the width a label wraps at", () => {
  // Four words of 5 characters: 23 are 161 wide, two words of a line 77.
  const label = "aaaaa bbbbb ccccc ddddd"
  const one = [161 + 28, 40]
  const two = [77 + 28, 60]
  const cases: ReadonlyArray<readonly [string, Layout.Settings, size: ReadonlyArray<number>]> = [
    ["is the look's, 14 em, when no direction is asked", {}, one],
    ["is the look's from left to right", { direction: "LR" }, one],
    ["is the look's from right to left", { direction: "RL" }, one],
    ["is 10 em from the top down", { direction: "TB" }, two],
    ["is 10 em from the bottom up", { direction: "BT" }, two]
  ]
  for (const [name, settings, size] of cases) {
    it(name, () => {
      expect(sizeOf({ label }, { settings })).toEqual(size)
    })
  }

  it("is the look's own number of em", () => {
    expect(sizeOf({ label }, { look: Look.merge(look, { metrics: { label: { wrap: 11 } } }) })).toEqual(two)
  })

  it("in the rail is the room but 72, 10 em at the least, and 328 in no room", () => {
    const wrapOf = (width?: number) => prepared({}, { width, settings: { engine: "rail" } }).wrap
    expect([wrapOf(500), wrapOf(200), wrapOf()]).toEqual([428, 140, 328])
  })
})

describe("the size of a node in the rail form", () => {
  const rail: Asks = { settings: { engine: "rail" } }

  it("is its words, 28 more across for its dot and 4 more down, whatever its shape", () => {
    expect(Array.map(["box", "circle", "sm-circ"], (shape) => sizeOf({ label: "abc", shape }, rail))).toEqual([
      [49, 24],
      [49, 24],
      [49, 24]
    ])
  })

  it("is 20 high at the least", () => {
    const small = Look.merge(look, { metrics: { type: { body: { size: 8, line: 10, weight: 400 } } } })
    expect(sizeOf({ label: "abc" }, { ...rail, look: small })).toEqual([12 + 28, 20])
  })
})

describe("the size of a node where a graph is narrow", () => {
  const wide = (narrow: number, label: string) => {
    const [n] = prepared({ narrow, nodes: [node("a", { label })] }).graph.nodes
    return [n?.width, n?.height]
  }

  it("wraps its words at the narrow width, with 6 at each side", () => {
    // 11 characters are 77 wide; the first two words 56.
    expect(wide(60, "aa bbbbb cc")).toEqual([56 + 12, 60])
  })

  it("wraps at the longest word where that is wider, and cuts none", () => {
    expect(wide(30, "aa bbbbbbbbb cc")).toEqual([63 + 12, 80])
  })

  it("wraps no wider than it would, however wide narrow is", () => {
    expect(wide(900, "aaaaa bbbbb ccccc ddddd eeeee")).toEqual([119 + 12, 60])
  })
})

describe("a look rule on a node", () => {
  const given = (set: Look.Style, asks: Asks = {}) =>
    sizeOf({ label: "ab" }, { ...asks, rules: [Look.rule({ ids: ["a"] }, set)] })

  it("sizes it round words of the rule's step", () => {
    // A title's character is 10 wide and its line 28 high.
    expect(given({ size: "title" })).toEqual([20 + 28, 28 + 20])
  })

  it("gives it the rule's shape over its own", () => {
    expect(given({ shape: "circle" })).toEqual([58, 58])
  })

  it("leaves the others as they are", () => {
    const rules = [Look.rule({ ids: ["b"] }, { shape: "circle" })]
    expect(sizeOf({ label: "ab" }, { rules })).toEqual([42, 40])
  })
})

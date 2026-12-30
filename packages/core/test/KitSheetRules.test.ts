/**
 * `kit/Sheet` and the author's layout rules, for a type that places its parts itself: what each rule asks of a part, and
 * what is said of one that is not kept. The look's em is 14.
 */
import type * as Sheet from "@effect-diagram/core/kit/Sheet"
import type * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { type Asks, items, sheet } from "./sheets.ts"

type Rules = ReadonlyArray<Layout.Rule>
type Fields<Tag extends Layout.Tag> = Omit<Extract<Layout.Rule, { readonly _tag: Tag }>, "_tag" | "targets">

const model = items("a", "b", "c")
const size = (fields: Fields<"Size">, ...targets: ReadonlyArray<string>): Layout.Rule => ({
  _tag: "Size",
  targets: targets.length === 0 ? ["a"] : targets,
  ...fields
})
const nudge = (fields: Fields<"Nudge">, ...targets: ReadonlyArray<string>): Layout.Rule => ({
  _tag: "Nudge",
  targets: targets.length === 0 ? ["a"] : targets,
  ...fields
})
const gap = (from: string, to: string, min: number): Layout.Rule => ({ _tag: "Gap", from, to, axis: "x", min })

/** What a drawing says of the rules, each as where it is and its message, once it has asked for what it needs. */
const said = (rules: Rules, asks: Asks, draw: (s: Sheet.Sheet) => void = () => {}) => {
  const s = sheet(model, { rules, ...asks })
  draw(s)
  return Effect.map(s.done(), (scene) => scene.layout ?? [])
}
const lines = (rules: Rules, asks: Asks, draw?: (s: Sheet.Sheet) => void) =>
  Effect.map(said(rules, asks, draw), (found) => Array.map(found, (p) => [p.code, p.at, p.message]))

describe("a Nudge", () => {
  it("moves a part by so many em, and each one that names it adds to the last", () => {
    const s = sheet(model, { rules: [nudge({ dx: 1, dy: -2 }), nudge({ dx: 0.5 }, "items/a", "b")] })
    expect([s.nudge("items/a"), s.nudge("items/b"), s.nudge("items/c")]).toEqual([[21, -28], [7, 0], [0, 0]])
  })

  it("moves where a part is put", () => {
    const s = sheet(model, { rules: [nudge({ dx: 1, dy: -2 })] })
    expect([s.put("items/a", [100, 50]), s.put("items/b", [100, 50])]).toEqual([[114, 22], [100, 50]])
  })

  it("picks its parts by a selector too", () => {
    const s = sheet(model, { rules: [{ _tag: "Nudge", targets: { collection: "items" }, dx: 1 }] })
    expect(Array.map(["items/a", "items/c", "title"], (part) => s.nudge(part)[0])).toEqual([14, 14, 0])
  })

  it.effect("goes 50 em at most either way, and says so", () =>
    Effect.gen(function*() {
      const s = sheet(model, { rules: [nudge({ dx: 60 }), nudge({ dy: -50.5 }, "b"), nudge({ dx: 50, dy: -50 }, "c")] })
      expect(Array.map(["items/a", "items/b", "items/c"], (part) => s.nudge(part))).toEqual([
        [50 * 14, 0],
        [0, -50 * 14],
        [50 * 14, -50 * 14]
      ])
      const scene = yield* s.done()
      expect(Array.map(scene.layout ?? [], (p) => [p.code, p.at, p.message])).toEqual([
        ["unmet", "/layout/rules/0", "the Nudge rule is not met: 60 is held to 50"],
        ["unmet", "/layout/rules/1", "the Nudge rule is not met: -50.5 is held to -50"]
      ])
    }))

  it("goes 50 em at most to the left and down as well", () => {
    const s = sheet(model, { rules: [nudge({ dx: -60, dy: 60 }), nudge({ dx: -50, dy: 50 }, "b")] })
    expect(Array.map(["items/a", "items/b"], (part) => s.nudge(part))).toEqual([[-700, 700], [-700, 700]])
  })
})

describe("a Size", () => {
  // Of a part 100 by 50.
  const cases: ReadonlyArray<readonly [string, Rules, expected: Sheet.At, free?: boolean]> = [
    ["leaves a part no rule names as it is", [size({ width: 200 }, "b")], [100, 50]],
    ["keeps the shape under a width", [size({ width: 200 })], [200, 100]],
    ["keeps the shape under a height", [size({ height: 25 })], [50, 25]],
    ["keeps the other side when the sides are free", [size({ width: 200 })], [200, 50], true],
    ["keeps the other side when the sides are free, for a height", [size({ height: 25 })], [100, 25], true],
    ["sets both sides", [size({ width: 30, height: 70 })], [30, 70]],
    ["makes the height of the width by an aspect", [size({ width: 90, aspect: 3 })], [90, 30]],
    ["makes the height of the part's own width by an aspect alone", [size({ aspect: 4 })], [100, 25]],
    ["takes a height over an aspect", [size({ height: 70, aspect: 4 })], [140, 70]],
    ["passes an aspect of 0 over", [size({ aspect: 0 })], [100, 50]],
    ["widens a part to its least width", [size({ minWidth: 150 })], [150, 50]],
    ["leaves a part that is wider than its least width", [size({ minWidth: 80 })], [100, 50]],
    ["makes an aspect's height of the least width", [size({ minWidth: 150, aspect: 3 })], [150, 50]],
    ["is over the one before it", [size({ width: 200 }), size({ width: 300 })], [300, 150]],
    ["adds to the one before it what that left out", [size({ width: 200 }), size({ height: 10 })], [200, 10]],
    ["drops the least width before it with a width", [size({ minWidth: 150 }), size({ width: 120 })], [120, 60]],
    ["keeps the largest of two least widths", [size({ minWidth: 150 }), size({ minWidth: 130 })], [150, 50]],
    ["widens the width before it to its least", [size({ width: 120, height: 9 }), size({ minWidth: 150 })], [150, 9]],
    ["makes the height before it anew by an aspect", [size({ height: 9 }), size({ aspect: 2 })], [100, 50]],
    ["keeps the height before it where it says none", [size({ height: 9 }), size({ width: 70 })], [70, 9]]
  ]
  for (const [name, rules, expected, free] of cases) {
    it(name, () => {
      const s = sheet(model, { honors: ["Size"], rules })
      expect(s.size("items/a", [100, 50], undefined, free)).toEqual(expected)
    })
  }

  it("is held to what the drawing can take, a width to a most of its own", () => {
    const at = (fields: Fields<"Size">) => {
      const s = sheet(model, { honors: ["Size"], rules: [size(fields)] })
      return s.size("items/a", [100, 50], [20, 400, 300], true)
    }
    expect([at({ width: 350, height: 350 }), at({ width: 5, height: 500 }), at({ height: 5 })]).toEqual([
      [300, 350],
      [20, 400],
      [100, 20]
    ])
  })

  it("is held to 4000 where the drawing says no most", () => {
    const s = sheet(model, { honors: ["Size"], rules: [size({ width: 5000, height: 4000 })] })
    expect(s.size("items/a", [100, 50])).toEqual([4000, 4000])
  })

  it("makes a height by an aspect of the width that is drawn, not of the one asked", () => {
    const s = sheet(model, { honors: ["Size"], rules: [size({ width: 900, aspect: 3 })] })
    expect(s.size("items/a", [100, 50], [0, 400, 300])).toEqual([300, 100])
  })

  it.effect("says which rule asks for too much, once each", () =>
    Effect.gen(function*() {
      const found = yield* lines(
        [size({ height: 500 }), size({ width: 350 })],
        { honors: ["Size"] },
        (s) => {
          s.size("items/a", [100, 50], [20, 400, 300])
          s.size("items/a", [100, 50], [20, 400, 300])
        }
      )
      expect(found).toEqual([
        ["unmet", "/layout/rules/1", "the Size rule is not met: 350 is held to 300"],
        ["unmet", "/layout/rules/0", "the Size rule is not met: 500 is held to 400"]
      ])
    }))

  it.effect("is told when the other side is too long for its shape", () =>
    Effect.gen(function*() {
      const found = yield* lines(
        [nudge({ dx: 1 }), size({ height: 300 })],
        { honors: ["Size"] },
        (s) => {
          s.nudge("items/a")
          // 600 across for a shape twice as wide as high.
          expect(s.size("items/a", [100, 50], [0, 400])).toEqual([400, 300])
        }
      )
      expect(found).toEqual([["unmet", "/layout/rules/1", "the Size rule is not met: 600 is held to 400"]])
    }))
})

describe("a Gap", () => {
  it("is the room between the two it names, the largest where several do", () => {
    const s = sheet(model, { honors: ["Gap"], rules: [gap("a", "b", 30), gap("a", "b", 50), gap("b", "c", 90)] })
    expect([s.gap("items/a", "items/b", 7), s.gap("items/b", "items/c", 7), s.gap("items/a", "items/c", 7)]).toEqual([
      50,
      90,
      7
    ])
  })

  it.effect("is 0 to 100 em, and says when it is held there", () =>
    Effect.gen(function*() {
      const found = yield* lines([gap("a", "b", -5), gap("b", "c", 2000)], { honors: ["Gap"] }, (s) => {
        expect([s.gap("items/a", "items/b", 7), s.gap("items/b", "items/c", 7)]).toEqual([0, 1400])
      })
      expect(Array.map(found, ([, at, message]) => [at, message])).toEqual([
        ["/layout/rules/0", "the Gap rule is not met: -5 is held to 0"],
        ["/layout/rules/1", "the Gap rule is not met: 2000 is held to 1400"]
      ])
    }))
})

describe("an Order", () => {
  // By value it is c, b, a, and by label b, c, a.
  const list = [
    { part: "items/a", label: "pear", value: 2 },
    { part: "items/b", label: "Apple", value: 5 },
    { part: "items/c", label: "fig", value: 9 }
  ]
  const ordered = (...rules: Rules) =>
    Array.map(sheet(model, { honors: ["Order"], rules }).order(list), (a) => String.takeRight(a.part, 1))

  it("leaves a list as it is with no rule", () => {
    expect(ordered()).toEqual(["a", "b", "c"])
  })

  it("sorts by value, the largest first", () => {
    expect(ordered({ _tag: "Order", targets: ["a"], by: "value" })).toEqual(["c", "b", "a"])
  })

  it("sorts by label as a reader would", () => {
    expect(ordered({ _tag: "Order", targets: ["a"], by: "label" })).toEqual(["b", "c", "a"])
  })

  it("puts those it names first, as it names them, and the rest after as they were", () => {
    expect(ordered({ _tag: "Order", targets: ["c"] })).toEqual(["c", "a", "b"])
    expect(ordered({ _tag: "Order", targets: ["c", "b"] })).toEqual(["c", "b", "a"])
  })

  it("is over the one before it", () => {
    expect(ordered({ _tag: "Order", targets: ["a"], by: "label" }, { _tag: "Order", targets: ["a"], by: "value" }))
      .toEqual(["c", "b", "a"])
  })

  it("follows the one before it", () => {
    expect(ordered({ _tag: "Order", targets: ["a"], by: "value" }, { _tag: "Order", targets: ["a"] })).toEqual([
      "a",
      "c",
      "b"
    ])
  })
})

describe("what is said of a rule that is not kept", () => {
  const all: Rules = [size({ width: 9 }), nudge({ dx: 1 })]

  it.effect("names the rules this type does honour, a Nudge always one", () =>
    Effect.gen(function*() {
      const none = yield* lines(all, {}, (s) => s.nudge("items/a"))
      expect(none).toEqual([
        ["unhonored", "/layout/rules/0", "the Size rule is not honoured: this form of a toy honours Nudge"]
      ])
      const some = yield* lines(all, { honors: ["Gap", "Order"] }, (s) => s.nudge("items/a"))
      expect(some[0]?.[2]).toBe("the Size rule is not honoured: this form of a toy honours Nudge, Gap, Order")
    }))

  it.effect("gives the reason of a type that honours none, not even a Nudge", () =>
    Effect.gen(function*() {
      const found = yield* lines(all, { honors: "its bits are where they are" }, (s) => {
        expect(s.nudge("items/a")).toEqual([0, 0])
      })
      expect(Array.map(found, ([code, at]) => [code, at])).toEqual([
        ["unhonored", "/layout/rules/0"],
        ["unhonored", "/layout/rules/1"]
      ])
      expect(found[0]?.[2]).toBe("a toy places its parts itself and honours no Size rule: its bits are where they are")
    }))

  it.effect("says a rule that names no part, and one that changes nothing", () =>
    Effect.gen(function*() {
      const found = yield* lines([nudge({ dx: 1 }, "zebra"), size({ width: 9 }, "a")], { honors: ["Size"] })
      expect(found).toEqual([
        ["unmet", "/layout/rules/0", "the Nudge rule is not met: it names no part"],
        ["unmet", "/layout/rules/1", "the Size rule is not met: it names nothing it can change here"]
      ])
    }))

  it.effect("says a name that is no part beside the others, for whom the rule holds", () =>
    Effect.gen(function*() {
      const found = yield* lines([nudge({ dx: 1 }, "a", "zebra")], {}, (s) => {
        expect(s.nudge("items/a")).toEqual([14, 0])
      })
      expect(Array.map(found, ([code]) => code)).toEqual(["dangling-ref"])
    }))

  it.effect("says nothing of a name of the drawing's own, of the type or of the title", () =>
    Effect.gen(function*() {
      const rules = [nudge({ dx: 1 }, "a", "plot"), nudge({ dx: 1 }, "toy"), nudge({ dx: 1 }, "title")]
      const found = yield* lines(rules, { names: ["plot"] }, (s) => {
        expect(Array.map(["items/a", "plot", "toy"], (name) => s.nudge(name)[0])).toEqual([14, 14, 14])
      })
      expect(found).toEqual([])
    }))

  it.effect("takes the rule out to mend it", () =>
    Effect.gen(function*() {
      const [problem] = yield* said([size({ width: 9 })], {})
      expect(problem?.fix).toEqual([{ op: "remove", path: "/layout/rules/0" }])
    }))

  it.effect("is one thing for each rule, the first a drawing says", () =>
    Effect.gen(function*() {
      const rules = [size({ width: 9 }), size({ width: 9 }, "b")]
      const found = yield* lines(rules, { honors: ["Size"] }, (s) => {
        for (const why of ["the first why", "the second why"]) s.unmet(rules[0] ?? size({}), why)
        s.unmet(rules[1] ?? size({}), "its own why")
      })
      expect(found).toEqual([
        ["unmet", "/layout/rules/0", "the Size rule is not met: the first why"],
        ["unmet", "/layout/rules/1", "the Size rule is not met: its own why"]
      ])
    }))

  it.effect("says an engine the type does not have, and takes it out", () =>
    Effect.gen(function*() {
      const found = yield* said([], { settings: { engine: "layered" }, engines: ["rows", "spiral"] })
      expect(Array.map(found, (p) => [p.code, p.at, p.message, p.fix])).toEqual([
        ["unknown-engine", "/layout/engine", "a toy has its own layout, not layered", [
          { op: "remove", path: "/layout/engine" }
        ]]
      ])
      expect(yield* said([], { settings: { engine: "spiral" }, engines: ["rows", "spiral"] })).toEqual([])
    }))

  it.effect("says a setting that does nothing in the type, and takes it out", () =>
    Effect.gen(function*() {
      const settings: Layout.Settings = { spacing: { node: 9 }, routes: "straight", edgeLabels: "notes" }
      const found = yield* said([], { settings, takes: ["routes"] })
      expect(Array.map(found, (p) => [p.code, p.at, p.message, p.fix])).toEqual([
        ["unhonored", "/layout/spacing", "a toy places its parts itself: spacing does nothing", [
          { op: "remove", path: "/layout/spacing" }
        ]],
        ["unhonored", "/layout/edgeLabels", "a toy places its parts itself: edgeLabels does nothing", [
          { op: "remove", path: "/layout/edgeLabels" }
        ]]
      ])
      expect(yield* said([], { settings, takes: ["spacing", "routes", "edgeLabels"] })).toEqual([])
    }))
})

describe("tracks solved as the author's rules have them", () => {
  // Three items on lines of their own, each 20 wide after its line and 10 high, 5 between.
  const solved = (rules: Rules, nudged?: boolean) => {
    const s = sheet(model, { honors: ["Order", "Size", "Gap"], rules })
    const parts = ["items/a", "items/b", "items/c"]
    const at = s.solve(
      { x: parts, y: ["row"], gap: { x: 5, y: 5 } },
      Array.map(
        parts,
        (id) => ({ id, x: { on: id, side: "after" }, y: { on: "row", side: "after" }, width: 20, height: 10 })
      ),
      nudged
    )
    return { s, at, lefts: Array.map(parts, (id) => at(id)[0]) }
  }

  it("gives each item's box, and an empty one for an item there is not", () => {
    const { at, lefts } = solved([])
    expect(lefts).toEqual([0, 25, 50])
    expect([at("items/b"), at("nobody")]).toEqual([[25, 0, 20, 10], [0, 0, 0, 0]])
  })

  it("takes the rules by the parts' ids", () => {
    // `c` first, then `a` 40 wide and nudged by an em, and 70 from `a` to `b`.
    const order: Layout.Rule = { _tag: "Order", targets: ["c", "a", "b"] }
    const { at, lefts } = solved([order, size({ width: 40 }), gap("a", "b", 70), nudge({ dx: 1 })])
    expect(lefts).toEqual([25 + 14, 95, 0])
    expect(at("items/a")[2]).toBe(40)
  })

  it("leaves a Nudge to a drawing that moves its parts itself", () => {
    const { lefts, s } = solved([nudge({ dx: 1 })], false)
    expect([lefts, s.nudge("items/a")]).toEqual([[0, 25, 50], [14, 0]])
  })

  it.effect("says what tracks can not do with a rule", () =>
    Effect.gen(function*() {
      const rules: Rules = [gap("b", "a", 9), { _tag: "Order", targets: ["a"], by: "value" }]
      const scene = yield* solved(rules).s.done()
      expect(Array.map(scene.layout ?? [], (p) => [p.code, p.at, p.message])).toEqual([
        ["unhonored", "/layout/rules/1", "the Order rule is not one tracks honour"],
        ["unmet", "/layout/rules/0", "the Gap rule is not met: it names no parts it can use"]
      ])
    }))

  it.effect("says nothing of a rule tracks keep, though it changes nothing", () =>
    Effect.gen(function*() {
      const scene = yield* solved([size({ width: 20 })]).s.done()
      expect(scene.layout).toEqual([])
    }))
})

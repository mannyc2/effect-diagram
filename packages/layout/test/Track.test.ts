/** Track: lines as far apart as their items need, and the rules a track type honours (Order, Size, Gap, Nudge). */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Track from "@effect-diagram/layout/Track"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"

// Three lifelines with heads 80 px wide, and a message from the first to the third under them.
const tracks: Track.Tracks = { x: ["alice", "bob", "carol"], y: ["head", "m1"], gap: { x: 20, y: 10 } }
const items: ReadonlyArray<Track.Item> = [
  ...Array.map(["alice", "bob", "carol"], (id) => ({ id, x: { on: id }, y: { on: "head" }, width: 80, height: 30 })),
  { id: "m1", x: { from: "alice", to: "carol" }, y: { on: "m1" }, width: 400, height: 14 }
]

describe("Track.solve", () => {
  it("puts each line as far along as its items need", () => {
    const solved = Track.solve(tracks, items)
    expect(solved.lines.x.get("alice")).toBe(40)
    // The message is 400 wide, so the two gaps it spans widen evenly to 200 each.
    expect(solved.lines.x.get("bob")).toBe(240)
    expect(solved.lines.x.get("carol")).toBe(440)
    expect(solved.boxes.get("bob")).toEqual({ x: 200, y: 0, width: 80, height: 30 })
    expect(solved.width).toBe(480)
    expect(solved.unhonored).toEqual([])
    expect(solved.unmet).toEqual([])
  })

  it("reorders lines, widens them with Size and Gap, and reads targets through `names`", () => {
    const rules: ReadonlyArray<Layout.Rule> = [
      { _tag: "Order", targets: { ids: ["people/carol", "people/alice"] } },
      { _tag: "Size", targets: ["people/bob"], width: 120 },
      { _tag: "Gap", from: "people/head", to: "people/m1", axis: "y", min: 100 }
    ]
    const names = (t: Layout.Targets) =>
      Array.map("length" in t ? t : t.ids ?? [], (id) => String.replace(id, "people/", ""))
    const solved = Track.solve(tracks, items, rules, { names })
    expect([...solved.lines.x.keys()]).toEqual(["carol", "bob", "alice"])
    expect(solved.boxes.get("bob")?.width).toBe(120)
    expect(solved.lines.y.get("m1")).toBe(115)
  })

  it("nudges in em: a line moves with the items on it, an item that is no line moves itself", () => {
    const rules: ReadonlyArray<Layout.Rule> = [
      { _tag: "Nudge", targets: ["bob"], dx: 1 },
      { _tag: "Nudge", targets: ["m1"], dy: 0.5 }
    ]
    const plain = Track.solve(tracks, items)
    const solved = Track.solve(tracks, items, rules, { em: 10 })
    expect(solved.lines.x.get("bob")).toBe((plain.lines.x.get("bob") ?? 0) + 10)
    expect(solved.boxes.get("bob")?.x).toBe((plain.boxes.get("bob")?.x ?? 0) + 10)
    expect(solved.lines.y.get("m1")).toBe((plain.lines.y.get("m1") ?? 0) + 5)
    expect(solved.boxes.get("m1")?.y).toBe((plain.boxes.get("m1")?.y ?? 0) + 5)
    expect(solved.boxes.get("alice")).toEqual(plain.boxes.get("alice"))
  })

  it("returns rules it does not honour, and rules that name nothing, with their indices", () => {
    const rules: ReadonlyArray<Layout.Rule> = [
      { _tag: "Align", targets: ["alice", "bob"], axis: "y" },
      { _tag: "Size", targets: ["nobody"], width: 10 },
      { _tag: "Gap", from: "carol", to: "alice", axis: "x", min: 10 },
      { _tag: "Order", targets: ["bob", "alice"], by: "priority" }
    ]
    const solved = Track.solve(tracks, items, rules)
    expect(solved.unhonored).toEqual([{ rule: rules[0], index: 0 }, { rule: rules[3], index: 3 }])
    expect(solved.unmet).toEqual([{ rule: rules[1], index: 1 }, { rule: rules[2], index: 2 }])
  })

  it("applies Order before Gap, merges/clamps Size, nudges spans & shared names, and breaks place() ties", () => {
    // Gap listed before Order still sees the reordered line indices.
    const gapBeforeOrder = Track.solve(tracks, items, [
      { _tag: "Gap", from: "carol", to: "alice", axis: "x", min: 500 },
      { _tag: "Order", targets: ["carol", "alice"], axis: "flow" }
    ])
    expect(gapBeforeOrder.unmet).toEqual([])
    expect((gapBeforeOrder.lines.x.get("alice") ?? 0) - (gapBeforeOrder.lines.x.get("carol") ?? 0))
      .toBeGreaterThanOrEqual(
        500
      )
    // Order.axis "across" reorders y when flow is x (default).
    const orderY = Track.solve(tracks, items, [{ _tag: "Order", targets: ["m1", "head"], axis: "across" }])
    expect([...orderY.lines.y.keys()]).toEqual(["m1", "head"])
    // Size rules merge width + height and clamp to [0, 65536].
    const sized = Track.solve(tracks, items, [
      { _tag: "Size", targets: ["bob"], width: 120 },
      { _tag: "Size", targets: ["bob"], height: 999_999 }
    ])
    expect(sized.boxes.get("bob")).toMatchObject({ width: 120, height: 65536 })
    // Nudge updates spanning item extent, refreshes width, dedupes duplicate targets, and shifts shared line+item names.
    const spanItems: ReadonlyArray<Track.Item> = [
      ...items.slice(0, 3),
      { id: "m1", x: { from: "alice", to: "carol", align: "stretch" }, y: { on: "m1" }, width: 400, height: 14 },
      { id: "m2", x: { from: "alice", to: "carol", align: "center" }, y: { on: "m1" }, width: 100, height: 14 }
    ]
    const plain = Track.solve(tracks, spanItems)
    const nudged = Track.solve(tracks, spanItems, [{ _tag: "Nudge", targets: ["carol", "carol"], dx: 5, dy: 2 }], {
      em: 10
    })
    expect(nudged.boxes.get("m1")?.width).toBe((plain.boxes.get("m1")?.width ?? 0) + 50)
    expect(nudged.boxes.get("m2")?.x).toBe((plain.boxes.get("m2")?.x ?? 0) + 25)
    expect(nudged.width).toBe(plain.width + 50)
    expect(nudged.boxes.get("carol")?.y).toBe((plain.boxes.get("carol")?.y ?? 0) + 20)
    // place() tie-break: wider span (0..2, 200) before shorter right-aligned span (1..2, 150) avoids overshooting to 250.
    const tied = Track.solve(
      { x: ["a", "b", "c"], y: ["r"], gap: { x: 0, y: 0 } },
      [
        { id: "s1", x: { from: "a", to: "c" }, y: { on: "r" }, width: 200, height: 10 },
        { id: "s2", x: { from: "b", to: "c" }, y: { on: "r" }, width: 150, height: 10 }
      ]
    )
    expect(tied.lines.x.get("c")).toBe(200)
    // Unplaced item (unknown line) reports unmet; negative/NaN Gap rules report unmet without NaN output.
    const unplaced = Track.solve(
      { x: ["a", "b"], y: ["r"], gap: { x: NaN, y: -5 } },
      [{ id: "ghost", x: { on: "missing" }, y: { on: "r" }, width: 10, height: 10 }],
      [
        { _tag: "Nudge", targets: ["ghost"], dx: 1 },
        { _tag: "Gap", from: "a", to: "b", axis: "x", min: NaN },
        { _tag: "Gap", from: "a", to: "b", axis: "x", min: -10 }
      ]
    )
    expect(Array.map(unplaced.unmet, (u) => u.index)).toEqual([0, 1, 2])
    expect(Number.isFinite(unplaced.width)).toBe(true)
  })
})

describe("Size: one precedence for the engines and Track.solve", () => {
  // Each case: rules on one part 100 x 30, and the size both paths give it.
  const cases: ReadonlyArray<readonly [string, ReadonlyArray<Layout.Rule>, { width: number; height: number }]> = [
    // Within a rule an explicit height wins over an aspect (the engines once took the aspect: 120 / 2 = 60).
    ["height over aspect", [{ _tag: "Size", targets: ["bob"], width: 120, height: 40, aspect: 2 }], {
      width: 120,
      height: 40
    }],
    // Without a height the aspect makes it from the rule's width: 120 / 4.
    ["aspect from width", [{ _tag: "Size", targets: ["bob"], width: 120, aspect: 4 }], { width: 120, height: 30 }],
    // Rules apply in turn, a later one winning: a height after an aspect, and an aspect (100 / 5) after a height.
    ["later height", [{ _tag: "Size", targets: ["bob"], aspect: 2 }, { _tag: "Size", targets: ["bob"], height: 50 }], {
      width: 100,
      height: 50
    }],
    ["later aspect", [{ _tag: "Size", targets: ["bob"], height: 50 }, { _tag: "Size", targets: ["bob"], aspect: 5 }], {
      width: 100,
      height: 20
    }],
    // minWidth raises the rule's width; a later smaller width wins over an earlier minWidth (Track once kept the floor).
    ["minWidth then width", [{ _tag: "Size", targets: ["bob"], minWidth: 150 }, {
      _tag: "Size",
      targets: ["bob"],
      width: 80
    }], { width: 80, height: 30 }]
  ]

  it("gives the same size on both paths, case by case", () => {
    const graph: Layout.Graph = {
      direction: "TB",
      nodes: [{ id: "bob", width: 100, height: 30 }],
      edges: [],
      groups: [],
      rules: []
    }
    const tracked: ReadonlyArray<Track.Item> = [{
      id: "bob",
      x: { on: "bob" },
      y: { on: "head" },
      width: 100,
      height: 30
    }]
    for (const [name, rules, want] of cases) {
      const engines = Layout.sizes({ ...graph, rules }, Layout.nodeIndex(graph))
      expect([name, engines.w[0], engines.h[0]]).toEqual([name, want.width, want.height])
      const box = Track.solve(tracks, tracked, rules).boxes.get("bob")
      expect([name, box?.width, box?.height]).toEqual([name, want.width, want.height])
    }
  })
})

describe("where an item sits, and how far apart that puts the lines", () => {
  /** Three lines 20 px apart at the least, one item `length` long on them. */
  const solve = (span: Track.Span, length: number, along: "x" | "y") => {
    const names = ["a", "b", "c"]
    const other = { on: "r" }
    const solved = along === "x"
      ? Track.solve({ x: names, y: ["r"], gap: { x: 20, y: 0 } }, [{
        id: "it",
        x: span,
        y: other,
        width: length,
        height: 10
      }])
      : Track.solve({ x: ["r"], y: names, gap: { x: 0, y: 20 } }, [{
        id: "it",
        x: other,
        y: span,
        width: 10,
        height: length
      }])
    const { height = NaN, width = NaN, x = NaN, y = NaN } = solved.boxes.get("it") ?? {}
    return {
      lines: [...solved.lines[along].values()],
      box: along === "x" ? [x, width] : [y, height],
      reach: along === "x" ? solved.width : solved.height
    }
  }
  const cases: ReadonlyArray<readonly [string, Track.Span, number, ReturnType<typeof solve>]> = [
    ["on a line, its middle there", { on: "b" }, 40, { lines: [0, 40, 80], box: [20, 40], reach: 80 }],
    ["after a line, starting there", { on: "a", side: "after" }, 40, { lines: [0, 60, 80], box: [0, 40], reach: 80 }],
    ["after a line, by a gap", { on: "a", side: "after", gap: 5 }, 40, { lines: [0, 65, 85], box: [5, 40], reach: 85 }],
    ["after the last line", { on: "c", side: "after" }, 40, { lines: [0, 20, 40], box: [40, 40], reach: 80 }],
    ["before a line, ending there", { on: "c", side: "before" }, 40, { lines: [0, 20, 80], box: [40, 40], reach: 80 }],
    ["before the first line, by a gap", { on: "a", side: "before", gap: 5 }, 40, {
      lines: [45, 65, 85],
      box: [0, 40],
      reach: 85
    }],
    ["from the first of two lines", { from: "a", to: "c" }, 10, { lines: [0, 20, 40], box: [0, 10], reach: 40 }],
    ["at the start of two lines", { from: "a", to: "c", align: "start" }, 10, {
      lines: [0, 20, 40],
      box: [0, 10],
      reach: 40
    }],
    ["midway between two lines", { from: "a", to: "c", align: "center" }, 10, {
      lines: [0, 20, 40],
      box: [15, 10],
      reach: 40
    }],
    ["at the end of two lines", { from: "a", to: "c", align: "end" }, 10, {
      lines: [0, 20, 40],
      box: [30, 10],
      reach: 40
    }],
    ["stretched from one line to another", { from: "a", to: "c", align: "stretch" }, 10, {
      lines: [0, 20, 40],
      box: [0, 40],
      reach: 40
    }],
    ["between two lines named the later first", { from: "c", to: "a", align: "end" }, 10, {
      lines: [0, 20, 40],
      box: [30, 10],
      reach: 40
    }],
    // 60 px short over two steps, 30 each; and 30 short over one, which moves the line after it on by as much.
    ["between two lines too near for it, which widen evenly", { from: "a", to: "c" }, 100, {
      lines: [0, 50, 100],
      box: [0, 100],
      reach: 100
    }],
    ["between the first two, too near for it", { from: "a", to: "b" }, 50, {
      lines: [0, 50, 70],
      box: [0, 50],
      reach: 70
    }],
    ["from a line to itself as on it", { from: "b", to: "b" }, 40, { lines: [0, 40, 80], box: [20, 40], reach: 80 }]
  ]
  for (const [name, span, length, want] of cases) {
    it(`puts one ${name}`, () => {
      expect(solve(span, length, "x")).toEqual(want)
      expect(solve(span, length, "y"), "down").toEqual(want)
    })
  }

  it("takes the most that two items on neighbouring lines need, not their sum", () => {
    const { lines } = Track.solve({ x: ["a", "b"], y: ["r", "s"], gap: { x: 20, y: 0 } }, [
      { id: "wide", x: { on: "a" }, y: { on: "r" }, width: 100, height: 10 },
      { id: "small", x: { on: "a" }, y: { on: "s" }, width: 40, height: 10 },
      { id: "next", x: { on: "b" }, y: { on: "r" }, width: 60, height: 10 }
    ])
    // Half of 100, the gap, half of 60.
    expect([...lines.x.values()]).toEqual([50, 50 + 50 + 20 + 30])
  })

  it("leaves an item out that names a line which is not there, and keeps the rest", () => {
    const item = (id: string, x: Track.Span, y: Track.Span): Track.Item => ({ id, x, y, width: 40, height: 10 })
    const { boxes, width } = Track.solve({ x: ["a", "b"], y: ["r"], gap: { x: 20, y: 0 } }, [
      item("one", { on: "a" }, { on: "r" }),
      item("across", { on: "none" }, { on: "r" }),
      item("down", { on: "a" }, { on: "none" }),
      item("from", { from: "none", to: "b" }, { on: "r" }),
      item("to", { from: "a", to: "none" }, { on: "r" })
    ])
    expect([...boxes.keys()]).toEqual(["one"])
    expect(width).toBe(20 + 20 + 20)
  })

  it("is nothing without a line, and has each line once", () => {
    const none = Track.solve({ x: [], y: [], gap: { x: 20, y: 10 } }, [])
    expect([none.width, none.height, none.lines.x.size, none.boxes.size]).toEqual([0, 0, 0, 0])
    const twice = Track.solve({ x: ["a", "b", "a"], y: ["r"], gap: { x: 20, y: 10 } }, [])
    expect([...twice.lines.x.entries()]).toEqual([["a", 0], ["b", 20]])
  })
})

describe("the rules of a track, one by one", () => {
  // Lines at 0, 20 and 40 across and at 0 and 10 down, and one item of 10 by 6 on the first of each.
  const plain: Track.Tracks = { x: ["a", "b", "c"], y: ["r", "s"], gap: { x: 20, y: 10 } }
  const one: Track.Item = {
    id: "it",
    x: { on: "a", side: "after" },
    y: { on: "r", side: "after" },
    width: 10,
    height: 6
  }
  const solve = (rules: ReadonlyArray<Layout.Rule>, options?: Track.Options) =>
    Track.solve(plain, [one], rules, options)
  const across = (solved: Track.Solved) => [...solved.lines.x.entries()]

  it("moves by 16 px an em unless told, along the axis named alone, and adds up two moves", () => {
    const move = (dx?: number, dy?: number): Layout.Rule => ({
      _tag: "Nudge",
      targets: ["it"],
      ...(dx !== undefined && { dx }),
      ...(dy !== undefined && { dy })
    })
    const box = (rules: ReadonlyArray<Layout.Rule>, em?: number) => {
      const { x, y } = solve(rules, { em }).boxes.get("it") ?? {}
      return [x, y]
    }
    expect(box([move(1)])).toEqual([16, 0])
    expect(box([move(undefined, 2)])).toEqual([0, 32])
    expect(box([move(1), move(2, 1)])).toEqual([48, 16])
    // An em that is no number is as none given.
    expect(box([move(1)], NaN)).toEqual([16, 0])
    expect(box([move(1)], 10)).toEqual([10, 0])
  })

  it("reaches as far as its lines and items do once something moved, on either axis", () => {
    const far = solve([{ _tag: "Nudge", targets: ["it"], dx: 10, dy: 5 }], { em: 10 })
    expect([far.width, far.height]).toEqual([100 + 10, 50 + 6])
    // The first item needs 10 px, so the lines are at 0, 30 and 50; the last moves back to 40.
    const back = solve([{ _tag: "Nudge", targets: ["c"], dx: -1 }], { em: 10 })
    expect([across(back), back.width]).toEqual([[["a", 0], ["b", 30], ["c", 40]], 40])
  })

  it("keeps a Gap between any two lines, evenly over the lines between, and one it already has", () => {
    const gap = (from: string, to: string, min: number): Layout.Rule => ({ _tag: "Gap", from, to, axis: "x", min })
    expect(across(solve([gap("a", "c", 150)]))).toEqual([["a", 0], ["b", 80], ["c", 150]])
    const kept = solve([gap("a", "b", 30), gap("b", "c", 0)])
    expect([across(kept), kept.unmet]).toEqual([[["a", 0], ["b", 30], ["c", 50]], []])
  })

  it("orders the lines of the axis asked for, and of both when none is", () => {
    const both: Track.Tracks = { x: ["a", "b"], y: ["a", "b"], gap: { x: 20, y: 10 } }
    const order = (axis?: "flow" | "across"): Layout.Rule => ({
      _tag: "Order",
      targets: ["b", "a"],
      ...(axis && { axis })
    })
    const lines = (rule: Layout.Rule, options?: Track.Options) => {
      const { lines } = Track.solve(both, [], [rule], options)
      return [Array.join(lines.x.keys(), ""), Array.join(lines.y.keys(), "")]
    }
    expect(lines(order("flow"))).toEqual(["ba", "ab"])
    expect(lines(order("across"))).toEqual(["ab", "ba"])
    expect(lines(order())).toEqual(["ba", "ba"])
    expect(lines(order("flow"), { flow: "y" })).toEqual(["ab", "ba"])
  })

  it("says an Order that names fewer than two lines is not met, and a line it is not told of keeps its place", () => {
    const order = (targets: ReadonlyArray<string>): Layout.Rule => ({ _tag: "Order", targets, axis: "flow" })
    expect(Array.map(solve([order(["a", "nobody"]), order(["a", "a"])]).unmet, (u) => u.index)).toEqual([0, 1])
    expect(Array.map(across(solve([order(["c", "a"])])), ([name]) => name)).toEqual(["c", "b", "a"])
  })
})

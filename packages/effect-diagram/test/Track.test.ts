/** Track: lines as far apart as their items need, and the rules a track type honours (Order, Size, Gap, Nudge). */
import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import * as Track from "effect-diagram/Track"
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

/** Track: lines as far apart as their items need, and the rules a track type honours (Order, Size, Gap, Nudge). */
import { describe, expect, it } from "@effect/vitest"
import type * as Layout from "effect-diagram/Layout"
import * as Track from "effect-diagram/Track"

// Three lifelines with heads 80 px wide, and a message from the first to the third under them.
const tracks: Track.Tracks = { x: ["alice", "bob", "carol"], y: ["head", "m1"], gap: { x: 20, y: 10 } }
const items: ReadonlyArray<Track.Item> = [
  ...["alice", "bob", "carol"].map((id) => ({ id, x: { on: id }, y: { on: "head" }, width: 80, height: 30 })),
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
    const names = (t: Layout.Targets) => ("length" in t ? t : t.ids ?? []).map((id) => id.replace("people/", ""))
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
})

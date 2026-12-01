import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Motion, Picture, Type } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Score } from "effect-diagram/score"
import { Cynefin, Flowchart, Kanban } from "effect-diagram/types"

// A drag performed (REWRITE.md at f57f40e5a, step 7: "a drag performed"): a reader's press on a part and moves along a straight
// path to where the part is in the choice its label names, each move `Drag.move`'s, as a score's Drag cue plays it.

/** A flow of four boxes, one of them in a group, as test/Choices.test.ts has it. */
const flow = Flowchart.make({
  title: "Labels",
  layout: { type: "flow", direction: "right" },
  groups: { money: { label: "Money" } },
  nodes: { a: { label: "Shipper" }, b: { label: "Site" }, c: { label: "USPS" }, d: { label: "Bank", group: "money" } },
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "a", to: "d" }]
})
const rules = Drag.of(Flowchart)
const draw = (state: Flowchart.Model) => Type.still(Flowchart.type, state)

describe("a drag performed", () => {
  it("presses a part at its middle and moves it in even steps to its middle in the choice, landing on the choice", () => {
    const { choices } = Drag.choices(rules, flow, "node:b", draw)
    const choice = choices[0]
    if (choice === undefined) throw new Error("no choice")
    const performed = Result.getOrThrow(Drag.perform(rules, flow, "node:b", choice.label, { draw, steps: 6 }))
    expect([performed.pointer.length, performed.previews.length, performed.lands]).toEqual([7, 7, true])
    expect(performed.drop).toEqual(choice.state)
    const middle = (picture: Mark.Picture) => {
      const mark = picture.marks.find((each) => each.id === "node:b")
      return mark === undefined ? undefined : Drag.grabIn(mark, { x: 0.5, y: 0.5 })
    }
    expect(performed.pointer[0]).toEqual(middle(draw(flow)))
    expect(performed.pointer.at(-1)).toEqual(middle(choice.picture))
    // Each step moves the pointer as far as the last.
    const gaps = performed.pointer.slice(1).map((point, at) => Math.hypot(point.x - (performed.pointer[at]?.x ?? 0), point.y - (performed.pointer[at]?.y ?? 0)))
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0] ?? 0, 6)
    // The press shows the part where it was, and the last step where the choice has it: a drag of fixed states shows
    // the one nearest the pointer, so the part goes over when the pointer is nearer its new place.
    const at = (picture: Mark.Picture | undefined) => {
      const mark = picture?.marks.find((each) => each.id === "node:b")
      return mark === undefined ? undefined : Mark.middle(mark)
    }
    expect(at(performed.previews[0])).toEqual(at(draw(flow)))
    expect(at(performed.previews.at(-1))).toEqual(at(choice.picture))
  })

  it("lands a kanban card in another column, by the label its choice has", () => {
    const board = Kanban.make({ title: "Work", columns: [{ id: "todo", label: "Todo", cards: [{ id: "a", label: "Write" }, { id: "b", label: "Test" }] }, { id: "done", label: "Done", cards: [{ id: "c", label: "Ship" }] }] })
    const performed = Result.getOrThrow(Drag.perform(Drag.of(Kanban), board, "card:a", "Into “Done”, last"))
    expect(performed.lands).toBe(true)
    expect(performed.drop.columns.map((column) => column.cards.map((card) => card.id))).toEqual([["b"], ["c", "a"]])
  })

  it("says why it can't: no such part, or no choice of that label, with the labels there are", () => {
    expect(Drag.perform(rules, flow, "node:zz", "Last")).toEqual(Result.fail({ part: false, labels: [] }))
    const missed = Drag.perform(rules, flow, "node:b", "Nowhere")
    expect(Result.isFailure(missed) && missed.failure.part && missed.failure.labels.length > 0).toBe(true)
  })

  it("finds a part in a choice that joins it elsewhere by its place in the model, though its id names what it joins", () => {
    const performed = Result.getOrThrow(Drag.perform(rules, flow, "edge:a>b", "To “USPS”", { draw }))
    // The choice moves the edge's end to USPS, where its id is edge:a>c, at the edge's same place in the model.
    expect(performed.choice.picture.marks.find((mark) => mark.id === "edge:a>c")?.of).toEqual(["edges", 0])
    // An edge's drag finds each of its states by the edge's id, which a choice that joins it elsewhere changes, so a
    // reader's pointer drops none of those: it drops the one choice that keeps the id, the edge last in the list.
    expect(performed.lands).toBe(false)
    expect(performed.drop.edges).toEqual([{ from: "b", to: "c" }, { from: "a", to: "d" }, { from: "a", to: "b" }])
  })

  it("finds a part moved to another list, whose id names the list, as the one part of its role the choice draws anew", () => {
    const field = Cynefin.make({ domains: { complicated: ["Expert review"], complex: ["Probe"] } })
    const cynefin = Drag.of(Cynefin)
    const into = Drag.choices(cynefin, field, "item:complicated:Expert review", (state) => Type.still(Cynefin.type, state)).choices.find((each) => each.label.startsWith("Into “complex”"))
    if (into === undefined) throw new Error("no choice into complex")
    // In the choice the item is item:complex:Expert review, at another place in the model.
    expect(into.picture.marks.some((mark) => mark.id === "item:complicated:Expert review")).toBe(false)
    const performed = Result.getOrThrow(Drag.perform(cynefin, field, "item:complicated:Expert review", into.label))
    const middle = (picture: Mark.Picture, id: string) => {
      const mark = picture.marks.find((each) => each.id === id)
      return mark === undefined ? undefined : Drag.grabIn(mark, { x: 0.5, y: 0.5 })
    }
    expect(performed.pointer.at(-1)).toEqual(middle(into.picture, "item:complex:Expert review"))
  })

  it("is played by a score where it misses, with a warning that the reader's drag drops another state", () => {
    const timeline = Score.resolve(Flowchart, Score.make("flowchart", flow, [{ _tag: "Drag", at: { ms: 0 }, part: "edge:a>b", to: "To “USPS”" }]), { drag: Drag.performer(rules) })
    expect(timeline.problems.map((each) => [each.code, each.severity, each.path])).toEqual([["cue-drag-misses", "warning", "/cues/0/to"]])
    expect(timeline.changes[0]?.after.model.edges[0]).toEqual({ from: "a", to: "c" })
  })

  it("is what a score's Drag cue plays, its press's drawing first and the choice's last", () => {
    const { choices } = Drag.choices(rules, flow, "node:b", draw)
    const label = choices[0]?.label ?? ""
    const timeline = Score.resolve(Flowchart, Score.make("flowchart", flow, [{ _tag: "Drag", at: { ms: 0 }, duration: 1200, part: "node:b", to: label }]), { drag: Drag.performer(rules) })
    expect(timeline.problems).toEqual([])
    const change = timeline.changes[0]
    expect(change?.previews?.length).toBe(13)
    expect(Score.frame(timeline, 0).picture).toEqual(change?.previews?.[0])
    expect(Score.frame(timeline, 1200).picture).toBe(change?.after.picture)
    expect(change?.after.model).toEqual(choices[0]?.state)
    // The reader's moves take the first 1,000 ms, the 13 steps' drawings evenly through it: 500 ms is the 7th, and
    // 1,000 ms times 13/24 halfway from it to the 8th.
    const [seventh, eighth, last] = [change?.previews?.[6], change?.previews?.[7], change?.previews?.[12]]
    if (seventh === undefined || eighth === undefined || last === undefined || change === undefined) throw new Error("no previews")
    expect(Score.frame(timeline, 500).picture).toEqual(seventh)
    expect(Score.frame(timeline, 1200 * (5 / 6) * (6.5 / 12)).picture).toEqual(Picture.lerp(seventh, eighth, 0.5))
    // Then the release: the last step's drawing settles into the drop's over the last 200 ms, eased as a board's
    // release is, so it is at rest a moment before the end.
    expect(Score.frame(timeline, 1000).picture).toEqual(last)
    expect(Score.frame(timeline, 1100).picture).toEqual(Motion.frame(Motion.plan(last, change.after.picture, { duration: 1, easing: "cubic-out" }), 0.5))
    const settled = Score.frame(timeline, 1199.4).picture
    for (const mark of change.after.picture.marks) {
      const box = Mark.bounds(settled.marks.find((each) => each.id === mark.id) ?? mark)
      expect(Math.abs(box.x - Mark.bounds(mark).x) + Math.abs(box.y - Mark.bounds(mark).y)).toBeLessThan(1e-3)
    }
  })
})

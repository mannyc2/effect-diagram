/**
 * The board's history as values (contract C4's `HistoryEntry`, `History`): ids only grow, trimming keeps the newest,
 * a mark is the id the next entry takes, and a squash batch merges only into its own entry while it is the newest.
 * Each step below is named by a letter; a merged step by its letters in order. The marks are checked against
 * `v2/p4-board`'s, which held an index (history.ts:20,30) that trimming moved.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { History } from "../../../board/src/internal/board/boardTypes.ts"
import * as Histories from "../../../board/src/internal/board/history.ts"

/** A model step named `name`: it sets `/name`, and its inverse clears it. */
const step = (name: string, target: "model" | "look" = "model"): Histories.Step => ({
  target,
  patch: [{ op: "replace", path: `/${name}`, value: name }],
  inverse: [{ op: "replace", path: `/${name}`, value: "" }],
  by: "user" as Board.Author
})

/** Each kept step by its letters, oldest first, and its id. */
const steps = (entries: History["done"]) =>
  Array.map(entries, (e) => `${Array.join(Array.map(e.patch, (op) => String.slice(op.path, 1)), "")}${e.id}`)

const recordAll = (h: History, names: ReadonlyArray<string>, cap: number): History =>
  Array.reduce(names, h, (acc, name) => Histories.record(acc, step(name), cap))

/** `v2/p4-board`'s marks: the number of steps done when the mark was set, an index into `done`. */
const byIndex: Histories.Marks = {
  mark: (h, name) => ({ ...h, marks: new Map(h.marks).set(name, h.done.length) }),
  since: (h, name) => Option.map(Option.fromUndefinedOr(h.marks.get(name)), (at) => Array.drop(h.done, at))
}

/** Three steps kept: a, b and c; a mark; d and e, which trim a and b. */
const trimmedPastAMark = (marks: Histories.Marks): History =>
  recordAll(marks.mark(recordAll(Histories.empty, ["a", "b", "c"], 3), "m"), ["d", "e"], 3)

describe("History", () => {
  it("gives each step the next id, clears the redo steps, and keeps the newest", () => {
    const h = recordAll(Histories.empty, ["a", "b", "c", "d", "e"], 3)
    expect(steps(h.done)).toEqual(["c2", "d3", "e4"])
    expect(h.next).toBe(5)
    expect(steps(recordAll(Histories.empty, ["a", "b"], 0).done)).toEqual([])
    expect(recordAll(Histories.empty, ["a", "b"], 0).next).toBe(2)
    expect([Histories.capOf(undefined), Histories.capOf(2.7), Histories.capOf(-4), Histories.capOf(Number.NaN)])
      .toEqual([100, 2, 0, 100])
  })

  it("squashes and bails to a mark by its id, whatever was trimmed before; p4's index named other steps", () => {
    // The mark is id 3 (d's). Since it: d and e, squashed into one step that keeps d's id.
    const h = trimmedPastAMark(Histories.byId)
    expect(h.marks.get("m")).toBe(3)
    expect(Option.map(Histories.byId.since(h, "m"), steps)).toEqual(Option.some(["d3", "e4"]))
    expect(steps(Histories.squashToMark(h, "m", Histories.byId).done)).toEqual(["c2", "de3"])
    // p4's mark is index 3, past the end of the three steps kept: nothing since it, so nothing squashed or bailed.
    const p4 = trimmedPastAMark(byIndex)
    expect(Option.map(byIndex.since(p4, "m"), steps)).toEqual(Option.some([]))
    expect(steps(Histories.squashToMark(p4, "m", byIndex).done)).toEqual(["c2", "d3", "e4"])
  })

  it("keeps a mark where it was when the steps before it are squashed", () => {
    // a, b; mark m1 (2); c; mark m2 (3); d. Squashing to m1 merges c and d; m2's step d is then inside c's.
    const before = Histories.byId.mark(recordAll(Histories.empty, ["a", "b"], 100), "m1")
    const h = recordAll(Histories.byId.mark(recordAll(before, ["c"], 100), "m2"), ["d"], 100)
    const squashed = Histories.squashToMark(h, "m1", Histories.byId)
    expect(steps(squashed.done)).toEqual(["a0", "b1", "cd2"])
    expect(Option.map(Histories.byId.since(squashed, "m2"), steps)).toEqual(Option.some([]))
    // A step after it is since m2 alone, and since m1 with c and d.
    const later = Histories.record(squashed, step("e"), 100)
    expect(Option.map(Histories.byId.since(later, "m2"), steps)).toEqual(Option.some(["e4"]))
    expect(Option.map(Histories.byId.since(later, "m1"), steps)).toEqual(Option.some(["cd2", "e4"]))
  })

  it("squashes each run of one target apart", () => {
    const h = Histories.byId.mark(Histories.empty, "m")
    const mixed = Array.reduce(
      [step("a"), step("b"), step("x", "look"), step("c")],
      h,
      (acc, s) => Histories.record(acc, s, 100)
    )
    const squashed = Histories.squashToMark(mixed, "m", Histories.byId)
    expect(steps(squashed.done)).toEqual(["ab0", "x2", "c3"])
    // Undone, a merged step puts back the later step first.
    expect(Option.map(Array.head(squashed.done), (e) => Array.map(e.inverse, (op) => op.path)))
      .toEqual(Option.some(["/b", "/a"]))
  })

  it("merges a squash batch's steps into its own step only while it is the newest", () => {
    const first = Histories.squash(Histories.empty, undefined, step("a"), 100)
    const into = Histories.newest(first)
    const second = Histories.squash(first, into, step("b"), 100)
    expect(steps(second.done)).toEqual(["ab0"])
    // Another fiber's step lands on top: the batch's next step is a step of its own, and the other stays its own.
    const other = Histories.record(second, step("x"), 100)
    expect(steps(Histories.squash(other, into, step("c"), 100).done)).toEqual(["ab0", "x1", "c2"])
  })

  it("moves an undone step to the redo steps with its id, and refuses one the history moved past", () => {
    const h = recordAll(Histories.empty, ["a", "b"], 100)
    const b = Option.getOrThrow(Array.last(h.done))
    const redo: Histories.Step = { ...step("b"), patch: [{ op: "replace", path: "/b", value: "again" }] }
    const after = Option.getOrThrow(Histories.undone(h, b, redo, 100))
    expect([steps(after.done), steps(after.undone)]).toEqual([["a0"], ["b1"]])
    const back = Option.getOrThrow(Histories.redone(after, Option.getOrThrow(Array.last(after.undone)), step("b"), 100))
    expect([steps(back.done), steps(back.undone)]).toEqual([["a0", "b1"], []])
    // The newest step is no longer b once c lands: an undo made for b finds the history moved.
    expect(Histories.undone(Histories.record(h, step("c"), 100), b, redo, 100)).toEqual(Option.none())
  })

  it("forgets a bailed mark and the redo steps since it", () => {
    const h = recordAll(Histories.byId.mark(recordAll(Histories.empty, ["a"], 100), "m"), ["b", "c"], 100)
    const c = Option.getOrThrow(Array.last(h.done))
    const undoneC = Option.getOrThrow(Histories.undone(h, c, step("c"), 100))
    const b = Option.getOrThrow(Array.last(undoneC.done))
    const bailed = Histories.forget(Option.getOrThrow(Histories.dropped(undoneC, b)), "m")
    expect([steps(bailed.done), steps(bailed.undone), bailed.marks.has("m")]).toEqual([["a0"], [], false])
  })
})

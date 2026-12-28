/**
 * What changed between two passes' boxes (`Observe.geometryDiff`), and a recording's passes as frames to step through
 * (`Observe.passFrames`): small moves, worked by hand.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

const box = (id: string, x: number, y: number, w = 10, h = 5, part?: string): Observe.Box => ({
  id,
  ...(part === undefined ? {} : { part }),
  x,
  y,
  w,
  h
})

describe("geometryDiff", () => {
  it("says each box's move, those that came and went, and the patch from one to the other", () => {
    const before = [box("a", 0, 0), box("b", 20, 0), box("c", 40, 0)]
    // `a` moves 3 right and 4 down: 5 along the line between. `c` grows by 7, the most any of them changes by.
    const after = [box("a", 3, 4), box("c", 40, 0, 17), box("d", 60, 0)]
    const diff = Observe.geometryDiff(before, after)
    expect(diff.moved).toStrictEqual([
      { id: "a", dx: 3, dy: 4, dw: 0, dh: 0, before: box("a", 0, 0), after: box("a", 3, 4), distance: 5 },
      { id: "c", dx: 0, dy: 0, dw: 7, dh: 0, before: box("c", 40, 0), after: box("c", 40, 0, 17), distance: 0 }
    ])
    expect([diff.added, diff.removed, diff.unchangedCount, diff.maxDeltaPx]).toEqual([["d"], ["b"], 0, 7])
    expect(diff.summary).toBe("2 moved (up to 7 px), 1 added, 1 removed, 0 unchanged")
    expect(new Set(diff.patch)).toEqual(
      new Set([
        { op: "replace", path: "/a/x", value: 3 },
        { op: "replace", path: "/a/y", value: 4 },
        { op: "remove", path: "/b" },
        { op: "replace", path: "/c/w", value: 17 },
        { op: "add", path: "/d", value: box("d", 60, 0) }
      ])
    )
  })

  it("a thousandth of a pixel is no move, though the patch has it", () => {
    const diff = Observe.geometryDiff([box("a", 0, 0), box("b", 0, 0)], [box("a", 0.001, 0), box("b", 0, 0.0011)])
    expect(Array.map(diff.moved, (m) => m.id)).toEqual(["b"])
    expect(diff.summary).toBe("1 moved (up to 0.001 px), 0 added, 0 removed, 1 unchanged")
    expect(new Set(diff.patch)).toEqual(
      new Set([
        { op: "replace", path: "/a/x", value: 0.001 },
        { op: "replace", path: "/b/y", value: 0.0011 }
      ])
    )
    const still = Observe.geometryDiff([box("a", 1, 2)], { boxes: [box("a", 1, 2)] })
    expect([still.summary, still.patch]).toEqual(["0 moved, 0 added, 0 removed, 1 unchanged", []])
  })

  it("names the part a box draws, as either pass says it, the later first", () => {
    const parts = (before?: string, after?: string) =>
      Array.map(
        Observe.geometryDiff([box("a", 0, 0, 10, 5, before)], [box("a", 1, 0, 10, 5, after)]).moved,
        (m) => m.part
      )
    expect(parts("nodes/a", "nodes/b")).toEqual(["nodes/b"])
    expect(parts("nodes/a")).toEqual(["nodes/a"])
    expect(parts()).toEqual([undefined])
  })
})

describe("passFrames", () => {
  const entry = (seq: number, span: string | undefined, event: Observe.Event): Observe.Entry => ({
    seq,
    at: seq * 10,
    ...(span === undefined ? {} : { trace: "t", span }),
    event
  })
  const pass = (stage: string, n: number, ...boxes: ReadonlyArray<Observe.Box>): Observe.Event => ({
    _tag: "PassSnapshot",
    stage,
    pass: n,
    boxes
  })

  it("each pass with its own boxes and lines, and nothing that is no pass", () => {
    const routes = [{ id: "a->b", points: [0, 0, 5, 5] }]
    expect(Observe.passFrames([
      entry(0, "s", { _tag: "PassSnapshot", stage: "layout", pass: 0, boxes: [box("a", 0, 0)], routes }),
      entry(1, "s", { _tag: "CacheOp", cache: "visual", op: "hit" }),
      entry(2, undefined, pass("layout", 1, box("a", 0, 0)))
    ])).toStrictEqual([
      { seq: 0, at: 0, span: "s", stage: "layout", pass: 0, boxes: [box("a", 0, 0)], routes, moved: [] },
      { seq: 2, at: 20, stage: "layout", pass: 1, boxes: [box("a", 0, 0)], routes: [], moved: [] }
    ])
  })

  it("a box's move is from the last pass of its stage in its span", () => {
    const frames = Observe.passFrames([
      entry(0, "s", pass("layout", 0, box("a", 0, 0), box("gone", 0, 0))),
      entry(1, "s", pass("paint", 0, box("a", 100, 0))),
      entry(2, "other", pass("layout", 0, box("a", 200, 0))),
      entry(3, "s", pass("layout", 1, box("a", 7, 0, 10, 6), box("new", 0, 0))),
      entry(4, "s", pass("layout", 2, box("a", 7, 0, 10, 6)))
    ])
    expect(Array.map(frames, (f) => f.moved)).toEqual([[], [], [], [{ id: "a", dx: 7, dy: 0, dw: 0, dh: 1 }], []])
  })
})

/** `geometry`: where a part is drawn against a point, a box or other parts, on boxes and lines at round numbers. */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"

const OK = { law: "geometry", ok: true }

const rect = (id: string, x: number, y: number, width: number, height: number, more: Partial<Scene.Rect> = {}) =>
  ({ _tag: "Rect", id, role: "node", part: `nodes/${id}`, x, y, width, height, ...more }) satisfies Scene.Mark

const line = (id: string, points: ReadonlyArray<number>): Scene.Mark => ({
  _tag: "Path",
  id,
  role: "edge",
  outline: Scene.cubicOutline([{ points, closed: false }])
})
/** A straight line from one point to another. */
const straight = (id: string, x: number, y: number, u: number, v: number) => line(id, [x, y, x, y, u, v, u, v])

const scene = (...marks: ReadonlyArray<Scene.Mark>): Scene.Scene => ({ ...Scene.empty(300, 200), marks })

/** A box 40 by 20, one 30 px to its right, and one that comes 4 px into its right side. */
const A = rect("a", 0, 0, 40, 20)
const B = rect("b", 70, 0, 30, 20)
const C = rect("c", 36, 5, 40, 10)

const said = (result: Testing.LawResult) => (result.ok ? "ok" : result.message)

describe("geometry near", () => {
  it("holds within the tolerance of another part, and says how far off it is past that", () => {
    expect(Testing.geometry(scene(A, B), "a", { near: "b" }, 30)).toEqual(OK)
    expect(Testing.geometry(scene(A, B), "a", { near: "b" }, 29.9)).toEqual({
      law: "geometry",
      ok: false,
      counterexample: { part: "a", near: "b" },
      message: "a is 30 px from b"
    })
  })

  it("holds within half a px unless told otherwise", () => {
    expect(said(Testing.geometry(scene(A), "a", { near: { x: 40.5, y: 9 } }))).toBe("ok")
    expect(said(Testing.geometry(scene(A), "a", { near: { x: 40.6, y: 9 } }))).toBe("a is 0.6 px from 40.6, 9")
  })

  it("measures the shortest way to a point, to a tenth of a px", () => {
    // From the corner at (40, 20): 3 across and 4 down, then 1 and 1.
    expect(said(Testing.geometry(scene(A), "a", { near: { x: 43, y: 24 } }))).toBe("a is 5 px from 43, 24")
    expect(said(Testing.geometry(scene(A), "a", { near: { x: 41, y: 21 } }))).toBe("a is 1.4 px from 41, 21")
  })

  it("counts a point inside a box as on it", () => {
    expect(Testing.geometry(scene(A), "a", { near: { x: 20, y: 10 } }, 0)).toEqual(OK)
  })

  it("measures from the nearest of a part's marks, a mark's id before a part's name", () => {
    const far = { ...rect("far", 200, 0, 10, 10), part: "nodes/a" }
    const both = scene(A, far, B)
    expect(said(Testing.geometry(both, "nodes/a", { near: "nodes/b" }))).toBe("nodes/a is 30 px from nodes/b")
    expect(said(Testing.geometry(both, "far", { near: "nodes/b" }))).toBe("far is 100 px from nodes/b")
    const named = scene({ ...far, id: "nodes/b" }, B)
    expect(said(Testing.geometry(named, "nodes/b", { near: { x: 190, y: 5 } }))).toBe("nodes/b is 10 px from 190, 5")
  })
})

describe("geometry inside", () => {
  it("holds of a part within a box, and says how far it reaches out of it", () => {
    expect(Testing.geometry(scene(A), "a", { inside: { x: 0, y: 0, width: 40, height: 20 } }, 0)).toEqual(OK)
    const box = { x: 0, y: 0, width: 30, height: 20 }
    expect(Testing.geometry(scene(A), "a", { inside: box })).toEqual({
      law: "geometry",
      ok: false,
      counterexample: { part: "a", inside: box },
      message: "a reaches 10 px outside 0, 0, 30 x 20"
    })
  })

  it("measures the point farthest out", () => {
    // Past the corner at (37, 16) the box's own is 3 across and 4 down.
    expect(said(Testing.geometry(scene(A), "a", { inside: { x: 0, y: 0, width: 37, height: 16 } })))
      .toBe("a reaches 5 px outside 0, 0, 37 x 16")
    expect(said(Testing.geometry(scene(A), "a", { inside: { x: 6, y: -9, width: 90, height: 90 } })))
      .toBe("a reaches 6 px outside 6, -9, 90 x 90")
  })

  it("measures against another part, which need not reach the other way", () => {
    const small = rect("small", 10, 5, 12, 6)
    expect(Testing.geometry(scene(A, small), "small", { inside: "a" }, 0)).toEqual(OK)
    // The far corner of the large one is 18 across and 9 down from the small one's.
    expect(said(Testing.geometry(scene(A, small), "a", { inside: "small" }))).toBe("a reaches 20.1 px outside small")
  })

  // Turned a quarter, (x, y) is drawn at (-y, x); a sheared one at (x + y / 2, y).
  const moved: ReadonlyArray<readonly [string, Scene.Matrix, Scene.Box, Scene.Box, number]> = [
    [
      "moved and stretched",
      [2, 0, 0, 3, 5, 7],
      { x: 5, y: 7, width: 80, height: 60 },
      { x: 5, y: 7, width: 80, height: 58 },
      2
    ],
    [
      "turned",
      [0, 1, -1, 0, 0, 0],
      { x: -20, y: 0, width: 20, height: 40 },
      { x: -20, y: 0, width: 17, height: 40 },
      3
    ],
    [
      "sheared",
      [1, 0, 0.5, 1, 0, 0],
      { x: 0, y: 0, width: 50, height: 20 },
      { x: 0, y: 0, width: 46, height: 20 },
      4
    ]
  ]
  for (const [name, transform, holds, breaks, d] of moved) {
    it(`measures a mark as drawn, ${name}`, () => {
      const at = scene({ ...A, transform })
      expect(said(Testing.geometry(at, "a", { inside: holds }, 0.01))).toBe("ok")
      expect(Testing.geometry(at, "a", { inside: breaks }).message).toMatch(new RegExp(`^a reaches ${d} px outside`))
    })
  }
})

describe("geometry apart", () => {
  it("holds of parts that only touch, and says how deep two overlap", () => {
    expect(Testing.geometry(scene(A, rect("d", 40, 0, 9, 20)), "a", { apart: ["d"] }, 0)).toEqual(OK)
    expect(Testing.geometry(scene(A, C), "a", { apart: ["c"] })).toEqual({
      law: "geometry",
      ok: false,
      counterexample: { part: "a", apart: ["c"] },
      message: "a overlaps c by 4 px"
    })
    expect(Testing.geometry(scene(A, C), "a", { apart: ["c"] }, 4)).toEqual(OK)
    expect(said(Testing.geometry(scene(A, C), "a", { apart: ["c"] }, 3.9))).toBe("a overlaps c by 4 px")
  })

  it("names the first of the parts it overlaps", () => {
    const all = scene(A, B, C)
    expect(Testing.geometry(all, "a", { apart: ["b"] })).toEqual(OK)
    expect(said(Testing.geometry(all, "a", { apart: ["b", "c"] }))).toBe("a overlaps c by 4 px")
    // The third box comes 6 px into the second.
    expect(said(Testing.geometry(all, "c", { apart: ["b", "a"] }))).toBe("c overlaps b by 6 px")
  })

  it("finds a part that lies wholly in another, whichever is asked for", () => {
    // 5 px from the rim at its nearest side, 7 at the point deepest in.
    const small = rect("small", 10, 5, 12, 2)
    expect(said(Testing.geometry(scene(A, small), "small", { apart: ["a"] }))).toBe("small overlaps a by 7 px")
    expect(said(Testing.geometry(scene(A, small), "a", { apart: ["small"] }))).toBe("a overlaps small by 7 px")
  })

  it("lets lines cross, but not run into a box", () => {
    // Down through the box's middle, 10 px from its top and bottom.
    const down = straight("down", 20, -10, 20, 30)
    const across = straight("across", -10, 8, 60, 8)
    expect(Testing.geometry(scene(down, across), "down", { apart: ["across"] })).toEqual(OK)
    expect(said(Testing.geometry(scene(A, down), "down", { apart: ["a"] }))).toBe("down overlaps a by 10 px")
    expect(said(Testing.geometry(scene(A, across), "a", { apart: ["across"] }))).toBe("a overlaps across by 8 px")
  })
})

describe("a name nothing draws", () => {
  const cases: ReadonlyArray<readonly [string, string, Parameters<typeof Testing.geometry>[2], string]> = [
    ["the part's own", "x", { near: "a" }, "x is not drawn"],
    ["the one it is near", "a", { near: "y" }, "y is not drawn"],
    ["the one it is inside", "a", { inside: "nodes/y" }, "nodes/y is not drawn"],
    ["one it is apart from", "a", { apart: ["b", "z"] }, "z is not drawn"]
  ]
  for (const [name, part, expected, message] of cases) {
    it(`fails, saying which: ${name}`, () => {
      expect(Testing.geometry(scene(A, B), part, expected)).toEqual({
        law: "geometry",
        ok: false,
        counterexample: { part, ...expected },
        message
      })
    })
  }
})

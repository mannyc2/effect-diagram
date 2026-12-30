/**
 * `geometry` with a tolerance of 0, on boxes that share an edge: touching is allowed, as a point on an edge is neither
 * outside the box nor in the one beside it, and a hundredth of a pixel more is not.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"

const OK = { law: "geometry", ok: true }

const rect = (id: string, x: number, width: number): Scene.Mark => ({
  _tag: "Rect",
  id,
  role: "node",
  x,
  y: 0,
  width,
  height: 20
})

const scene = (...marks: ReadonlyArray<Scene.Mark>): Scene.Scene => ({ ...Scene.empty(100, 20), marks })

describe("geometry with a tolerance of 0", () => {
  it("a part that fills a box lies inside it", () => {
    const box = { x: 0, y: 0, width: 40, height: 20 }
    expect(Testing.geometry(scene(rect("a", 0, 40)), "a", { inside: box }, 0)).toEqual(OK)
  })

  it("a part that fills a box away from the origin lies inside it", () => {
    const box = { x: 40, y: 0, width: 40, height: 20 }
    expect(Testing.geometry(scene(rect("a", 40, 40)), "a", { inside: box }, 0)).toEqual(OK)
  })

  it("a part a hundredth of a px wider than a box does not", () => {
    const box = { x: 0, y: 0, width: 40, height: 20 }
    expect(Testing.geometry(scene(rect("a", 0, 40.01)), "a", { inside: box }, 0).ok).toBe(false)
  })

  it("two parts side by side are apart", () => {
    expect(Testing.geometry(scene(rect("a", 0, 40), rect("b", 40, 9)), "a", { apart: ["b"] }, 0)).toEqual(OK)
  })

  it("two parts a hundredth of a px into each other are not", () => {
    expect(Testing.geometry(scene(rect("a", 0, 40), rect("b", 39.99, 9)), "a", { apart: ["b"] }, 0).ok).toBe(false)
  })
})

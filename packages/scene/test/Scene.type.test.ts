/**
 * Scene, used badly (curation sheet 01 §4): a found mark is an `Option`, not a mark (V6), and the v1 names that were
 * deleted or renamed (`mixMatrix`, `lineTo`, `frame`, `schema`) are gone, not aliased (V10). A pen, which draws on a
 * scene, takes no arrowhead. Each `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import * as Pen from "@effect-diagram/scene/Pen"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Option from "effect/Option"

describe("Scene", () => {
  it("returns a found mark as an Option (V6)", () => {
    const scene = Scene.overlay(Scene.empty(10, 10), [{
      _tag: "Rect",
      id: "a",
      role: "node",
      x: 0,
      y: 0,
      width: 4,
      height: 4
    }])
    // @ts-expect-error TS2339 an Option<Mark> is not a Mark
    const id: string = Scene.find(scene, "a").id
    expect(id).toBeUndefined()
    expect(Option.map(Scene.find(scene, "a"), (m) => m.id)).toEqual(Option.some("a"))
  })

  it("has no v1 names left (V10)", () => {
    // @ts-expect-error TS2339 mixMatrix is gone: Geometry.mix blends two maps
    expect(Scene.mixMatrix).toBeUndefined()
    // @ts-expect-error TS2551 lineTo is deleted: outlines are built with `polyline` or `cubicOutline`
    expect(Scene.lineTo).toBeUndefined()
    // @ts-expect-error TS2339 frame is `boundsOf`
    expect(Scene.frame).toBeUndefined()
    // @ts-expect-error TS2551 schema is `Schema`
    expect(Scene.schema).toBeUndefined()
    expect(Scene.boundsOf).toBeTypeOf("function")
    expect(Scene.Schema).toBeDefined()
  })

  it("has a pen that takes no arrowhead, as it would draw none", () => {
    const pen = Pen.make()
    // @ts-expect-error TS2353 a pen has no look to take a head from: a head is a path of its own
    pen.path("line", "", [0, 0, 10, 0, 20, 0, 30, 0], { stroke: "edge", head: "arrow" })
    expect(pen.drawn().marks).toHaveLength(1)
  })
})

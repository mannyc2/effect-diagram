/**
 * Viewport, Camera, Color and Look used wrongly do not compile (curation sheet 01 §4: V7, V9, and V10 for the names
 * Phase 1 moved): a lookup's `Option` read as its value, a viewport without its size, a camera's two call forms
 * typed differently, and the names that moved or were renamed (`Frame`, `Scene.toSpace`, `Look.schema`). Each
 * `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import * as Color from "@effect-diagram/scene/Color"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"

const size = { width: 800, height: 600 }
const point = { x: 10, y: 20 }

describe("scene and look, used wrongly", () => {
  it("V7: a lookup is an Option, not its value", () => {
    // @ts-expect-error TS2339 `colorOf` gives an Option, which has no `toUpperCase`
    expect(() => Look.colorOf(Look.standard.light, "accent").toUpperCase()).toThrow()
    // @ts-expect-error TS2322 `widthOf` gives an Option, not a number
    const px: number = Look.widthOf(Look.standard.metrics, "edge")
    // @ts-expect-error TS2322 `unproject` gives an Option, not a point
    const world: Scene.Point = Camera.unproject(Camera.identity, size, point)
    // @ts-expect-error TS2322 `mix` gives an Option, not a colour
    const mixed: string = Color.mix("red", "blue", 0.5)
    expect([px, world, mixed].length).toBe(3)
    expect(Option.getOrThrow(Look.colorOf(Look.standard.light, "accent"))).toBe(Look.standard.light.accent)
  })

  it("V9: a camera's subject-first and piped calls are typed alike", () => {
    const camera = Camera.make({ zoom: 2 })
    expectTypeOf(Camera.zoomAt(camera, 2, point, size)).toEqualTypeOf(pipe(camera, Camera.zoomAt(2, point, size)))
    expectTypeOf(Camera.panBy(camera, point)).toEqualTypeOf(pipe(camera, Camera.panBy(point)))
    expectTypeOf(Look.merge(Look.standard, { name: "mine" })).toEqualTypeOf(
      pipe(Look.standard, Look.merge({ name: "mine" }))
    )
    expectTypeOf(Viewport.withFit(Viewport.square(), "cover")).toEqualTypeOf(
      pipe(Viewport.square(), Viewport.withFit("cover"))
    )
    expect(Camera.zoomAt(camera, 2, point, size)).toEqual(pipe(camera, Camera.zoomAt(2, point, size)))
  })

  it("a viewport has a size, a fit from its list, and its brand", () => {
    // @ts-expect-error TS2345 a viewport needs its height
    Viewport.make({ width: 100 })
    // @ts-expect-error TS2345 fits are named: `contain`, `cover` or `none`
    Viewport.withFit(Viewport.square(), "stretch")
    // @ts-expect-error TS2322 a plain size is not a viewport: it lacks the brand
    const plain: Viewport.Viewport = { width: 100, height: 100 }
    // @ts-expect-error TS2322 a plain record is not a camera: it lacks the brand
    const camera: Camera.Camera = { x: 0, y: 0, zoom: 1, rotate: 0 }
    expect([plain, camera].length).toBe(2)
  })

  it("V10: the names Phase 1 moved are gone from where they were", () => {
    // @ts-expect-error TS2339 placements moved to `Camera`: `Camera.toSpace`
    expect(Scene.toSpace).toBeUndefined()
    // @ts-expect-error TS2551 placements moved to `Camera`: `Camera.fromSpace`
    expect(Scene.fromSpace).toBeUndefined()
    // @ts-expect-error TS2339 placements moved to `Camera`: `Camera.compose`
    expect(Scene.compose).toBeUndefined()
    // @ts-expect-error TS2551 Look's Schema is `Look.Schema`
    expect(Look.schema).toBeUndefined()
    // @ts-expect-error TS2339 an override's Schema is `Look.OverrideSchema`
    expect(Look.override).toBeUndefined()
    // @ts-expect-error TS2339 a curve's Schema is `Look.CurveSpecSchema`
    expect(Look.Curve).toBeUndefined()
    // @ts-expect-error TS2724 a Placement is `Camera.Placement`
    const placed: Scene.Placement = { x: 0, y: 0, scale: 1, rotate: 0 }
    const moved: Camera.Placement = { x: 0, y: 0, scale: 1, rotate: 0 }
    expect([placed, moved].length).toBe(2)
  })
})

/**
 * M5's morph faults: a transition's frames write no key undefined. Every expected value is worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const rect = (id: string, extra: Partial<Scene.Rect>): Scene.Mark => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  ...extra
})
const encodeScene = /*#__PURE__*/ Schema.encodeUnknownExit(Scene.Schema)
const markOf = (scene: Scene.Scene, id: string) =>
  Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))

describe("Transition (M5)", () => {
  it("writes no key undefined: a renamed token's paint keeps only what it gives, a copy cut by none has no clip", () => {
    // `accent` differs between the scenes, so `a`'s leaving copy strokes `accent~from`; it gives no fill and no effect.
    // `b` is cut at its end and not at its start: its leaving copy is cut by nothing, so it has no clip at all.
    const cut: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 5, height: 5 }
    const from: Scene.Scene = {
      ...Scene.overlay(Scene.empty(100, 100), [
        rect("a", { paint: { stroke: "accent", strokeWidth: 2 } }),
        rect("b", { paint: { opacity: 0.5 } })
      ]),
      palette: { accent: { light: "#111111" } }
    }
    const to: Scene.Scene = {
      ...Scene.overlay(Scene.empty(100, 100), [
        rect("a", { x: 5, paint: { stroke: "accent", strokeWidth: 3 } }),
        rect("b", { paint: { fill: "#ff0000" }, clip: cut })
      ]),
      palette: { accent: { light: "#222222" } }
    }
    const mid = Transition.between(from, to, { duration: 100 }).sample(50)
    // At 50 ms ease-in-out has gone half the way: the copy is at half its opacity. `toStrictEqual` tells a key
    // written undefined from one left out.
    expect(markOf(mid, "a~from")?.paint).toStrictEqual({
      stroke: "accent~from",
      strokeWidth: 2,
      opacity: expect.closeTo(0.5, 6)
    })
    expect("clip" in (markOf(mid, "b~from") ?? {})).toBe(false)
    expect(markOf(mid, "b")?.clip).toEqual(cut)
    // A key written undefined fails the scene's Schema (it reads "Expected string" at the fill).
    expect(Exit.isSuccess(encodeScene(mid))).toBe(true)
  })
})

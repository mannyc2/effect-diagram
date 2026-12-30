/**
 * A reveal that draws, where the look has a finish (`Look.finish`). A box in plain colours has no line of its own to
 * draw, so it fades. One a finish gives an edge has: what a frame says of it is how far it is drawn, and the finish,
 * which is laid on last, draws the edge that far while the paper under it fades. A reveal of 400 ms along an even curve
 * is a quarter of its way at 100 ms.
 */
import * as Film from "@effect-diagram/motion/Film"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { box, lengthOf, line, markOf } from "./boxes.ts"

const finish: Scene.Finish = {
  surfaces: { surface: [{ fill: "#fffdf6" }, { name: "edge", open: true, stroke: "#2b2a28", strokeWidth: 2 }] },
  line: { stroke: "#2b2a28" }
}
const words: Scene.Text = {
  _tag: "Text",
  id: "words",
  role: "label",
  x: 150,
  y: 60,
  width: 20,
  height: 20,
  lines: ["Hi"],
  baseline: 15,
  lineHeight: 20,
  anchor: "start",
  font: { family: "Inter", size: 16, weight: 400 }
}
const paper = { fill: "surface" }
const drawing: Scene.Scene = {
  ...Scene.overlay({ ...Scene.empty(400, 200), groups: [{ id: "g" }] }, [
    { ...box("a", 10, 30, 40, 20), paint: paper },
    { ...box("held", 100, 30, 40, 20), paint: paper, group: "g" },
    words,
    line
  ]),
  finish
}
const sampled = (targets: ReadonlyArray<string>, preset: Motion.PresetName, time: number) =>
  Motion.timeline([
    { _tag: "Show", scene: drawing },
    { _tag: "Reveal", targets, preset, duration: 400, curve: "linear" }
  ]).sample(time)

describe("a reveal that draws, under a finish", () => {
  it("draws a box's edge as it draws a line, and fades the box's paper and the words", () => {
    const now = sampled(["a", "words", "line"], "draw", 100)
    expect(lengthOf(now, "line")).toBe(75)
    const done = Scene.finished(now)
    expect(markOf(done, "a")?.opacity).toBe(0.25)
    expect(markOf(done, "words")?.opacity).toBe(0.25)
    // The edge is as dark as it will be, and a quarter of the 120 px round the box.
    expect(markOf(done, "a#edge")?.opacity ?? 1).toBe(1)
    expect(lengthOf(done, "a#edge")).toBe(30)
    // Once it is over the box is as given, and nothing says how far it is drawn.
    expect(markOf(sampled(["a"], "draw", 400), "a")).toBe(drawing.marks[0])
  })

  it("fades the whole where another preset or a group brings it in", () => {
    const faded = Scene.finished(sampled(["a"], "fade", 100))
    expect(Array.map(["a", "a#edge"], (id) => markOf(faded, id)?.opacity)).toEqual([0.25, 0.25])
    const held = sampled(["g"], "draw", 100)
    expect(markOf(held, "held")?.drawn).toBeUndefined()
    expect(Array.map(held.groups ?? [], (g) => g.opacity)).toContain(0.25)
  })
})

describe("a film under a finish", () => {
  it.effect("is finished as one picture, as its cast is, one with no finish of its own too", () =>
    Effect.gen(function*() {
      const cast = (name: string, scene: Scene.Scene): Film.Cast => ({
        name,
        duration: Duration.millis(400),
        moments: [],
        contacts: [],
        spans: [],
        scene: () => Effect.succeed(scene),
        point: () => Effect.succeedNone
      })
      const walker = Scene.overlay(Scene.empty(400, 200), [{ ...box("a", 200, 30, 40, 20), paint: paper }])
      const film = Film.make({ cast: [cast("walker", walker), cast("drawing", drawing)], width: 400, height: 200 })
      const { scene } = yield* Film.frame(film, 100)
      expect(scene.finish).toBe(finish)
      const ids = Array.map(Scene.finished(scene).marks, (m) => m.id)
      expect(ids).toEqual(expect.arrayContaining(["walker/a", "walker/a#edge", "drawing/a", "drawing/a#edge"]))
    }))
})

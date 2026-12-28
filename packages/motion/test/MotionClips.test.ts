/** What the clips draw (spec 03 §3.5): a spotlight, a passing flash, a frame round its targets, an emphasis, a signal. */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { base, holderOf, markOf, opacityOf, rect } from "./boxes.ts"

describe("Clips (spec 03 §3.5)", () => {
  const played = (clip: Motion.Clip) =>
    Motion.gen(function*() {
      yield* Motion.show(base)
      yield* clip
    })
  const drawn = (s: Scene.Scene, suffix: string) =>
    Option.getOrUndefined(Array.findFirst(s.marks, (m) => String.endsWith(m.id, suffix)))

  it("spotlights its targets: the rest dimmed to `dimOpacity` halfway, and back", () => {
    const lit = played(Motion.spotlight("b", { duration: 1000, dimOpacity: 0.5 }))
    expect(opacityOf(lit.sample(500), "a")).toBeCloseTo(0.5, 9)
    expect(opacityOf(lit.sample(500), "b")).toBe(1)
    expect(opacityOf(lit.sample(1000), "a")).toBe(1)
    // To 0.3 unless given.
    expect(opacityOf(played(Motion.spotlight("b", { duration: 1000 })).sample(500), "a")).toBeCloseTo(0.3, 9)
  })

  it("sends a flash a share of the outline long along it (Manim's ShowPassingFlash)", () => {
    // `b` is 40 px square at (180, 80), 160 px round. A flash 0.2 of it long runs 1.2 of it in the clip: halfway its
    // head is at 0.6 and its tail at 0.4, 16 px either side of the corner across from where the outline starts
    // (220, 120): a 16 px square's worth of two sides.
    const flash = played(Motion.passingFlash("b", { duration: 100, width: 0.2 }))
    const mid = drawn(flash.sample(50), "~flash0")
    expect(mid?.paint).toEqual({ fill: "none", stroke: "accent", strokeWidth: 3 })
    expect(mid === undefined ? undefined : Scene.bounds([mid])).toMatchObject({ x: 204, y: 104, width: 16, height: 16 })
    // Nothing before it starts along the outline, and nothing left once it has gone.
    expect(drawn(flash.sample(0), "~flash0")).toBeUndefined()
    expect(Array.map(flash.sample(100).marks, (m) => m.id)).toEqual(["a", "b", "c"])
  })

  it("draws a frame round its targets and takes it away again (Manim's Circumscribe)", () => {
    // 10 px round `b`: a 60 px square at (170, 70), drawn from its top left the way the clock goes. An eighth in, a
    // quarter of it is drawn: its top side. Seven eighths in, the last quarter is left: its left side.
    const frame = played(Motion.circumscribe("b", { duration: 100, padding: 10 }))
    const box = (ms: number) => {
      const m = drawn(frame.sample(ms), "~circle")
      return m === undefined ? undefined : Scene.bounds([m])
    }
    expect(box(12.5)).toMatchObject({ x: 170, y: 70, width: 60, height: 0 })
    expect(box(50)).toMatchObject({ x: 170, y: 70, width: 60, height: 60 })
    expect(box(87.5)).toMatchObject({ x: 170, y: 70, width: 0, height: 60 })
    expect(drawn(frame.sample(50), "~circle")?.paint).toEqual({ fill: "none", stroke: "accent", strokeWidth: 2 })
    expect(box(100)).toBeUndefined()
  })

  it("flashes and frames all a group holds, in the groups inside it too", () => {
    // `b`, 40 px square at (180, 80), is in a group in the group named: a frame 8 px round it is 56 px square.
    const deep: Scene.Scene = {
      ...base,
      groups: [{ id: "outer" }, { id: "inner", parent: "outer" }],
      marks: Array.map(base.marks, (m) => (m.id === "b" ? { ...m, group: "inner" } : m))
    }
    const at50 = (clip: Motion.Clip) => Motion.empty.pipe(Motion.add(Motion.show(deep)), Motion.add(clip)).sample(50)
    const circle = drawn(at50(Motion.circumscribe("outer", { duration: 100 })), "~circle")
    expect(circle === undefined ? undefined : Scene.bounds([circle])).toMatchObject({
      x: 172,
      y: 72,
      width: 56,
      height: 56
    })
    expect(drawn(at50(Motion.passingFlash("outer", { duration: 100 })), "~flash0")).toBeDefined()
  })

  it("stresses with an emphasis clip, moves a mark along an outline, and draws a signal's scenes", () => {
    // A pulse is a beat of scale, 1.1 at its middle.
    const pulse = holderOf(played(Motion.emphasis("b", "pulse", { duration: 600 })).sample(300), "b")
    expect(pulse?.pose?.scale).toBeCloseTo(1.1, 9)
    // `a` along a 100 px line at even speed: its middle halfway along at half time, and at the end after.
    const path = Scene.polyline([{ x: 0, y: 0 }, { x: 100, y: 0 }])
    const moving = played(Motion.along("a", path, { duration: 1000 }))
    const middle = (ms: number) => {
      const b = Scene.bounds(Array.filter(moving.sample(ms).marks, (m) => m.id === "a"))
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    expect(middle(500).x).toBeCloseTo(50, 9)
    expect(middle(500).y).toBeCloseTo(0, 9)
    expect(middle(1000).x).toBeCloseTo(100, 9)
    // A signal of scenes is drawn over what shows: its dot at 50 halfway, beside the scene's own marks.
    const dots = Signal.map(
      Signal.number(0, 100, { duration: 1000 }),
      (x) => Scene.overlay(Scene.empty(400, 200), [rect("dot", x)])
    )
    const over = played(Motion.fromSignal(dots)).sample(500)
    expect(drawn(over, "dot")).toMatchObject({ x: 50 })
    expect(markOf(over, "b")).toBeDefined()
  })

  it("keeps a picture in its manifest at the most px a camera shows it", () => {
    // A 40 by 20 picture: shown as drawn it needs 40 by 20 px; under a camera at twice the size, 80 by 40.
    const pic: Scene.Mark = {
      _tag: "Image",
      id: "pic",
      role: "node",
      x: 100,
      y: 100,
      width: 40,
      height: 20,
      href: "a.png"
    }
    const scene = Scene.overlay(Scene.empty(400, 200), [pic])
    const shown = Motion.add(Motion.empty, Motion.show(scene))
    expect(shown.manifest().images.get("a.png")).toEqual({ width: 40, height: 20 })
    const zoomed = Motion.gen(function*() {
      yield* Motion.show(scene)
      yield* Motion.camera({ focus: "pic", zoom: 2, duration: 100 })
    })
    expect(zoomed.sample(100).camera?.[0]).toBeCloseTo(2, 9)
    const needs = zoomed.manifest().images.get("a.png")
    expect(needs?.width).toBeCloseTo(80, 9)
    expect(needs?.height).toBeCloseTo(40, 9)
    expect(zoomed.manifest().dynamic).toBe(false)
  })
})

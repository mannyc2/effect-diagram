/**
 * From when to when an audit says a problem shows: it looks some times a second and at every step's start and end, and
 * tells each problem from the first look that has it to the last in a row. The text is 16 px; a camera that goes from
 * all of the scene to half its size in a second has it at `16 × (1 − t / 2000)` px, under 11 from 625 ms on.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as String from "effect/String"

const text = (id: string, x: number, size: number): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y: 100,
  lines: [id],
  widths: [40],
  font: { family: "Geist", size },
  anchor: "start"
})
const scene = Scene.overlay(Scene.empty(400, 200), [text("words", 180, 16)])
const all = { x: 0, y: 0, width: 400, height: 200 }
const zoom = (to: number, duration: number): Motion.Step => ({
  _tag: "Camera",
  frame: all,
  padding: 0,
  minZoom: to,
  maxZoom: to,
  duration,
  curve: "linear"
})
const hold = (duration: number): Motion.Step => ({ _tag: "Hold", duration })
const played = (...steps: ReadonlyArray<Motion.Step>) => Motion.timeline([{ _tag: "Show", scene }, ...steps])
const found = (tl: Motion.Timeline, options?: Motion.AuditOptions) =>
  Array.map(Motion.audit(tl, options), (f) => [f.problem.code, f.start, f.end])

describe("an audit tells a problem", () => {
  const outAndBack = played(zoom(0.5, 1000), zoom(1, 1000))

  it("from the first look that has it to the last, ten a second unless told", () => {
    // At 600 ms it is 11.2 px, at 700 10.4; on its way back 10.4 at 1300 and 11.2 at 1400.
    expect(found(outAndBack)).toEqual([["small-text", 700, 1300]])
    expect(found(outAndBack, { fps: 100 })).toEqual([["small-text", 630, 1370]])
    // Four a second: 750 is the first of them, 1250 the last.
    expect(found(outAndBack, { fps: 4 })).toEqual([["small-text", 750, 1250]])
    // What is no rate is none told.
    for (const fps of [0, -5, NaN]) expect(found(outAndBack, { fps }), `${fps}`).toEqual([["small-text", 700, 1300]])
  })

  it("at a step's start and end too, however short it shows", () => {
    // Between the looks at 100 and 200.
    expect(found(played(hold(120), zoom(0.5, 0), hold(20), zoom(1, 0), hold(300)))).toEqual([["small-text", 120, 120]])
    expect(found(played(hold(120), zoom(0.5, 0), hold(330)))).toEqual([["small-text", 120, 450]])
  })

  it("once for each time it comes back, each with its own times", () => {
    const twice = played(hold(100), zoom(0.5, 0), hold(300), zoom(1, 0), hold(200), zoom(0.5, 0), hold(100))
    // The camera is back at 400, so 300 is the last look before it.
    expect(found(twice)).toEqual([["small-text", 100, 300], ["small-text", 600, 700]])
  })

  it("for each text apart, in the order they start", () => {
    // 12 px is under 11 from a sixth of the way, 14 from 3/7 and 16 from 5/8.
    const three = Scene.overlay(Scene.empty(400, 200), [text("a", 100, 16), text("b", 180, 12), text("c", 260, 14)])
    const tl = Motion.timeline([{ _tag: "Show", scene: three }, zoom(0.5, 1000)])
    expect(Array.map(Motion.audit(tl), (f) => [String.takeLeft(f.problem.message, 1), f.start, f.end])).toEqual([
      ["b", 200, 1000],
      ["c", 500, 1000],
      ["a", 700, 1000]
    ])
  })

  it("as the camera's that brings it about, not as that of what is drawn round the text meanwhile", () => {
    const start = { _tag: "With" } as const
    const tl = played(
      zoom(0.5, 1000),
      { _tag: "PassingFlash", targets: ["words"], duration: 1000, start },
      { _tag: "Circumscribe", targets: ["words"], duration: 1000, start }
    )
    const camera = Array.findFirst(Motion.windows(tl), (w) => String.includes("camera")(w.id))
    expect(Option.isSome(camera)).toBe(true)
    expect(Array.map(Motion.audit(tl), (f) => f.clipId)).toEqual(Array.map(Array.fromOption(camera), (w) => w.id))
    // Nor as a camera's that frames the text, as large as it is, while an animation makes it small.
    const shrunk = played(
      { _tag: "Animate", targets: ["words"], duration: 1000, keyframes: [{ pose: { scale: 0.5 } }], curve: "linear" },
      { _tag: "Camera", frame: ["words"], minZoom: 1, maxZoom: 1, duration: 1000, start }
    )
    expect(Array.map(Motion.audit(shrunk), (f) => [f.problem.code, f.clipId])).toEqual([["small-text", "1:animate"]])
  })

  it("at once for a timeline of no length", () => {
    expect(found(Motion.timeline([{ _tag: "Show", scene: Scene.overlay(scene, [text("tiny", 100, 6)]) }]))).toEqual([
      ["small-text", 0, 0]
    ])
    expect(found(Motion.empty)).toEqual([])
  })
})

describe("an audit checks text", () => {
  const still = (size: number, x = 180) =>
    Motion.timeline([{ _tag: "Show", scene: Scene.overlay(Scene.empty(400, 200), [text("t", x, size)]) }])

  it("under 11 px, or under the size it is told", () => {
    expect(found(still(11))).toEqual([])
    expect(found(still(10.9))).toHaveLength(1)
    expect(found(still(14), { minText: 14 })).toEqual([])
    expect(found(still(14), { minText: 14.5 })).toHaveLength(1)
    expect(found(still(8), { minText: 8 })).toEqual([])
  })

  it("against the safe area it is told, else the viewport's, else none", () => {
    // 40 px wide from 180.
    const area = (x: number, width: number) => ({ safeArea: { x, y: 0, width, height: 200 } })
    expect(found(still(16))).toEqual([])
    expect(found(still(16), area(180, 40))).toEqual([])
    expect(found(still(16), area(181, 100))).toEqual([["outside-safe-area", 0, 0]])
    expect(found(still(16), area(100, 119))).toEqual([["outside-safe-area", 0, 0]])
    const held = (left: number) =>
      pipe(still(16), Motion.inViewport(Viewport.make({ width: 400, height: 200, safe: { left } })))
    expect(found(held(180))).toEqual([])
    expect(found(held(190))).toEqual([["outside-safe-area", 0, 0]])
    expect(found(held(190), area(0, 400))).toEqual([])
  })
})

describe("an audit tells what names nothing", () => {
  const at = (tl: Motion.Timeline) =>
    Array.map(Motion.audit(tl), (f) => [f.problem.code, f.problem.at, f.problem.message])

  it("by its place in its step: a target, what a camera frames, a preset of a reveal or a hide", () => {
    const tl = played(
      { _tag: "Animate", targets: ["words", "ghost"], duration: 10, keyframes: [] },
      { _tag: "Camera", frame: ["words", "words", "phantom"], duration: 10 },
      { _tag: "Reveal", targets: ["words"], duration: 10, preset: "zip" },
      { _tag: "Hide", targets: ["words"], duration: 10, preset: "zap" },
      { _tag: "Hide", targets: ["words"], duration: 10, preset: "fade" }
    )
    expect(at(tl)).toEqual([
      ["dangling-ref", "/steps/1/targets/1", "nothing is named ghost"],
      ["dangling-ref", "/steps/2/frame/2", "nothing is named phantom"],
      ["unknown-preset", "/steps/3/preset", "no preset is named zip"],
      ["unknown-preset", "/steps/4/preset", "no preset is named zap"]
    ])
  })

  it("on the scene that shows as its step starts", () => {
    const next = Scene.overlay(Scene.empty(400, 200), [text("later", 180, 16)])
    const fade = (target: string): Motion.Step => ({ _tag: "Hide", targets: [target], duration: 10, preset: "fade" })
    const tl = played(fade("words"), fade("later"), { _tag: "Show", scene: next }, fade("words"), fade("later"))
    expect(at(tl)).toEqual([
      ["dangling-ref", "/steps/2/targets/0", "nothing is named later"],
      ["dangling-ref", "/steps/4/targets/0", "nothing is named words"]
    ])
  })
})

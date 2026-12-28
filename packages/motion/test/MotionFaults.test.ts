/**
 * Four faults G2 stands on (M4): velocity carried through an interrupt for a mark a step moves in a group made for
 * it, the last filmed frame's overlays, `visualSignal`'s five, and `awaitSettled` once its player's scope closes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Frames from "@effect-diagram/render/Frames"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Text from "@effect-diagram/text/Text"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { carried } from "../../motion/src/internal/motion/carry.ts"
import { rasterizer } from "./host.ts"
import { isRect } from "./fixtures.ts"

const box: Scene.Mark = { _tag: "Rect", id: "b", role: "node", x: 0, y: 0, width: 10, height: 10 }
const markOf = (scene: Scene.Scene | undefined, id: string) =>
  Option.getOrUndefined(Array.findFirst(scene?.marks ?? [], (m) => m.id === id))

describe("Motion's M4 faults", () => {
  it.effect("an interrupt carries the velocity of a mark a hide moves in its holder group", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      // A linear hide from x 0 to −100 and opacity 1 to 0 over 1000 ms: at 500 ms its holder is at −50, half seen,
      // moving −100 px/s and fading 1/s.
      const hide = Motion.hide("b", { duration: 1000, preset: { _tag: "Pose", from: { x: -100 }, easing: "linear" } })
      const player = yield* Motion.player(Motion.seq([Motion.show(Scene.overlay(Scene.empty(200, 40), [box])), hide]))
        .pipe(Scope.provide(scope), Effect.provide(FrameClock.layerFixed(10)))
      const frames: Array<Scene.Scene> = []
      yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => frames.push(s))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(500)
      yield* player.interrupt(Motion.hold(1000))
      yield* TestClock.adjust(100)
      yield* Scope.close(scope, Exit.void)
      // Settle 400 ms (the hold's 1000 clamped), so 100 ms after the cut the impulse is 0.1 · e^(−22.5 · 0.1)
      // = 0.0105399: the mark moves −100 · 0.0105399 px in its holder (posed about its own box, so a pixel there is
      // one drawn) and its own opacity falls 2/s (1/s drawn through the holder's 0.5) to 1 − 2 · 0.0105399.
      const last = frames.at(-1)
      const b = markOf(last, "b")
      expect(last?.groups).toEqual([{ id: "b~0", pose: { x: -50 }, opacity: 0.5 }])
      expect(isRect(b) ? b.x : undefined).toBeCloseTo(-1.0539922, 6)
      expect(b?.paint?.opacity).toBeCloseTo(0.9789202, 6)
    }))

  it.effect("awaitSettled ends once the player's scope closes before it settles", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const player = yield* Motion.player(Motion.hold(1000)).pipe(Scope.provide(scope))
      const waiting = yield* Effect.forkChild(player.awaitSettled)
      yield* Effect.yieldNow
      yield* Scope.close(scope, Exit.void)
      const ended = yield* Effect.forkChild(Effect.timeoutOption(Fiber.join(waiting), "100 millis"))
      // 100 ms is a tenth of the hold: what ends then ends because the scope closed, not because the hold did.
      yield* TestClock.adjust(100)
      expect(Option.isSome(yield* Fiber.join(ended))).toBe(true)
    }))

  it.effect("films the last frame at the end itself, its overlays on", () =>
    Effect.gen(function*() {
      const red: Scene.Mark = { ...box, id: "o", width: 20, height: 20, paint: { fill: "#ff0000" } }
      // 90 ms at 30 fps: frames at 0, 33.3 and 66.7 ms, and the end at 90 (tick 3 is at 100, past the overlay).
      const timeline = Motion.empty.pipe(
        Motion.add(Motion.all([Motion.show(Scene.empty(20, 20)), Motion.overlay({ duration: 90, at: () => [red] })]))
      )
      const frames = yield* Stream.runCollect(Frames.stream(timeline, { fps: 30 }))
      expect(Array.map(frames, (f) => f.timeMs)).toEqual([0, 1000 / 30, 2000 / 30, 90])
      // The pixel at (10, 10), RGBA: the overlay's red on every frame, the last too.
      const at = (10 * 20 + 10) * 4
      expect(Array.map(frames, (f) => [...f.data.slice(at, at + 4)])).toEqual(
        globalThis.Array.from({ length: 4 }, () => [255, 0, 0, 255])
      )
    }).pipe(Effect.provide(Layer.merge(rasterizer, Text.layerFontsBuiltin))))
})

describe("Motion's camera and audit", () => {
  // A 400 × 200 scene with no frame: the whole scene fits at zoom 1 before any camera.
  const wide = Scene.empty(400, 200)
  const zoomAt = (timeline: Motion.Timeline, t: number) => timeline.sample(t).camera?.[0] ?? 1
  const zoomed = (mode?: "van-wijk-nuij") =>
    Motion.empty.pipe(Motion.add(Motion.seq([
      Motion.show(wide),
      Motion.camera({
        focus: { x: 0, y: 0, width: 100, height: 50 },
        zoom: 2,
        padding: 0,
        duration: 600,
        curve: "linear",
        ...(mode === undefined ? {} : { mode })
      })
    ])))

  it("starts a pinned zoom from the framing before the camera and ends at the pin", () => {
    // Mixed (no padding): halfway the box is 250 × 125, which fits at 1.6 with no pin; the pin's 2 is mixed in by half: 1.8.
    const mixed = zoomed()
    expect([zoomAt(mixed, 0), zoomAt(mixed, 300), zoomAt(mixed, 600)]).toEqual([1, 1.8, 2])
    // Flown, it leaves the whole scene's zoom (1) and lands on the pin (2).
    const flown = zoomed("van-wijk-nuij")
    expect([zoomAt(flown, 0), zoomAt(flown, 600)]).toEqual([1, 2])
  })

  it("checks text partly in the frame against the safe area, and not text wholly out of it", () => {
    const text = (id: string, x: number): Scene.Mark => ({
      _tag: "Text",
      id,
      role: "label",
      x,
      y: 50,
      lines: [id],
      widths: [40],
      font: { family: "Geist", size: 14 },
      anchor: "start"
    })
    // The frame is 0..200 wide: `in` (50..90) is inside the safe box 10..190, `edge` (180..220) crosses the frame's
    // edge, `gone` (300..340) is wholly past it.
    const scene = Scene.overlay(Scene.empty(200, 100), [text("in", 50), text("edge", 180), text("gone", 300)])
    const timeline = Motion.empty.pipe(Motion.add(Motion.show(scene)))
    const found = Motion.audit(timeline, { minText: 14, safeArea: { x: 10, y: 10, width: 180, height: 80 } })
    expect(Array.map(found, (f) => [f.problem.code, f.problem.message])).toEqual([
      ["outside-safe-area", "edge runs outside the safe area"]
    ])
  })
})

describe("visualSignal", () => {
  const over = (clip: Motion.Clip) =>
    Motion.empty.pipe(Motion.add(Motion.all([Motion.show(Scene.empty(200, 100)), clip])))
  const ms = Signal.computed(1000, (t) => t)

  it.effect("lays out a frame whose shape changes mid-clip, though the first and last are alike, and says it is dynamic", () =>
    Effect.gen(function*() {
      const pulse = yield* Motion.visualSignal(
        ms,
        (t) => Visual.rect({ width: t > 400 && t < 600 ? 80 : 40, height: 20 })
      )
      const timeline = over(pulse)
      const width = (t: number) => {
        const m = markOf(timeline.sample(t), "v")
        return isRect(m) ? m.width : undefined
      }
      expect([width(0), width(500), width(1000)]).toEqual([40, 80, 40])
      expect(timeline.manifest().dynamic).toBe(true)
    }))

  it.effect("draws a top-level opacity as its group's, with the visual's groups", () =>
    Effect.gen(function*() {
      // A row with an opacity draws as the group `v` holding its two rects, `v.0` and `v.1`.
      const fading = yield* Motion.visualSignal(
        ms,
        (t) =>
          Visual.withOpacity(
            Visual.row([Visual.rect({ width: 10, height: 10 }), Visual.rect({ width: 10, height: 10 })]),
            1 - t / 1000
          )
      )
      const scene = over(fading).sample(250)
      expect(scene.groups).toEqual([{ id: "v", opacity: 0.75 }])
      expect(Array.map(Array.filter(scene.marks, (m) => m.group === "v"), (m) => m.id)).toEqual(["v.0", "v.1"])
    }))

  it.effect("repaints a backdrop's host by the number layout gives it, the backdrop first", () =>
    Effect.gen(function*() {
      // `withBackdrop` lays the backdrop as `v.0` and the rect it is behind as `v.1`.
      const backed = yield* Motion.visualSignal(
        ms,
        (t) =>
          Visual.withBackdrop(
            Visual.rect({ width: 40, height: 20, fill: t < 500 ? "#ff0000" : "#0000ff" }),
            Visual.rect({ fill: "#ffffff" })
          ),
        { props: "paint-only" }
      )
      const scene = over(backed).sample(1000)
      expect([markOf(scene, "v.0")?.paint?.fill, markOf(scene, "v.1")?.paint?.fill]).toEqual(["#ffffff", "#0000ff"])
    }))

  it.effect("brings the visual's palette and defs with its marks", () =>
    Effect.gen(function*() {
      const glow: Scene.EffectDef = { _tag: "Blur", radius: 3 }
      const drawing: Scene.Scene = {
        ...Scene.overlay(Scene.empty(40, 40), [{ ...box, group: "g", paint: { fill: "brand", effect: "glow" } }]),
        groups: [{ id: "g" }],
        palette: { brand: { light: "#123456" } },
        defs: { effects: { glow } }
      }
      const scene = over(yield* Motion.visualSignal(ms, () => Visual.fromScene(drawing))).sample(500)
      expect(scene.palette["brand"]).toEqual({ light: "#123456" })
      expect(scene.defs?.effects?.["glow"]).toEqual(glow)
      expect(scene.groups).toEqual([{ id: "g" }])
    }))

  it.effect("fails with a visual's LayoutError instead of drawing nothing", () =>
    Effect.gen(function*() {
      const a = Visual.ref("a")
      const b = Visual.ref("b")
      const torn = Visual.canvas([
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(a)),
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(b))
      ]).pipe(Visual.withRelations([Visual.align("left", [a, b], { id: "one" }), Visual.align("right", [a, b])]))
      expect(yield* Effect.flip(Motion.visualSignal(ms, () => torn))).toBeInstanceOf(Solver.LayoutError)
    }))

  it("does not produce NaN opacity when carrying velocity onto a zero-opacity group", () => {
    const scene: Scene.Scene = {
      ...Scene.overlay(Scene.empty(40, 40), [
        { ...box, id: "a", group: "g", paint: { opacity: 1 } },
        { ...box, id: "b", group: "g", paint: { opacity: 0.5 } }
      ]),
      groups: [{ id: "g", opacity: 0 }]
    }
    // Positive opacity velocity pushes mark `a`'s carried opacity past 1 while its group `g` has opacity 0.
    const velocity = new Map([["a", [0, 0, 10, 0, 0]]])
    const out = carried(scene, velocity, 50, 400)
    expect(out.groups?.[0]?.opacity).toBe(0)
    for (const m of out.marks) {
      const op = m.paint?.opacity ?? 1
      expect(globalThis.Number.isFinite(op)).toBe(true)
      expect(op).toBeGreaterThanOrEqual(0)
      expect(op).toBeLessThanOrEqual(1)
    }
  })
})

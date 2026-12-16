/**
 * M5's motion and morph faults: a signal carried on past its end (a curved one, a combinator), a loop of a loop, and
 * an interrupt's carry at a rate other than 1.
 * Every expected number is worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as FrameClock from "effect-diagram/FrameClock"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Signal from "effect-diagram/Signal"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"

const box: Scene.Mark = { _tag: "Rect", id: "b", role: "node", x: 0, y: 0, width: 10, height: 10 }
const markOf = (scene: Scene.Scene | undefined, id: string) =>
  Option.getOrUndefined(Array.findFirst(scene?.marks ?? [], (m) => m.id === id))

describe("Signal carried on and looped (M5)", () => {
  const line = Signal.number(0, 100, { duration: 100 })
  const extend = <A>(s: Signal.Signal<A>) => Signal.extrapolate(s, { right: "extend" })

  it("carries a curved signal on along its end's slope, not held at its end", () => {
    // ease-in is cubic-bezier(0.42, 0, 1, 1): its last handle sits on its end, so its end's slope is the limit of
    // y′/x′ there, 1 / (1 − 0.42) = 1.7241. 100 ms past the end of a 100 ms run of 0 to 100: 100 + 100 × 1.7241.
    const eased = Signal.number(0, 100, { duration: 100, curve: "ease-in" })
    expect(extend(eased).sample(200)).toBeCloseTo(272.41, 1)
    expect(eased.sample(200)).toBe(100)
  })

  it("carries a combinator on as what it is built over carried on", () => {
    // The line at 150 ms carried on is 150: mapped ×2, 300 (a map held at its source's end read 200).
    expect(extend(Signal.map(line, (x) => x * 2)).sample(150)).toBe(300)
    // Reversed, 150 ms reads the line at 100 − 150 = −50 ms, carried on: −50.
    expect(Signal.extrapolate(Signal.reverse(line), { right: "extend" }).sample(150)).toBe(-50)
    // Left as they are, they read through their source, which holds its end.
    expect(Signal.map(line, (x) => x * 2).sample(150)).toBe(200)
  })

  it("loops an endless loop as itself, and a loop of a loop as one of the product", () => {
    // 250 ms into a 100 ms line looped is 50 ms in: 50 (`ms mod ∞` read the line at NaN, so 0).
    expect(Signal.loop(Signal.loop(line)).sample(250)).toBe(50)
    // Twice looped three times is six runs, 600 ms: 450 ms is 50 ms into the fifth; past 600 ms the end, 100.
    const six = Signal.loop(Signal.loop(line, 2), 3)
    expect([six.durationMs, six.sample(450), six.sample(700)]).toEqual([600, 50, 100])
  })
})

describe("Player carry at a rate (M5)", () => {
  it.effect("carries a fade-in on in the group that holds the mark, past the mark's own 1", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      // A linear reveal from x −100 over 1000 ms on a 10 fps clock: at 500 ms its holder is at −50 and 0.5 seen, the
      // mark's own opacity 1, moving 100 px and rising 1 a second as drawn (2 a second in the holder's space).
      const enter = Motion.reveal("b", {
        duration: 1000,
        preset: { _tag: "Pose", from: { x: -100 }, easing: "linear" }
      })
      const player = yield* Motion.player(Motion.seq([Motion.show(Scene.overlay(Scene.empty(200, 40), [box])), enter]))
        .pipe(Scope.provide(scope), Effect.provide(FrameClock.layerFixed(10)))
      const frames: Array<Scene.Scene> = []
      yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => frames.push(s))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(500)
      yield* player.interrupt(Motion.hold(1000))
      yield* TestClock.adjust(100)
      yield* Scope.close(scope, Exit.void)
      // 100 ms after the cut the impulse is 0.0105399 (settle 400 ms): the mark moves 100 · 0.0105399 px, and its own
      // opacity would be 1 + 2 · 0.0105399, so its holder takes that on, 0.5 · 1.0210798 = 0.5105399, and the mark
      // stays at 1 (it stopped at its own 1, drawn at 0.5, before).
      const last = frames.at(-1)
      const b = markOf(last, "b")
      expect(last?.groups?.length).toBe(1)
      expect(last?.groups?.[0]?.pose).toEqual({ x: -50 })
      expect(last?.groups?.[0]?.opacity).toBeCloseTo(0.5105399, 6)
      expect(b?._tag === "Rect" ? b.x : undefined).toBeCloseTo(1.0539922, 6)
      expect(b?.paint?.opacity).toBe(1)
    }))

  it.effect("carries an interrupted mark on as fast as the screen saw it, played at twice the speed", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      // A linear hide from x 0 to −100 and opacity 1 to 0 over 1000 ms, played at rate 2 on a 20 fps clock: at 300 ms
      // the timeline is at 600 ms, its holder at −60 and 0.4 seen, moving −100 px and fading 1 a timeline second
      // (−200 px and 2 a second on the screen).
      const hide = Motion.hide("b", { duration: 1000, preset: { _tag: "Pose", from: { x: -100 }, easing: "linear" } })
      const player = yield* Motion.player(Motion.seq([Motion.show(Scene.overlay(Scene.empty(200, 40), [box])), hide]))
        .pipe(Scope.provide(scope), Effect.provide(FrameClock.layerFixed(20)))
      yield* player.setRate(2)
      const frames: Array<Scene.Scene> = []
      yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => frames.push(s))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(300)
      yield* player.interrupt(Motion.hold(1000))
      yield* TestClock.adjust(50)
      yield* Scope.close(scope, Exit.void)
      // The hold plays on at rate 2: the next tick, 50 ms on, is 100 ms into it. Settle 400 ms (the hold's 1000
      // clamped): the impulse is 0.1 · e^(−22.5 · 0.1) = 0.0105399 timeline seconds, so the mark moves
      // −100 · 0.0105399 px in its holder (−200 px/s on the screen, as before the cut; carried at −200 a timeline
      // second it read −2.108) and its own opacity falls 1 / 0.4 = 2.5 a second, to 1 − 2.5 · 0.0105399.
      const last = frames.at(-1)
      const b = markOf(last, "b")
      expect(last?.groups).toEqual([{ id: "b~0", pose: { x: -60 }, opacity: 0.4 }])
      expect(b?._tag === "Rect" ? b.x : undefined).toBeCloseTo(-1.0539922, 6)
      expect(b?.paint?.opacity).toBeCloseTo(0.9736502, 6)
    }))
})

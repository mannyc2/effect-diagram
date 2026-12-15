/**
 * The stage's camera (contract C4's `CameraOptions`, spec 04 §3.3) and its player. The camera's `(x, y)` is the scene
 * point at the view's `(0, 0)` and its zoom view px per scene px, so a view point `p` shows `(x, y) + p / zoom`, and a
 * zoom by `f` about the view point `a` keeps the scene point under `a`: `x' = x + a.x / z - a.x / (z f)`. Every camera
 * below is worked from that by hand, on the slider's 300 × 100 drawing, whose middle (150, 50) the zoom keys hold
 * still. A play is driven by the `TestClock`. Every check is also run on a planted mutant, which it must reject.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Motion from "effect-diagram/Motion"
import type * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { sceneAt } from "../drag/slider.ts"
import { answered, down, key, move, rejects, rewriting, stageOf, up, wheel } from "./kit.ts"
import { TRACKPAD_PINCH } from "./trackpad.ts"

type Slider = { readonly value: number }

/** A wheel as the board's view sends it: Command held (`meta`) apart from Control (`ctrl`). */
interface KeyedWheel {
  readonly _tag: "Wheel"
  readonly at: { readonly x: number; readonly y: number }
  readonly deltaX: number
  readonly deltaY: number
  readonly ctrl: boolean
  readonly meta: boolean
}

/** The camera's place and zoom, each to 1e-9. */
const expectCamera = (stage: Stage.Stage<Slider>, x: number, y: number, zoom: number) =>
  Effect.map(SubscriptionRef.get(stage.camera), (c) => {
    const near = (v: number) => Number.round(v, 9)
    expect(Array.map([c.x, c.y, c.zoom], near)).toEqual(Array.map([x, y, zoom], near))
  })

const pinch = (at: { readonly x: number; readonly y: number }, scale: number): Stage.Input => ({
  _tag: "Pinch",
  at,
  scale
})

describe("Stage: the camera", () => {
  /** A wheel 500 px up at (100, 50) doubles the zoom: x = 0 + 100 - 50, y = 0 + 50 - 25; 500 px down undoes it. */
  const wheels = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(wheel({ x: 100, y: 50 }, -500))
      yield* expectCamera(stage, 50, 25, 2)
      yield* stage.input(wheel({ x: 100, y: 50 }, 500))
      yield* expectCamera(stage, 0, 0, 1)
    })

  it.effect("a wheel zooms about its point", () =>
    Effect.gen(function*() {
      yield* wheels(yield* stageOf())
      // Mutant: the wheel's point is lost, the zoom anchored at the view's origin.
      const stage = yield* stageOf()
      yield* rejects(wheels(rewriting(stage, (i) => (i._tag === "Wheel" ? [{ ...i, at: { x: 0, y: 0 } }] : [i]))))
    }))

  /** A pinch of 3 at (60, 40): x = 60 - 60 / 3 = 40, y = 40 - 40 / 3. */
  const pinches = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(pinch({ x: 60, y: 40 }, 3))
      yield* expectCamera(stage, 40, 40 - 40 / 3, 3)
      // A pinch that is no zoom (0, or not a number) leaves it.
      yield* stage.input(pinch({ x: 60, y: 40 }, 0))
      yield* stage.input(pinch({ x: 60, y: 40 }, globalThis.Number.NaN))
      yield* expectCamera(stage, 40, 40 - 40 / 3, 3)
    })

  it.effect("a pinch zooms by its scale about its point", () =>
    Effect.gen(function*() {
      yield* pinches(yield* stageOf())
      // Mutant: pinches are lost.
      const stage = yield* stageOf()
      yield* rejects(pinches(rewriting(stage, (i) => (i._tag === "Pinch" ? [] : [i]))))
    }))

  /**
   * About the middle (150, 50), through the default steps: + to 1.5 (x = 150 - 100, y = 50 - 100 / 3), = to 2 (x = 150
   * - 75, y = 50 - 25), - back to 1.5, and 0 back to 1 at the origin.
   */
  const steps = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(key("+"))
      yield* expectCamera(stage, 50, 50 / 3, 1.5)
      yield* stage.input(key("="))
      yield* expectCamera(stage, 75, 25, 2)
      yield* stage.input(key("-"))
      yield* expectCamera(stage, 50, 50 / 3, 1.5)
      yield* stage.input(key("0"))
      yield* expectCamera(stage, 0, 0, 1)
    })

  it.effect("the keys step through the zoom steps about the middle, and 0 goes back to zoom 1", () =>
    Effect.gen(function*() {
      yield* steps(yield* stageOf())
      // Mutant: - steps up.
      const stage = yield* stageOf()
      yield* rejects(steps(rewriting(stage, (i) => (i._tag === "Key" && i.key === "-" ? [key("+")] : [i]))))
    }))

  /**
   * Steps 0.5, 1, 2 and a most of 3: 1500 px of wheel up (8 times) stops at 3; + has no step past it; - goes to 2 about
   * the middle (the scene point (50, 50 / 3) under it: x = 50 - 75, y = 50 / 3 - 25); 1500 px down (an eighth) stops at
   * the least step, 0.5, about the origin.
   */
  const clamps = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(wheel({ x: 0, y: 0 }, -1500))
      yield* expectCamera(stage, 0, 0, 3)
      yield* stage.input(key("+"))
      yield* expectCamera(stage, 0, 0, 3)
      yield* stage.input(key("-"))
      yield* expectCamera(stage, -25, 50 / 3 - 25, 2)
      yield* stage.input(wheel({ x: 0, y: 0 }, 1500))
      yield* expectCamera(stage, -25, 50 / 3 - 25, 0.5)
    })

  it.effect("every zoom stays within its bounds, the steps' ends unless given", () =>
    Effect.gen(function*() {
      yield* clamps(yield* stageOf({ camera: { zoomSteps: [0.5, 1, 2], maxZoom: 3 } }))
      // Mutant: the page's camera options are not wired (the default steps, 0.25 to 4).
      yield* rejects(clamps(yield* stageOf()))
    }))

  /** Panning: a wheel moves the camera by its deltas (30, -40); with ctrl (a trackpad's pinch) it zooms instead. */
  const pans = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(wheel({ x: 10, y: 10 }, -40, 30))
      yield* expectCamera(stage, 30, -40, 1)
      yield* stage.input(wheel({ x: 0, y: 0 }, -500, 0, true))
      yield* expectCamera(stage, 30, -40, 2)
    })

  it.effect("a wheel pans where the page asks, and does nothing where it says none", () =>
    Effect.gen(function*() {
      yield* pans(yield* stageOf({ camera: { wheelBehavior: "pan" } }))
      const still = yield* stageOf({ camera: { wheelBehavior: "none" } })
      yield* still.input(wheel({ x: 10, y: 10 }, -500, 30, true))
      yield* expectCamera(still, 0, 0, 1)
      // Mutant: the wheel's behaviour is not wired (it zooms).
      yield* rejects(pans(yield* stageOf()))
    }))

  /**
   * Control with the wheel as a trackpad's pinch sends it (`./trackpad.ts`): 16 wheels summing to -40.5465 px, each
   * zooming by `exp(-deltaY / 100)`, the scale Chrome encodes, so all together by exp(0.405465) = 1.5 (to 1e-7), about
   * the pinch's point a = (60, 40). From (0, 0) at zoom 1 the scene point under a is a, and it stays there:
   * (x, y) + a / z = a.
   */
  const trackpad = { x: 60, y: 40 }
  const pinchesByWheel = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      for (const deltaY of TRACKPAD_PINCH) yield* stage.input(wheel(trackpad, deltaY, 0, true))
      const c = yield* SubscriptionRef.get(stage.camera)
      expect(Math.abs(c.zoom / 1.5 - 1)).toBeLessThan(0.005)
      const near = (v: number) => Number.round(v, 9)
      expect(Array.map([c.x + trackpad.x / c.zoom, c.y + trackpad.y / c.zoom], near)).toEqual([60, 40])
    })

  it.effect("Control with the wheel, a trackpad's pinch, zooms by the scale the pinch made, about its point", () =>
    Effect.gen(function*() {
      yield* pinchesByWheel(yield* stageOf())
      // Mutant: Control with the wheel zooms at a plain wheel's 500 px per doubling, 1.058 here.
      const stage = yield* stageOf()
      yield* rejects(pinchesByWheel(rewriting(stage, (i) => (i._tag === "Wheel" ? [{ ...i, ctrl: false }] : [i]))))
    }))

  /**
   * Control with a mouse's notch, 100 px up at a = (60, 40): by the cap, a plain notch's 2 ^ (100 / 500) = 2 ^ 0.2, not
   * by exp(100 / 100) = e. So (x, y) = a - a / 2 ^ 0.2.
   */
  const notch = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(wheel(trackpad, -100, 0, true))
      yield* expectCamera(stage, 60 - 60 / 2 ** 0.2, 40 - 40 / 2 ** 0.2, 2 ** 0.2)
      // A Control wheel whose delta is no number of px (not a number, or infinite either way) leaves it.
      for (const deltaY of [globalThis.Number.NaN, Infinity, -Infinity]) {
        yield* stage.input(wheel(trackpad, deltaY, 0, true))
      }
      yield* expectCamera(stage, 60 - 60 / 2 ** 0.2, 40 - 40 / 2 ** 0.2, 2 ** 0.2)
    })

  it.effect("Control with a mouse's notch zooms as a plain notch does, not by e", () =>
    Effect.gen(function*() {
      yield* notch(yield* stageOf())
      // Mutant: the notch zooms by exp(100 / 100) = e about its point, as an uncapped exp would.
      const stage = yield* stageOf()
      yield* rejects(notch(rewriting(stage, (i) => (i._tag === "Wheel" ? [pinch(i.at, Math.E)] : [i]))))
    }))

  /**
   * Command with the wheel, as the board's view sends it: `meta`, apart from Control's `ctrl`, which C4's frozen `Input`
   * does not name, so the wheel is built apart. Where the page asks a wheel to pan, Command with it zooms, as Control
   * with it does, but at a plain wheel's rate: 60 wheels of 5 px up at a = (60, 40), as a Mac's two-finger scroll sends
   * them with Command held, each by `2 ^ (5 / 500)`, so all by `2 ^ 0.6` about a: (x, y) = a - a / 2 ^ 0.6. Panned by
   * them, the camera would be at (0, -300) at zoom 1; at a pinch's rate, e³, it would be held at the most zoom, 4.
   */
  const commandWheel = (at: { readonly x: number; readonly y: number }, deltaY: number): KeyedWheel => ({
    _tag: "Wheel",
    at,
    deltaX: 0,
    deltaY,
    ctrl: false,
    meta: true
  })
  const scrolls = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      for (let i = 0; i < 60; i++) yield* stage.input(commandWheel(trackpad, -5))
      yield* expectCamera(stage, 60 - 60 / 2 ** 0.6, 40 - 40 / 2 ** 0.6, 2 ** 0.6)
    })

  it.effect("Command with the wheel zooms where a wheel pans, at a plain wheel's rate: 60 wheels of 5 px by 2 ^ 0.6", () =>
    Effect.gen(function*() {
      yield* scrolls(yield* stageOf({ camera: { wheelBehavior: "pan" } }))
      // Mutant: Command's wheels as plain wheels, without `meta`, which pan.
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* rejects(
        scrolls(
          rewriting(
            stage,
            (i) =>
              i._tag === "Wheel" ? [{ _tag: "Wheel", at: i.at, deltaX: i.deltaX, deltaY: i.deltaY, ctrl: false }] : [i]
          )
        )
      )
    }))

  /** With a drag in hand the camera holds still (the drag keeps its press's camera); the drag goes on. */
  const holds = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(down(50, 0))
      yield* stage.input(wheel({ x: 100, y: 50 }, -500))
      yield* stage.input(key("+"))
      yield* expectCamera(stage, 0, 0, 1)
      expect((yield* SubscriptionRef.get(stage.interaction))._tag).toBe("Dragging")
    })

  it.effect("the camera holds still while a drag is in hand", () =>
    Effect.gen(function*() {
      yield* holds(yield* stageOf())
      // Mutant: a wheel ends the drag in hand.
      const stage = yield* stageOf()
      yield* rejects(holds(rewriting(stage, (i) => (i._tag === "Wheel" ? [key("Escape"), i] : [i]))))
    }))

  /**
   * At zoom 2 about the origin the knob at 50 shows at (100, 100); pressed there and moved 200 px right, the pointer is
   * over the scene's (150, 50), the stop at 150, which the release lands.
   */
  const zoomedDrag = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      yield* stage.input(wheel({ x: 0, y: 0 }, -500))
      yield* stage.input(down(100, 0, 1, 100))
      yield* stage.input(move(300, 1, 1, 100))
      yield* answered(stage, 1)
      yield* stage.input(up(300, 2, 1, 100))
      expect((yield* SubscriptionRef.get(stage.state)).value).toBe(150)
    })

  it.live("a drag at zoom 2 lands the state its screen path reaches", () =>
    Effect.gen(function*() {
      yield* zoomedDrag(yield* stageOf())
      // Mutant: the zoom is lost, so the press falls beside the knob.
      const stage = yield* stageOf()
      yield* rejects(zoomedDrag(rewriting(stage, (i) => (i._tag === "Wheel" ? [] : [i]))))
    }))
})

describe("Stage: play", () => {
  /** Two scenes shown in turn: the play runs until the clock passes the timeline's end, and ends on its last scene. */
  const plays = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      const last = sceneAt(200)
      const timeline = Motion.timeline([{ _tag: "Show", scene: sceneAt(100) }, { _tag: "Show", scene: last }])
      expect(timeline.durationMs).toBeGreaterThan(40)
      const playing = yield* Effect.forkChild(stage.play(timeline), { startImmediately: true })
      yield* TestClock.adjust(timeline.durationMs - 20)
      expect(playing.pollUnsafe()).toBeUndefined()
      yield* TestClock.adjust(40)
      yield* Fiber.join(playing)
      expect(yield* SubscriptionRef.get(stage.scene)).toBe(last)
    })

  it.effect("play shows a timeline and completes once it settles, on the TestClock", () =>
    Effect.gen(function*() {
      yield* plays(yield* stageOf())
      // Mutant: play answers at once.
      const stage = yield* stageOf()
      yield* rejects(plays({ ...stage, play: () => Effect.void }))
    }))
})

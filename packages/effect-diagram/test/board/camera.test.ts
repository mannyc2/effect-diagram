/**
 * The board's own camera (contract C4's `Options.camera` and `Board.camera`, spec 04 §3.3's unified camera): a wheel, a
 * pinch and the keys `+ = - 0` move it as they move the stage's (`internal/stage/camera.ts`, shared). The board's
 * camera centres a viewport, the scene on screen's box `w × h`: its `(x, y)` is the scene point at the viewport's middle
 * `m = (w / 2, h / 2)`, and a view point `p` shows the scene point `(x, y) + (p - m) / z`. So a zoom to `z'` about the
 * view point `a` keeps the scene point `s` under `a` where `(x', y') = s - (a - m) / z'`; the keys zoom about `m`, which
 * keeps the camera's point; a pan by the view deltas `d` moves it by `d / z`. Every camera below is worked from that by
 * hand on the drag tests' flowchart (`./flow.ts`), from home (`m`, zoom 1), its size read from its drawing. A wheel's
 * zoom is `2 ^ (-deltaY / 500)`, the stage's, with Control too for a wheel of 100 px or more, as each here is (Control
 * with a few px a wheel, a trackpad's pinch, zooms by `exp(-deltaY / 100)`: `../ui/trackpad.test.ts`). Each check is
 * also run on a planted mutant, which it must reject.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Camera from "effect-diagram/Camera"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { handPath, type Made, made, model } from "./flow.ts"

/** The inputs' guards. */
const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<Board.Input>()
const isWheel = /*#__PURE__*/ isInput("Wheel")
const isPinch = /*#__PURE__*/ isInput("Pinch")
const isKey = /*#__PURE__*/ isInput("Key")

const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer()))

type Input = Board.Input
type Key = Extract<Input, { readonly _tag: "Key" }>["key"]

const wheel = (at: Scene.Point, deltaY: number, deltaX = 0, ctrl?: boolean): Input => ({
  _tag: "Wheel",
  at,
  deltaX,
  deltaY,
  ...(ctrl === undefined ? {} : { ctrl })
})
const pinch = (at: Scene.Point, scale: number): Input => ({ _tag: "Pinch", at, scale })
const key = (k: Key): Input => ({ _tag: "Key", key: k })

/** A board under test as a hand drives it: each input handled before the next, then settled. */
interface Hand {
  readonly m: Made
  /** The scene on screen's size, which the camera centres. */
  readonly w: number
  readonly h: number
  readonly send: (input: Input) => Effect.Effect<void>
}

/** The flowchart's board with `options`, its inputs rewritten on the way in by a planted mutant. */
const handOf = (
  options: Board.Options<typeof model> = {},
  rewrite: (input: Input) => ReadonlyArray<Input> = (input) => [input]
) =>
  Effect.gen(function*() {
    const m = yield* made(options)
    const { scene } = yield* m.state
    const send = (input: Input) =>
      Effect.andThen(Effect.forEach(rewrite(input), m.board.input, { concurrency: 1, discard: true }), m.settle)
    return { m, w: scene.width, h: scene.height, send } satisfies Hand
  })

/** The camera's point and zoom, each to 1e-9. */
const expectCamera = (hand: Hand, x: number, y: number, zoom: number) =>
  Effect.map(SubscriptionRef.get(hand.m.board.camera), (c) => {
    const near = (v: number) => Number.round(v, 9)
    expect(Array.map([c.x, c.y, c.zoom], near)).toEqual(Array.map([x, y, zoom], near))
  })

/** A check that must fail: on a planted mutant, its assertions. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

/** Where a scene point shows in the board's view px, through its camera now. */
const shownAt = (hand: Hand, point: Scene.Point) =>
  Effect.gen(function*() {
    const camera: Camera.Camera = yield* SubscriptionRef.get(hand.m.board.camera)
    return Board.toScreen({ ...(yield* hand.m.state), camera }, point)
  })

describe("Board: its own camera", () => {
  /**
   * A wheel 500 px up at a = (100, 50) doubles the zoom about a: s = a (home shows each scene point at its own px), so
   * (x, y) = a - (a - m) / 2 = ((100 + w / 2) / 2, (50 + h / 2) / 2). The scene point a still shows at a; 500 px down
   * zooms back to 1 about a: (x, y) = a - (a - m) = m.
   */
  const wheels = (hand: Hand) =>
    Effect.gen(function*() {
      const a = { x: 100, y: 50 }
      yield* hand.send(wheel(a, -500))
      yield* expectCamera(hand, (100 + hand.w / 2) / 2, (50 + hand.h / 2) / 2, 2)
      const shown = yield* shownAt(hand, a)
      expect(Math.hypot(shown.x - a.x, shown.y - a.y)).toBeLessThanOrEqual(0.5)
      yield* hand.send(wheel(a, 500))
      yield* expectCamera(hand, hand.w / 2, hand.h / 2, 1)
    })

  it.effect("a wheel zooms about its point: the scene point under it stays under it", () =>
    scoped(Effect.gen(function*() {
      yield* wheels(yield* handOf())
      // Mutant: a zoom about the origin, not the anchor (the wheel's point lost).
      yield* rejects(wheels(yield* handOf({}, (i) => (isWheel(i) ? [{ ...i, at: { x: 0, y: 0 } }] : [i]))))
    })))

  /** A pinch of 3 at a = (60, 40): (x, y) = a - (a - m) / 3. A pinch that is no zoom (0, or not a number) leaves it. */
  const pinches = (hand: Hand) =>
    Effect.gen(function*() {
      const x = 60 - (60 - hand.w / 2) / 3
      const y = 40 - (40 - hand.h / 2) / 3
      yield* hand.send(pinch({ x: 60, y: 40 }, 3))
      yield* expectCamera(hand, x, y, 3)
      yield* hand.send(pinch({ x: 60, y: 40 }, 0))
      yield* hand.send(pinch({ x: 60, y: 40 }, globalThis.Number.NaN))
      yield* expectCamera(hand, x, y, 3)
    })

  it.effect("a pinch zooms by its scale about its point", () =>
    scoped(Effect.gen(function*() {
      yield* pinches(yield* handOf())
      // Mutant: a zoom about the origin, not the anchor.
      yield* rejects(pinches(yield* handOf({}, (i) => (isPinch(i) ? [{ ...i, at: { x: 0, y: 0 } }] : [i]))))
    })))

  /**
   * With "pan" a wheel moves the camera by its deltas over the zoom: (30, -40) at zoom 1 gives m + (30, -40). With ctrl
   * (a trackpad's pinch) it zooms instead: 500 px up at a = (0, 0) doubles it about a, whose scene point is the
   * camera's less m, so (x, y) = (m + (30, -40) - m) - (0 - m) / 2 = (30 + w / 4, -40 + h / 4). With "none" no wheel
   * moves it, ctrl or not.
   */
  const pans = (hand: Hand) =>
    Effect.gen(function*() {
      yield* hand.send(wheel({ x: 10, y: 10 }, -40, 30))
      yield* expectCamera(hand, hand.w / 2 + 30, hand.h / 2 - 40, 1)
      yield* hand.send(wheel({ x: 0, y: 0 }, -500, 0, true))
      yield* expectCamera(hand, 30 + hand.w / 4, -40 + hand.h / 4, 2)
    })

  it.effect("a wheel pans by its deltas where the page asks, and does nothing where it says none", () =>
    scoped(Effect.gen(function*() {
      yield* pans(yield* handOf({ camera: { wheelBehavior: "pan" } }))
      const still = yield* handOf({ camera: { wheelBehavior: "none" } })
      yield* still.send(wheel({ x: 10, y: 10 }, -500, 30))
      yield* still.send(wheel({ x: 10, y: 10 }, -500, 30, true))
      yield* expectCamera(still, still.w / 2, still.h / 2, 1)
      // Mutant: the wheel's behaviour is not wired (it zooms).
      yield* rejects(pans(yield* handOf()))
    })))

  /**
   * Steps 0.5, 1 and 2, about the middle, which keeps the camera's point: + to 2, + again stays (no step past it), - to
   * 1, - to 0.5. Then a wheel 500 px up at a = (0, 0) to 1 about a: (x, y) = s - (a - m) / 1 where s, the scene point at
   * a, is m - m / 0.5 = -m, so (x, y) = -m + m = (0, 0). Then 0 goes back to zoom 1, which it is: the camera stays.
   * Last, + to 2 about the middle keeps (0, 0), and 0 goes back to 1 about the middle, still (0, 0).
   */
  const steps = (hand: Hand) =>
    Effect.gen(function*() {
      const mx = hand.w / 2
      const my = hand.h / 2
      yield* hand.send(key("+"))
      yield* expectCamera(hand, mx, my, 2)
      yield* hand.send(key("="))
      yield* expectCamera(hand, mx, my, 2)
      yield* hand.send(key("-"))
      yield* expectCamera(hand, mx, my, 1)
      yield* hand.send(key("-"))
      yield* expectCamera(hand, mx, my, 0.5)
      yield* hand.send(wheel({ x: 0, y: 0 }, -500))
      yield* expectCamera(hand, 0, 0, 1)
      yield* hand.send(key("0"))
      yield* expectCamera(hand, 0, 0, 1)
      yield* hand.send(key("+"))
      yield* expectCamera(hand, 0, 0, 2)
      yield* hand.send(key("0"))
      yield* expectCamera(hand, 0, 0, 1)
    })

  it.effect("+ and = step up through the page's zoom steps, - down, and 0 goes back to zoom 1, about the middle", () =>
    scoped(Effect.gen(function*() {
      const camera = { zoomSteps: [0.5, 1, 2] }
      yield* steps(yield* handOf({ camera }))
      // Mutant: - steps up.
      yield* rejects(steps(yield* handOf({ camera }, (i) => (isKey(i) && i.key === "-" ? [key("+")] : [i]))))
      // Mutant: the page's steps are not wired (the default steps, 0.25 to 4: + goes to 1.5).
      yield* rejects(steps(yield* handOf()))
    })))

  /**
   * Steps 0.5, 1 and 2 and a most of 3. 1500 px of wheel up at the view's origin (8 times) stops at 3: the scene point
   * there, m - m = (0, 0), stays, so (x, y) = (0, 0) + m / 3 = (w / 6, h / 6). + has no step past 3. - goes to 2 about
   * the middle, keeping (w / 6, h / 6). 1500 px down (an eighth) stops at the least step, 0.5, about the origin: its
   * scene point (w / 6, h / 6) - m / 2 = (-w / 12, -h / 12) stays, so (x, y) = (-w / 12, -h / 12) + m / 0.5 =
   * (11 w / 12, 11 h / 12).
   */
  const clamps = (hand: Hand) =>
    Effect.gen(function*() {
      const w = hand.w
      const h = hand.h
      yield* hand.send(wheel({ x: 0, y: 0 }, -1500))
      yield* expectCamera(hand, w / 6, h / 6, 3)
      yield* hand.send(key("+"))
      yield* expectCamera(hand, w / 6, h / 6, 3)
      yield* hand.send(key("-"))
      yield* expectCamera(hand, w / 6, h / 6, 2)
      yield* hand.send(wheel({ x: 0, y: 0 }, 1500))
      yield* expectCamera(hand, (11 * w) / 12, (11 * h) / 12, 0.5)
    })

  it.effect("every zoom stays within its bounds, the steps' ends unless given", () =>
    scoped(Effect.gen(function*() {
      yield* clamps(yield* handOf({ camera: { zoomSteps: [0.5, 1, 2], maxZoom: 3 } }))
      // Mutant: the page's bounds are not wired (the default steps, 0.25 to 4).
      yield* rejects(clamps(yield* handOf()))
    })))

  /** With a drag in hand the camera holds still (the drag keeps its press's camera), and the drag goes on. */
  const holds = (hand: Hand) =>
    Effect.gen(function*() {
      const [from, ...rest] = handPath((yield* hand.m.state).scene)
      if (from === undefined || rest[3] === undefined) return yield* Effect.die("no hand path")
      yield* hand.m.send("Down", from)
      yield* hand.m.send("Move", rest[3])
      yield* hand.send(wheel({ x: 100, y: 50 }, -500))
      yield* hand.send(pinch({ x: 100, y: 50 }, 2))
      yield* hand.send(key("+"))
      yield* expectCamera(hand, hand.w / 2, hand.h / 2, 1)
      expect((yield* hand.m.state).interaction._tag).toBe("Dragging")
    })

  it.effect("the camera holds still while a drag is in hand", () =>
    scoped(Effect.gen(function*() {
      yield* holds(yield* handOf())
      // Mutant: a wheel ends the drag in hand first.
      yield* rejects(holds(yield* handOf({}, (i) => (isWheel(i) ? [key("Escape"), i] : [i]))))
    })))

  /** The state a view reads shows the camera the input left, once the input is handled. */
  it.effect("the state shows the camera an input moved, once handled", () =>
    scoped(Effect.gen(function*() {
      const hand = yield* handOf()
      yield* hand.send(pinch({ x: 0, y: 0 }, 2))
      const { camera } = yield* hand.m.state
      expect([camera.x, camera.y, camera.zoom]).toEqual([hand.w / 4, hand.h / 4, 2])
    })))
})

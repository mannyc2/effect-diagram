/**
 * How a camera gets from view to view on a frame of 800 by 450: how long it takes, where it is on the way, what it does
 * on its own; and how a press shakes it.
 */
import type * as Film from "@effect-diagram/motion/Film"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { at10, page } from "./walker.ts"

const view = (x: number, y: number, zoom: number): View.View => ({ x, y, zoom })

/** The one key of a camera's move from a view to another. */
const keyOf = (pace: View.Pace | undefined, from: View.View, to: View.View, by?: string) =>
  Effect.map(
    View.camera({ pace }).manner(from, to, { length: Duration.infinity, by: Option.fromUndefinedOr(by) }),
    ({ keys: [key] }) => key
  )

layer(Page.layerOf(page))("a camera's move", (it) => {
  const here = view(100, 200, 1)
  const lengths: ReadonlyArray<
    readonly [string, View.Pace | undefined, from: View.View, to: View.View, ms: number]
  > = [
    // 300 across and 400 down are 500 px, and a frame is 800 wide.
    ["400 ms and a second for each frame's width it pans", undefined, here, view(400, 600, 1), 1025],
    ["the same the other way", undefined, view(400, 600, 1), here, 1025],
    ["less where it pans faster", { pan: 2.5 }, here, view(400, 600, 1), 650],
    ["longer by a second for each time it doubles its zoom", undefined, here, view(100, 200, 8), 3400],
    ["as long to halve it", undefined, view(100, 200, 8), here, 3400],
    ["less where it zooms faster", { zoom: 4 }, here, view(100, 200, 8), 1150],
    // At 2 px to one the 500 px are 1,000 of the screen's: 1.25 s, against 1 s for the zoom.
    ["as long as its pan where that is longer", undefined, here, view(400, 600, 2), 1650],
    ["as long as its zoom where that is longer", { pan: 2.5 }, here, view(400, 600, 2), 1400],
    ["its own least", { base: 150 }, here, view(400, 600, 1), 775],
    ["no time to where it is", { base: 150 }, here, here, 0]
  ]
  for (const [name, pace, from, to, ms] of lengths) {
    it.effect(`takes ${name}`, () =>
      Effect.gen(function*() {
        const { length, state } = yield* keyOf(pace, from, to)
        expect([Duration.toMillis(length.natural), Duration.toMillis(length.min), state]).toEqual([ms, 0, to])
      }))
  }

  it.effect("takes no time when it is told to cut, and knows no other way", () =>
    Effect.gen(function*() {
      const cut = yield* keyOf(undefined, here, view(400, 600, 2), "cut")
      expect(Duration.toMillis(cut.length.natural)).toBe(0)
      const whip = yield* Effect.flip(keyOf(undefined, here, view(400, 600, 2), "whip"))
      expect(whip).toEqual(new Script.UnknownWay({ way: "whip" }))
    }))

  it.effect("goes straight, and its zoom by the same factor each time", () =>
    Effect.gen(function*() {
      const to = view(400, 600, 4)
      const { join } = yield* keyOf({ curve: "linear" }, here, to)
      const at = (share: number) =>
        Option.getOrThrow(join).at(here, to, { share, length: Duration.seconds(1), velocity: here })
      const ways: ReadonlyArray<readonly [share: number, View.View]> = [
        [0.25, view(175, 300, Math.SQRT2)],
        [0.5, view(250, 400, 2)],
        [0.75, view(325, 500, 2 * Math.SQRT2)]
      ]
      for (const [share, { x, y, zoom }] of ways) {
        const v = yield* at(share)
        expect(v.x).toBeCloseTo(x, 6)
        expect(v.y).toBeCloseTo(y, 6)
        expect(v.zoom).toBeCloseTo(zoom, 6)
      }
      expect([yield* at(-0.5), yield* at(1.5)]).toEqual([here, to])
    }))

  it.effect("leaves from the one view exactly and arrives at the other exactly", () =>
    Effect.gen(function*() {
      // Zooms that are not themselves again after a logarithm and back.
      const from = view(100, 200, 3)
      const to = view(400, 600, 5)
      const { join } = yield* keyOf(undefined, from, to)
      const at = (share: number) =>
        Option.getOrThrow(join).at(from, to, { share, length: Duration.seconds(1), velocity: from })
      expect([yield* at(0), yield* at(1)]).toEqual([from, to])
    }))

  it.effect("starts and ends slowly unless told", () =>
    Effect.gen(function*() {
      const to = view(500, 200, 1)
      const { join } = yield* keyOf(undefined, here, to)
      const at = (share: number) =>
        Effect.map(
          Option.getOrThrow(join).at(here, to, { share, length: Duration.seconds(1), velocity: here }),
          ({ x }) => x
        )
      expect(yield* at(0.1)).toBeLessThan(125)
      expect(yield* at(0.5)).toBeCloseTo(300, 3)
      expect(yield* at(0.9)).toBeGreaterThan(475)
    }))
})

layer(Page.layerOf(page))("a camera on its own", (it) => {
  const camera = View.camera({ zoom: { max: 4 }, padding: 5 })
  const from = view(1, 2, 3)

  it.effect("is told what to look at by a box, a part or the page", () =>
    Effect.gen(function*() {
      const at = (shot: View.Shot) => camera.update(from, View.LookedAt.make({ at: shot }))
      // 90 by 40 with room round it is 100 by 50: 8 times would fit, 4 is the most.
      expect(yield* at({ x: 20, y: 30, width: 90, height: 40 })).toEqual(view(65, 50, 4))
      expect(yield* at(["far"])).toEqual(view(430, 235, 4))
      expect(yield* at("page")).toEqual(view(400, 225, 1))
      expect(yield* View.lookingAt(["near", "far"], { zoom: { max: 4 } })).toEqual(view(280, 135, 450 / 230))
    }))

  it.effect("has no action and no one to follow, and no part the page hasn't", () =>
    Effect.gen(function*() {
      const refused = (fact: View.Fact) => Effect.flip(camera.update(from, fact))
      expect(yield* refused(View.LookedAt.make({ at: "action" }))).toBeInstanceOf(Script.Unreachable)
      expect(yield* refused(View.Followed.make({ part: "far" }))).toBeInstanceOf(Script.Unreachable)
      const lost = new Script.UnknownPart({ part: "nowhere" })
      expect(yield* refused(View.LookedAt.make({ at: ["far", "nowhere"] }))).toEqual(lost)
      expect(yield* Effect.flip(View.lookingAt(["nowhere"]))).toEqual(lost)
    }))

  it.effect("draws nothing, as a page's scroll does", () =>
    Effect.gen(function*() {
      const scenes = [yield* camera.draw(from), yield* View.scroller().draw(130)]
      expect(Array.map(scenes, ({ height, marks, width }) => [width, height, marks])).toEqual([[0, 0, []], [0, 0, []]])
    }))
})

/** Someone who presses, or lets go, with this force at these times. */
const striker = (hits: ReadonlyArray<readonly [ms: number, force: number, letsGo?: true]>): Film.Cast => ({
  name: "striker",
  duration: Duration.seconds(1),
  moments: [],
  contacts: Array.map(hits, ([ms, force, letsGo]) => ({
    fact: letsGo ? Script.Dropped.make({ part: "near" }) : Script.Pressed.make({ part: "near" }),
    index: 0,
    time: Duration.millis(ms),
    frame: Script.Frame.make(ms / 100),
    force
  })),
  spans: [],
  scene: () => Effect.succeed(Scene.empty(50, 60)),
  point: () => Effect.succeedNone
})

layer(Page.layerOf(page))("a press", (it) => {
  /** Five swings a second for 400 ms, 0.02 px for each px a second, from a force of 300. */
  const shake: View.Shake = { threshold: 300, amount: 0.02, length: 400, frequency: 5 }
  const still = view(300, 200, 1)

  /** How far the camera is from where it would be at a time, in the page's px. */
  const off = (
    hits: Parameters<typeof striker>[0],
    t: number,
    options?: { readonly opening?: View.View; readonly shake?: Partial<View.Shake> }
  ) =>
    Effect.gen(function*() {
      const opening = options?.opening ?? still
      const line = yield* View.plan(Script.make([]), {
        watching: [striker(hits)],
        shake: { ...shake, ...options?.shake },
        opening
      })
      const at = yield* line.at(t)
      expect(at.zoom).toBe(opening.zoom)
      return { x: at.x - opening.x, y: at.y - opening.y }
    }).pipe(at10)
  const far = (...args: Parameters<typeof off>) => Effect.map(off(...args), ({ x, y }) => Math.hypot(x, y))

  const kicks: ReadonlyArray<readonly [string, px: number, ...Parameters<typeof off>]> = [
    ["moves the camera by its force", 20, [[200, 1000]], 200],
    ["does at the least force that shakes it", 6, [[200, 300]], 200],
    ["does not with less", 0, [[200, 299]], 200],
    ["moves it no farther than its most", 15, [[200, 1000]], 200, { shake: { most: 15 } }],
    ["moves it by as much of the screen, however near it is", 5, [[200, 1000]], 200, { opening: view(300, 200, 4) }],
    ["adds to another at the same time", 28, [[200, 1000], [200, 400]], 200],
    ["does nothing before it lands", 0, [[200, 1000]], 199],
    ["is over after its length", 0, [[200, 1000]], 600],
    ["is not letting go", 0, [[200, 1000, true]], 200]
  ]
  for (const [name, px, ...args] of kicks) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(yield* far(...args)).toBeCloseTo(px, 9)
      }))
  }

  it.effect("swings the camera across and back in each period, less each time", () =>
    Effect.gen(function*() {
      // A period is 200 ms: it is back in the middle at each half, and farthest to a side between.
      const across = (age: number) => Effect.map(off([[200, 1000]], 200 + age), ({ x }) => x)
      const a = yield* across(50)
      const b = yield* across(150)
      const c = yield* across(250)
      const d = yield* across(350)
      expect(Array.map([b, c, d], (x) => Math.sign(x / a))).toEqual([-1, 1, -1])
      expect(Array.map([b / a, c / b, d / c], (less) => Math.abs(less) < 1)).toEqual([true, true, true])
      for (const half of [100, 200, 300]) expect(yield* across(half)).toBeCloseTo(0, 9)
    }))
})

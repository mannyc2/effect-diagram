/**
 * A player cut into: what plays next goes on from the scene on screen, each mark's velocity carried at the rate it was
 * seen at, channel by channel (spec 03 §3.6). Every expected number is worked by hand.
 */
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { base, holderOf, markOf, rect } from "./boxes.ts"
import { isRect } from "./fixtures.ts"

const box: Scene.Mark = { _tag: "Rect", id: "b", role: "node", x: 0, y: 0, width: 10, height: 10 }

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
      expect(isRect(b) ? b.x : undefined).toBeCloseTo(1.0539922, 6)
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
      expect(isRect(b) ? b.x : undefined).toBeCloseTo(-1.0539922, 6)
      expect(b?.paint?.opacity).toBeCloseTo(0.9736502, 6)
    }))
})

describe("A player cut into", () => {
  const line: Scene.Mark = {
    _tag: "Path",
    id: "l",
    role: "edge",
    outline: Scene.polyline([{ x: 0, y: 30 }, { x: 100, y: 30 }])
  }
  const shown = Motion.show(Scene.overlay(Scene.empty(200, 40), [box, line]))
  const linear = { duration: 100, curve: "linear" } as const
  const move = (keyframe: Motion.Keyframe, options: Partial<Parameters<typeof Motion.animate>[2]> = {}) =>
    Motion.animate("b", [keyframe], { ...linear, ...options })
  /** A mark as drawn: how far right its box starts, how wide it is, and its opacity; none when it isn't there. */
  const drawn = (scene: Scene.Scene, id: string) =>
    Option.map(Array.findFirst(scene.marks, (m) => m.id === id), (mark) => {
      const { width, x } = Scene.boundsOf(scene, [id])
      return Array.map([x, width, Scene.effectiveOpacity(scene, mark)], Number.round(6))
    }).pipe(Option.getOrElse(() => "gone"))
  /**
   * A mark as `clips` play on a 20 fps clock, the one after cutting in at each time: before and after each cut, then 50
   * and 100 ms on. No velocity is carried, so each number is the clips' own.
   */
  const cut = (id: string, clips: Array.NonEmptyReadonlyArray<Motion.Clip>, ...times: ReadonlyArray<number>) =>
    Effect.scoped(Effect.gen(function*() {
      const player = yield* Motion.player(Motion.seq([shown, Array.headNonEmpty(clips)])).pipe(
        Effect.provide(FrameClock.layerFixed(20))
      )
      const now = Effect.map(Stream.runHead(player.frames), Option.map((scene) => drawn(scene, id)))
      const seen: Array<unknown> = []
      const look = Effect.map(now, (mark) => seen.push(Option.getOrThrow(mark)))
      for (const [clip, time] of Array.zip(Array.tailNonEmpty(clips), times)) {
        yield* TestClock.adjust(time)
        yield* look
        yield* player.interrupt(clip, { initialVelocity: new Map() })
        yield* look
      }
      yield* Effect.andThen(TestClock.adjust(50), look)
      yield* Effect.andThen(TestClock.adjust(50), look)
      return seen
    }))

  it.effect("holds what was added by each cut as one, so the tenth costs no more than the second", () =>
    Effect.scoped(Effect.gen(function*() {
      const player = yield* Motion.player(shown).pipe(Effect.provide(FrameClock.layerFixed(20)))
      const nudge = move({ pose: { x: 5 } }, { composite: "add" })
      const seen = yield* Effect.forEach(Array.range(1, 10), () =>
        Effect.gen(function*() {
          yield* player.interrupt(nudge, { initialVelocity: new Map() })
          yield* TestClock.adjust(100)
          const scene = Option.getOrThrow(yield* Stream.runHead(player.frames))
          return [Scene.boundsOf(scene, ["b"]).x, (scene.groups ?? []).length]
        }), { concurrency: 1 })
      // 5 more to the right each time, held in one group for all that came before and one for its own.
      expect(seen).toEqual(Array.makeBy(10, (i) => [5 * (i + 1), i === 0 ? 1 : 2]))
    })))

  it.effect("comes home by a camera's reset, whatever the cameras before the cut have done", () =>
    Effect.gen(function*() {
      const turned = Motion.camera({ focus: { x: 0, y: 0, width: 50, height: 10 }, rotate: 30, ...linear })
      const near = Motion.camera({ focus: ["b"], ...linear })
      const reset = Motion.camera("reset", linear)
      /** The scene's camera once each of `clips` has cut in, `after` ms from the one before, and the last has played. */
      const camera = (
        viewport: Motion.TimelineOptions["viewport"],
        after: number,
        ...clips: ReadonlyArray<Motion.Clip>
      ) =>
        Effect.scoped(Effect.gen(function*() {
          const player = yield* Motion.player(Motion.seq([shown, turned]), { viewport }).pipe(
            Effect.provide(FrameClock.layerFixed(20))
          )
          for (const clip of clips) yield* Effect.andThen(TestClock.adjust(after), player.interrupt(clip))
          yield* TestClock.adjust(200)
          const scene = Option.getOrThrow(yield* Stream.runHead(player.frames))
          return Array.map(scene.camera ?? [], (v) => Number.round(v, 6) + 0)
        }))
      const none = [1, 0, 0, 1, 0, 0]
      // From where the camera rests, from half way there, and from a second one on a mark, cut in after the first.
      expect(yield* camera(undefined, 200, reset)).toEqual(none)
      expect(yield* camera(undefined, 50, reset)).toEqual(none)
      expect(yield* camera(undefined, 200, near, reset)).toEqual(none)
      // A frame of 400 by 100 holds the scene, 200 by 40, at twice its size and 10 down.
      expect(yield* camera(Viewport.make({ width: 400, height: 100 }), 200, near, reset)).toEqual([2, 0, 0, 2, 0, 10])
    }))

  it.effect("goes on from what an animation has on screen, channel by channel", () =>
    Effect.gen(function*() {
      // On its way to 20 it is at 10 and half seen, and is sent to 60: that says nothing of its opacity.
      const first = move({ pose: { x: 20 }, opacity: 0 })
      const half = [10, 10, 0.5]
      expect(yield* cut("b", [first, move({ pose: { x: 60 } })], 50)).toEqual([half, half, [35, 10, 0.5], [
        60,
        10,
        0.5
      ]])
      // One that adds lies over it: 10 and all of 60.
      const more = move({ pose: { x: 60 } }, { composite: "add" })
      expect(yield* cut("b", [first, more], 50)).toEqual([half, half, [40, 10, 0.5], [70, 10, 0.5]])
      // Cut twice, from where the second has it, 35, back to 0.
      expect(yield* cut("b", [first, move({ pose: { x: 60 } }), move({ pose: { x: 0 }, opacity: 1 })], 50, 50)).toEqual(
        [half, half, [35, 10, 0.5], [35, 10, 0.5], [17.5, 10, 0.75], [0, 10, 1]]
      )
      // A line drawn halfway is drawn on from there, to its whole length.
      const draws = (from: number) => Motion.animate("l", [{ at: 0, trim: from }, { trim: 1 }], linear)
      const on = Motion.animate("l", [{ trim: 1 }], linear)
      expect(yield* cut("l", [draws(0), on], 50)).toEqual([[0, 50, 1], [0, 50, 1], [0, 75, 1], [0, 100, 1]])
    }))

  it.effect("ends with a mark as it is drawn where it is revealed anew, and gone where it is hidden", () =>
    Effect.gen(function*() {
      const slide = { ...linear, preset: { _tag: "Pose", from: { x: -40 }, easing: "linear" } } as const
      const enter = Motion.reveal("b", slide)
      const leave = Motion.hide("b", slide)
      const half = [-20, 10, 0.5]
      expect(yield* cut("b", [leave, enter], 50)).toEqual([half, [-40, 10, 0], half, [0, 10, 1]])
      // Hidden while it comes in, it goes out from where it is: 20 more to the left and half as much seen, halfway.
      expect(yield* cut("b", [enter, leave], 50)).toEqual([half, half, [-40, 10, 0.25], "gone"])
      // It comes back whole after another cut between, and when it had gone.
      const other = Motion.animate("l", [{ opacity: 0.5 }], linear)
      expect(yield* cut("b", [leave, other, enter], 50, 50)).toEqual([half, half, half, [-40, 10, 0], half, [0, 10, 1]])
      expect(yield* cut("b", [leave, enter], 150)).toEqual(["gone", [-40, 10, 0], half, [0, 10, 1]])
      const draw = { ...linear, preset: "draw" } as const
      expect(yield* cut("l", [Motion.reveal("l", draw), Motion.reveal("l", draw)], 50)).toEqual(
        [[0, 50, 1], [0, 0, 1], [0, 50, 1], [0, 100, 1]]
      )
    }))

  it.effect("moves what an animation holds on to its place in the next scene", () =>
    Effect.gen(function*() {
      const inGroup = (id: string, x: number): Scene.Mark => ({
        _tag: "Rect",
        id,
        role: "node",
        x,
        y: 0,
        width: 10,
        height: 10,
        group: "g"
      })
      const plain = Scene.overlay(Scene.empty(200, 40), [box, line])
      const grouped = {
        ...Scene.overlay(Scene.empty(200, 40), [inGroup("b", 0), inGroup("c", 100)]),
        groups: [{ id: "g" }]
      }
      const next = (scene: Scene.Scene) => Motion.show(scene, { transition: linear })
      // Held 20 to the right and at 0.4, it is half way home after half of the 100 ms.
      const first = move({ pose: { x: 20 }, opacity: 0.4 })
      expect(yield* cut("b", [first, next(plain)], 200)).toEqual(
        [[20, 10, 0.4], [20, 10, 0.4], [10, 10, 0.7], [0, 10, 1]]
      )
      // Twice as large about its middle, 5: from -5 to 15.
      const larger = move({ pose: { scale: 2 } })
      expect(yield* cut("b", [larger, next(plain)], 200)).toEqual(
        [[-5, 20, 1], [-5, 20, 1], [-2.5, 15, 1], [0, 10, 1]]
      )
      // A group's marks too, though the next scene has that group.
      const all = Motion.seq([next(grouped), Motion.animate("g", [{ pose: { x: 20 }, opacity: 0.4 }], linear)])
      expect(yield* cut("c", [all, next(grouped)], 300)).toEqual(
        [[120, 10, 0.4], [120, 10, 0.4], [110, 10, 0.7], [100, 10, 1]]
      )
    }))

  it.effect("lets go of what it left as another scene is shown", () =>
    Effect.gen(function*() {
      const next = Motion.show(Scene.overlay(Scene.empty(200, 40), [box, line]), { transition: { duration: 100 } })
      const first = move({ pose: { x: 20 } })
      const straight = yield* cut("b", [first, next], 50)
      expect([straight[1], straight[3]]).toEqual([[10, 10, 1], [0, 10, 1]])
      // What it has moved itself by then stays there, as in any timeline, and does not jump as the scene comes.
      const moved = Motion.seq([move({ pose: { x: 60 } }, { duration: 50 }), next])
      expect(yield* cut("b", [first, moved], 50)).toEqual([[10, 10, 1], [10, 10, 1], [60, 10, 1], [60, 10, 1]])
    }))
})

describe("Player.interrupt carries every channel (spec 03 §3.6, M6)", () => {
  // An interrupt's velocity is laid over what plays next as `v · t · e^(−9t / settle)`, t in seconds: 100 ms after the
  // cut, with a hold's 1000 ms settle held to 400, that is 0.1 · e^(−2.25) = 0.0105399 seconds of it.
  const K = 0.1 * Math.exp(-2.25)
  /** The frames a player draws on a 10 fps clock, cut at `cutMs` by a hold and read 100 ms on. */
  const cut = (clip: Motion.Clip, cutMs: number, velocity?: ReadonlyMap<string, ReadonlyArray<number>>) =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const player = yield* Motion.player(clip).pipe(Scope.provide(scope), Effect.provide(FrameClock.layerFixed(10)))
      const frames: Array<Scene.Scene> = []
      yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => frames.push(s))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(cutMs)
      yield* player.interrupt(Motion.hold(1000), velocity === undefined ? undefined : { initialVelocity: velocity })
      yield* TestClock.adjust(100)
      yield* Scope.close(scope, Exit.void)
      return frames.at(-1) ?? Scene.empty(0, 0)
    })

  it.effect("a mark turning and growing in its holder goes on turning and growing as fast as it was seen to", () =>
    Effect.gen(function*() {
      // `b` turned to 90° and grown to twice its size over 1000 ms, evenly: cut at 500 ms its holder stands at 45° and
      // 1.5, turning 90° and growing 1 a second as drawn.
      const spin = Motion.animate("b", [{ pose: { rotate: 90, scale: 2 } }], { duration: 1000, curve: "linear" })
      const last = yield* cut(Motion.seq([Motion.show(base), spin]), 500)
      expect(holderOf(last, "b")?.pose).toMatchObject({ rotate: 45, scale: 1.5 })
      // The holder stays where the cut found it and the mark takes the carry on: 90 K degrees more, and, inside a
      // holder at 1.5, (1 / 1.5) K of its own size more, so it is drawn 1 · K larger.
      const pose = markOf(last, "b")?.pose
      expect(pose?.rotate).toBeCloseTo(90 * K, 6)
      expect(pose?.scale).toBeCloseTo(1 + K / 1.5, 6)
      // It turns about its own middle, so it goes nowhere.
      expect(Scene.bounds([{ ...rect("b", 180), ...markOf(last, "b"), pose: undefined }])).toMatchObject({
        x: 180,
        y: 80
      })
    }))

  it.effect("a colour's velocity is carried in OKLab", () =>
    Effect.gen(function*() {
      // Black lightening at 0.5 / K a second of OKLab's L: 100 ms after the cut it stands at L 0.5, linear 0.125, which
      // sRGB writes #636363. Its channels are x, y, opacity, turn, scale, then L, a and b.
      const black = Scene.overlay(Scene.empty(400, 200), [{ ...rect("b", 180), paint: { fill: "#000000" } }])
      const last = yield* cut(Motion.show(black), 100, new Map([["b", [0, 0, 0, 0, 0, 0.5 / K, 0, 0]]]))
      expect(markOf(last, "b")?.paint?.fill).toBe("#636363")
    }))
})

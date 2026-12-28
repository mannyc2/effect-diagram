/**
 * M5's motion and morph faults: a signal carried on past its end (a curved one, a combinator), a loop of a loop, and
 * an interrupt's carry at a rate other than 1. And what an interrupt goes on from.
 * Every expected number is worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { isPath, isRect } from "./fixtures.ts"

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

describe("visualSignal (M5)", () => {
  it.effect("lays out a frame whose stroke width changes: an arrowhead's length follows it", () =>
    Effect.gen(function*() {
      // Two boxes in a row, centred, 50 apart: `a` 40 × 20 at 0, `b` 10 × 10 at 90. The line from `a`'s centre to `b`'s
      // ends at `b`'s left side, x 90, its head reaching back 6 × max(1, 0.8 × width): 6 px at width 1, 48 at 10.
      const width = Signal.number(1, 10, { duration: 1000 })
      const clip = yield* Motion.visualSignal(width, (w) => {
        const a = Visual.ref("a")
        const b = Visual.ref("b")
        return Visual.row([
          Visual.rect({ width: 40, height: 20 }).pipe(Visual.bind(a)),
          Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(b))
        ], { gap: 50, align: "center" }).pipe(
          Visual.withOverlay([Visual.connect(a.center, b.center, { id: "e", arrow: "end", strokeWidth: w })])
        )
      })
      const timeline = Motion.empty.pipe(Motion.add(Motion.all([Motion.show(Scene.empty(200, 100)), clip])))
      const back = (t: number) => {
        const head = markOf(timeline.sample(t), "e.head0")
        const xs = isPath(head)
          ? Array.filter(head.outline.contours[0]?.points ?? [], (_, i) => i % 2 === 0)
          : []
        return Array.isReadonlyArrayNonEmpty(xs) ? Array.min(xs, Order.Number) : undefined
      }
      expect([back(0), back(1000)]).toEqual([84, 42])
      expect(timeline.manifest().dynamic).toBe(true)
    }))

  it.effect("draws a visual's group apart from a host's group of the same name", () =>
    Effect.gen(function*() {
      // The host draws `h` in its group `v` at 0.5; the visual's row at 0.75 draws as its own group `v`, renamed
      // `v~o1` so its rects `v.0` and `v.1` are not drawn in the host's.
      const host = {
        ...Scene.overlay(Scene.empty(200, 100), [{ ...box, id: "h", group: "v" }]),
        groups: [{ id: "v", opacity: 0.5 }]
      }
      const row = yield* Motion.visualSignal(
        Signal.constant(0, 1000),
        () =>
          Visual.withOpacity(
            Visual.row([Visual.rect({ width: 10, height: 10 }), Visual.rect({ width: 10, height: 10 })]),
            0.75
          )
      )
      const scene = Motion.empty.pipe(Motion.add(Motion.all([Motion.show(host), row]))).sample(500)
      expect(scene.groups).toEqual([{ id: "v", opacity: 0.5 }, { id: "v~o1", opacity: 0.75 }])
      expect(Array.map(scene.marks, (m) => [m.id, m.group])).toEqual([["h", "v"], ["v.0", "v~o1"], ["v.1", "v~o1"]])
    }))
})

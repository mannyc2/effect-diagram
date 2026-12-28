/**
 * A film played as a timeline is (DESIGN-3 §16, §17): `Motion.frames` gives its own frames, the ones `Film.record`
 * takes, paced on the `Clock` or pulled; `Motion.play` seeks it at any times in any order and gets the same scenes; a
 * timeline (a build, a camera move, a transition) plays in it beside its lines, sought by the same times; a fact and
 * a timeline's step on the same narrated word come out at the same time; and `Motion.audit` checks its frames.
 */
import * as Transition from "@effect-diagram/morph/Transition"
import * as Film from "@effect-diagram/motion/Film"
import * as HostTesting from "@effect-diagram/motion/HostTesting"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Rational from "effect/Rational"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { dot, page, rest } from "./script-actor.ts"

const THIRTY = Rational.makeUnsafe(30n, 1n)
const at30 = Effect.provideService(Script.FrameRate, THIRTY)

/** A line of text at a place, `size` px, its part its id. */
const text = (id: string, x: number, y: number, width: number, size = 14): Scene.Mark => ({
  _tag: "Text",
  id,
  role: "label",
  part: id,
  x,
  y,
  lines: [id],
  widths: [width],
  font: { family: "Geist", size },
  anchor: "start"
})

/** Two boxes and a title, 1280 × 720: what the timelines show. */
const board: Scene.Scene = Scene.overlay(Scene.empty(1280, 720), [
  { _tag: "Rect", id: "a", role: "node", part: "a", x: 100, y: 300, width: 200, height: 100 },
  { _tag: "Rect", id: "b", role: "node", part: "b", x: 800, y: 300, width: 200, height: 100 },
  text("title", 100, 100, 200)
])

/** The dot hops onto the command bar and presses copy: a line with a contact, at 30 fps. */
const hop = Script.plan(
  Script.make([
    Script.at(500, Script.Arrived.make({ on: "command" })),
    Script.at(1000, Script.Pressed.make({ part: "copy" }))
  ]),
  dot,
  { ...rest, x: 300, y: 200 }
).pipe(at30)

/** Frame `i`'s time at 30 fps, in ms to the nanosecond, as a film keeps it. */
const timeOf = (i: number) => Duration.toMillis(Duration.millis((i * 1000) / 30))

/** A mark of a scene by id. */
const markOf = (scene: Scene.Scene, id: string): Scene.Mark =>
  Option.getOrThrow(Array.findFirst(scene.marks, (m) => m.id === id))

/** A mark without the id and group a film's placing gives it. */
const unplaced = (m: Scene.Mark) => {
  const { group: _group, id: _id, ...rest } = m
  return rest
}

/** Whether two maps are the same to a hair: a film's unscrolled line moves by −0, where the timeline's map has 0. */
const near = (a: Scene.Matrix, b: Scene.Matrix): boolean => Array.every(a, (v, i) => Math.abs(v - (b[i] ?? NaN)) < 1e-9)

layer(Page.layerOf(page))("A film played as a timeline", (it) => {
  it.effect("Motion.frames gives a film's own frames: as many as Film.length, the scenes Film.record shows", () =>
    Effect.gen(function*() {
      const line = yield* hop
      const film = Film.make({
        cast: [Film.cast(line, "dot"), Film.cast(Motion.build(board), "build")],
        width: 1280,
        height: 720
      })
      const pulled = yield* Stream.runCollect(Motion.frames(film, { paced: false }))
      expect(pulled.length).toBe(Film.length(film))
      const host = yield* HostTesting.recorder()
      const recorded = yield* Stream.runCollect(Film.record(film)).pipe(Effect.provide(host.layer))
      expect(pulled).toEqual(Array.map(recorded, (c) => c.frame.scene))
      // Data last, as a timeline's.
      expect(yield* Stream.runCollect(Motion.frames({ paced: false })(film))).toEqual(pulled)
      expect(yield* Stream.runCollect(Motion.play(Stream.make(0, 500))(film))).toEqual([pulled[0], pulled[15]])
      // At another rate: the film sought at that rate's frames, up to the one showing its end.
      const tenths = Math.floor(Duration.toMillis(film.duration) / 100)
      expect(yield* Stream.runCollect(Motion.frames(film, { fps: 10, paced: false }))).toEqual(
        yield* Stream.runCollect(Motion.play(film, Stream.map(Stream.range(0, tenths), (k) => k * 100)))
      )
    }))

  it.effect("each frame is a seek: a film pulled in any order through Motion.play gives Motion.frames' scenes", () =>
    Effect.gen(function*() {
      const line = yield* hop
      const film = Film.make({
        cast: [Film.cast(Motion.build(board), "build"), Film.cast(line, "dot")],
        width: 1280,
        height: 720,
        camera: (t) => Effect.succeed<Scene.Matrix>([1, 0, 0, 1, -t / 100, 0])
      })
      const inOrder = yield* Stream.runCollect(Motion.frames(film, { paced: false }))
      const indexes = Array.makeBy(inOrder.length, (i) => i)
      const shuffled = Array.sort(indexes, Order.mapInput(Order.Number, (i: number) => (i * 41) % 101))
      expect(shuffled).not.toEqual(indexes)
      const sought = yield* Stream.runCollect(Motion.play(film, Stream.fromIterable(Array.map(shuffled, timeOf))))
      expect(sought).toEqual(Array.map(shuffled, (i) => inOrder[i]))
      expect(yield* Stream.runCollect(Motion.frames(film, { paced: false }))).toEqual(inOrder)
    }).pipe(at30))

  it.effect("paced, each of a film's frames waits for its time on the Clock, to the whole ms", () =>
    Effect.gen(function*() {
      const film = Film.make({
        cast: [Film.cast(Motion.build(board), "build")],
        width: 1280,
        height: 720,
        rate: THIRTY
      })
      const last = Film.length(film) - 1
      expect(last).toBe(36)
      const fiber = yield* Effect.forkChild(Stream.runCollect(Motion.frames(film)))
      yield* TestClock.adjust(Math.round(timeOf(last)) - 1)
      expect(fiber.pollUnsafe()).toBeUndefined()
      yield* TestClock.adjust(1)
      expect(yield* Fiber.join(fiber)).toEqual(yield* Stream.runCollect(Motion.frames(film, { paced: false })))
    }))

  it.effect("a timeline plays in a film beside its lines, sought by the same times, with no contacts", () =>
    Effect.gen(function*() {
      const line = yield* hop
      const build = Motion.build(board)
      const film = Film.make({ cast: [Film.cast(line, "dot"), Film.cast(build, "build")], width: 1280, height: 720 })
      const cast = film.cast[1]
      expect(cast && [cast.moments, cast.contacts, cast.spans, cast.rate]).toEqual([[], [], [], undefined])
      expect(film.cues).toEqual(Array.map(line.contacts, (c) => ({ ...c, line: "dot" })))
      expect(Duration.toMillis(film.duration)).toBe(Math.max(Duration.toMillis(line.duration), build.durationMs))
      for (const t of [0, 450, 1000, build.durationMs]) {
        const { scene } = yield* Film.frame(film, t)
        const own = build.at(t)
        const built = Array.filter(scene.marks, (m) => String.startsWith(m.id, "build/"))
        expect(Array.map(built, (m) => m.id)).toEqual(Array.map(own.marks, (m) => `build/${m.id}`))
        for (const m of own.marks) {
          const placed = markOf(scene, `build/${m.id}`)
          expect(unplaced(placed)).toEqual(unplaced(m))
          expect(Scene.effectiveOpacity(scene, placed)).toBeCloseTo(Scene.effectiveOpacity(own, m), 12)
        }
        expect(unplaced(markOf(scene, "dot/dot"))).toEqual(unplaced(markOf(yield* line.scene(t), "dot")))
      }
    }))

  it.effect("a timeline's camera and a transition are drawn in a film as they draw themselves", () =>
    Effect.gen(function*() {
      // A layer behind the world takes half the camera, and one pinned to the viewport none.
      const layered = Scene.group(
        Scene.group(board, { id: "back", parallax: 0.5 }, [
          { _tag: "Rect", id: "hill", role: "decoration", x: 0, y: 500, width: 1280, height: 220 }
        ]),
        { id: "hud", space: "viewport" },
        [text("score", 20, 40, 80)]
      )
      const zoom = Motion.timeline([
        { _tag: "Show", scene: layered },
        { _tag: "Camera", frame: ["b"], duration: 300 },
        { _tag: "Hold", duration: 100 }
      ])
      const moved = Transition.between(board, Scene.translate(board, { x: 40, y: 0 }), { duration: 400 })
      const film = Film.make({
        cast: [Film.cast(zoom, "zoom"), Film.cast(moved, "moved", { fixed: true })],
        width: 1280,
        height: 720
      })
      expect([film.cast[1]?.fixed, zoom.at(300).camera === undefined]).toEqual([true, false])
      for (const t of [0, 150, 300, 400]) {
        const { scene } = yield* Film.frame(film, t)
        for (const [name, own] of [["zoom", zoom.at(t)], ["moved", moved.at(t)]] as const) {
          for (const m of own.marks) {
            const drawn = Scene.worldTransform(scene, markOf(scene, `${name}/${m.id}`))
            expect(near(drawn, Scene.worldTransform(own, m))).toBe(true)
          }
        }
      }
    }))

  it.effect("a fact and a timeline's step on the same narrated word come out at the same time, sought in a film", () =>
    Effect.gen(function*() {
      const narration = [{ word: "now", time: 1000 }]
      const line = yield* Script.plan(
        Script.make([Script.onWord("now", Script.Arrived.make({ on: "command" }))]),
        dot,
        { ...rest, x: 300, y: 200 },
        { narration }
      )
      const pinned = Array.filter(line.moments, (m) => m.pinned)
      expect(Array.map(pinned, (m) => [m.name, Duration.toMillis(m.time), m.frame])).toEqual([["touchdown", 1000, 30]])
      const words = Motion.timeline([
        { _tag: "Show", scene: board },
        { _tag: "Reveal", targets: ["title"], duration: 300, start: { _tag: "Cue", word: "now" } }
      ], { narration })
      const film = Film.make({ cast: [Film.cast(line, "dot"), Film.cast(words, "words")], width: 1280, height: 720 })
      const [before, on, after] = yield* Stream.runCollect(Motion.play(
        film,
        Stream.make(29, 30, 31).pipe(
          Stream.map(timeOf)
        )
      ))
      // How much of the title shows: none while it is hidden, whether drawn at no opacity or not drawn.
      const title = (s: Scene.Scene | undefined) =>
        s === undefined ? NaN : Option.match(Array.findFirst(s.marks, (m) => m.id === "words/title"), {
          onNone: () => 0,
          onSome: (m) => Scene.effectiveOpacity(s, m)
        })
      const where = (s: Scene.Scene | undefined, id: string) =>
        s === undefined ? undefined : Scene.boundsOf(Scene.filter(s, (m) => m.id === id))
      // On the word's frame the dot has landed, and the title's reveal starts: hidden until then, showing after.
      const landing = where(yield* line.scene(1000), "dot")
      expect(where(on, "dot/dot")).toEqual(landing)
      expect(where(before, "dot/dot")).not.toEqual(landing)
      expect([title(before), title(on)]).toEqual([0, 0])
      expect(title(after)).toBeGreaterThan(0)
    }).pipe(at30))
})

/** Text a film's frames show: one cut by the frame, one too small, one wholly out, one revealed at 500 ms. */
const texts: Scene.Scene = Scene.overlay(Scene.empty(400, 300), [
  text("cut", 360, 50, 80),
  text("far", 900, 50, 40),
  text("small", 40, 120, 40, 9),
  text("late", 40, 200, 40, 9),
  text("edge", 6, 260, 40)
])

/** How a finding reads: its code, where, its words, and its times to the ms. */
const read = (
  f: Motion.Finding
) => [f.problem.code, f.problem.at, f.problem.message, Math.round(f.start), Math.round(f.end)]

layer(Page.layerOf(page))("Motion.audit on a film", (it) => {
  it.effect("checks the text a viewer sees on its frames, ten a second, each problem at its line with its frames", () =>
    Effect.gen(function*() {
      const words = Motion.timeline([
        { _tag: "Show", scene: texts },
        { _tag: "Reveal", targets: ["late"], duration: 300, start: { _tag: "At", time: 500 } }
      ])
      const film = Film.make({ cast: [Film.cast(words, "words")], width: 400, height: 300, rate: THIRTY })
      expect(Film.length(film)).toBe(25)
      // Wholly out of the frame, or hidden, text shows nothing to read: the late text is checked once it shows.
      expect(Array.map(yield* Motion.audit(film), read)).toEqual([
        [
          "outside-safe-area",
          "/cast/0/cut",
          "words/cut runs outside the safe area, on frames 0 to 24 (0 to 0.8 s)",
          0,
          800
        ],
        ["small-text", "/cast/0/small", "words/small is 9.0 px, under 11, on frames 0 to 24 (0 to 0.8 s)", 0, 800],
        ["small-text", "/cast/0/late", "words/late is 9.0 px, under 11, on frames 18 to 24 (0.6 to 0.8 s)", 600, 800]
      ])
      // A safe area of one's own, and a least size.
      const inset = yield* Motion.audit(film, { safeArea: { x: 20, y: 20, width: 360, height: 260 }, minText: 8 })
      expect(Array.map(inset, (f) => [f.problem.code, f.problem.at])).toEqual([
        ["outside-safe-area", "/cast/0/cut"],
        ["outside-safe-area", "/cast/0/edge"]
      ])
      // Data last, as a timeline's.
      expect(yield* Motion.audit({ minText: 8 })(film)).toEqual(yield* Motion.audit(film, { minText: 8 }))
    }))

  it.effect("looks at the frame of every moment of a line, between the tenths", () =>
    Effect.gen(function*() {
      // A line whose text the frame cuts only around its landing, at 1050 ms: frame 32 shows it, no tenth does.
      const flash: Film.Cast = {
        name: "flash",
        duration: Duration.millis(2000),
        moments: [{
          name: "touchdown",
          fact: 0,
          time: Duration.millis(1050),
          frame: Script.Frame.make(32),
          pinned: true,
          speed: 0
        }],
        contacts: [],
        spans: [],
        scene: (t) =>
          Effect.succeed(Scene.overlay(
            Scene.empty(400, 300),
            Number.between(t, { minimum: 1050, maximum: 1080 }) ? [text("x", 380, 50, 60)] : []
          )),
        point: () => Effect.succeedNone
      }
      const film = Film.make({ cast: [flash], width: 400, height: 300, rate: THIRTY })
      expect(Array.map(yield* Motion.audit(film), read)).toEqual([
        ["outside-safe-area", "/cast/0/x", "flash/x runs outside the safe area, on frame 32 (1.067 s)", 1067, 1067]
      ])
      // With no moment there, the tenths miss it; looked at as often as the film has frames (or more), it is found.
      const noMoment = Film.make({ cast: [{ ...flash, moments: [] }], width: 400, height: 300, rate: THIRTY })
      expect(yield* Motion.audit(noMoment)).toEqual([])
      expect(Array.map(yield* Motion.audit(noMoment, { fps: 1000 }), read)).toEqual([
        ["outside-safe-area", "/cast/0/x", "flash/x runs outside the safe area, on frame 32 (1.067 s)", 1067, 1067]
      ])
    }))
})

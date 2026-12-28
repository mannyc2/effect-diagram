/**
 * Which frames a film has and what each shows. Frame `i` of a film at `r` a second is at `i / r` s, the first at 0 and
 * the last the one that shows its end: the last at or before it. The film's one actor stands a px to the right for each
 * ms, so where a frame draws it says what time it was drawn at.
 */
import * as Film from "@effect-diagram/motion/Film"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Rational from "effect/Rational"
import * as Stream from "effect/Stream"
import { box, drawnAs } from "./boxes.ts"
import { at10, page } from "./walker.ts"

const rate = (num: bigint, den = 1n) => Rational.makeUnsafe(num, den)
const TEN = rate(10n)
const NTSC = rate(30_000n, 1001n)

/** An actor `ms` long that is `t` px from the left, and `y` from the top, at `t` ms. */
const runner = (ms: number, options?: Partial<Film.Cast> & { readonly y?: number }): Film.Cast => {
  const { y = 40, ...rest } = options ?? {}
  return {
    name: "runner",
    duration: Duration.millis(ms),
    moments: [],
    contacts: [],
    spans: [],
    scene: (t) => Effect.succeed(Scene.overlay(Scene.empty(50, 60), [box("a", t - 10, y - 5, 20, 10)])),
    point: () => Effect.succeedNone,
    ...rest
  }
}

const film = (cast: ReadonlyArray<Film.Cast>, options?: { readonly rate?: Rational.Rational }) =>
  Film.make({ cast, width: 400, height: 200, ...options })

/** The time each frame of a film was drawn at, read off its actor. */
const times = (f: Film.Film, options?: { readonly fps?: number }) =>
  Effect.map(
    Stream.runCollect(Motion.frames(f, { paced: false, ...options })),
    Array.map((s) => drawnAs(s, "runner/a")?.at[0])
  )

const press = (frame: number, part: string): Script.Contact => ({
  fact: Script.Pressed.make({ part }),
  index: 0,
  time: Duration.zero,
  frame: Script.Frame.make(frame),
  force: 0
})

describe("a film's frames", () => {
  const films: ReadonlyArray<readonly [string, ms: number, Rational.Rational, ReadonlyArray<number>]> = [
    ["one, at its start, where it lasts no time", 0, TEN, [0]],
    ["one where it ends before the second", 99, TEN, [0]],
    ["a last one at its end, where the two fall together", 300, TEN, [0, 100, 200, 300]],
    ["a last one before its end, where they don't", 250, TEN, [0, 100, 200]],
    ["each at its own time, where that is no whole ms", 1000, rate(3n), [0, 333.333, 666.667, 1000]],
    ["each at its own time at a rate that is no whole number", 101, NTSC, [0, 33.367, 66.733, 100.1]]
  ]
  for (const [name, ms, at, expected] of films) {
    it.effect(`are ${name}`, () =>
      Effect.gen(function*() {
        const f = film([runner(ms)], { rate: at })
        expect(yield* times(f)).toEqual(expected)
        expect(Film.length(f)).toBe(expected.length)
      }))
  }

  it.effect("are one of nothing for a film of nothing, as large as the film", () =>
    Effect.gen(function*() {
      const f = film([])
      expect([Film.length(f), Duration.toMillis(f.duration), f.cues]).toEqual([1, 0, []])
      const [only] = yield* Stream.runCollect(Motion.frames(f, { paced: false }))
      expect([only?.marks, only?.width, only?.height]).toEqual([[], 400, 200])
    }))

  it.effect("are as many a second as asked for, where a film is played at another rate than its own", () =>
    Effect.gen(function*() {
      const f = film([runner(450)], { rate: TEN })
      expect(yield* times(f, { fps: 5 })).toEqual([0, 200, 400])
      expect(yield* times(f, { fps: 4 })).toEqual([0, 250])
      // A rate that is none is not taken.
      for (const fps of [0, -2, NaN]) expect(yield* times(f, { fps })).toEqual([0, 100, 200, 300, 400])
    }))
})

describe("a film's rate", () => {
  it("is the one it is given, else its first line's that has one, else 60", () => {
    const cast = [runner(0), runner(0, { rate: TEN }), runner(0, { rate: NTSC })]
    expect(film(cast, { rate: rate(24n) }).rate).toEqual(rate(24n))
    expect(film(cast).rate).toEqual(TEN)
    expect(film([runner(0)]).rate).toEqual(rate(60n))
  })
})

/** The page scrolled down to `far`, 220 px, from `from` to `to` ms at an even pace. */
const scrolling = (from: number, to: number) =>
  Script.plan(
    Script.make([Script.at(to, Script.Scrolled.make({ to: "far" }))]),
    View.scroller({ pace: { base: 0, speed: 220_000 / (to - from), curve: "linear" } }),
    View.top
  )

layer(Page.layerOf(page))("how long a film lasts", (it) => {
  const long = (options: Partial<Film.FilmOptions<never>>) =>
    Duration.toMillis(
      Film.make({ cast: [runner(300), runner(200)], width: 40, height: 20, rate: TEN, ...options }).duration
    )

  it.effect("is until the last of its lines ends, its scroll's and its camera's too", () =>
    Effect.gen(function*() {
      const camera = yield* View.plan(Script.make([Script.at(900, View.LookedAt.make({ at: ["far"] }))]))
      expect(long({})).toBe(300)
      expect(long({ cast: [runner(200), runner(700)] })).toBe(700)
      expect(long({ scroll: yield* scrolling(0, 800) })).toBe(800)
      expect(long({ camera })).toBe(900)
      expect(long({ camera: () => Effect.succeed([1, 0, 0, 1, 0, 0]) })).toBe(300)
    }).pipe(at10))

  it("is through the frame of its last contact, past the end of its lines", () => {
    expect(long({ cast: [runner(300, { contacts: [press(5, "late"), press(2, "soon")] })] })).toBe(500)
    expect(long({ cast: [runner(300, { contacts: [press(2, "soon")] })] })).toBe(300)
  })
})

describe("a frame's number and its time", () => {
  const rules: ReadonlyArray<readonly [ms: number, first: number, showing: number]> = [
    [0, 0, 0],
    [0.1, 1, 0],
    [100, 1, 1],
    [100.1, 2, 1],
    [199.9, 2, 1],
    [-50, 0, 0]
  ]
  for (const [ms, first, showing] of rules) {
    it(`at ten a second, ${ms} ms is first shown on frame ${first}, and frame ${showing} shows it then`, () => {
      expect([Film.indexOf(TEN, ms), Film.indexAt(TEN, ms)]).toEqual([first, showing])
      expect(Film.indexOf(TEN, Duration.millis(ms))).toBe(first)
    })
  }

  it("are each other's, however late, at a rate that is no whole number", () => {
    // Frame 30,000 is at 1001 s exactly, and the one after it 1001 / 30 ms on.
    expect(Duration.toMillis(Film.timeOf(NTSC, 30_000))).toBe(1_001_000)
    expect(Duration.toMillis(Film.timeOf(NTSC, 30_001))).toBeCloseTo(1_001_000 + 1001 / 30, 5)
    for (const i of [1, 7, 30_001]) {
      const time = Film.timeOf(NTSC, i)
      expect([Film.indexOf(NTSC, time), Film.indexAt(NTSC, time)], `${i}`).toEqual([i, i])
    }
    expect(Duration.toMillis(Film.timeOf(NTSC, -4))).toBe(0)
  })
})

layer(Page.layerOf(page))("one time of a film", (it) => {
  const cast = [
    runner(900, { contacts: [press(3, "one"), press(4, "two")] }),
    runner(900, { name: "other", y: 90, contacts: [press(3, "three")] })
  ]

  it.effect("is drawn as at that time, on the frame that shows it, with the contacts due on that", () =>
    Effect.gen(function*() {
      const f = film(cast, { rate: TEN })
      const shown = yield* Film.frame(f, 370)
      expect([shown.index, Duration.toMillis(shown.time), shown.scroll]).toEqual([3, 370, 0])
      expect(drawnAs(shown.scene, "runner/a")?.at).toEqual([370, 40])
      expect(drawnAs(shown.scene, "other/a")?.at).toEqual([370, 90])
      expect(Array.map(shown.cues, (c) => ["part" in c.fact ? c.fact.part : "", c.line])).toEqual([
        ["one", "runner"],
        ["three", "other"]
      ])
      expect((yield* Film.frame(f, "2 seconds")).index).toBe(20)
    }))

  it("has every contact in order of its frame, those on one frame as their lines are", () => {
    const cues = film(cast, { rate: TEN }).cues
    expect(Array.map(cues, (c) => [c.frame, c.line])).toEqual([[3, "runner"], [3, "other"], [4, "runner"]])
  })

  it.effect("is drawn over a page scrolled as its scroll says, but for what is fixed, and under its camera", () =>
    Effect.gen(function*() {
      const title = Motion.build(Scene.overlay(Scene.empty(50, 60), [box("a", 0, 0, 4, 6)]))
      const f = Film.make({
        cast: [runner(900), Film.cast(title, "title", { fixed: true }), Film.cast(title, "sign")],
        width: 400,
        height: 200,
        scroll: yield* scrolling(0, 1000),
        camera: (t) => Effect.succeed([2, 0, 0, 2, -t, 5])
      })
      const { scene, scroll } = yield* Film.frame(f, 700)
      expect(scroll).toBeCloseTo(154, 6)
      expect(scene.camera).toEqual([2, 0, 0, 2, -700, 5])
      const { camera: _camera, ...picture } = scene
      expect(drawnAs(picture, "runner/a")?.at).toEqual([700, 40 - 154])
      expect(drawnAs(picture, "title/a")?.at).toEqual([2, 3])
      expect(drawnAs(picture, "sign/a")?.at).toEqual([2, 3 - 154])
    }).pipe(at10))
})

describe("Film.isFilm", () => {
  it("tells a film from what is none", () => {
    expect(Film.isFilm(film([]))).toBe(true)
    const others = [undefined, null, 1, "film", {}, runner(0), Motion.hold(10), { [Film.TypeId]: "another" }]
    expect(Array.filter(others, Film.isFilm)).toEqual([])
  })
})

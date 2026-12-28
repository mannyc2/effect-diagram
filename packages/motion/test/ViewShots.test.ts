/**
 * What a film's camera looks at: a box, the page and its parts, the action, an actor it follows. The frame is 800 by 450
 * and a second has ten frames. A camera with no room to zoom has the middle of what it looks at in its own middle, so
 * where it is says what it saw. Its actors are boxes 30 by 20 on paths of the test's own.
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
import { box, rounded } from "./boxes.ts"
import { at10, page, told, wrong } from "./walker.ts"

type Point = readonly [x: number, y: number]

/** An actor for a second, its corner where `path` says at each time. */
const actor = (name: string, path: (t: number) => Point, options?: Partial<Film.Cast>): Film.Cast => ({
  name,
  duration: Duration.seconds(1),
  moments: [],
  contacts: [],
  spans: [],
  scene: (t) => {
    const [x, y] = path(t)
    return Effect.succeed(Scene.overlay(Scene.empty(50, 60), [box("a", x, y, 30, 20)]))
  },
  point: () => Effect.succeedNone,
  ...options
})

const move = (start: number, end: number, part?: string): Script.Span => ({
  fact: 0,
  start: Duration.millis(start),
  end: Duration.millis(end),
  ...(part === undefined ? {} : { part })
})

/** Straight from each stop to the next. */
const along = (...stops: Array.NonEmptyReadonlyArray<readonly [t: number, x: number, y: number]>) => (t: number) => {
  const [, x, y] = Array.lastNonEmpty(stops)
  for (const [[t0, x0, y0], [t1, x1, y1]] of Array.zip(stops, Array.drop(stops, 1))) {
    if (t <= t1) return [x0 + (x1 - x0) * (t - t0) / (t1 - t0), y0 + (y1 - y0) * (t - t0) / (t1 - t0)] as const
  }
  return [x, y] as const
}

/** To the right and up, all the time: at 500 ms its corner is at (100, 250). */
const drift = actor("drift", (t) => [t / 5, 300 - t / 10])

/** It hops to `far`, 80 px over where it lands, then goes down and to the right. */
const hop = actor(
  "hop",
  along([0, 50, 300], [200, 50, 300], [400, 150, 180], [600, 250, 260], [700, 250, 260], [
    900,
    330,
    340
  ]),
  { spans: [move(200, 600, "far"), move(700, 900)] }
)

const absent = actor("absent", () => [0, 0], { scene: () => Effect.succeed(Scene.empty(50, 60)) })

const look = (at: number, shot: View.Shot) => Script.at(at, View.LookedAt.make({ at: shot, by: "cut" }))
const follow = (at: number, part: string) => Script.at(at, View.Followed.make({ part, by: "cut" }))

const middle = (view: View.View) => [rounded(view.x), rounded(view.y)]

/** Where the camera is at each of these times. */
const seen = <R>(line: Script.Line<View.View, R>, times: ReadonlyArray<number>) =>
  Effect.forEach(times, (t) => Effect.map(line.at(t), middle), { concurrency: 1 })

/** The shot and the time of each view it arrives at. */
const arrivals = <R>(line: Script.Line<View.View, R>) =>
  Array.map(Array.filter(told(line), ([, , , pinned]) => pinned), ([, fact, time]) => [fact, time])

layer(Page.layerOf(page))("a camera looks at", (it) => {
  // `near` is at (100, 20), 40 by 10; `far` at (400, 220), 60 by 30.
  const shots: ReadonlyArray<readonly [string, View.Shot, at: Point]> = [
    ["a box", { x: 10, y: 20, width: 60, height: 100 }, [40, 70]],
    ["a part of the page", ["far"], [430, 235]],
    ["all of the parts named", ["near", "far"], [280, 135]],
    ["an actor it watches, where it is then", ["drift"], [115, 260]],
    ["an actor and a part", ["drift", "near"], [120, 145]],
    ["a part alone where the actor beside it draws nothing", ["absent", "far"], [430, 235]],
    ["the whole page", "page", [400, 225]]
  ]
  for (const [name, shot, at] of shots) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const line = yield* View.plan(Script.make([look(500, shot)]), { watching: [absent, drift] })
        expect([yield* seen(line, [499, 500, 900]), wrong(line)]).toEqual([[[400, 225], at, at], []])
      }).pipe(at10))
  }

  it.effect("an actor rather than a part of the same name", () =>
    Effect.gen(function*() {
      const line = yield* View.plan(Script.make([look(500, ["near"])]), { watching: [actor("near", () => [300, 100])] })
      expect(yield* seen(line, [500])).toEqual([[315, 110]])
    }).pipe(at10))

  it.effect("the page where it has scrolled to by then", () =>
    Effect.gen(function*() {
      // It scrolls 220 px in the 400 ms before 700.
      const scroll = yield* Script.plan(
        Script.make([Script.at(700, Script.Scrolled.make({ to: "far" }))]),
        View.scroller({ pace: { base: 0, speed: 550, curve: "linear" } }),
        View.top
      )
      const line = yield* View.plan(Script.make([look(200, "page"), look(400, "page"), look(700, "page")]), { scroll })
      expect(yield* seen(line, [200, 400, 700])).toEqual([[400, 225], [400, 280], [400, 445]])
    }).pipe(at10))

  it.effect("what the shot before it is at the time of, on no time of its own", () =>
    Effect.gen(function*() {
      const shots = Script.make([look(300, ["near"]), Script.after(View.LookedAt.make({ at: ["drift"] }))])
      const line = yield* View.plan(shots, { watching: [drift] })
      expect(yield* seen(line, [300, Duration.toMillis(line.duration)])).toEqual([[120, 25], [75, 280]])
    }).pipe(at10))
})

layer(Page.layerOf(page))("the action is", (it) => {
  const early = actor("early", () => [500, 90], { spans: [move(100, 300), move(400, 600)] })
  const lost = actor("lost", () => [70, 80], { spans: [move(200, 400, "nowhere")] })
  const actions: ReadonlyArray<
    readonly [string, watching: ReadonlyArray<Film.Cast>, at: number, next: number | undefined, middle: Point]
  > = [
    ["the page, with no one watched", [], 100, undefined, [400, 225]],
    ["the page, with no one drawn", [absent], 100, undefined, [400, 225]],
    ["where an actor with no moves is", [drift], 500, undefined, [115, 260]],
    // From (50, 180) to (280, 320), and `far` to 460.
    ["its next move from end to end, over the top, and the part it goes to", [hop], 100, undefined, [255, 250]],
    // From (150, 180) to (280, 280), and `far`.
    ["what is left of the move under way, and the part", [hop], 400, undefined, [305, 230]],
    ["the move after, once it has landed", [hop], 600, undefined, [305, 310]],
    ["where it is, once it has made its last", [hop], 900, undefined, [345, 350]],
    ["where it is, with the next shot before its next move", [hop], 600, 700, [265, 270]],
    ["the next move too, with the next shot after it starts", [hop], 600, 800, [305, 310]],
    ["everyone watched", [hop, drift], 600, undefined, [240, 300]],
    ["no part where its move goes to one the page hasn't", [lost], 100, undefined, [85, 90]]
  ]
  for (const [name, watching, at, next, expected] of actions) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const shots = Script.make([look(at, "action"), ...(next === undefined ? [] : [look(next, "page")])])
        const line = yield* View.plan(shots, { watching })
        expect([yield* seen(line, [at]), wrong(line)]).toEqual([[expected], []])
      }).pipe(at10))
  }

  it.effect("looked at again each time someone lands, once for two at a time, and a lag later", () =>
    Effect.gen(function*() {
      const shots = Script.make([look(100, "action"), look(1000, "page")])
      const line = yield* View.plan(shots, { watching: [hop, early], lag: 100 })
      // The last lands at 900: its view would come with the next shot.
      expect(arrivals(line)).toEqual([[0, 100], [0, 400], [0, 700], [1, 1000]])
      const alone = yield* View.plan(Script.make([look(100, "action")]), { watching: [hop], lag: 100 })
      expect(arrivals(alone)).toEqual([[0, 100], [0, 700], [0, 1000]])
      expect(yield* seen(alone, [100, 700, 1000])).toEqual([[255, 250], [305, 310], [345, 350]])
    }).pipe(at10))

  it.effect("looked at once on no time of its own, as any other shot is", () =>
    Effect.gen(function*() {
      const shots = Script.make([look(100, ["hop"]), Script.after(View.LookedAt.make({ at: "action" }))])
      const line = yield* View.plan(shots, { watching: [hop] })
      expect([arrivals(line), yield* seen(line, [Duration.toMillis(line.duration)])]).toEqual([[[0, 100]], [[
        255,
        250
      ]]])
    }).pipe(at10))
})

layer(Page.layerOf(page))("a camera that follows", (it) => {
  it.effect("an actor has it in the middle on each frame", () =>
    Effect.gen(function*() {
      const line = yield* View.plan(Script.make([follow(600, "drift")]), { watching: [drift] })
      expect(yield* seen(line, [500, 600, 700, 800, 900])).toEqual([[400, 225], [135, 250], [155, 240], [175, 230], [
        195,
        220
      ]])
    }).pipe(at10))

  it.effect("one who is never drawn stays where it was, with a Problem", () =>
    Effect.gen(function*() {
      const line = yield* View.plan(Script.make([follow(300, "absent"), follow(600, "drift")]), {
        watching: [absent, drift]
      })
      expect(wrong(line)).toEqual([["script/unknown-part", "/0"]])
      expect(yield* seen(line, [300, 599, 600])).toEqual([[400, 225], [400, 225], [135, 250]])
    }).pipe(at10))

  it.effect("a part of the page stays on it", () =>
    Effect.gen(function*() {
      const line = yield* View.plan(Script.make([follow(600, "far")]), { watching: [drift] })
      expect(yield* seen(line, [600, 750, 900])).toEqual([[430, 235], [430, 235], [430, 235]])
    }).pipe(at10))

  it.effect("lets go in time for the next move of its own least length", () =>
    Effect.gen(function*() {
      const shots = Script.make([follow(200, "drift"), look(900, ["near"])])
      const usual = yield* View.plan(shots, { watching: [drift] })
      expect(arrivals(usual)).toEqual([[0, 200], [0, 300], [0, 400], [1, 900]])
      const quick = yield* View.plan(shots, { watching: [drift], pace: { base: 200 } })
      expect(arrivals(quick)).toEqual([[0, 200], [0, 300], [0, 400], [0, 500], [0, 600], [1, 900]])
    }).pipe(at10))

  it.effect("smoothly is where the actor has been on the average, and at its start before that", () =>
    Effect.gen(function*() {
      // At t² / 5000: over the 400 ms before 600 that is (72 + 50 + 32 + 18 + 8) / 5.
      const fast = actor("fast", (t) => [t * t / 5000, 100])
      const line = yield* View.plan(Script.make([follow(100, "fast")]), { watching: [fast], smooth: 400 })
      expect(yield* seen(line, [100, 600])).toEqual([[15.4, 110], [51, 110]])
    }).pipe(at10))
})

layer(Page.layerOf(page))("a camera's line", (it) => {
  const openings: ReadonlyArray<readonly [string, View.CameraOptions["opening"], at: Point]> = [
    ["the whole page unless told", undefined, [400, 225]],
    ["some of its parts", ["near", "far"], [280, 135]],
    ["an actor it watches", ["drift"], [15, 310]],
    ["a view as it is given", { x: 5, y: 7, zoom: 3 }, [5, 7]]
  ]
  for (const [name, opening, at] of openings) {
    it.effect(`opens on ${name}`, () =>
      Effect.gen(function*() {
        const line = yield* View.plan(Script.make([look(500, ["far"])]), { watching: [drift], opening })
        expect([yield* seen(line, [0, 499]), wrong(line)]).toEqual([[at, at], []])
      }).pipe(at10))
  }

  it.effect("opens on the page where it has scrolled to", () =>
    Effect.gen(function*() {
      const scroll = yield* Script.plan(Script.make([]), View.scroller(), 130)
      const line = yield* View.plan(Script.make([look(500, ["far"])]), { scroll })
      expect(yield* seen(line, [0])).toEqual([[400, 355]])
    }).pipe(at10))

  it.effect("tells of each view, move and Problem at the shot it was written as", () =>
    Effect.gen(function*() {
      const shots = Script.make([
        Script.at(300, View.Followed.make({ part: "drift", id: "a" })),
        Script.at(900, View.LookedAt.make({ at: ["absent"], id: "b" })),
        Script.at(1000, View.LookedAt.make({ at: ["nowhere"], id: "c" })),
        Script.at(1500, View.LookedAt.make({ at: ["far"], id: "d" }))
      ])
      const line = yield* View.plan(shots, { watching: [drift, absent], opening: ["gone"] })
      expect(wrong(line)).toEqual([
        ["script/unknown-part", ""],
        ["script/unknown-part", "/1"],
        ["script/unknown-part", "/2"]
      ])
      expect(yield* seen(line, [0, 1500])).toEqual([[400, 225], [430, 235]])
      expect(Array.map(arrivals(line), ([fact]) => fact)).toEqual([0, 0, 3])
      expect(Array.map(Array.dedupeWith(line.moments, (a, b) => a.fact === b.fact), (m) => m.id)).toEqual(["a", "d"])
      expect(Array.dedupe(Array.map(line.spans, (s) => s.fact))).toEqual([0, 3])
      expect(Array.dedupe(Array.map(line.keys, (k) => k.fact))).toEqual([0, 3])
    }).pipe(at10))
})

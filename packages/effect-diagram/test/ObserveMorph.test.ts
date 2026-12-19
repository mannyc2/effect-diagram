/**
 * What a transition tells a sink of how it was built (lane L4): one `MatchStat` of `morph` for each match that paired
 * marks and for the marks left to enter and to leave, and one `morph/build` wide event with the shapes' outlines, told
 * once as it is built and never by its frames, which are the same with a sink as without. Every count is worked out by
 * hand from the two scenes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Observe from "effect-diagram/Observe"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as String from "effect/String"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isMatchStat = /*#__PURE__*/ eventIs("MatchStat")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

const rect = (id: string, extra: Partial<Scene.Rect> = {}): Scene.Mark => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 0,
  y: 0,
  width: 20,
  height: 20,
  ...extra
})

const sceneOf = (marks: ReadonlyArray<Scene.Mark>): Scene.Scene => Scene.overlay(Scene.empty(200, 100), marks)

/**
 * From five marks to five: `a` moves and `c` turns from a box to an ellipse and `d` to a triangle (all three paired by
 * id: `c` and `d` morph their outlines), `b-old` becomes `b-new` (paired by their part), `gone` leaves and `new` enters.
 */
const from = sceneOf([
  rect("a"),
  rect("b-old", { part: "pb", x: 30 }),
  rect("c", { x: 60 }),
  rect("d", { x: 90 }),
  rect("gone", { x: 120 })
])
const to = sceneOf([
  rect("a", { x: 10 }),
  rect("b-new", { part: "pb", x: 40 }),
  { _tag: "Ellipse", id: "c", role: "node", cx: 70, cy: 10, rx: 10, ry: 10 },
  {
    _tag: "Path",
    id: "d",
    role: "node",
    outline: Scene.polyline([{ x: 90, y: 20 }, { x: 110, y: 20 }, { x: 100, y: 0 }], { closed: true })
  },
  rect("new", { x: 150 })
])

const recorder = (mask: number = Observe.ALL) => Observe.make({ mask, capacity: 100_000 })

/** The match stats a recorder kept, by rule, in the order told. */
const statsOf = (r: Observe.FlightRecorder) =>
  Array.flatMap(r.snapshot(), (e) => isMatchStat(e.event) && e.event.subsystem === "morph" ? [e.event] : [])

/** The `morph/build` wide events a recorder kept. */
const buildsOf = (r: Observe.FlightRecorder) =>
  Array.flatMap(r.snapshot(), (e) => (isWideEvent(e.event) && e.event.unit === "morph/build" ? [e.event] : []))

/** A transition's frames at every 10 ms of its 100. */
const framesOf = (t: Transition.Transition) => Array.makeBy(11, (i) => t.sample(i * 10))

describe("Transition, observed", () => {
  it.effect("tells each match's pairs once, as it is built, and the marks left to enter and to leave", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const t = Transition.between(from, to, { duration: 100 }, r)
      const stats = statsOf(r)
      expect(Array.map(stats, (s) => [s.rule, s.matched, s.missed, s.overridden])).toEqual([
        // By id: a, c and d; b-old and gone are left.
        ["by-id", 3, 2, 0],
        // By part: b-old with b-new; gone is left.
        ["by-part", 1, 1, 0],
        ["by-key", 0, 1, 0],
        ["by-row", 0, 1, 0],
        ["unpaired-enter", 1, 0, 0],
        ["unpaired-exit", 1, 0, 0]
      ])
      // The pairs the matches made are the marks paired: four of five, each way.
      const paired = Array.reduce(stats, 0, (n, s) => (String.startsWith("by-")(s.rule) ? n + s.matched : n))
      expect(paired).toBe(4)
      const [build, ...more] = buildsOf(r)
      expect(more).toEqual([])
      expect(build?.ok).toBe(true)
      expect(build?.fields).toMatchObject({
        form: "full",
        from: 5,
        to: 5,
        paired: 4,
        entering: 1,
        leaving: 1,
        durationMs: 100,
        "by-id": 3,
        "by-part": 1,
        // c and d morph their outlines, one contour each; nothing is cross-faded or grown.
        outlinesAligned: 2,
        outlinesFaded: 0,
        contours: 2,
        contoursGrown: 0
      })
      // A box of four sides met by a triangle of three: both are cut to one count of points.
      expect(build?.fields["contoursResampled"]).toBeGreaterThanOrEqual(1)
      expect(build?.fields["points"]).toBeGreaterThan(0)
      // Its frames tell nothing.
      const told = r.written
      framesOf(t)
      expect(r.written).toBe(told)
    }))

  it.effect("draws the same frames with a sink as without", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const observed = Transition.between(from, to, { duration: 100 }, r)
      const plain = Transition.between(from, to, { duration: 100 })
      expect(framesOf(observed)).toStrictEqual(framesOf(plain))
      expect(framesOf(Transition.reduced(observed, undefined, r))).toStrictEqual(framesOf(Transition.reduced(plain)))
    }))

  it.effect("tells the reduced form's pairing as its own, which pairs only what stays put", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const t = Transition.reduced(Transition.between(from, to, { duration: 100 }), { fade: 50 }, r)
      expect(t.durationMs).toBe(100)
      const [build] = buildsOf(r)
      // Every mark moved or changed its shape, so none stands where it stood and draws alike: none stays put. Its
      // length is the transition's, 100 ms, its cross-fade the 50 of it asked for.
      expect(build?.fields).toMatchObject({
        form: "reduced",
        paired: 0,
        entering: 5,
        leaving: 5,
        durationMs: 100,
        fadeMs: 50
      })
      // A full build tells no cross-fade.
      const full = yield* recorder()
      Transition.between(from, to, { duration: 100 }, full)
      expect(buildsOf(full)[0]?.fields["fadeMs"]).toBeUndefined()
      const stats = statsOf(r)
      expect(Array.map(stats, (s) => [s.rule, s.matched])).toEqual([
        ["by-id", 0],
        ["by-part", 0],
        ["by-key", 0],
        ["by-row", 0],
        ["unpaired-enter", 5],
        ["unpaired-exit", 5]
      ])
    }))

  it.effect("tells given splits and a key function as matches of their own", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const whole = sceneOf([rect("whole"), rect("x", { x: 50 })])
      const pieces = sceneOf([rect("left"), rect("right", { x: 10 }), rect("y", { x: 50 })])
      Transition.between(whole, pieces, {
        duration: 100,
        splits: [{ whole: "whole", pieces: ["left", "right"] }],
        match: (m) => m.role
      }, r)
      expect(Array.map(statsOf(r), (s) => [s.rule, s.matched, s.missed])).toEqual([
        // The whole with each piece: two pairs, the source `x` left.
        ["by-split", 2, 1],
        // By role: x with y.
        ["by-function", 1, 0],
        ["unpaired-enter", 0, 0],
        ["unpaired-exit", 0, 0]
      ])
    }))

  it("times a build by its sink's clock, reading it as it starts and as each match it runs begins and ends", () => {
    // A sink whose clock moves on a ms each time it is read (and which stamps nothing with it). No splits are given, so
    // no `by-split` match runs: the build reads it once as it starts (0), as `by-id` begins and ends (1, 2), `by-part`
    // (3, 4), `by-key` (5, 6) and `by-row` (7, 8), and once as it is told (9).
    let reads = 0
    const told: Array<Observe.Event> = []
    const sink: Observe.Sink = { mask: Observe.ALL, emit: (e) => told.push(e), now: () => reads++ }
    Transition.between(from, to, { duration: 100 }, sink)
    const stats = Array.flatMap(told, (e) => (isMatchStat(e) ? [[e.rule, e.ns]] : []))
    expect(stats).toEqual([
      ["by-id", 1_000_000],
      ["by-part", 1_000_000],
      ["by-key", 1_000_000],
      ["by-row", 1_000_000],
      ["unpaired-enter", undefined],
      ["unpaired-exit", undefined]
    ])
    expect(Array.flatMap(told, (e) => (isWideEvent(e) ? [e.ms] : []))).toEqual([9])
  })

  it.effect("times a build to its end, its texts' colours under a contrast guard too", () =>
    Effect.gen(function*() {
      // A clock that stands still but for the contrast's floor, which takes 5 ms to read: read once, as the texts the
      // guard keeps legible are worked out, after the marks are paired.
      let clock = 0
      const contrast = {
        policy: "hold",
        get min() {
          clock += 5
          return 4.5
        }
      } as const
      const r = yield* Observe.make({ mask: Observe.WIDE, capacity: 1000, now: () => clock })
      const text = (fill: string): Scene.Mark => ({
        _tag: "Text",
        id: "t",
        role: "label",
        x: 10,
        y: 20,
        lines: ["hi"],
        widths: [12],
        font: { family: "sans-serif", size: 10 },
        anchor: "start",
        paint: { fill }
      })
      Transition.between(sceneOf([text("#000000")]), sceneOf([text("#333333")]), { duration: 100, contrast }, r)
      expect(clock).toBe(5)
      expect(buildsOf(r)[0]?.ms).toBe(5)
    }))

  it.effect("tells each category alone: only the wide event under WIDE, nothing under neither", () =>
    Effect.gen(function*() {
      const wide = yield* recorder(Observe.WIDE)
      Transition.between(from, to, { duration: 100 }, wide)
      expect(statsOf(wide)).toEqual([])
      expect(buildsOf(wide)).toHaveLength(1)
      const match = yield* recorder(Observe.MATCH)
      Transition.between(from, to, { duration: 100 }, match)
      expect(statsOf(match)).toHaveLength(6)
      expect(buildsOf(match)).toEqual([])
      const neither = yield* recorder(Observe.FIBER | Observe.CACHE)
      Transition.between(from, to, { duration: 100 }, neither)
      expect(neither.written).toBe(0)
    }))
})

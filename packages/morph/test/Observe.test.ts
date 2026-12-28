/**
 * What building a transition tells a sink: the pairs each match made, the outlines, how long it took by the sink's
 * clock, and only what the sink asks for. The frames it samples tell nothing.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { ellipse, path, poly, rect, scene, text } from "./fixtures.ts"

const { $is: eventIs } = Data.taggedEnum<Observe.Event>()
const isMatchStat = eventIs("MatchStat")
const isWideEvent = eventIs("WideEvent")

const from = scene([
  rect("a", { x: 0, y: 0, width: 20, height: 20 }),
  rect("b-old", { part: "pb", x: 30, y: 0, width: 20, height: 20 }),
  rect("c", { x: 60, y: 0, width: 20, height: 20 }),
  rect("d", { x: 90, y: 0, width: 20, height: 20 }),
  rect("gone", { x: 120, y: 0, width: 20, height: 20 })
], { width: 200, height: 100 })

const to = scene([
  rect("a", { x: 10, y: 0, width: 20, height: 20 }),
  rect("b-new", { part: "pb", x: 40, y: 0, width: 20, height: 20 }),
  ellipse("c", { cx: 70, cy: 10, rx: 10, ry: 10 }),
  poly("d", [[90, 20], [110, 20], [100, 0]]),
  rect("new", { x: 150, y: 0, width: 20, height: 20 })
], { width: 200, height: 100 })

const recorder = (mask: number = Observe.ALL) => Observe.make({ mask, capacity: 100_000 })
const statsOf = (r: Observe.FlightRecorder) =>
  Array.flatMap(r.snapshot(), (e) => (isMatchStat(e.event) && e.event.subsystem === "morph" ? [e.event] : []))
const buildsOf = (r: Observe.FlightRecorder) =>
  Array.flatMap(r.snapshot(), (e) => (isWideEvent(e.event) && e.event.unit === "morph/build" ? [e.event] : []))
const framesOf = (t: Transition.Transition) => Array.makeBy(11, (i) => t.sample(i * 10))

interface BuildCase {
  readonly name: string
  readonly build: (r: Observe.FlightRecorder) => Transition.Transition
  readonly stats: ReadonlyArray<readonly [rule: string, matched: number, missed: number, overridden: number]>
  readonly fields: Record<string, unknown>
  readonly absent?: ReadonlyArray<string>
  readonly minResampled?: number
  readonly exactPoints?: number
}

const buildCases: ReadonlyArray<BuildCase> = [
  {
    name: "full build emits rule counts, outline stats, and zero frame-time events",
    build: (r) => Transition.between(from, to, { duration: 100 }, r),
    stats: [
      ["by-id", 3, 2, 0],
      ["by-part", 1, 1, 0],
      ["by-key", 0, 1, 0],
      ["by-row", 0, 1, 0],
      ["unpaired-enter", 1, 0, 0],
      ["unpaired-exit", 1, 0, 0]
    ],
    fields: {
      form: "full",
      from: 5,
      to: 5,
      paired: 4,
      entering: 1,
      leaving: 1,
      durationMs: 100,
      "by-id": 3,
      "by-part": 1,
      outlinesAligned: 2,
      outlinesFaded: 0,
      contours: 2,
      contoursGrown: 0
    },
    absent: ["fadeMs"],
    minResampled: 1,
    // c: rect(4 segs)->ellipse(4 segs) = 13 pts; d: rect(4)->triangle(3) resampled to 24 segs (80/2 > 24) = 73 pts -> 86 pts
    exactPoints: 86
  },
  {
    name: "reduced build pairs only standing marks and reports fadeMs",
    build: (r) => Transition.reduced(Transition.between(from, to, { duration: 100 }), { fade: 50 }, r),
    stats: [
      ["by-id", 0, 5, 0],
      ["by-part", 0, 5, 0],
      ["by-key", 0, 5, 0],
      ["by-row", 0, 5, 0],
      ["unpaired-enter", 5, 0, 0],
      ["unpaired-exit", 5, 0, 0]
    ],
    fields: { form: "reduced", paired: 0, entering: 5, leaving: 5, durationMs: 100, fadeMs: 50 }
  },
  {
    name: "splits and custom match function report by-split and by-function rules",
    build: (r) =>
      Transition.between(
        scene([
          rect("whole", { x: 0, y: 0, width: 20, height: 20 }),
          rect("x", { x: 50, y: 0, width: 20, height: 20 })
        ]),
        scene([
          rect("left", { x: 0, y: 0, width: 20, height: 20 }),
          rect("right", { x: 10, y: 0, width: 20, height: 20 }),
          rect("y", { x: 50, y: 0, width: 20, height: 20 })
        ]),
        { duration: 100, splits: [{ whole: "whole", pieces: ["left", "right"] }], match: (m) => m.role },
        r
      ),
    stats: [
      ["by-split", 2, 1, 0],
      ["by-function", 1, 0, 0],
      ["unpaired-enter", 0, 0, 0],
      ["unpaired-exit", 0, 0, 0]
    ],
    fields: { form: "full", paired: 3, entering: 0, leaving: 0, durationMs: 100 }
  },
  {
    name: "equal-segment explicitly-closed shapes align without resampling (contoursResampled: 0)",
    build: (r) =>
      Transition.between(
        scene([rect("c", { x: 0, y: 0, width: 40, height: 40 })]),
        scene([ellipse("c", { cx: 30, cy: 30, rx: 20, ry: 20 })]),
        { duration: 100 },
        r
      ),
    stats: [
      ["by-id", 1, 0, 0],
      ["by-part", 0, 0, 0],
      ["by-key", 0, 0, 0],
      ["by-row", 0, 0, 0],
      ["unpaired-enter", 0, 0, 0],
      ["unpaired-exit", 0, 0, 0]
    ],
    fields: {
      form: "full",
      paired: 1,
      outlinesAligned: 1,
      outlinesFaded: 0,
      contours: 1,
      contoursResampled: 0,
      contoursGrown: 0
    }
  },
  {
    name: "a path with nothing to match fades (outlinesFaded: 1)",
    build: (r) =>
      Transition.between(
        scene([path("p", { contours: [{ points: [0, 0], closed: false }], fillRule: "nonzero" })]),
        scene([poly("p", [[0, 0], [30, 0]], { closed: false })]),
        { duration: 100 },
        r
      ),
    stats: [
      ["by-id", 1, 0, 0],
      ["by-part", 0, 0, 0],
      ["by-key", 0, 0, 0],
      ["by-row", 0, 0, 0],
      ["unpaired-enter", 0, 0, 0],
      ["unpaired-exit", 0, 0, 0]
    ],
    fields: { form: "full", paired: 1, outlinesAligned: 0, outlinesFaded: 1, contours: 0, points: 0 }
  }
]

describe("Transition: what its build tells a sink", () => {
  for (const c of buildCases) {
    it.effect(c.name, () =>
      Effect.gen(function*() {
        const r = yield* recorder()
        const t = c.build(r)
        const stats = statsOf(r)
        expect(Array.map(stats, (s) => [s.rule, s.matched, s.missed, s.overridden])).toEqual(c.stats)
        const paired = Array.reduce(stats, 0, (n, s) => (String.startsWith("by-")(s.rule) ? n + s.matched : n))
        expect(paired).toBe(c.fields["paired"])
        const [build, ...extra] = buildsOf(r)
        expect(extra).toEqual([])
        expect(build?.ok).toBe(true)
        expect(build?.fields).toMatchObject(c.fields)
        for (const key of c.absent ?? []) expect(build?.fields[key]).toBeUndefined()
        if (c.minResampled !== undefined) {
          expect(build?.fields["contoursResampled"]).toBeGreaterThanOrEqual(c.minResampled)
        }
        if (c.exactPoints !== undefined) expect(build?.fields["points"]).toBe(c.exactPoints)
        const written = r.written
        framesOf(t)
        expect(r.written).toBe(written)
      }))
  }

  it.effect("draws identical frames with a sink as without (full and reduced)", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const observed = Transition.between(from, to, { duration: 100 }, r)
      const plain = Transition.between(from, to, { duration: 100 })
      expect(framesOf(observed)).toStrictEqual(framesOf(plain))
      expect(framesOf(Transition.reduced(observed, undefined, r))).toStrictEqual(framesOf(Transition.reduced(plain)))
    }))

  it("times each match rule and total build using the sink clock", () => {
    let reads = 0
    const told: Array<Observe.Event> = []
    const sink: Observe.Sink = { mask: Observe.ALL, emit: (e) => told.push(e), now: () => reads++ }
    Transition.between(from, to, { duration: 100 }, sink)
    expect(Array.flatMap(told, (e) => (isMatchStat(e) ? [[e.rule, e.ns]] : []))).toEqual([
      ["by-id", 1_000_000],
      ["by-part", 1_000_000],
      ["by-key", 1_000_000],
      ["by-row", 1_000_000],
      ["unpaired-enter", undefined],
      ["unpaired-exit", undefined]
    ])
    expect(Array.flatMap(told, (e) => (isWideEvent(e) ? [e.ms] : []))).toEqual([9])
  })

  it.effect("includes contrast-guard work in the build's reported duration", () =>
    Effect.gen(function*() {
      let clock = 0
      const contrast = {
        policy: "hold",
        get min() {
          clock += 5
          return 4.5
        }
      } as const
      const r = yield* Observe.make({ mask: Observe.WIDE, capacity: 1000, now: () => clock })
      const lbl = (fill: string): Scene.Mark =>
        text("t", ["hi"], {
          x: 10,
          y: 20,
          widths: [12],
          anchor: "start",
          font: { family: "sans-serif", size: 10 },
          paint: { fill }
        })
      Transition.between(scene([lbl("#000000")]), scene([lbl("#333333")]), { duration: 100, contrast }, r)
      expect(clock).toBe(5)
      expect(buildsOf(r)[0]?.ms).toBe(5)
    }))

  const maskCases: ReadonlyArray<readonly [label: string, mask: number, stats: number, builds: number]> = [
    ["WIDE emits only morph/build", Observe.WIDE, 0, 1],
    ["MATCH emits only the 6 MatchStat events", Observe.MATCH, 6, 0],
    ["unrelated FIBER | CACHE mask emits nothing", Observe.FIBER | Observe.CACHE, 0, 0]
  ]
  for (const [label, mask, wantStats, wantBuilds] of maskCases) {
    it.effect(`mask filtering: ${label}`, () =>
      Effect.gen(function*() {
        const r = yield* recorder(mask)
        Transition.between(from, to, { duration: 100 }, r)
        expect(statsOf(r)).toHaveLength(wantStats)
        expect(buildsOf(r)).toHaveLength(wantBuilds)
        // And no event of any other kind.
        expect(r.written).toBe(wantStats + wantBuilds)
      }))
  }
})

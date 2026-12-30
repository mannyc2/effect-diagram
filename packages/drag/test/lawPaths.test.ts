/**
 * The ways the feel laws lead a pointer, as each law's words have them: where it goes, how far a sample, where it stays
 * and how long. A law that went elsewhere would let a drag through that breaks it. The feel is the default: 2 px of
 * tremor, 8 of stickiness, 48 far, 64 to admit a place, and 120 ms, so a rest of twice that is 29 samples at 120 a
 * second.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { PLACES, PLAIN } from "./lawful.ts"
import { at, HOME, nearest, type Place } from "./places.ts"
import {
  anchorsOf,
  far,
  middle,
  NOWHERE,
  type Point,
  type Sample,
  stays,
  steps,
  stillFor,
  toward,
  turns,
  watch,
  whereAt
} from "./watched.ts"

const REST = 29
/** What a step may be over by rounding. */
const SLIP = 1e-9
const ZOOMS = [{ zoom: 1 }, { zoom: 2 }]

const closest = () => nearest(PLAIN)
const between = () => Drag.between(PLACES)

const most = (ns: ReadonlyArray<number>): number => Number.ReducerMax.combineAll(ns)
const least = (ns: ReadonlyArray<number>): number => Number.ReducerMin.combineAll(ns)

/** Two lists of points alike, in whatever order. */
const same = (found: ReadonlyArray<Point>, wanted: ReadonlyArray<Point>) => {
  const inOrder = Array.sort(
    Order.combine(Order.mapInput(Order.Number, (p: Point) => Math.round(p.x)), Order.mapInput(Order.Number, (p) => p.y))
  )
  alike(inOrder(found), inOrder(wanted))
}

/** Two ways alike, point by point. */
const alike = (found: ReadonlyArray<Point>, wanted: ReadonlyArray<Point>, within = 0.01) => {
  expect(found).toHaveLength(wanted.length)
  const off = Array.zipWith(found, wanted, far)
  expect(most([0, ...off]), JSON.stringify({ found, wanted })).toBeLessThan(within)
}

const places = (run: ReadonlyArray<Sample>): ReadonlyArray<Point> => Array.map(run, (s) => s.at)

/** The box round some points, `pad` px wider each way, holds a point. */
const inBox = (points: ReadonlyArray<Point>, pad: number) => {
  const xs = Array.map(points, (p) => p.x)
  const ys = Array.map(points, (p) => p.y)
  return (p: Point) =>
    Number.between(p.x, { minimum: least(xs) - pad, maximum: most(xs) + pad }) &&
    Number.between(p.y, { minimum: least(ys) - pad, maximum: most(ys) + pad })
}

describe("where a law presses", () => {
  it.effect.each(PLAIN)("0.15 to 0.3 of the card off its middle, each way: $at", (state) =>
    Effect.gen(function*() {
      const { press } = yield* watch("escape", 1, closest, { state })
      for (const share of [(press.x - state.x) / 30, (press.y - state.y) / 14]) {
        expect(Math.abs(share - 0.5)).toBeGreaterThanOrEqual(0.15)
        expect(Math.abs(share - 0.5)).toBeLessThanOrEqual(0.3)
      }
    }))
})

describe.each(ZOOMS)("where a law rests, at zoom $zoom", ({ zoom }) => {
  it.effect("still: 24 samples of tremor at each place, between each two, and at four points about them", () =>
    Effect.gen(function*() {
      const seen = yield* watch("still", zoom, closest)
      const anchors = anchorsOf(seen, PLAIN, zoom)
      const [run = []] = seen.runs
      const rests = stays(run, 12)
      expect(Array.map(rests, (r) => r.samples.length)).toEqual(Array.replicate(25, 9))
      const stops = Array.map(rests, (r) => r.at)
      const [a = NOWHERE, ab = NOWHERE, b = NOWHERE, bc = NOWHERE, c = NOWHERE] = stops
      same([a, b, c], anchors)
      alike([ab, bc], [middle([a, b]), middle([b, c])])
      expect(Array.every(Array.drop(stops, 5), inBox([seen.press, ...anchors], 40))).toBe(true)
      const off = Array.flatMap(rests, (r) => Array.map(r.samples, (s) => far(s.at, r.at)))
      expect(most(off)).toBeLessThanOrEqual(0.4)
      expect(most(off)).toBeGreaterThan(0.35)
      expect(most(steps(run))).toBeLessThan(6.4 + SLIP)
      expect(seen.checked).toBeGreaterThanOrEqual(9 * 24)
    }))

  it.effect("jitter: a second of tremor over the whole disc, at each place and either side of each middle", () =>
    Effect.gen(function*() {
      const seen = yield* watch("jitter", zoom, closest)
      const anchors = anchorsOf(seen, PLAIN, zoom)
      const sides = Array.flatMap(
        Array.window(anchors, 2),
        ([a, b]) => Array.map([-3.2, 3.2], (d) => toward(a, b, far(a, b) / 2 + d))
      )
      const stills = Array.map(seen.runs, (run) => run.at(-121)?.at ?? seen.press)
      same(stills, [...anchors, ...sides])
      for (const [i, run] of seen.runs.entries()) {
        const off = Array.map(Array.takeRight(run, 120), (s) => far(s.at, stills[i] ?? s.at))
        expect(most(off)).toBeLessThan(2)
        expect(most(off)).toBeGreaterThan(1.9)
        // Even over a disc of 2 px, half its samples lie past √2 of its middle.
        const outer = Array.filter(off, (d) => d > Math.SQRT2).length
        expect(outer).toBeGreaterThan(40)
        expect(outer).toBeLessThan(80)
        // On every side of it.
        for (const sign of [-1, 1]) {
          for (const way of ["x", "y"] as const) {
            const past = Array.filter(
              Array.takeRight(run, 120),
              (s) => sign * (s.at[way] - (stills[i] ?? NOWHERE)[way]) > 1
            )
            expect(past.length).toBeGreaterThan(5)
          }
        }
        // Still before it, till any fade has ended.
        const before = Array.map(Array.takeRight(Array.dropRight(run, 120), REST), (s) => far(s.at, stills[i] ?? s.at))
        expect(most(before)).toBe(0)
      }
      // The press itself is reached from past its tremor.
      const back = Array.filter(seen.runs, (_, i) => far(stills[i] ?? NOWHERE, seen.press) < 1e-6)[0] ?? []
      alike(Array.take(places(back), 2), [{ x: seen.press.x + 3, y: seen.press.y }, seen.press])
      expect(seen.checked).toBe(7 * 120)
    }))

  it.effect("jitter: at eight places at most", () =>
    Effect.gen(function*() {
      // Four places and two points between each two in turn are ten.
      const seen = yield* watch("jitter", zoom, () => nearest([...PLAIN, { at: "loft", x: 210, y: 20 }]))
      expect(seen.runs).toHaveLength(8)
      expect(seen.checked).toBe(8 * 120)
    }))

  it.effect("betweenExactAtVertices: at each place, till any fade has ended", () =>
    Effect.gen(function*() {
      const seen = yield* watch("betweenExactAtVertices", zoom, between)
      const [run = []] = seen.runs
      const rests = stays(run, REST)
      same(Array.map(rests, (r) => r.at), anchorsOf(seen, PLAIN, zoom))
      expect(most(steps(run))).toBeLessThan(6 + SLIP)
      expect(seen.checked).toBe(3)
    }))

  it.effect("betweenFarField: 72, 144 and 288 px past each place, out from their middle and square to their longest side", () =>
    Effect.gen(function*() {
      const seen = yield* watch("betweenFarField", zoom, between)
      const anchors = anchorsOf(seen, PLAIN, zoom)
      const [, desk = NOWHERE, sill = NOWHERE] = anchors
      const across = { x: (sill.y - desk.y) / far(desk, sill), y: (desk.x - sill.x) / far(desk, sill) }
      const wanted = Array.flatMap(anchors, (a) =>
        Array.flatMap([72, 144, 288], (r) => [
          toward(a, middle(anchors), -r),
          { x: a.x + across.x * r, y: a.y + across.y * r },
          { x: a.x - across.x * r, y: a.y - across.y * r }
        ]))
      const [run = []] = seen.runs
      const rests = Array.map(stays(run, REST), (r) => r.at)
      same(rests, wanted)
      expect(most(steps(run))).toBeLessThan(12 + SLIP)
      // It checks those 48 px or more outside the triangle of the places: 27 but the ones back across it.
      const outside = (p: Point) => {
        const sides = [[0, 1], [1, 2], [2, 0]] as const
        const turned = Array.map(sides, ([i, j]) => {
          const a = anchors[i] ?? NOWHERE
          const b = anchors[j] ?? NOWHERE
          return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
        })
        if (least(turned) >= 0 || most(turned) <= 0) return 0
        return least(Array.map(sides, ([i, j]) => {
          const a = anchors[i] ?? NOWHERE
          const b = anchors[j] ?? NOWHERE
          const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / far(a, b)
          return far(p, toward(a, b, Number.clamp(t, { minimum: 0, maximum: far(a, b) })))
        }))
      }
      expect(seen.checked).toBe(Array.filter(wanted, (p) => outside(p) >= 48).length)
    }))

  it.effect("nestedReflow: a px and three either side of each edge it crosses, and at each place", () =>
    Effect.gen(function*() {
      // The shelf lies across the way from home to the sill: home's hold is 90 px above the sill's.
      const shelf = { x: 40, y: 75, width: 80, height: 22 }
      const [home = HOME, sill = HOME] = Array.map(
        [HOME, { at: "sill", x: 60, y: 130 }],
        (p): Place => ({ ...p, shelf })
      )
      const seen = yield* watch("nestedReflow", zoom, () => nearest([home, sill]), { state: home })
      const [a = NOWHERE, b = NOWHERE] = anchorsOf(seen, [home, sill], zoom)
      const [run = []] = seen.runs
      const edges = Array.map([75, 97], (y) => ((y * zoom - a.y) / (b.y - a.y)) * far(a, b))
      const crossed = Array.flatMap(edges, (d) => Array.map([-3, -1, 1, 3], (off) => toward(a, b, d + off)))
      // A rest is where it comes to and twelve samples of tremor; the sample before may lie as near.
      const rests = Array.map(stays(run, 13), ({ samples }) => {
        const own = Array.takeRight(samples, 13)
        return { at: own[0]?.at ?? a, samples: own }
      })
      const own = Array.filter(rests, (r) => far(r.at, a) > 2 && far(r.at, b) > 2)
      // Each edge there or back, on a way that starts where the last tremor left it, up to 0.4 px off.
      expect(own.length % 8).toBe(0)
      expect(own.length).toBeGreaterThan(0)
      for (const p of crossed) expect(least(Array.map(own, (r) => far(r.at, p)))).toBeLessThan(0.45)
      for (const r of own) expect(least(Array.map(crossed, (p) => far(r.at, p)))).toBeLessThan(0.45)
      expect(least(Array.map(rests, (r) => far(r.at, b)))).toBeLessThan(1e-6)
      expect(most(Array.flatMap(rests, (r) => Array.map(r.samples, (s) => far(s.at, r.at))))).toBeLessThanOrEqual(0.4)
    }))
})

describe("nestedReflow at an edge it passes by", () => {
  it.effect.each([{ off: 2, rests: true }, { off: 5, rests: false }])(
    "rests where it passes $off px from the edge's end: $rests",
    ({ off, rests }) =>
      Effect.gen(function*() {
        // Straight down from home, the shelf's top edge ending `off` px to the left of the way.
        const pressed = (yield* watch("escape", 1, closest)).press
        for (const x of [pressed.x - off - 40, pressed.x + off]) {
          const shelf = { x, y: 90, width: 40, height: 22 }
          const home: Place = { ...HOME, shelf }
          const low: Place = { at: "low", x: 100, y: 160, shelf }
          const seen = yield* watch("nestedReflow", 1, () => nearest([home, low]), { state: home })
          const by = Array.filter(seen.runs[0] ?? [], (s) => Math.abs(s.at.y - 91) < 0.41)
          expect(by.length >= 13).toBe(rests)
        }
      })
  )
})

describe.each(ZOOMS)("where a law walks, at zoom $zoom", ({ zoom }) => {
  it.effect.each([{ law: "follow", past: 40 }, { law: "blend", past: 96 }] as const)(
    "$law: through every place from $past px before the first to as far past the last, 1.5 px a sample",
    ({ law, past }) =>
      Effect.gen(function*() {
        const seen = yield* watch(law, zoom, between)
        const anchors = anchorsOf(seen, PLAIN, zoom)
        const [run = []] = seen.runs
        const [before = NOWHERE, a = NOWHERE, b = NOWHERE, c = NOWHERE, after = NOWHERE, ...rest] = turns(
          seen.press,
          run
        )
        same([a, b, c], anchors)
        alike([before, after], Array.map([a, c], (p) => toward(p, middle(anchors), -past)))
        const swept = whereAt(run, after)
        expect(most(Array.take(steps(run), swept))).toBeLessThan(1.5 + SLIP)
        expect(most(Array.take(steps(run), swept))).toBeGreaterThan(1.45)
        if (law === "blend") alike(rest, [seen.press])
        else alike(Array.map(stays(run, REST), (r) => r.at), [after, before])
      })
  )

  it.effect("small: from place to nearest place, then twice each to and fro over the switch, 2 px to 20", () =>
    Effect.gen(function*() {
      const seen = yield* watch("small", zoom, closest)
      const [home = NOWHERE, desk = NOWHERE, sill = NOWHERE] = anchorsOf(seen, PLAIN, zoom)
      expect(seen.runs).toHaveLength(2)
      for (const [i, [a, b]] of ([[home, desk], [sill, home]] as const).entries()) {
        const run = seen.runs[i] ?? []
        const start = i === 0 ? 0 : whereAt(run, a)
        const end = start + 1 + whereAt(run.slice(start + 1), b)
        const scan = run.slice(start, end + 1)
        expect(most(steps(scan))).toBeLessThan(2.5 + SLIP)
        const change = Array.filter(scan, (s) => s.match !== scan[0]?.match)[0]?.at ?? NOWHERE
        const sway = Array.flatMap([2, 4, 6, 8, 10, 12, 16, 20], (k) => [-k, k, -k, k])
        const turned = turns(b, run.slice(end + 1))
        alike(turned, Array.map(sway, (k) => toward(change, b, k)))
        expect(most(steps(run.slice(end + 1)))).toBeLessThan(2.5 + SLIP)
      }
    }))

  it.effect("order: to a place, 76.8 px off it and back, and still till any fade has ended", () =>
    Effect.gen(function*() {
      const seen = yield* watch("order", zoom, closest)
      const anchors = anchorsOf(seen, PLAIN, zoom)
      const ends: Array<Point> = []
      for (const run of seen.runs) {
        const end = run.at(-1)?.at ?? seen.press
        ends.push(end)
        const back = Option.getOrElse(
          Array.findFirstIndex(run, (s) => Math.abs(far(s.at, end) - 76.8) < 1e-6),
          () => -1
        )
        expect(back).toBeGreaterThan(0)
        expect(whereAt(run.slice(back), end)).toBe(13)
        expect(stillFor(run)).toBeGreaterThanOrEqual(REST + 1)
        expect(most(steps(run))).toBeLessThan(6 + SLIP)
      }
      same(Array.dedupeWith(ends, (a, b) => far(a, b) < 1e-6), anchors)
    }))

  it.effect("fresh: to every place, to the farthest and back to the press, 6 px a sample", () =>
    Effect.gen(function*() {
      const seen = yield* watch("fresh", zoom, closest)
      const anchors = anchorsOf(seen, PLAIN, zoom)
      const [run = []] = seen.runs
      for (const a of anchors) expect(least(Array.map(run, (s) => far(s.at, a)))).toBeLessThan(1e-6)
      const [turned = NOWHERE, back = NOWHERE] = Array.takeRight(turns(seen.press, run), 2)
      alike([turned, back], [anchors[2] ?? turned, seen.press])
      expect(most(steps(run))).toBeLessThan(6 + SLIP)
      expect(most(steps(run))).toBeGreaterThan(5)
      // The press is its first sample.
      expect(seen.checked).toBe((run.at(-1)?.seq ?? 0) - 1)
    }))

  it.effect("handoff: straight through each place to 30 px past it, 3 px a sample", () =>
    Effect.gen(function*() {
      const seen = yield* watch("handoff", zoom, closest)
      const [, desk = NOWHERE, sill = NOWHERE] = anchorsOf(seen, PLAIN, zoom)
      same(
        Array.map(seen.runs, (run) => run.at(-1)?.at ?? seen.press),
        Array.map([desk, sill], (a) => toward(a, seen.press, -30))
      )
      for (const run of seen.runs) {
        const gone = steps(run)
        expect(most(gone)).toBeLessThanOrEqual(3 + 1e-9)
        expect(least(gone)).toBeGreaterThan(2.9)
        expect(turns(seen.press, run)).toHaveLength(1)
      }
    }))

  it.effect("chainRoundTrip: back over the very points it went out by, 6 px a sample, and still there", () =>
    Effect.gen(function*() {
      const seen = yield* watch("chainRoundTrip", zoom, closest)
      expect(seen.checked).toBe(3)
      expect(seen.runs.length).toBeGreaterThanOrEqual(2)
      for (const run of seen.runs) {
        expect(far(run.at(-1)?.at ?? HOME, seen.press)).toBeLessThan(1e-9)
        expect(stillFor(run)).toBeGreaterThanOrEqual(REST + 1)
        const way = [seen.press, ...places(Array.dropRight(run, stillFor(run) - 1))]
        alike(way, Array.reverse(way), 1e-6)
        expect(most(steps(run))).toBeLessThan(6 + SLIP)
      }
    }))

  it.effect("rateInvariance: 3 px a sample, two at each place, then ever faster; and every other of them", () =>
    Effect.gen(function*() {
      const seen = yield* watch("rateInvariance", zoom, closest)
      const [fast = [], slow = []] = seen.runs
      const every = places(fast)
      const half = Array.filter(Array.reverse(every), (_, i) => i % 2 === 0)
      alike(Array.drop(Array.reverse(places(slow)), 1), half.slice(1, slow.length), 1e-6)
      const gone = steps(fast)
      const run = Array.takeRight(gone, 9)
      expect(Array.map(run, (d) => Number.round(d, 5))).toEqual(
        Array.makeBy(9, (i) => Number.round(1.5 ** (i + 1), 5))
      )
      expect(turns(fast.at(-10)?.at ?? seen.press, Array.takeRight(fast, 9))).toHaveLength(1)
      expect(most(Array.dropRight(gone, 9))).toBeLessThanOrEqual(3)
      for (const a of anchorsOf(seen, PLAIN, zoom)) {
        expect(Array.filter(every, (p) => far(p, a) < 1e-6).length).toBeGreaterThanOrEqual(
          far(a, seen.press) < 1 ? 0 : 2
        )
      }
      // Then up to where the match first changes, and a step back from there.
      const change = Array.filter(Array.window(fast, 2), ([a, b]) => a.match !== b.match)[0]
      const [back = []] = Array.drop(seen.runs, 2)
      alike(places(Array.takeRight(back, 2)), change === undefined ? [] : [change[1].at, change[0].at], 1e-6)
      expect(seen.checked).toBe(2)
    }))
})

describe.each(ZOOMS)("where a law breaks off, flicks or is edited, at zoom $zoom", ({ zoom }) => {
  it.effect("escape: 5 px a sample half to nine tenths of the way to the farthest place; then six samples of 6 px", () =>
    Effect.gen(function*() {
      const seen = yield* watch("escape", zoom, closest)
      const sill = anchorsOf(seen, PLAIN, zoom)[2] ?? seen.press
      const [cancelled = [], closed = []] = seen.runs
      const whole = far(seen.press, sill)
      const gone = far(seen.press, cancelled.at(-1)?.at ?? seen.press) / whole
      expect(gone).toBeGreaterThan(0.45)
      expect(gone).toBeLessThanOrEqual(0.9)
      alike([cancelled.at(-1)?.at ?? sill], [toward(seen.press, sill, gone * whole)])
      expect(most(steps(cancelled))).toBeLessThan(5 + SLIP)
      expect(closed).toHaveLength(6)
      alike([closed.at(-1)?.at ?? sill], [toward(seen.press, sill, (6 * whole) / Math.ceil(whole / 6))])
      expect(seen.checked).toBe(2)
    }))

  it.effect("flick: 40 frames of 20 to 120 px about the places, reversed after three to five, three at rest between", () =>
    Effect.gen(function*() {
      const seen = yield* watch("flick", zoom, between)
      const anchors = anchorsOf(seen, PLAIN, zoom)
      const [run = [], ...entries] = seen.runs
      const frames = Array.map(Array.chunksOf(places(run), 4), (four) => {
        for (const p of four) expect(p).toEqual(four[0])
        return four[0]
      })
      expect(frames).toHaveLength(40)
      expect(Array.every(frames, inBox([seen.press, ...anchors], 60))).toBe(true)
      const way = [seen.press, ...frames]
      const legs = Array.map(Array.window(way, 2), ([a, b]) => ({ a, x: b.x - a.x, y: b.y - a.y, d: far(a, b) }))
      expect(least(Array.map(legs, (l) => l.d))).toBeGreaterThanOrEqual(20)
      expect(most(Array.map(legs, (l) => l.d))).toBeLessThanOrEqual(120)
      expect(most(Array.map(legs, (l) => l.d))).toBeGreaterThan(100)
      const box = [seen.press, ...anchors]
      const centre = {
        x: (least(Array.map(box, (p) => p.x)) + most(Array.map(box, (p) => p.x))) / 2,
        y: (least(Array.map(box, (p) => p.y)) + most(Array.map(box, (p) => p.y))) / 2
      }
      let straight = 1
      for (const [l, m] of Array.window(legs, 2)) {
        const turn = Math.acos(Number.clamp((l.x * m.x + l.y * m.y) / (l.d * m.d), { minimum: -1, maximum: 1 }))
        const home = far(toward(m.a, centre, m.d), { x: m.a.x + m.x, y: m.a.y + m.y }) < 1e-6
        straight = turn < 1e-6 ? straight + 1 : 1
        expect(straight).toBeLessThanOrEqual(5)
        // On, back by 120° or more, or, where that would leave the box, to its middle.
        expect(turn < 1e-6 || turn >= (2 * Math.PI) / 3 - 1e-6 || home).toBe(true)
      }
      // Then into each place in one frame, from 96 px square off the way to its nearest, and from 22 there.
      // A session whose place is drawn already stays where it is.
      const stops = Array.flatMap(
        entries,
        (entry) => stillFor(entry) > 1 ? [] : [{ to: entry.at(-1)?.at, rests: stays(entry, REST) }]
      )
      const into = Array.map(anchors, (b, i) => {
        const o = anchors[i === 0 ? 1 : 0] ?? b
        return { to: toward(b, o, far(b, o) / 2 - 8), o }
      })
      expect(stops.length).toBeGreaterThanOrEqual(3)
      const rested = new Set<number>()
      for (const { rests, to } of stops) {
        const entry = Array.filter(into, (e) => far(e.to, to ?? NOWHERE) < 1e-6)[0]
        expect(entry).toBeDefined()
        if (entry === undefined) continue
        const off = Array.map(rests, (r) => far(r.at, entry.to))
        for (const [i, d] of off.slice(0, 2).entries()) {
          if (d <= 1) continue
          expect(d).toBeCloseTo([96, 64 / 3 + 1][i] ?? 0, 6)
          rested.add(i)
        }
        for (const r of rests.slice(0, 1)) {
          expect((r.at.x - entry.to.x) * (entry.o.x - entry.to.x) + (r.at.y - entry.to.y) * (entry.o.y - entry.to.y))
            .toBeCloseTo(0, 6)
        }
      }
      expect(rested.size).toBe(2)
    }))

  it.effect("rebase: six tenths of the way to a place, then 36 samples there and a rest", () =>
    Effect.gen(function*() {
      const lamp = Drag.closest([
        at({ ...HOME, at: "lit", lamp: { x: 350, y: 20 } }),
        at({ ...HOME, at: "low", lamp: { x: 300, y: 90 } })
      ])
      const seen = yield* watch("rebase", zoom, closest, { lamp })
      const anchors = anchorsOf(seen, PLAIN, zoom)
      expect(seen.runs).toHaveLength(2)
      for (const run of seen.runs) {
        const stop = run.at(-1)?.at ?? seen.press
        const ways = Array.map(Array.filter(anchors, (a) => far(a, seen.press) > 1), (a) => {
          const n = Math.ceil(far(a, seen.press) / 6)
          return toward(seen.press, a, (Math.ceil(n * 0.6) * far(a, seen.press)) / n)
        })
        expect(least(Array.map(ways, (p) => far(p, stop)))).toBeLessThan(1e-6)
        expect(stillFor(run)).toBe(1 + 36 + REST)
      }
    }))
})

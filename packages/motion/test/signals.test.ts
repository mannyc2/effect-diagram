/**
 * Motion's signals and camera at their edges: a curved signal carried on (`extend`), a loop of a loop, and a flight
 * between zooms a ten-thousandth to ten thousand times apart, against van Wijk and Nuij's closed form.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

const carried = <A>(s: Signal.Signal<A>): Signal.Signal<A> => Signal.extrapolate(s, { left: "extend", right: "extend" })
const run = (curve: Signal.CurveInput): Signal.Signal<number> =>
  carried(Signal.number(0, 100, { duration: 100, curve }))

describe("A curved signal carried on", () => {
  // A Bezier leaves each end along the line to its nearest control point: cubic-bezier(x1, y1, x2, y2) at y1 / x1 and
  // (1 − y2) / (1 − x2), or along the far point's where the near one sits on the end.
  const slopes: ReadonlyArray<readonly [string, Signal.CurveInput, number, number]> = [
    ["linear", "linear", 1, 1],
    ["ease-in", "ease-in", 0, 1 / 0.58],
    ["ease-out", "ease-out", 1 / 0.58, 0],
    ["ease", "ease", 0.4, 0],
    ["overshoot", "overshoot", 1.56 / 0.34, 0],
    ["a Bezier whose handles sit on its ends", { _tag: "Bezier", points: [0, 0, 1, 1] }, 1, 1],
    ["a Bezier whose handles stand upright", { _tag: "Bezier", points: [0, 1, 1, 0] }, 0, 0],
    ["steps at the end", { _tag: "Steps", count: 4 }, 0, 0],
    ["steps at both ends", { _tag: "Steps", count: 4, jump: "both" }, 0, 0],
    ["an ease-in reversed", Curve.reverse(Curve.easeIn), 1 / 0.58, 0],
    ["an ease-out there and back", Curve.mirror(Curve.easeOut), 2 / 0.58, -2 / 0.58],
    ["a parabola of one's own", Curve.custom((x) => x * x), 0, 2],
    ["steps of one's own", Curve.custom((x) => Math.floor(x * 4) / 4), 0, 0]
  ]
  for (const [name, curve, start, end] of slopes) {
    it(`goes on at its ends' slopes: ${name}`, () => {
      const s = run(curve)
      for (const past of [1e-3, 1, 100, 1000]) {
        expect(s.sample(-past)).toBeCloseTo(s.sample(0) - start * past, 6)
        expect(s.sample(100 + past)).toBeCloseTo(s.sample(100) + end * past, 6)
      }
    })
  }

  it("meets its ends: no jump, and no kink where the curve has a slope there", () => {
    const curves: ReadonlyArray<Signal.CurveInput> = [
      "ease-in-out",
      "spring",
      "bouncy",
      { _tag: "Spring", frequency: 2, damping: 0.3, velocity: 5 }
    ]
    for (const curve of curves) {
      const s = run(curve)
      const h = 1e-4
      for (const at of [0, 100]) {
        expect(Math.abs(s.sample(at + h) - s.sample(at))).toBeLessThan(1e-2)
        const before = (s.sample(at) - s.sample(at - h)) / h
        const after = (s.sample(at + h) - s.sample(at)) / h
        expect(before).toBeCloseTo(after, 2)
      }
    }
  })

  it("carries a point and a map on as it carries the number they read", () => {
    const point = carried(Signal.point({ x: 0, y: 10 }, { x: 100, y: 10 }, { duration: 100, curve: "ease-in" }))
    expect(point.sample(158)).toEqual({ x: expect.closeTo(200, 9), y: 10 })
    const doubled = carried(Signal.map(Signal.number(0, 100, { duration: 100, curve: "ease-in" }), (v) => v * 2))
    expect(doubled.sample(158)).toBeCloseTo(400, 9)
  })
})

describe("A loop of a loop", () => {
  const line = Signal.number(0, 100, { duration: 100 })

  it("is one loop of the product, whichever is endless", () => {
    const times = [0, 50, 99, 100, 250, 399.5, 1e9 + 25]
    const once = Signal.loop(line)
    const nested = [
      Signal.loop(Signal.loop(line)),
      Signal.loop(Signal.loop(line, 2)),
      Signal.loop(Signal.loop(line), 3),
      Signal.loop(Signal.loop(Signal.loop(line, 2)))
    ]
    for (const s of nested) {
      expect(s.durationMs).toBe(Infinity)
      expect(Array.map(times, s.sample)).toEqual(Array.map(times, once.sample))
      expect(Array.every([-50, Infinity, globalThis.Number.NaN], (t) => globalThis.Number.isFinite(s.sample(t)))).toBe(
        true
      )
    }
    const six = Signal.loop(Signal.loop(line, 2), 3)
    const flat = Signal.loop(line, 6)
    expect(six.durationMs).toBe(flat.durationMs)
    for (let ms = -20; ms <= 640; ms += 2.5) expect(six.sample(ms)).toBeCloseTo(flat.sample(ms), 9)
  })

  it("of a signal with no length holds its start", () => {
    const s = Signal.loop(Signal.loop(Signal.constant(7), 2))
    expect([s.durationMs, s.sample(0), s.sample(500), carried(s).sample(-3)]).toEqual([0, 7, 7, 7])
  })

  it("starts each pass on its first frame at every rate, nested and wrapped too", () => {
    // A pass of `frames` whole frames and a frame's time are each the nearest float to a share of the rate, so the
    // frame a pass starts on came out a hair before it: at 30 fps frame 5 of a one-frame pass read the pass's end.
    const rates: ReadonlyArray<readonly [num: number, den: number]> = [[24, 1], [30, 1], [60, 1], [30000, 1001], [
      24000,
      1001
    ]]
    for (const [num, den] of rates) {
      const fps: Units.Fps = [num, den]
      for (const frames of [1, 3, 7, 13]) {
        const pass = Signal.number(0, 1, { duration: (frames * 1000 * den) / num })
        const looped = [Signal.loop(pass), Signal.loop(Signal.loop(pass, 3)), Signal.loop(Signal.loop(pass), 2)]
        const wrapping = Signal.extrapolate(pass, { right: "wrap" })
        const off = Array.filter(Array.range(0, 600), (i) => {
          const due = (i % frames) / frames
          return Array.some(looped, (s) => Math.abs(Signal.atFrame(s, i, fps) - due) > 1e-6) ||
            (i > frames && Math.abs(Signal.atFrame(wrapping, i, fps) - due) > 1e-6)
        })
        expect(off, `${num}/${den}, ${frames} frames`).toEqual([])
        // A counted loop ends on its end, not on one more start.
        expect(Signal.atFrame(Signal.loop(Signal.loop(pass, 3), 7), frames * 21, fps)).toBe(1)
      }
    }
  })

  it("carried on, plays on both ways, where it held its end after the last", () => {
    const twice = Signal.loop(line, 2)
    expect([twice.sample(-30), twice.sample(230)]).toEqual([0, 100])
    expect([carried(twice).sample(-30), carried(twice).sample(230)]).toEqual([70, 30])
  })
})

/**
 * Where a camera at (10, −20), zoom 1, is on its way to one `pan` px off along (0.8, 0.6) at zoom `ratio`, in a view
 * 1000 px wide: [ratio, pan, share, x, y, zoom]. Worked apart from the module to 80 digits (Python's `decimal`) from
 * the paper's closed form: widths w = 1000 / zoom, d the pan, ρ = 1.42,
 *   b₀ = (w₁² − w₀² + ρ⁴d²) / (2w₀ρ²d), b₁ = (w₁² − w₀² − ρ⁴d²) / (2w₁ρ²d), rᵢ = −asinh(bᵢ), q = t(r₁ − r₀),
 *   the share of the pan (w₀ / ρ²d) · sinh q / cosh(q + r₀), and w = w₀ cosh r₀ / cosh(q + r₀).
 */
const FLIGHTS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0.0001, 0.001, 0.25, 10.000000000792, -19.999999999406, 0.1],
  [0.0001, 0.001, 0.5, 10.000000079992, -19.999999940006, 0.01],
  [0.0001, 0.001, 0.75, 10.00000799999208, -19.99999400000594, 0.001],
  [0.0001, 300, 0.25, 10.000237600001945, -19.99982179999854, 0.09999999990851831],
  [0.0001, 300, 0.5, 10.023997600239976, -19.98200179982002, 0.00999999998170725],
  [0.0001, 300, 0.75, 12.3999976283033, -18.200001778772524, 0.0009999999972921312],
  [0.01, 0.001, 0.25, 10.000000720072007, -19.999999459945993, 0.3162277660168379],
  [0.01, 0.001, 0.5, 10.00000792079208, -19.99999405940594, 0.09999999999999998],
  [0.01, 0.001, 0.75, 10.000079927992799, -19.9999400540054, 0.031622776601683784],
  [0.01, 300, 0.25, 10.216018079938701, -19.837986440045974, 0.31622488329315757],
  [0.01, 300, 0.5, 12.376237623762377, -18.217821782178216, 0.09999820645837752],
  [0.01, 300, 0.75, 33.97875006710414, -2.015937449671899, 0.03162202428652166],
  [1, 0.001, 0.25, 10.0002, -19.99985, 0.9999999999996189],
  [1, 0.001, 0.5, 10.0004, -19.9997, 0.9999999999994917],
  [1, 0.001, 0.75, 10.0006, -19.99955, 0.9999999999996189],
  [1, 300, 0.25, 68.68716277600298, 24.015372082002237, 0.9678226213951296],
  [1, 300, 0.5, 130.0, 70.0, 0.9571757797082275],
  [1, 300, 0.75, 191.312837223997, 115.98462791799776, 0.9678226213951296],
  [100, 0.001, 0.25, 10.000720072007201, -19.999459945994598, 3.16227766016002],
  [100, 0.001, 0.5, 10.00079207920792, -19.99940594059406, 9.999999999980071],
  [100, 0.001, 0.75, 10.000799279927993, -19.999400540054005, 31.62277660165176],
  [100, 300, 0.25, 222.81695443424172, 139.6127158256813, 2.5811021002839727],
  [100, 300, 0.5, 247.62376237623764, 158.21782178217822, 8.578973761229477],
  [100, 300, 0.75, 249.81225020352898, 159.85918765264674, 29.25714426279176],
  [10000, 0.001, 0.25, 10.00079200000792, -19.99940599999406, 9.999999999969912],
  [10000, 0.001, 0.5, 10.000799920008, -19.999400059994002, 99.99999999979674],
  [10000, 0.001, 0.75, 10.000799999208, -19.999400000594, 999.9999999989835],
  [10000, 300, 0.25, 247.20380624349235, 157.90285468261925, 7.939382794369399],
  [10000, 300, 0.5, 249.97600239976003, 159.98200179982, 85.56530377808824],
  [10000, 300, 0.75, 249.99979640586398, 159.99984730439797, 925.0029763607573]
]

describe("A flight at deep zoom", () => {
  const from = Camera.make({ x: 10, y: -20, zoom: 1 })
  const toward = (ratio: number, pan: number) => Camera.make({ x: 10 + pan * 0.8, y: -20 + pan * 0.6, zoom: ratio })

  it("is van Wijk and Nuij's closed form, from zooms of 1e-4 to 1e4, to a thousandth of a px on screen", () => {
    for (const [ratio, pan, share, x, y, zoom] of FLIGHTS) {
      const at = Camera.interpolate(from, toward(ratio, pan), share, { span: 1000 })
      expect(Math.abs(at.zoom / zoom - 1), `zoom, ${ratio} ${pan} ${share}`).toBeLessThan(1e-12)
      expect(Math.hypot(at.x - x, at.y - y) * zoom, `centre, ${ratio} ${pan} ${share}`).toBeLessThan(1e-3)
    }
  })

  it("takes the same path back, and never leaves the zooms and the line it flies between", () => {
    for (const ratio of [1e-4, 1e-2, 1e2, 1e4]) {
      for (const pan of [1e-3, 1, 300]) {
        const to = toward(ratio, pan)
        for (const share of [0.01, 0.2, 0.5, 0.8, 0.99]) {
          const there = Camera.interpolate(from, to, share, { span: 1000 })
          const back = Camera.interpolate(to, from, 1 - share, { span: 1000 })
          expect(Math.abs(there.zoom / back.zoom - 1)).toBeLessThan(1e-9)
          expect(Math.hypot(there.x - back.x, there.y - back.y) * there.zoom).toBeLessThan(1e-3)
          expect(there.zoom).toBeLessThanOrEqual(Math.max(1, ratio) * (1 + 1e-12))
        }
      }
    }
  })

  it("a timeline's camera flies it: the scene's map is the closed form's, centred in the frame", () => {
    // The whole 1000 px wide scene to a box 0.1 px wide about (350, 210): a zoom of 1 to 1e4, 150 and 90 px off.
    const scene = Scene.overlay(Scene.empty(1000, 600), [{
      _tag: "Rect",
      id: "a",
      role: "node",
      x: 0,
      y: 0,
      width: 1000,
      height: 600
    }])
    const tl = Motion.timeline([
      { _tag: "Show", scene },
      {
        _tag: "Camera",
        frame: { x: 349.95, y: 209.97, width: 0.1, height: 0.06 },
        padding: 0,
        duration: 1000,
        curve: "linear",
        mode: "van-wijk-nuij"
      }
    ])
    const home = { x: 500, y: 300, zoom: 1 }
    const end = { x: 350, y: 210, zoom: 1e4 }
    const d = Math.hypot(150, 90)
    const w0 = 1000
    const w1 = 1000 / end.zoom
    const rho2 = 1.42 ** 2
    const r0 = -Math.asinh((w1 ** 2 - w0 ** 2 + rho2 ** 2 * d ** 2) / (2 * w0 * rho2 * d))
    const r1 = -Math.asinh((w1 ** 2 - w0 ** 2 - rho2 ** 2 * d ** 2) / (2 * w1 * rho2 * d))
    for (const share of [0.1, 0.5, 0.9, 0.999]) {
      const q = share * (r1 - r0)
      const u = (w0 / (rho2 * d)) * (Math.sinh(q) / Math.cosh(q + r0))
      const zoom = Math.cosh(q + r0) / Math.cosh(r0)
      const [a, b, , , e, f] = tl.sample(share * 1000).camera ?? [1, 0, 0, 1, 0, 0]
      expect([a / zoom, b]).toEqual([expect.closeTo(1, 9), 0])
      const x = home.x + u * (end.x - home.x)
      const y = home.y + u * (end.y - home.y)
      expect(Math.hypot(a * x + e - 500, a * y + f - 300)).toBeLessThan(1e-3)
    }
  })
})

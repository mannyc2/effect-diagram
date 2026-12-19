/**
 * What a blend and a curve keep between frames, and that keeping it changes nothing. A blend reads its scenes once
 * into a plan (morph blend.ts `BlendPlan`), so a frame is arithmetic; a plan must never answer for other scenes, other
 * options, or a scene drawn over since. A curve keeps nothing between samples, and a Bezier is solved to the end.
 *
 * The Bezier checks read the solver's own parameter: with control points' y at 1/3 and 2/3, y(s) = s(1 − s)² +
 * 2s²(1 − s) + s³ = s, so the curve's value at x is the `s` it solved, and putting it back in x(s) must give x.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Curve from "effect-diagram/Curve"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import { isRect } from "./tags.ts"

const PALETTE: Scene.Scene["palette"] = { ink: { light: "#000000", dark: "#ffffff" } }

const box = (x: number, paint: Scene.Paint): Scene.Mark => ({
  _tag: "Rect",
  id: "box",
  role: "node",
  part: "a",
  x,
  y: 0,
  width: 100,
  height: 50,
  paint
})

const disc = (cx: number, paint: Scene.Paint): Scene.Mark => ({
  _tag: "Ellipse",
  id: "disc",
  role: "node",
  part: "a",
  cx,
  cy: 25,
  rx: 40,
  ry: 25,
  paint,
  transform: [0, 1, -1, 0, 0, 0]
})

const one = (...marks: ReadonlyArray<Scene.Mark>): Scene.Scene => ({
  ...Scene.empty(400, 400),
  palette: PALETTE,
  marks
})

/** The same scene as another object, down to its marks, so no plan kept for the one answers for the other. */
const again = (s: Scene.Scene): Scene.Scene => ({ ...s, marks: Array.map(s.marks, (m) => ({ ...m })) })

const xOf = (s: Scene.Scene) => Array.map(s.marks, (m) => (isRect(m) ? m.x : undefined))

describe("a blend's plan", () => {
  const a = one(box(0, { fill: "#ff0000", strokeWidth: 2 }))
  const b = one(box(100, { fill: "ink", opacity: 0.5 }))
  const c = one(disc(300, { fill: "#0000ff" }))

  it("gives at any weights, in any order, what the same scenes blended afresh give", () => {
    const weights = [[1, 0, 0], [0.5, 0.5, 0], [0.2, 0.3, 0.5], [0, 0.4, 0.6], [0.5, 0.5, 0], [1.2, -0.2, 0], [0, 0, 1]]
    for (const match of ["id", "part"] as const) {
      for (const ws of [...weights, ...Array.reverse(weights)]) {
        const kept = Morph.blend([a, b, c], ws, { match })
        expect(kept, `${match} at ${Array.join(Array.map(ws, String), ", ")}`).toEqual(
          Morph.blend([again(a), again(b), again(c)], ws, { match })
        )
      }
    }
  })

  it("is kept for its own options alone", () => {
    const options: ReadonlyArray<Morph.BlendOptions> = [
      { match: "id" },
      { match: "part" },
      { match: ["part", "id"] },
      { match: "part", anchor: 1 },
      { match: "part", resample: 30 },
      { match: "part", contrast: { min: 4.5, policy: "hold" } },
      { match: (m) => m.role }
    ]
    // Twice over: the second time round, the first plans kept have gone.
    for (const o of [...options, ...options]) {
      expect(Morph.between(a, c, 0.4, o)).toEqual(Morph.between(again(a), again(c), 0.4, o))
    }
    // By id the two shapes are two marks; by part they are one.
    expect(Morph.between(a, c, 0.4, { match: "id" }).marks).toHaveLength(2)
    expect(Morph.between(a, c, 0.4, { match: "part" }).marks).toHaveLength(1)
  })

  it("never answers for a buffer drawn over since", () => {
    // `blendInto` writes the marks of the scene it is given, which may be a state of another blend between frames.
    const buffer: Array<Scene.Mark> = [box(10, { fill: "#ff0000" })]
    const drawn: Scene.Scene = { ...Scene.empty(400, 400), marks: buffer }
    expect(xOf(Morph.between(drawn, b, 0.5))).toEqual([55])
    Morph.blendInto(drawn, [a, b], [0.2, 0.8])
    expect(xOf(Morph.between(drawn, a, 0.5))).toEqual([40])
    expect(xOf(Morph.between(drawn, b, 0.5))).toEqual([90])
    Morph.blendInto(drawn, [a, b], [0.6, 0.4])
    expect(xOf(Morph.between(drawn, b, 0.5))).toEqual([70])
  })
})

describe("a curve", () => {
  it("solves a Bezier to the end at every x, its slope steep, flat or none", () => {
    const at = (p: number, q: number, s: number) => 3 * p * s * (1 - s) ** 2 + 3 * q * s * s * (1 - s) + s ** 3
    const ends = [0, 1e-9, 0.001, 0.25, 0.42, 0.5, 0.58, 0.999, 1]
    for (const [x1, x2] of Array.cartesian(ends, ends)) {
      const solved = Curve.bezier(x1, 1 / 3, x2, 2 / 3)
      const off = Array.map(Array.range(0, 200), (i) => Math.abs(at(x1, x2, solved.sample(i / 200)) - i / 200))
      expect(Array.filter(off, (d) => !(d < 1e-14)), `cubic-bezier(${x1}, _, ${x2}, _)`).toEqual([])
    }
    // Control points at 1 and 0 stand still at the middle, three roots in one: 4(s − 1/2)³ = 0 at s = 1/2.
    expect(Curve.bezier(1, 0, 0, 1).sample(0.5)).toBe(0.5)
  })

  it("never turns back, and lands on its ends", () => {
    for (const c of [Curve.ease, Curve.easeIn, Curve.easeOut, Curve.easeInOut, Curve.bezier(1, 0, 0, 1)]) {
      const ys = Array.map(Array.range(0, 1000), (i) => c.sample(i / 1000))
      expect([ys[0], ys[1000]]).toEqual([0, 1])
      expect(Array.every(ys, (y, i) => y >= (ys[i - 1] ?? 0))).toBe(true)
    }
  })

  it("gives a sample that no other sample changes, whatever durations take turns", () => {
    const spring = Curve.spring({ frequency: 2, damping: 0.4 })
    const alone = Array.map([200, 900], (ms) => Curve.spring({ frequency: 2, damping: 0.4 }).sample(0.3, ms))
    expect(alone[0]).not.toBe(alone[1])
    for (const _ of Array.range(1, 3)) {
      expect([spring.sample(0.3, 200), spring.sample(0.3, 900)]).toEqual(alone)
    }
    const { sample } = Curve.reverse(Curve.mirror(spring))
    expect([sample(0.3, 200), sample(0.3, 900), sample(0.3, 200)]).toEqual([
      sample(0.3, 200),
      sample(0.3, 900),
      sample(0.3, 200)
    ])
  })
})

describe("a transition's frames", () => {
  const text = (id: string, fill: string, transform?: Scene.Matrix): Scene.Mark => ({
    _tag: "Text",
    id,
    role: "label",
    x: 10,
    y: 30,
    lines: ["hi"],
    widths: [12],
    font: { family: "sans-serif", size: 10 },
    anchor: "start",
    paint: { fill },
    ...(transform !== undefined && { transform })
  })
  // A text whose colours mix over a fill that changes under it, one that leaves and one that enters: all guarded.
  const from = one(box(0, { fill: "#ffffff" }), text("stays", "#222222"), text("leaves", "ink"))
  const to = one(box(0, { fill: "#222222" }), text("stays", "#ffffff", [0, 1, -1, 0, 0, 0]), text("enters", "#777777"))

  for (const policy of ["hold", "crossfade"] as const) {
    it(`are the same whichever were asked for before them, and stand once given (${policy})`, () => {
      const made = () => Transition.between(from, to, { duration: 100, stagger: 10, contrast: { min: 4.5, policy } })
      const alone = (ms: number) => made().sample(ms)
      const shared = made()
      const first = shared.sample(50)
      const order = [90, 10, 50, 49, 50]
      expect(Array.map(order, (ms) => shared.sample(ms))).toStrictEqual(Array.map(order, alone))
      expect(first).toStrictEqual(alone(50))
    })
  }

  it("leave a reduced form the same as one made from the transition taken afresh", () => {
    const full = Transition.between(from, to, { duration: 100 })
    const ms = [10, 50, 90]
    const before = Array.map(ms, (t) => Transition.reduced(full).sample(t))
    Array.forEach(ms, (t) => full.sample(t))
    expect(Array.map(ms, (t) => Transition.reduced(full).sample(t))).toStrictEqual(before)
  })
})

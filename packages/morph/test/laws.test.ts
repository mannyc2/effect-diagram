/**
 * Laws of blends, springs and curves on random input, each against a formula or a check written here. A law is a
 * function of the engine it judges: it runs on this package's, which must hold it, and on broken ones made here, which
 * it must refuse. The library publishes laws of these names for other engines (`MorphLaws`, run in
 * `packages/effect-diagram/test/laws`); these need nothing above `scene`, so a change of this package is judged here.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Spring from "@effect-diagram/morph/Spring"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import {
  contourCorners,
  isPath,
  markOf,
  poly,
  rect,
  resolveRgb,
  rotationMatrix,
  scene,
  selfCrossing,
  slopeAt0,
  text,
  toHex,
  wcagContrast
} from "./fixtures.ts"

// ── how a law is run ─────────────────────────────────────────────────────────────────────────────────

/** What is wrong, in words, with the first case a law fails on; none when it holds. Drawing no case is wrong too. */
type Verdict = Effect.Effect<string | undefined>

const law = <A>(cases: Arbitrary.Arbitrary<A>, wrong: (value: A) => string | undefined): Verdict =>
  Effect.map(
    Arbitrary.checkEffect(
      cases,
      (value) => {
        const why = wrong(value)
        return why === undefined ? Effect.succeed(true) : Effect.fail(why)
      },
      { seed: 2026, runs: 40, maxShrinks: 100 }
    ),
    (result) => Arbitrary.formatCheckFailure(result)
  )

const holds = (verdict: Verdict) => Effect.map(verdict, (why) => expect(why).toBeUndefined())
const refuses = (verdict: Verdict, says: string) => Effect.map(verdict, (why) => expect(why).toContain(says))

const whole = (minimum: number, maximum: number) =>
  Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum, maximum })))
/**
 * A number between two, as likely in one place as in another. A `Schema.Finite` between two is drawn by its exponent:
 * from 0 to 1, ninety-nine in a hundred are 0 or 1 but for a thousandth.
 */
const between = (minimum: number, maximum: number) =>
  Arbitrary.map(whole(0, 10_000), (k) => minimum + ((maximum - minimum) * k) / 10_000)
const three = <A>(one: Arbitrary.Arbitrary<A>) => Arbitrary.all([one, one, one])
const yesOrNo = Arbitrary.schema(Schema.Boolean)

const mix = (a: number, b: number, share: number) => a + (b - a) * share

// ── maps ─────────────────────────────────────────────────────────────────────────────────────────────

type BlendMaps = (maps: ReadonlyArray<Scene.Matrix>, weights: ReadonlyArray<number>) => Scene.Matrix

const turns = Arbitrary.all({
  phi: between(-Math.PI, Math.PI),
  sx: between(0.25, 4),
  sy: between(0.25, 4),
  shear: between(-1, 1),
  turned: Arbitrary.all([between(-Math.PI, Math.PI), between(-Math.PI, Math.PI)]),
  count: whole(1, 2),
  weights: three(between(0.05, 1))
})

/** A map blended with turns of itself keeps its area: a turn has none to give or take. */
const noCollapse = (blend: BlendMaps) =>
  law(turns, (c) => {
    const base = Geometry.times(rotationMatrix(c.phi), [c.sx, 0, c.shear * c.sx, c.sy, 20, -10])
    const others = Array.map(Array.take(c.turned, c.count), (t) => Geometry.times(rotationMatrix(t), base))
    const [m0, m1, m2, m3] = blend([base, ...others], Array.take(c.weights, 1 + c.count))
    const area = m0 * m3 - m1 * m2
    const want = c.sx * c.sy
    return Math.abs(area - want) <= 1e-8 * (1 + want) ? undefined : `the area went from ${want} to ${area}`
  })

/** The map a mark is drawn through in a blend of scenes that draw it through `maps`; a flat one when it has none. */
const throughMark: BlendMaps = (maps, weights) => {
  const states = Array.map(maps, (transform) => scene([rect("box", { transform })]))
  return markOf(Morph.blend(states, weights), "box")?.transform ?? [0, 0, 0, 0, 0, 0]
}

/** Each entry averaged. */
const byEntries: BlendMaps = (maps, weights) => {
  const sum = Number.sumAll(weights)
  const entry = (k: number) => Number.sumAll(Array.map(maps, (m, j) => (m[k] ?? 0) * (weights[j] ?? 0))) / sum
  return [entry(0), entry(1), entry(2), entry(3), entry(4), entry(5)]
}

// ── opacities ────────────────────────────────────────────────────────────────────────────────────────

type Blend = (states: ReadonlyArray<Scene.Scene>, weights: ReadonlyArray<number>) => Scene.Scene

const IDS = ["a", "b", "c", "d"] as const

const unions = Arbitrary.all({
  holds: three(Arbitrary.all([yesOrNo, yesOrNo, yesOrNo, yesOrNo])),
  opacity: three(between(0.1, 1)),
  // One weight is never near none, so every case is a blend; which state has it is drawn too.
  weights: Arbitrary.all([between(0.1, 1), between(0, 1), between(0, 1)]),
  first: whole(0, 2),
  nudge: three(between(-0.01, 0.01))
})

/** A mark's opacity changes no more than the weights do, and is none where no state of any weight holds the mark. */
const unionContinuity = (blend: Blend) =>
  law(unions, (u) => {
    const states = Array.map(u.holds, (row, i) =>
      scene(
        Array.flatMap(
          IDS,
          (id, k) => row[k] ? [rect(id, { x: k * 40, paint: { fill: "#3366cc", opacity: u.opacity[i] } })] : []
        )
      ))
    const before = [...Array.drop(u.weights, u.first), ...Array.take(u.weights, u.first)]
    const after = Array.map(Array.zip(before, u.nudge), ([w, by]) => Math.max(0, w + by))
    const shares = (ws: ReadonlyArray<number>) => Array.map(ws, (w) => w / Number.sumAll(ws))
    const moved = Number.sumAll(
      Array.map(Array.zip(shares(before), shares(after)), ([p, q]) => Math.abs(p - q))
    )
    const drawn = (ws: ReadonlyArray<number>) => {
      const frame = blend(states, ws)
      return (id: string) => {
        const m = markOf(frame, id)
        return m === undefined ? 0 : (m.paint?.opacity ?? 1)
      }
    }
    const was = drawn(before)
    const now = drawn(after)
    for (const [k, id] of IDS.entries()) {
      if (!(Math.abs(was(id) - now(id)) <= moved + 1e-9)) {
        return `${id}'s opacity jumped from ${was(id)} to ${now(id)} while the weights moved by ${moved}`
      }
      const held = Array.some(u.holds, (row, i) => row[k] === true && (before[i] ?? 0) > 0)
      if (!held && !(was(id) <= 1e-9)) return `${id}'s opacity is ${was(id)}, and no state of any weight holds it`
    }
    return undefined
  })

/** `s` with every mark's opacity passed through `change`. */
const dimmed = (s: Scene.Scene, change: (opacity: number) => number): Scene.Scene => ({
  ...s,
  marks: Array.map(s.marks, (m) => ({ ...m, paint: { ...m.paint, opacity: change(m.paint?.opacity ?? 1) } }))
})

// ── outlines ─────────────────────────────────────────────────────────────────────────────────────────

type Between = (from: Scene.Scene, to: Scene.Scene, share: number) => Scene.Scene

const star = Arbitrary.all({
  corners: whole(3, 10),
  start: between(0, 2 * Math.PI),
  /** How far in every other corner is. */
  spike: between(0.8, 1),
  shift: whole(0, 9),
  reversed: yesOrNo
})
type Star = typeof star extends Arbitrary.Arbitrary<infer A> ? A : never

const stars = Arbitrary.all({
  a: star,
  b: star,
  radius: between(40, 120),
  dx: between(-40, 40),
  dy: between(-40, 40)
})

const starAt = (s: Star, radius: number, cx: number, cy: number): Scene.Scene => {
  const ring = Array.makeBy(s.corners, (i): readonly [number, number] => {
    const angle = s.start + (i * 2 * Math.PI) / s.corners
    const r = i % 2 === 0 ? radius : radius * s.spike
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)]
  })
  const k = s.shift % s.corners
  const turned = [...Array.drop(ring, k), ...Array.take(ring, k)]
  return scene([poly("star", s.reversed ? Array.reverse(turned) : turned)])
}

const ringsOf = (s: Scene.Scene): ReadonlyArray<ReadonlyArray<Scene.Point>> => {
  const m = markOf(s, "star")
  return m !== undefined && isPath(m) ? Array.map(m.outline.contours, contourCorners) : []
}

/** Whether a ring is one to judge: three corners or more, each somewhere. */
const isRing = (ring: ReadonlyArray<Scene.Point>) =>
  ring.length >= 3 && Array.every(ring, ({ x, y }) => globalThis.Number.isFinite(x + y))

/** One star becomes another through outlines that never cross themselves, however each is written. */
const noBowTie = (morph: Between) =>
  law(stars, (s) => {
    const from = starAt(s.a, s.radius, 200, 150)
    const to = starAt(s.b, s.radius, 200 + s.dx, 150 + s.dy)
    for (let k = 0; k <= 16; k++) {
      const rings = ringsOf(morph(from, to, k / 16))
      if (rings.length !== 1 || !Array.every(rings, isRing)) return `no outline to look at, ${k}/16 of the way`
      if (Array.some(rings, (ring) => Option.isSome(selfCrossing(ring)))) {
        return `the outline crosses itself, ${k}/16 of the way`
      }
    }
    return undefined
  })

/** Corners paired in the order they are written, however each outline winds and wherever it begins. */
const cornerByCorner: Between = (from, to, share) => {
  const a = Array.flatten(ringsOf(from))
  const b = Array.flatten(ringsOf(to))
  const corner = (ring: ReadonlyArray<Scene.Point>, i: number) => ring[i % ring.length] ?? { x: 0, y: 0 }
  return scene([
    poly(
      "star",
      Array.makeBy(Math.max(a.length, b.length), (i) => {
        const p = corner(a, i)
        const q = corner(b, i)
        return [mix(p.x, q.x, share), mix(p.y, q.y, share)] as const
      })
    )
  ])
}

// ── contrast ─────────────────────────────────────────────────────────────────────────────────────────

type Rgb = readonly [number, number, number]

const card = Arbitrary.all({
  ground: three(whole(0, 255)),
  ink: three(whole(0, 255)),
  percent: whole(55, 100)
})
type Card = typeof card extends Arbitrary.Arbitrary<infer A> ? A : never

const cards = Arbitrary.all({ a: card, b: card, tokens: yesOrNo })

/** The ink when it reads at 4.5 on the ground; else the better of black and white. */
const legibleOn = (ground: Rgb, ink: Rgb): Rgb =>
  wcagContrast(ink, ground) >= 4.5
    ? ink
    : wcagContrast([0, 0, 0], ground) >= wcagContrast([255, 255, 255], ground)
    ? [0, 0, 0]
    : [255, 255, 255]

const cardOf = (c: Card, tokens: boolean): Scene.Scene => {
  const ground = toHex(c.ground)
  const ink = toHex(legibleOn(c.ground, c.ink))
  return scene(
    [
      rect("card", { x: 50, y: 50, width: 200, height: 100, paint: { fill: tokens ? "paper" : ground } }),
      text("words", ["Test"], { x: 150, y: 100, paint: { fill: tokens ? "ink" : ink, opacity: c.percent / 100 } })
    ],
    tokens ? { palette: { paper: { light: ground }, ink: { light: ink } } } : undefined
  )
}

/**
 * The text's contrast on its card, and the best that any colour has there at the text's opacity. None when a colour
 * can't be read, or the text is fainter than any card draws it: a text that can't be seen has no contrast to keep.
 */
const contrastOf = (s: Scene.Scene): { readonly now: number; readonly best: number } | undefined => {
  const words = markOf(s, "words")
  const ground = resolveRgb(s, markOf(s, "card")?.paint?.fill)
  const ink = resolveRgb(s, words?.paint?.fill)
  const opacity = words?.paint?.opacity ?? 1
  if (ground === undefined || ink === undefined || !(opacity >= 0.55 - 1e-9)) return undefined
  const against = (rgb: Rgb) => wcagContrast(rgb, ground, opacity)
  return { now: against(ink), best: Math.max(against([0, 0, 0]), against([255, 255, 255])) }
}

/** What a step of one byte in a colour changes of a contrast near 4.5. */
const BYTE = 0.06

/** A guarded text reads as well all the way as at its worse end, held to 4.5, or as well as any colour would there. */
const contrastNeverBelow = (guarded: Between) =>
  law(cards, (c) => {
    const from = cardOf(c.a, c.tokens)
    const to = cardOf(c.b, c.tokens)
    const floor = Math.min(4.5, ...Array.map([from, to], (s) => contrastOf(s)?.now ?? 4.5))
    for (let k = 0; k <= 16; k++) {
      const seen = contrastOf(guarded(from, to, k / 16))
      if (seen === undefined) return `no contrast to read, ${k}/16 of the way`
      const least = Math.min(floor, seen.best) - BYTE
      if (!(seen.now >= least)) return `a contrast of ${seen.now}, under ${least}, ${k}/16 of the way`
    }
    return undefined
  })

const HOLD = { contrast: { min: 4.5, policy: "hold" } } as const

// ── springs ──────────────────────────────────────────────────────────────────────────────────────────

type Step = (self: Spring.Channel, ms: number) => Spring.Channel
type Retarget = (self: Spring.Channel, target: ReadonlyArray<number>) => Spring.Channel

const springs = Arbitrary.all({
  dims: whole(1, 3),
  value: three(between(-500, 500)),
  velocity: three(between(-2000, 2000)),
  target: three(between(-500, 500)),
  next: three(between(-500, 500)),
  frequency: between(0.2, 8),
  damping: between(0.05, 3),
  a: between(0, 1500),
  b: between(0, 1500)
})
type Sprung = typeof springs extends Arbitrary.Arbitrary<infer A> ? A : never

const channelOf = (s: Sprung): Spring.Channel =>
  Spring.channel({
    key: "p",
    unit: "px",
    config: { frequency: s.frequency, damping: s.damping },
    value: Array.take(s.value, s.dims),
    velocity: Array.take(s.velocity, s.dims),
    target: Array.take(s.target, s.dims)
  })

/** The sizes a case's values and velocities are of, for what counts as the same. */
const sizesOf = (s: Sprung) => {
  const value = 1 +
    Math.max(...Array.map([...s.value, ...s.target], Math.abs), ...Array.map(s.velocity, (v) => Math.abs(v) / 10))
  return { value, velocity: value * (1 + s.frequency * 2 * Math.PI) }
}

/** Two steps are one of their sum, so a dropped frame changes no path. */
const stepSemigroup = (step: Step) =>
  law(springs, (s) => {
    const start = channelOf(s)
    const twice = step(step(start, s.a), s.b)
    const once = step(start, s.a + s.b)
    const sizes = sizesOf(s)
    const same = (p: ReadonlyArray<number>, q: ReadonlyArray<number>, size: number) =>
      p.length === s.dims && q.length === s.dims &&
      Array.every(Array.zip(p, q), ([x, y]) => Math.abs(x - y) <= 1e-9 * size)
    if (!same(twice.value, once.value, sizes.value)) {
      return `two steps lead to ${Array.join(Array.map(twice.value, String), ", ")}, one to ${
        Array.join(Array.map(once.value, String), ", ")
      }`
    }
    return same(twice.velocity, once.velocity, sizes.velocity) ? undefined : "two steps lead to another velocity"
  })

/** A new target is taken, and moves neither the value nor the velocity it goes on from. */
const retargetC1 = (retarget: Retarget) =>
  law(springs, (s) => {
    const moving = Spring.step(channelOf(s), s.a)
    const turned = retarget(moving, Array.take(s.next, s.dims))
    for (let i = 0; i < s.dims; i++) {
      if (turned.value[i] !== moving.value[i]) return `the value jumps from ${moving.value[i]} to ${turned.value[i]}`
      if (turned.target[i] !== s.next[i]) return `the target is ${turned.target[i]}, not ${s.next[i]}`
      const slope = slopeAt0((ms) => Spring.step(turned, ms).value[i] ?? NaN, 0.01) * 1000
      if (!(Math.abs(slope - (moving.velocity[i] ?? NaN)) <= 1e-5 * sizesOf(s).velocity)) {
        return `the velocity jumps from ${moving.velocity[i]} to ${slope}`
      }
    }
    return undefined
  })

/** Euler's step: right for a short one alone. */
const euler: Step = (self, ms) => {
  const w = 2 * Math.PI * self.config.frequency
  const seconds = ms / 1000
  const { target, value, velocity } = self
  return {
    ...self,
    value: Array.map(value, (x, i) => x + (velocity[i] ?? 0) * seconds),
    velocity: Array.map(velocity, (v, i) => {
      const off = (value[i] ?? 0) - (target[i] ?? 0)
      return v - (w * w * off + 2 * self.config.damping * w * v) * seconds
    })
  }
}

// ── curves ───────────────────────────────────────────────────────────────────────────────────────────

type SpringCurve = (config: Curve.SpringConfig) => Curve.Curve

const starts = Arbitrary.all({
  frequency: between(0.5, 4),
  damping: between(0.2, 1.5),
  velocity: between(-10, 10),
  durationMs: between(200, 800)
})

/** A spring's curve over `T` seconds starts at 0 with a slope of `T` times the spring's velocity, and ends on 1. */
const curveStartVelocity = (spring: SpringCurve) =>
  law(starts, ({ damping, durationMs, frequency, velocity }) => {
    const curve = spring({ frequency, damping, velocity })
    const y = (x: number) => curve.sample(x, durationMs)
    if (y(0) !== 0 || y(1) !== 1) return `it goes from ${y(0)} to ${y(1)}`
    const slope = slopeAt0(y, 2e-5)
    const want = (durationMs / 1000) * velocity
    return Math.abs(slope - want) <= 1e-8 ? undefined : `it starts at a slope of ${slope}, not ${want}`
  })

// ── the laws ─────────────────────────────────────────────────────────────────────────────────────────

describe("the laws of a blend", () => {
  it.effect("noCollapse: maps that differ by a turn, a half turn too, blend to one of their area", () =>
    holds(noCollapse(Morph.blendTransforms)))

  it.effect("noCollapse: so do the maps of a mark", () => holds(noCollapse(throughMark)))

  it.effect("unionContinuity: a mark's opacity moves no faster than the weights of the states that hold it", () =>
    holds(unionContinuity(Morph.blend)))

  it.effect("noBowTie: one star becomes another without its outline crossing itself", () =>
    holds(noBowTie(Morph.between)))

  it.effect("contrastNeverBelow: a guarded text stays legible all through a blend", () =>
    holds(contrastNeverBelow((from, to, share) => Morph.between(from, to, share, HOLD))))

  it.effect("contrastNeverBelow: a guarded text stays legible all through a transition", () =>
    holds(
      contrastNeverBelow((from, to, share) =>
        Transition.between(from, to, { duration: 1000, curve: "linear", ...HOLD }).sample(share * 1000)
      )
    ))
})

describe("the laws of a spring", () => {
  it.effect("stepSemigroup: two steps are one step of their sum", () => holds(stepSemigroup(Spring.step)))

  it.effect("retargetC1: a new target changes neither the value nor the velocity", () =>
    holds(retargetC1(Spring.retarget)))

  it.effect("curveStartVelocity: a spring's curve starts at the spring's velocity and lands on 1", () =>
    holds(curveStartVelocity(Curve.spring)))
})

describe("a law fails on", () => {
  const still = (self: Spring.Channel) => Array.map(self.velocity, () => 0)
  const broken: ReadonlyArray<readonly [engine: string, verdict: Verdict, says: string]> = [
    ["maps blended entry by entry", noCollapse(byEntries), "the area went from"],
    ["a map that is no number", noCollapse(() => [NaN, 0, 0, 1, 0, 0]), "to NaN"],
    [
      "opacities ten times as steep as the weights",
      unionContinuity((states, weights) => dimmed(Morph.blend(states, weights), (opacity) => 10 * opacity)),
      "opacity jumped"
    ],
    [
      "opacities that are no number",
      unionContinuity((states, weights) => dimmed(Morph.blend(states, weights), () => NaN)),
      "NaN"
    ],
    ["outlines blended corner by corner", noBowTie(cornerByCorner), "crosses itself"],
    [
      "an outline whose corners are nowhere",
      noBowTie(() => scene([poly("star", [[NaN, 0], [1, NaN], [0, 1]])])),
      "no outline to look at"
    ],
    ["a text whose contrast nothing guards", contrastNeverBelow(Morph.between), "under"],
    [
      "a text whose opacity is no number",
      contrastNeverBelow((a, b, t) => dimmed(Morph.between(a, b, t, HOLD), () => NaN)),
      "no contrast to read"
    ],
    ["a spring stepped by Euler's rule", stepSemigroup(euler), "two steps lead to"],
    [
      "a spring that steps to no number",
      stepSemigroup((self) => ({ ...self, value: Array.map(self.value, () => NaN) })),
      "two steps lead to NaN"
    ],
    [
      "a new target that stops the spring",
      retargetC1((self, target) => ({ ...self, target, velocity: still(self) })),
      "the velocity jumps"
    ],
    ["a new target that is not taken", retargetC1((self) => self), "the target is"],
    [
      "a spring's curve that forgets its velocity",
      curveStartVelocity((config) => Curve.spring({ ...config, velocity: 0 })),
      "it starts at a slope of"
    ],
    [
      "a spring's curve that forgets how long it lasts",
      curveStartVelocity((config) => Curve.custom((x) => Curve.spring(config).sample(x))),
      "it starts at a slope of"
    ],
    [
      "a spring's curve that is no number on its way",
      curveStartVelocity(() => Curve.custom((x) => (x === 0 || x === 1 ? x : NaN))),
      "it starts at a slope of NaN"
    ],
    ["no case at all", law(Arbitrary.filter(whole(0, 9), () => false), () => undefined), "exhausted"]
  ]
  for (const [engine, verdict, says] of broken) it.effect(engine, () => refuses(verdict, says))
})

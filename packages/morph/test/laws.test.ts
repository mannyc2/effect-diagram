/**
 * Laws of blends, springs and curves on random input, each against a formula or a check written here. The laws
 * published for other engines (`MorphLaws`) run in `packages/effect-diagram/test/laws`.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Spring from "@effect-diagram/morph/Spring"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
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

const finite = (min: number, max: number) =>
  Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max))
const int = (min: number, max: number) =>
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max))

const SEED = 2026
const RUNS = 40

const { $is: isResult } = Data.taggedEnum<Arbitrary.CheckResult<unknown, string>>()
const isFalsified = isResult("Falsified")
const { $is: isPropFailure } = Data.taggedEnum<Arbitrary.PropertyFailure<string>>()
const isPropertyError = isPropFailure("PropertyError")

const checkLaw = <A>(
  law: string,
  schema: Schema.Top & { readonly Type: A },
  predicate: (a: A) => string | undefined
) =>
  Effect.gen(function*() {
    const result = yield* Arbitrary.checkEffect(
      Arbitrary.schema(schema),
      (value) => {
        const msg = predicate(value)
        return msg === undefined ? Effect.succeed(true) : Effect.fail(msg)
      },
      { seed: SEED, runs: RUNS, size: 8 }
    )
    if (isFalsified(result)) {
      const reason = isPropertyError(result.failure) ? result.failure.error : "returned false"
      expect.fail(`${law} falsified on ${Inspectable.toStringUnknown(result.shrunkInput)}: ${reason}`)
    }
  })

const TurnedSchema = Schema.Struct({
  phi: finite(-Math.PI, Math.PI),
  sx: finite(0.25, 4),
  sy: finite(0.25, 4),
  shear: finite(-1, 1),
  t1: finite(-Math.PI, Math.PI),
  t2: finite(-Math.PI, Math.PI),
  count: int(1, 2),
  w0: finite(0.05, 1),
  w1: finite(0.05, 1),
  w2: finite(0.05, 1)
})

const UnionSchema = Schema.Struct({
  holds: Schema.Tuple([
    Schema.Tuple([Schema.Boolean, Schema.Boolean, Schema.Boolean, Schema.Boolean]),
    Schema.Tuple([Schema.Boolean, Schema.Boolean, Schema.Boolean, Schema.Boolean]),
    Schema.Tuple([Schema.Boolean, Schema.Boolean, Schema.Boolean, Schema.Boolean])
  ]),
  w: Schema.Tuple([finite(0, 1), finite(0, 1), finite(0, 1)]),
  nudge: Schema.Tuple([finite(-0.01, 0.01), finite(-0.01, 0.01), finite(-0.01, 0.01)]),
  opacity: Schema.Tuple([finite(0.1, 1), finite(0.1, 1), finite(0.1, 1)])
})

const StarSchema = Schema.Struct({
  cornersA: int(3, 10),
  cornersB: int(3, 10),
  startA: finite(0, 2 * Math.PI),
  startB: finite(0, 2 * Math.PI),
  shiftB: int(0, 9),
  reversedB: Schema.Boolean,
  radius: finite(40, 120),
  spike: finite(0.45, 0.9),
  dx: finite(-60, 60),
  dy: finite(-60, 60)
})

const RgbSchema = Schema.Tuple([int(0, 255), int(0, 255), int(0, 255)])
const ContrastSchema = Schema.Struct({
  bgA: RgbSchema,
  fgA: RgbSchema,
  opA: int(55, 100),
  bgB: RgbSchema,
  fgB: RgbSchema,
  opB: int(55, 100),
  tokened: Schema.Boolean
})

const SpringSchema = Schema.Struct({
  dims: int(1, 3),
  v0: Schema.Tuple([finite(-500, 500), finite(-500, 500), finite(-500, 500)]),
  vel0: Schema.Tuple([finite(-2000, 2000), finite(-2000, 2000), finite(-2000, 2000)]),
  tgt: Schema.Tuple([finite(-500, 500), finite(-500, 500), finite(-500, 500)]),
  next: Schema.Tuple([finite(-500, 500), finite(-500, 500), finite(-500, 500)]),
  freq: finite(0.2, 8),
  damp: finite(0.05, 3),
  a: finite(0, 1500),
  b: finite(0, 1500)
})

const SprungCurveSchema = Schema.Struct({
  freq: finite(0.5, 4),
  damp: finite(0.2, 1.5),
  vel: finite(-10, 10),
  durationMs: finite(200, 800)
})

const starPoints = (
  n: number,
  start: number,
  shift: number,
  rev: boolean,
  r: number,
  spike: number,
  cx: number,
  cy: number
): ReadonlyArray<readonly [number, number]> => {
  const ring = Array.makeBy(n, (i): readonly [number, number] => {
    const angle = start + (i * 2 * Math.PI) / n
    const rad = i % 2 === 0 ? r : r * spike
    return [cx + rad * Math.cos(angle), cy + rad * Math.sin(angle)]
  })
  const k = shift % n
  const turned = [...Array.drop(ring, k), ...Array.take(ring, k)]
  return rev ? Array.reverse(turned) : turned
}

const legibleOn = (
  bg: readonly [number, number, number],
  fg: readonly [number, number, number]
): readonly [number, number, number] =>
  wcagContrast(fg, bg) >= 4.5
    ? fg
    : wcagContrast([0, 0, 0], bg) >= wcagContrast([255, 255, 255], bg)
    ? [0, 0, 0]
    : [255, 255, 255]

describe("morph algebraic and geometric laws", () => {
  it.effect("noCollapse: polar blending preserves determinant across arbitrary rotations including half-turns", () =>
    checkLaw("noCollapse", TurnedSchema, (c) => {
      const base = Geometry.times(rotationMatrix(c.phi), [c.sx, 0, c.shear * c.sx, c.sy, 20, -10])
      const maps = c.count === 1
        ? [base, Geometry.times(rotationMatrix(c.t1), base)]
        : [base, Geometry.times(rotationMatrix(c.t1), base), Geometry.times(rotationMatrix(c.t2), base)]
      const weights = c.count === 1 ? [c.w0, c.w1] : [c.w0, c.w1, c.w2]
      const states = Array.map(maps, (transform) => scene([rect("box", { transform })]))
      const blended = markOf(Morph.blend(states, weights), "box")?.transform
      const direct = Morph.blendTransforms(maps, weights)
      const want = Geometry.det(base)
      if (blended === undefined) return "blended mark lost its transform"
      const tol = 1e-8 * (1 + Math.abs(want))
      if (Math.abs(Geometry.det(blended) - want) > tol || Math.abs(Geometry.det(direct) - want) > tol) {
        return `determinant drifted from ${want} to blend=${Geometry.det(blended)}, direct=${Geometry.det(direct)}`
      }
      return undefined
    }))

  it.effect("unionContinuity: mark opacity is 1-Lipschitz in normalized weights and zero when unheld", () => {
    const ids = ["a", "b", "c", "d"] as const
    return checkLaw("unionContinuity", UnionSchema, (u) => {
      const w1 = u.w
      const w2 = Array.map(w1, (v, i) => Math.max(0, v + (u.nudge[i] ?? 0)))
      const s1 = Number.sumAll(w1)
      const s2 = Number.sumAll(w2)
      if (s1 <= 0.05 || s2 <= 0.05) return undefined
      const n1 = Array.map(w1, (v) => v / s1)
      const n2 = Array.map(w2, (v) => v / s2)
      const moved = Number.sumAll(Array.map(Array.zip(n1, n2), ([p, q]) => Math.abs(p - q)))
      const states = Array.map(u.holds, (row, si) =>
        scene(
          Array.flatMap(ids, (id, mi) =>
            row[mi] ? [rect(id, { x: mi * 40, paint: { fill: "#3366cc", opacity: u.opacity[si] } })] : [])
        ))
      const a = new Map(Array.map(Morph.blend(states, w1).marks, (m) => [m.id, m.paint?.opacity ?? 1] as const))
      const b = new Map(Array.map(Morph.blend(states, w2).marks, (m) => [m.id, m.paint?.opacity ?? 1] as const))
      for (const [mi, id] of ids.entries()) {
        const oa = a.get(id) ?? 0
        const ob = b.get(id) ?? 0
        if (Math.abs(oa - ob) > moved + 1e-9) {
          return `mark ${id} opacity jumped ${oa} -> ${ob} for weight L1 distance ${moved}`
        }
        const held = Array.some(u.holds, (row, si) => row[mi] === true && (w1[si] ?? 0) > 0)
        if (!held && oa > 1e-9) return `unheld mark ${id} drawn at opacity ${oa}`
      }
      return undefined
    })
  })

  it.effect("noBowTie: morphing arbitrary star polygons stays simple at every sample regardless of winding or start shift", () =>
    checkLaw("noBowTie", StarSchema, (s) => {
      const from = scene([poly("star", starPoints(s.cornersA, s.startA, 0, false, s.radius, s.spike, 200, 150))])
      const to = scene([
        poly("star", starPoints(s.cornersB, s.startB, s.shiftB, s.reversedB, s.radius, s.spike, 200 + s.dx, 150 + s.dy))
      ])
      for (let k = 0; k <= 16; k++) {
        const m = markOf(Morph.between(from, to, k / 16), "star")
        if (m === undefined || !isPath(m)) return `star missing or not Path at step ${k}/16`
        for (const contour of m.outline.contours) {
          if (Option.isSome(selfCrossing(contourCorners(contour)))) {
            return `polygon self-crossed at step ${k}/16`
          }
        }
      }
      return undefined
    }))

  it.effect("contrastNeverBelow: contrast-guarded blends stay at or above WCAG floor across the entire transition", () => {
    const buildCard = (
      bg: readonly [number, number, number],
      fg: readonly [number, number, number],
      opPct: number,
      tokened: boolean
    ) => {
      const bgHex = toHex(bg)
      const fgHex = toHex(legibleOn(bg, fg))
      return scene(
        [
          rect("card", { x: 50, y: 50, width: 200, height: 100, paint: { fill: tokened ? "paper" : bgHex } }),
          text("lbl", ["Test"], { x: 150, y: 100, paint: { fill: tokened ? "ink" : fgHex, opacity: opPct / 100 } })
        ],
        tokened ? { palette: { paper: { light: bgHex }, ink: { light: fgHex } } } : undefined
      )
    }

    return checkLaw("contrastNeverBelow", ContrastSchema, (c) => {
      const from = buildCard(c.bgA, c.fgA, c.opA, c.tokened)
      const to = buildCard(c.bgB, c.fgB, c.opB, c.tokened)
      const read = (s: Scene.Scene): readonly [number, number] => {
        const bg = resolveRgb(s, markOf(s, "card")?.paint?.fill, "light")!
        const lbl = markOf(s, "lbl")!
        const fg = resolveRgb(s, lbl.paint?.fill, "light")!
        const op = lbl.paint?.opacity ?? 1
        return [
          wcagContrast(fg, bg, op),
          Math.max(wcagContrast([0, 0, 0], bg, op), wcagContrast([255, 255, 255], bg, op))
        ]
      }
      const floor = Math.min(4.5, read(from)[0], read(to)[0])
      const opts = { contrast: { min: 4.5, policy: "hold" as const } }
      const tr = Transition.between(from, to, { duration: 1000, curve: "linear", ...opts })
      for (let k = 0; k <= 16; k++) {
        const t = k / 16
        const [bNow, bBest] = read(Morph.between(from, to, t, opts))
        if (bNow < Math.min(floor, bBest) - 0.06) {
          return `blend contrast ${bNow.toFixed(3)} fell below floor ${Math.min(floor, bBest).toFixed(3)} at ${k}/16`
        }
        const [tNow, tBest] = read(tr.sample(t * 1000))
        if (tNow < Math.min(floor, tBest) - 0.06) {
          return `transition contrast ${tNow.toFixed(3)} fell below floor ${
            Math.min(floor, tBest).toFixed(3)
          } at ${k}/16`
        }
      }
      return undefined
    })
  })

  it.effect("stepSemigroup: two consecutive spring steps equal one step of their sum", () =>
    checkLaw("stepSemigroup", SpringSchema, (s) => {
      const ch = Spring.channel({
        key: "p",
        unit: "px",
        config: { frequency: s.freq, damping: s.damp },
        value: Array.take(s.v0, s.dims),
        velocity: Array.take(s.vel0, s.dims),
        target: Array.take(s.tgt, s.dims)
      })
      const twice = Spring.step(Spring.step(ch, s.a), s.b)
      const once = Spring.step(ch, s.a + s.b)
      const scale = 1 + Math.max(
        ...Array.map([...s.v0, ...s.tgt], Math.abs),
        ...Array.map(s.vel0, (v) => Math.abs(v) / 10)
      )
      for (let i = 0; i < s.dims; i++) {
        if (Math.abs((twice.value[i] ?? 0) - (once.value[i] ?? 0)) / scale > 1e-9) {
          return `semigroup value mismatch on dim ${i}: twice=${twice.value[i]} vs once=${once.value[i]}`
        }
        if (
          Math.abs((twice.velocity[i] ?? 0) - (once.velocity[i] ?? 0)) / (scale * (1 + s.freq * 2 * Math.PI)) > 1e-9
        ) {
          return `semigroup velocity mismatch on dim ${i}: twice=${twice.velocity[i]} vs once=${once.velocity[i]}`
        }
      }
      return undefined
    }))

  it.effect("retargetC1: retargeting preserves value and immediate post-retarget velocity", () =>
    checkLaw("retargetC1", SpringSchema, (s) => {
      const ch = Spring.channel({
        key: "p",
        unit: "px",
        config: { frequency: s.freq, damping: s.damp },
        value: Array.take(s.v0, s.dims),
        velocity: Array.take(s.vel0, s.dims),
        target: Array.take(s.tgt, s.dims)
      })
      const scale = 1 + Math.max(
        ...Array.map([...s.v0, ...s.tgt], Math.abs),
        ...Array.map(s.vel0, (v) => Math.abs(v) / 10)
      )
      const mid = Spring.step(ch, s.a)
      const turned = Spring.retarget(mid, Array.take(s.next, s.dims))
      for (let i = 0; i < s.dims; i++) {
        if (turned.value[i] !== mid.value[i]) return `retarget moved value on dim ${i}`
        const tol = 1e-5 * scale * (1 + s.freq * 2 * Math.PI)
        const after = slopeAt0((dt) => Spring.step(turned, dt).value[i] ?? 0, 0.01) * 1000
        if (Math.abs(after - (mid.velocity[i] ?? 0)) > tol) {
          return `retarget velocity kink on dim ${i}: stored=${mid.velocity[i]} vs slope=${after}`
        }
      }
      return undefined
    }))

  it.effect("curveStartVelocity: sprung curves start at T * v0 and land on 1 exactly", () =>
    checkLaw("curveStartVelocity", SprungCurveSchema, (s) => {
      const c = Curve.spring({ frequency: s.freq, damping: s.damp, velocity: s.vel })
      const y = (x: number) => c.sample(x, s.durationMs)
      if (y(0) !== 0 || y(1) !== 1) return `endpoints (${y(0)}, ${y(1)}) != (0, 1)`
      const slope = slopeAt0(y, 2e-5)
      const want = (s.durationMs / 1000) * s.vel
      return Math.abs(slope - want) < 1e-8 ? undefined : `start slope ${slope} != expected ${want}`
    }))
})

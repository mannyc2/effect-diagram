/**
 * A `vary`'s solve: where its grabbed point sits at some numbers, from its guess or from the slope read off landed
 * renders, and the numbers that put it under the pointer (the `VarySolver`'s, within the constraints, then the
 * target's check). Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type { VaryProblem } from "./dragTypes.ts"
import type { Memory, VaryMemory } from "./memory.ts"
import type { Params } from "./nodes.ts"
import type { VarySolverShape } from "./services.ts"

type Point = Scene.Point

/** Where a vary's grabbed point sits at some numbers, as far as is known without drawing them. */
export const predict = <A>(v: VaryMemory<A>, q: Params): Point | undefined => {
  const guess = v.node.guess
  if (guess !== undefined) {
    const g = guess(q)
    return { x: g.x + v.offset.x, y: g.y + v.offset.y }
  }
  const a = v.anchor
  if (a === undefined || Array.some(v.slope, (s) => s === undefined)) return undefined
  let x = a.grab.x
  let y = a.grab.y
  Array.forEach(v.slope, (s, i) => {
    const d = (q[i] ?? 0) - (a.params[i] ?? 0)
    x += (s?.x ?? 0) * d
    y += (s?.y ?? 0) * d
  })
  return { x, y }
}

/** Each number's px per unit near `q`, as the prediction moves the grabbed point: how a solve weighs it. */
const scaleAt = <A>(v: VaryMemory<A>, q: Params, g0: Point): ReadonlyArray<number> =>
  Array.map(q, (x, i) => {
    const given = v.node.scale?.[i]
    if (given !== undefined && globalThis.Number.isFinite(given) && given > 0) return given
    const h = v.node.step?.[i] ?? 1e-3 * Math.max(1, Math.abs(x))
    const g1 = predict(v, Array.map(q, (y, j) => (j === i ? y + h : y))) ?? g0
    const px = Math.hypot(g1.x - g0.x, g1.y - g0.y) / Math.abs(h)
    return globalThis.Number.isFinite(px) && px > 1e-9 ? px : 1
  })

/**
 * Two of a vary's numbers no solve tells apart: they put the grabbed point within a ten-thousandth of a px of each
 * other, each number weighed by its px per unit as a solve weighs it. A solve converges to a millionth of a px
 * (services.ts), so two to the same point answer numbers that near, seldom the same.
 */
export const sameNumbers = <A>(v: VaryMemory<A>, a: Params, b: Params): boolean => {
  if (a === b) return true
  if (a.length !== b.length) return false
  const scale = scaleAt(v, a, predict(v, a) ?? { x: 0, y: 0 })
  return Math.hypot(...Array.map(a, (x, i) => (x - (b[i] ?? 0)) * (scale[i] ?? 1))) < 1e-4
}

/** A vary's solve as the solver reads it: the grabbed point's miss from `p` at some numbers, and the constraints. */
export const problemOf = <A>(v: VaryMemory<A>, p: Point): VaryProblem | undefined => {
  const g0 = predict(v, v.params)
  if (g0 === undefined) return undefined
  const constraint = v.node.constraint
  const rows = constraint === undefined ? 0 : constraint(v.params).length
  return {
    params: v.params,
    scale: scaleAt(v, v.params, g0),
    residual: (q) => {
      const g = predict(v, q) ?? g0
      return [p.x - g.x, p.y - g.y]
    },
    constraints: constraint === undefined
      ? []
      : Array.makeBy(rows, (i) => (q: ReadonlyArray<number>) => constraint(q)[i] ?? 0)
  }
}

/** The numbers that put the grabbed point under `p`: the solver's (`Drag.VarySolver`), within the constraints. */
export const solve = <A>(v: VaryMemory<A>, p: Point, solver: VarySolverShape): Params => {
  const problem = problemOf(v, p)
  if (problem === undefined) return v.params
  const q = solver.solve(problem)
  // A slope read off renders that saturate (a slice near the whole pie) can send a step past any number: kept.
  return Array.every(q, globalThis.Number.isFinite) ? q : v.params
}

/**
 * A vary with no constraint of its own is kept to what the check accepts, as a discrete state is: a solve whose state
 * fails it (a slice's value below 0, its Schema's floor) keeps the numbers it had, so a drop is always one it accepts.
 */
export const kept = <M, A>(m: Memory<M, A>, v: VaryMemory<A>, q: Params): Params =>
  q === v.params || v.node.constraint !== undefined || m.check(m.model, v.node.state(q).action) !== undefined
    ? q
    : v.params

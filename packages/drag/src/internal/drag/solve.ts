/**
 * A `vary`'s solve: where its grabbed point sits at some numbers, from its guess or from the slope read off landed
 * renders, and the numbers that put it under the pointer (the `VarySolver`'s, within the constraints, then the
 * target's check). Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type { VaryProblem } from "./dragTypes.ts"
import { hyp, type Memory, type VaryMemory } from "./memory.ts"
import { fitsConstraint, nudged, type Params } from "./nodes.ts"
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

/**
 * A vary's solve as the solver reads it, from `from` (its numbers unless given): the grabbed point's miss from `p` at
 * some numbers, and the constraints.
 */
export const problemOf = <A>(v: VaryMemory<A>, p: Point, from: Params = v.params): VaryProblem | undefined => {
  const g0 = predict(v, from)
  if (g0 === undefined) return undefined
  const constraint = v.node.constraint
  const rows = constraint === undefined ? 0 : constraint(from).length
  return {
    params: from,
    scale: scaleAt(v, from, g0),
    residual: (q) => {
      const g = predict(v, q) ?? g0
      return [p.x - g.x, p.y - g.y]
    },
    constraints: constraint === undefined
      ? []
      : Array.makeBy(rows, (i) => (q: ReadonlyArray<number>) => constraint(q)[i] ?? 0)
  }
}

/**
 * The numbers that put the grabbed point under `p`: the solver's (`Drag.VarySolver`), within the constraints, from
 * `from` (the vary's numbers unless given).
 */
export const solve = <A>(v: VaryMemory<A>, p: Point, solver: VarySolverShape, from: Params = v.params): Params => {
  const problem = problemOf(v, p, from)
  if (problem === undefined) return from
  const q = solver.solve(problem)
  // A slope read off renders that saturate (a slice near the whole pie) can send a step past any number: kept.
  return Array.every(q, globalThis.Number.isFinite) ? q : from
}

/**
 * A vary with no constraint of its own is kept to what the check accepts, as a discrete state is: a solve whose state
 * fails it (a slice's value below 0, its Schema's floor) keeps the numbers it had (`from`, its own unless given), so a
 * drop is always one it accepts.
 */
export const kept = <M, A>(m: Memory<M, A>, v: VaryMemory<A>, q: Params, from: Params = v.params): Params =>
  q === from || keeps(m, v, q) ? q : from

/** Whether the check keeps some numbers of a vary with no constraint of its own; one with constraints keeps any. */
const keeps = <M, A>(m: Memory<M, A>, v: VaryMemory<A>, q: Params): boolean =>
  v.node.constraint !== undefined || m.check(m.model, v.node.state(q).action) !== undefined

/** How far some numbers put the grabbed point from `p`: endless where that is not known. */
const missOf = <A>(v: VaryMemory<A>, q: Params, p: Point): number => {
  const g = predict(v, q)
  return g === undefined ? Infinity : hyp(g, p)
}

/** How many steps a scan for the numbers nearest the pointer takes each way along each number. */
const SCAN = 64

/**
 * The numbers nearest `p` a step at a time from `from`: of them, and those that steps of one number (its own step, 8
 * unless given: `nudged`) put within the constraints and the check keeps (`kept`), `SCAN` each way along each, the
 * ones whose grabbed point lies nearest. A switch's first solve starts from them too: the numbers it is handed may sit
 * in a minimum of the miss far from the pointer, which the solve, going downhill, never leaves for a nearer one; and
 * one it started from numbers the check refuses would be refused, missing a nearer minimum the check keeps.
 */
const nearestNumbers = <M, A>(m: Memory<M, A>, v: VaryMemory<A>, p: Point, from: Params): Params => {
  let [best, least] = [from, missOf(v, from, p)]
  Array.forEach(from, (_, i) => {
    for (const sign of [-1, 1]) {
      for (let k = 1; k <= SCAN; k++) {
        const q = nudged(v.node, i, sign, k, from)
        if (!fitsConstraint(v.node, q) || !keeps(m, v, q)) break
        const miss = missOf(v, q, p)
        if (miss < least) [best, least] = [q, miss]
      }
    }
  })
  return best
}

/** How many pieces a paced way through the numbers is read in, the grabbed point's path along it chord by chord. */
const PIECES = 32

/**
 * The numbers shown on their way from `shown` to `aim`, in a straight line through the numbers: as far along it as puts
 * the grabbed point `allowed` along its path, or `aim` where the path is no longer. The path is read at its middle
 * first, then chord by chord where that makes it longer than `allowed`: a way that goes far and comes back is long.
 */
const paced = <A>(v: VaryMemory<A>, shown: Params, aim: Params, allowed: number): Params => {
  const at = (t: number) => Array.map(shown, (x, i) => x + ((aim[i] ?? x) - x) * t)
  const [g0, gm, g1] = [predict(v, shown), predict(v, at(0.5)), predict(v, aim)]
  if (g0 === undefined || gm === undefined || g1 === undefined || hyp(g0, gm) + hyp(gm, g1) <= allowed) return aim
  let [g, gone] = [g0, 0]
  for (let k = 1; k <= PIECES; k++) {
    const next = predict(v, at(k / PIECES)) ?? g
    const piece = hyp(g, next)
    if (gone + piece > allowed) return at((k - 1 + (allowed - gone) / piece) / PIECES)
    ;[g, gone] = [next, gone + piece]
  }
  return aim
}

/**
 * The numbers a vary shows on their way to `aim`, `allowed` px of the grabbed point's way on from those it shows
 * (`paced`), kept to what the check accepts; the numbers shown where they move it less than a ten-thousandth of a px.
 */
export const paceTo = <M, A>(m: Memory<M, A>, v: VaryMemory<A>, aim: Params, allowed: number): Params => {
  const shown = kept(m, v, paced(v, v.params, aim, allowed), v.params)
  return sameNumbers(v, shown, v.params) ? v.params : shown
}

/**
 * Shows the numbers `q` on their way to `aim` (none where they are there), the pointer holding the grabbed point at
 * `p`: new numbers asked of a render, the first excepted, which calibrates the guess and is not displaced by them; and
 * how far they leave the grabbed point from `p` (`VaryMemory.miss`).
 */
export const showNumbers = <A>(v: VaryMemory<A>, q: Params, aim: Params | undefined, p: Point): void => {
  v.aim = aim
  if (q !== v.params) {
    v.params = q
    v.choice = v.node.state(q)
    if (v.scene !== undefined || v.wanted === undefined) v.wanted = q
  }
  const solved = predict(v, q)
  v.miss = solved === undefined ? undefined : { x: p.x - solved.x, y: p.y - solved.y }
}

/**
 * A vary's numbers solved for `p`, and those it shows. The solve goes on from the numbers it is in (`VaryMemory.aim`,
 * else those shown); at a switch's first solve, where the vary was not shown at the last sample, from the numbers
 * nearest the pointer too where it leaves the grabbed point off it, the nearer of the two shown at once. Shown before,
 * the numbers shown go toward the solve's as far as the pointer pays since (`paceTo`): twice its move, as spec 04's law
 * 5 lets the state shown move a vary's marks, taken to move with its grabbed point (view.ts `leverageOf`), and what its
 * rest pays by time (`VaryMemory.rest`), as law 2 lets a mark move at rest; so a move that ends the minimum of the miss
 * the solve was in sends them gliding to another, and a pointer stopped on the way lets them go on there. New numbers,
 * in whatever array a solver answers them (one may copy them), only where they put the grabbed point a ten-thousandth
 * of a px or more from the numbers before (`sameNumbers`).
 */
export const solveShown = <M, A>(
  m: Memory<M, A>,
  v: VaryMemory<A>,
  p: Point
): { readonly q: Params; readonly aim: Params | undefined } => {
  const from = v.aim ?? v.params
  const solved = (start: Params) => kept(m, v, solve(v, p, m.solver, start), from)
  let aim = solved(from)
  if (v.at === undefined && missOf(v, aim, p) > m.feel.scale / 2) {
    const other = solved(nearestNumbers(m, v, p, from))
    if (missOf(v, other, p) < missOf(v, aim, p)) aim = other
  }
  if (sameNumbers(v, aim, from)) aim = from
  const q = v.at === undefined
    ? (sameNumbers(v, aim, v.params) ? v.params : aim)
    : paceTo(m, v, aim, 2 * hyp(p, v.at) + v.rest)
  return { q, aim: sameNumbers(v, q, aim) ? undefined : aim }
}

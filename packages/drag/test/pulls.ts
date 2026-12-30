/**
 * What a `VarySolver` is asked, made by hand: a grabbed point drawn where some numbers put it, pulled to a pointer
 * within constraints. The ways are slanted and off the origin, their two axes unlike, so numbers that took x for y or
 * one number for another are other numbers.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import * as Record from "effect/Record"

export type Numbers = ReadonlyArray<number>
type Place = readonly [x: number, y: number]

/** Both solvers the library gives, by name. */
export const SOLVERS: Readonly<Record<string, Layer.Layer<Drag.VarySolver>>> = {
  "Levenberg-Marquardt": Drag.layerLevenbergMarquardt,
  COBYLA: Drag.layerCobyla
}

export const solvers = Record.toEntries(SOLVERS)

/** The solver a layer gives, asked `problem`. */
export const solved = (layer: Layer.Layer<Drag.VarySolver>, problem: Drag.VaryProblem): Effect.Effect<Numbers> =>
  Effect.provide(Effect.map(Drag.VarySolver, (solver) => solver.solve(problem)), layer)

/** A pull on the point `at` draws, from `params`, each number moving it `scale` px a unit. */
export const pull = (options: {
  readonly params: Numbers
  readonly scale: Numbers
  readonly at: (q: Numbers) => Place
  readonly to: Place
  readonly constraints?: Drag.VaryProblem["constraints"]
}): Drag.VaryProblem => ({
  params: options.params,
  scale: options.scale,
  residual: (q) => {
    const [x, y] = options.at(q)
    return [options.to[0] - x, options.to[1] - y]
  },
  constraints: options.constraints ?? []
})

/** A bead on a rail from (20, 10), 2 px a unit along (0.6, 0.8). */
export const rail = ([v = 0]: Numbers): Place => [20 + 1.2 * v, 10 + 1.6 * v]

/** The point `v` along the rail and `off` px square from it. */
export const byRail = (v: number, off: number): Place => [20 + 1.2 * v - 0.8 * off, 10 + 1.6 * v + 0.6 * off]

/** A bead on a ring of 50 px about (40, 25), at an angle in radians. */
export const ring = ([turn = 0]: Numbers): Place => byRing(turn, 50)

/** The point `far` px from the ring's middle at an angle. */
export const byRing = (turn: number, far: number): Place => [40 + far * Math.cos(turn), 25 + far * Math.sin(turn)]

/** The hand of an arm of 50 and 30 px from (30, 20): the shoulder's angle, and the elbow's on from it. */
export const arm = ([shoulder = 0, elbow = 0]: Numbers): Place => [
  30 + 50 * Math.cos(shoulder) + 30 * Math.cos(shoulder + elbow),
  20 + 50 * Math.sin(shoulder) + 30 * Math.sin(shoulder + elbow)
]

/** A bead two numbers move along ways that are not square: (2, -1) a unit of the first, (1, 3) of the second. */
export const skewed = ([a = 0, b = 0]: Numbers): Place => [10 + 2 * a + b, 5 - a + 3 * b]

export const SKEWED_SCALE: Numbers = [Math.sqrt(5), Math.sqrt(10)]

/** How far some numbers leave the point from the pointer. */
export const missOf = (p: Drag.VaryProblem, q: Numbers): number => Math.hypot(...p.residual(q))

/** The most any constraint is past at some numbers. */
export const excessOf = (p: Drag.VaryProblem, q: Numbers): number =>
  Array.reduce(p.constraints, 0, (most, c) => Math.max(most, c(q)))

/**
 * The suite: every law (or `laws`) over every draggable part of every case, at every zoom, against an engine given as
 * a `Driver`, each run seeded (seed 1 unless given: T1). A law that fails stops at its first counterexample; a law that
 * checked nothing is not ok. `DragTesting.feel` is this suite over the real engine.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import type * as Drag from "../../../Drag.ts"
import { type Ctx, press, type Pressed } from "./context.ts"
import type { Failure } from "./drive.ts"
import type { Driver } from "./driver.ts"
import { feelOf } from "./driver.ts"
import { chainRoundTrip, handoff, rebase } from "./laws/carry.ts"
import { betweenExactAtVertices, betweenFarField, blend, follow } from "./laws/continuous.ts"
import { order, rateInvariance, small, zoomInvariance } from "./laws/invariance.ts"
import { flick, jitter, nestedReflow, still } from "./laws/rests.ts"
import { escape, fresh, reach } from "./laws/stamps.ts"
import { rng } from "./space.ts"
import { type Case, type Law, laws, type Result, zoomLevels } from "./types.ts"

/** One law on one pressed part at one zoom: done, or a failure. */
export interface LawRun {
  <S, A, R, E>(ctx: Ctx<S, A, R, E>): Effect.Effect<void, Failure, R>
}

/** Every law, by name. */
export const table: Readonly<Record<Law, LawRun>> = {
  reach,
  still,
  small,
  follow,
  blend,
  order,
  escape,
  fresh,
  flick,
  nestedReflow,
  jitter,
  zoomInvariance,
  rateInvariance,
  handoff,
  chainRoundTrip,
  rebase,
  betweenExactAtVertices,
  betweenFarField
}

/** Which laws to run, and at which zooms. */
export interface Options {
  readonly laws?: ReadonlyArray<Law> | undefined
  readonly zoomLevels?: ReadonlyArray<number> | undefined
}

/** A number from several, for a run's seed. */
const mixSeed = (...xs: ReadonlyArray<number>): number => {
  let h = 2166136261
  for (const x of xs) h = Math.imul(h ^ (x >>> 0), 16777619) >>> 0
  return h
}

/** Where a part is pressed: away from its main mark's middle, so a grab's offset shows (u and v in 0.2–0.35 or 0.65–0.8). */
const gripFor = (random: () => number) => {
  const side = () => 0.5 + (random() < 0.5 ? -1 : 1) * (0.15 + 0.15 * random())
  return { u: side(), v: side() }
}

/** Every draggable part of every case, pressed, each with the edits a rebase may hand it. */
const pressAll = <S, A, R, E>(
  driver: Driver,
  target: Drag.Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  seed: number
) =>
  Effect.gen(function*() {
    const feel = feelOf(yield* driver.feel)
    const out: Array<Pressed<S, A, R, E>> = []
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i]
      if (c === undefined) continue
      const marks: Array<readonly [string, Scene.Mark]> = [...driver.mainMarks(c.scene)]
      marks.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      // Each part pressed where the scene draws its main mark: the scene's own, which a driver may give placed already.
      const own = new Map(Array.map(c.scene.marks, (m) => [m.id, m] as const))
      const pressed: Array<Pressed<S, A, R, E>> = []
      for (let j = 0; j < marks.length; j++) {
        const [part, mark] = marks[j] ?? ["", undefined]
        if (mark === undefined) continue
        const base = { driver, feel, target, state: c.state, scene: c.scene, caseIndex: i }
        const p = yield* press(base, part, own.get(mark.id) ?? mark, gripFor(rng(mixSeed(seed, i, j))))
        if (Option.isSome(p)) pressed.push(p.value)
      }
      for (const p of pressed) {
        const actions = (q: Pressed<S, A, R, E>) => Array.map(q.listed, (l) => l.action)
        const others = Array.flatMap(pressed, (q) => (q.part === p.part ? [] : actions(q)))
        out.push({ ...p, edits: others.length > 0 ? others : actions(p) })
      }
    }
    return out
  })

/** One law on one context: none when it holds, else what failed (a defect is a failure too). */
const once = <S, A, R, E>(run: LawRun, ctx: Ctx<S, A, R, E>) =>
  Effect.map(Effect.exit(run(ctx)), (exit) => {
    if (Exit.isSuccess(exit)) return Option.none<Failure>()
    return Option.some(Option.getOrElse(Cause.findErrorOption(exit.cause), (): Failure => ({
      _tag: "LawFailure",
      message: `the drag died: ${Cause.pretty(exit.cause)}`,
      counterexample: undefined
    })))
  })

/** A law over every pressed part at every zoom. */
const judge = <S, A, R, E>(
  law: Law,
  run: LawRun,
  pressed: ReadonlyArray<Pressed<S, A, R, E>>,
  zooms: ReadonlyArray<number>,
  seed: number
) =>
  Effect.gen(function*() {
    let checked = 0
    for (let i = 0; i < pressed.length; i++) {
      const p = pressed[i]
      if (p === undefined) continue
      for (let z = 0; z < zooms.length; z++) {
        const zoom = zooms[z] ?? 1
        const runSeed = mixSeed(seed, laws.indexOf(law), p.caseIndex, i, z)
        const ctx: Ctx<S, A, R, E> = {
          ...p,
          zoom,
          zooms,
          seed: runSeed,
          diag: Math.hypot(p.scene.width, p.scene.height) * zoom,
          random: rng(runSeed),
          tally: { checked: 0 }
        }
        const failed = yield* once(run, ctx)
        checked += ctx.tally.checked
        if (Option.isSome(failed)) {
          const where = `case ${p.caseIndex}, part ${p.part}, zoom ${zoom}, seed ${seed}`
          return {
            law,
            ok: false,
            checked,
            message: `${law} fails on ${where}: ${failed.value.message}`,
            counterexample: { case: p.caseIndex, part: p.part, zoom, seed, found: failed.value.counterexample }
          } satisfies Result
        }
      }
    }
    return checked === 0
      ? { law, ok: false, checked, message: `${law} checked nothing: no case reached it` }
      : { law, ok: true, checked }
  })

/** The suite over an engine: `feel`'s shape, with the engine (and the seed) given. */
export const feelWith = (driver: Driver, seed = 1) =>
<S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  options?: Options
): Effect.Effect<ReadonlyArray<Result>, never, R> =>
  Effect.gen(function*() {
    const pressed = yield* pressAll(driver, target, cases, seed)
    const zooms = options?.zoomLevels ?? zoomLevels
    const out: Array<Result> = []
    for (const law of options?.laws ?? laws) out.push(yield* judge(law, table[law], pressed, zooms, seed))
    return out
  })

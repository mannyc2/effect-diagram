/**
 * What a draw tells the sink in effect (`Observe.Current`) beside what its stages tell: every mark's box as fitted and
 * as painted (`PassSnapshot`), and its wide event once it ends.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Drawn } from "./diagramTypes.ts"
import { holds } from "./range.ts"

/** What a draw tallies as it goes, for its wide event. */
export interface Tally {
  /** The room the drawing was fitted to. */
  width: number | undefined
  /** 1 once its fitting is done, else 0. */
  passes: number
  /** The meter its layouts' units of work are counted on, once it lays out. */
  meter: { readonly units: number } | undefined
  /** The graphs engines not of `Layout`'s names placed (a custom one, ELK), and those the solver in context placed. */
  waited: number
  solved: number
  /** The names of the engines that placed the attempts the drawing drew, in the order first drawn. */
  readonly engines: Set<string>
  /** Why it failed, when `drawTotal` made its failure a scene. */
  failed: string | undefined
}

/** A tally with nothing counted yet. */
export const tallied = (): Tally => ({
  width: undefined,
  passes: 0,
  meter: undefined,
  waited: 0,
  solved: 0,
  engines: new Set(),
  failed: undefined
})

/** A number of a box as a pass snapshot holds it: one SVG cannot draw (not a number, or past the range) is 0. */
const orZero = (n: number) => (holds(n) ? n : 0)

/** Each mark's box where it is drawn, its groups, pose and the camera applied as `Scene.extent` places them. */
const boxesOf = (scene: Scene.Scene): Array<Observe.Box> => {
  const spaced = (scene.groups?.length ?? 0) > 0 || scene.camera !== undefined
  return Array.map(scene.marks, (m): Observe.Box => {
    const placed = spaced || m.pose !== undefined ? { ...m, transform: Scene.worldTransform(scene, m) } : m
    const b = Scene.bounds([placed])
    const box = { id: m.id, x: orZero(b.x), y: orZero(b.y), w: orZero(b.width), h: orZero(b.height) }
    return m.part === undefined ? box : { ...box, part: m.part }
  })
}

/** A scene's marks' boxes as a snapshot of the draw's one pass, when the sink takes `PASS`. */
export const snapshot = (
  sink: Observe.Sink | undefined,
  stage: "draw/pass" | "draw/paint",
  scene: Scene.Scene
): void => {
  if (sink === undefined || (sink.mask & Observe.PASS) === 0) return
  sink.emit({ _tag: "PassSnapshot", stage, pass: 1, boxes: boxesOf(scene) })
}

/** Why a draw failed: its error's reason (a `DrawError`'s, a `LayoutError`'s), else `defect` or `interrupted`. */
const whyFailed = (cause: Cause.Cause<unknown>): string =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => (Cause.hasInterrupts(cause) ? "interrupted" : "defect"),
    onSome: (e) => (Predicate.hasProperty(e, "reason") && Predicate.isString(e.reason) ? e.reason : "failed")
  })

/**
 * A draw's wide event (`unit` "draw"): its time, whether it drew, and its fields: the type, the room, the passes (1
 * once fitted) and the units of work fitting took, the engines the drawing ran and the graphs engines not of
 * `Layout`'s names (`placedByEffectEngines`) and the solver placed; drawn, the marks, the form, the problems and their
 * codes (each once, comma-joined); else why it failed.
 */
const wideOf = (type: string, tally: Tally, exit: Exit.Exit<Drawn, unknown>, ms: number): Observe.Event => {
  const { engines, meter, passes, solved, waited, width } = tally
  const failed = Exit.isSuccess(exit) ? tally.failed : whyFailed(exit.cause)
  const fields: Record<string, string | number | boolean> = {
    type,
    passes,
    units: meter?.units ?? 0,
    engines: Array.join(engines, ","),
    placedByEffectEngines: waited,
    placedBySolver: solved,
    ...(width !== undefined && Number.isFinite(width) ? { width } : {}),
    ...(Exit.isSuccess(exit)
      ? {
        marks: exit.value.scene.marks.length,
        form: exit.value.form,
        problems: exit.value.problems.length,
        problemCodes: Array.join(new Set(Array.map(exit.value.problems, (p) => p.code)), ",")
      }
      : {}),
    ...(failed === undefined ? {} : { reason: failed })
  }
  return { _tag: "WideEvent", unit: "draw", ms, ok: failed === undefined, fields }
}

/**
 * A draw observed: the sink in effect read once, inside the draw's span, and handed to `draw` bound to the span
 * (`Observe.boundIn`, in the one step the fiber is read in); when it takes `WIDE`, the draw's wide event once it ends,
 * however it ends (drawn, failed, died or interrupted), timed by the sink's clock, from what `draw` counts on the tally
 * it is handed. With no sink, `draw` is all there is: one read of the fiber's context.
 */
export const observing = <M, E, R>(
  type: string,
  draw: (sink: Observe.Sink | undefined, tally: Tally | undefined) => Effect.Effect<Drawn<M>, E, R>,
  counted: () => Tally = tallied
): Effect.Effect<Drawn<M>, E, R> =>
  Effect.withFiber((fiber) => {
    const sink = Observe.boundIn(fiber)
    if (sink === undefined || (sink.mask & Observe.WIDE) === 0) return draw(sink, undefined)
    const tally = counted()
    const now = Observe.clockOf(sink)
    const began = now()
    // Told as the draw ends, in the one step `onExit` takes: an interrupted draw is told too, not ok.
    return Effect.onExitPrimitive(draw(sink, tally), (exit) => {
      sink.emit(wideOf(type, tally, exit, now() - began))
      return undefined
    })
  })

/**
 * The engine under test, as one record: everything a law may call beyond the target's own fields. A law reads the
 * previews, the session's members, the target and this, never a spec's insides or an engine's memory, so any engine
 * is checked alike (PAT-20) and a planted mutant is one more driver. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import type * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Drag from "../../../Drag.ts"

/** An engine: how a press starts a drag, what a spec reaches, which mark draws each part, and its feel. */
export interface Driver {
  /** `Drag.start`, data first. */
  readonly start: <S, A, R, E>(
    target: Drag.Target<S, A, R, E>,
    options: Drag.StartOptions<S, A>
  ) => Effect.Effect<Drag.Session<S, A>, never, Scope.Scope | R>
  /** `Drag.reach`: every action a spec reaches, each key once. */
  readonly reach: <S, A>(spec: Drag.Spec<S, A>, target?: Pick<Drag.Target<S, A>, "keyOf">) => ReadonlyArray<A>
  /** `Drag.mainMarks`: the mark that draws each part, by the part's key. */
  readonly mainMarks: (scene: Scene.Scene) => ReadonlyMap<string, Scene.Mark>
  /** The feel the engine drags with (`Drag.Feel` in context). */
  readonly feel: Effect.Effect<Drag.FeelConfig>
}

/** The feel's distances as plain screen px, and its time in ms. */
export interface Feel {
  readonly admitPx: number
  readonly stickinessPx: number
  readonly farPx: number
  readonly jitterPx: number
  readonly admitMs: number
}

/** A feel's numbers out of their units. */
export const feelOf = (config: Drag.FeelConfig): Feel => ({
  admitPx: Units.value(config.admitPx),
  stickinessPx: Units.value(config.stickinessPx),
  farPx: Units.value(config.farPx),
  jitterPx: Units.value(config.jitterPx),
  admitMs: Units.value(config.admitMs)
})

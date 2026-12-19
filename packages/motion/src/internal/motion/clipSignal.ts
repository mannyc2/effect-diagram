/**
 * Clips drawn from signals (spec 03 §3.5): a scene signal as an overlay (`fromSignal`), and a visual drawn from a
 * signal's value (`visualSignal`), laid out before it plays, once when only its paint changes.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import type { LayoutError } from "@effect-diagram/scene/Solver"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { overlayClip } from "./clip.ts"
import type * as Signals from "./signal.ts"
import type { Clip } from "./step.ts"

/** A signal of scenes drawn over what shows, for its length. */
export const fromSignal = (signal: Signals.Signal<Scene.Scene>): Clip =>
  overlayClip({
    _tag: "Overlay",
    name: "fromSignal",
    duration: signal.durationMs,
    at: (t) => signal.sample(t).marks,
    dynamic: true
  })

/** A frame laid out: when it is first shown, and the preparation of the visual drawn from the signal there. */
interface Laid {
  readonly at: number
  readonly prepared: Visual.PreparedVisual
}

/** A time this far ahead of a frame's is the frame's: the same frame by another rate's arithmetic. */
const SLACK = 1e-6

/**
 * A visual drawn from a signal's value, over what shows: its marks with its groups, palette and defs. Made by laying
 * the visual out, up front, at each frame at 60 a second whose tree differs from the last one laid out in more than
 * paint (colour, opacity); a time then repaints the layout of the frame at or before it, as `signal` is there. So a
 * visual whose value changes only its paint is laid out once. `props` says what the clip is to its timeline's manifest:
 * paint-only (static), or its local geometry or layout changing (`dynamic`); `auto` says which by what was laid out. A
 * visual that does not lay out fails with its `LayoutError`.
 */
export const visualSignal = <A>(
  signal: Signals.Signal<A>,
  render: (value: A) => Visual.Visual,
  options?: {
    readonly props?: "auto" | "paint-only" | "local-geometry" | "layout" | undefined
    readonly measure?: Text.Measure | undefined
  }
): Effect.Effect<Clip, LayoutError> =>
  Effect.gen(function*() {
    const measure = options?.measure ?? Text.measureBuiltin
    const { durationMs } = signal
    const first = render(signal.sample(0))
    const start: Laid = { at: 0, prepared: yield* Visual.prepare(first, { measure }) }
    const laid = [start]
    for (let i = 1; i < Units.frameCount(durationMs, 60); i++) {
      const at = Math.min(Units.frameTime(i, 60), durationMs)
      const visual = render(signal.sample(at))
      const last = laid.at(-1) ?? start
      if (Option.isSome(Visual.repaint(last.prepared, visual))) continue
      // Prepared afresh: over the last, a custom layout of the same key and version would keep its last place.
      laid.push({ at, prepared: yield* Visual.prepare(visual, { measure }) })
    }
    const sceneAt = (t: number): Scene.Scene => {
      const { prepared } = Option.getOrElse(Array.findLast(laid, ({ at }) => at <= t + SLACK), () => start)
      return Option.getOrElse(Visual.repaint(prepared, render(signal.sample(t))), () => prepared.scene)
    }
    const props = options?.props ?? "auto"
    return overlayClip({
      _tag: "Overlay",
      name: "visualSignal",
      duration: durationMs,
      at: (t) => sceneAt(t).marks,
      scene: sceneAt,
      dynamic: props === "auto" ? laid.length > 1 : props !== "paint-only",
      manifest: () => start.prepared.scene
    })
  })

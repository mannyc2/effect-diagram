/**
 * Clips drawn from signals (spec 03 §3.5): a scene signal as an overlay (`fromSignal`), and a visual drawn from a
 * signal's value (`visualSignal`), laid out once when only its paint changes.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Clip, step } from "./clipCore.ts"
import type * as Signals from "./signal.ts"

/** A signal of scenes drawn over what shows, for its length. */
export const fromSignal = (signal: Signals.Signal<Scene.Scene>): Clip =>
  step(
    "fromSignal",
    signal.durationMs,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: signal.durationMs,
      at: (t) => signal.sample(t).marks
    }),
    undefined,
    { dynamic: true }
  )

/**
 * A visual drawn from a signal's value, over what shows: its marks with its groups, palette and defs. Its props say
 * what the value changes: paint only (colour, opacity: the visual is laid out once, as its first value draws it, and
 * each frame repaints it), its local geometry or its layout (laid out each frame). A frame whose tree differs from the
 * first's in more than paint is laid out whatever the props say; `auto` calls the clip paint-only, for its manifest,
 * when no frame at 60 a second does. Nothing is drawn or compared until a frame or the manifest is asked for. A
 * visual that does not lay out throws its `LayoutError`.
 */
export const visualSignal = <A>(
  signal: Signals.Signal<A>,
  render: (value: A) => Visual.Visual<"sync">,
  options?: {
    readonly props?: "auto" | "paint-only" | "local-geometry" | "layout" | undefined
    readonly measure?: Text.Measure | undefined
  }
): Clip => {
  const measure = options?.measure ?? Text.measureBuiltin
  const prepare = (v: Visual.Visual<"sync">) => Result.getOrThrow(Visual.prepareSync(v, { measure }))
  const lay = (v: Visual.Visual<"sync">): Scene.Scene => prepare(v).scene
  const props = options?.props ?? "auto"
  const repaints = props === "auto" || props === "paint-only"
  let base: { readonly visual: Visual.Visual<"sync">; readonly prepared: Visual.PreparedVisual } | undefined
  const baseOf = () => {
    if (base !== undefined) return base
    const visual = render(signal.sample(0))
    base = { visual, prepared: prepare(visual) }
    return base
  }
  const sceneAt = (t: number): Scene.Scene => {
    const v = render(signal.sample(t))
    return repaints ? Option.getOrElse(Visual.repaint(baseOf().prepared, v), () => lay(v)) : lay(v)
  }
  let still: boolean | undefined
  const paintOnly = (): boolean => {
    if (props !== "auto") return props === "paint-only"
    const d = signal.durationMs
    still ??= Array.every(
      Array.makeBy(Units.frameCount(d, 60), (i) => Math.min(Units.frameTime(i, 60), d)),
      (t) => Visual.sameLayout(baseOf().visual, render(signal.sample(t)))
    )
    return still
  }
  return step(
    "visualSignal",
    signal.durationMs,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: signal.durationMs,
      at: (t) => sceneAt(t).marks,
      scene: sceneAt
    }),
    undefined,
    { dynamic: () => !paintOnly(), scene: () => baseOf().prepared.scene }
  )
}

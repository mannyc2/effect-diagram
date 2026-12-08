/** The motion types `Motion` shares with its implementation (`./motion.ts`); `Motion` re-exports them. */
import type * as Effect from "effect/Effect"
import type * as Stream from "effect/Stream"
import type * as Scene from "../../Scene.ts"

/** How marks pair across two scenes; `near` pairs what is left by nearest position (R-CHAR-18). */
export type Match = "id" | "part" | "key" | "row" | "near"

export interface Transition {
  readonly from: Scene.Scene
  readonly to: Scene.Scene
  readonly duration: number
  /** The scene at time `t` in [0, duration]. Plain. */
  readonly at: (t: number) => Scene.Scene
}

export interface TransitionOptions {
  /** Pairing order; default `["id", "part", "key", "row"]`. */
  readonly match?: ReadonlyArray<Match> | undefined
  readonly duration?: number | undefined
  readonly easing?: "linear" | "ease" | "ease-in-out" | "spring" | undefined
  /** Delay between successive entering marks, in ms. */
  readonly stagger?: number | undefined
  /**
   * Split and merge (R-CHAR-18), by mark id or part key: a `whole` in `from` splits into its `pieces` in `to` (a
   * dot into a route's stops, a pie into its bars), or pieces in `from` merge into a whole in `to`. These pairs are
   * given, so they come before `match`.
   */
  readonly splits?: ReadonlyArray<{ readonly whole: string; readonly pieces: ReadonlyArray<string> }> | undefined
}

/**
 * A damped spring (R-CHAR-10): its value and velocity, the target it pulls toward, its natural frequency in Hz and
 * its damping ratio (1 is critical; under 1 overshoots). Retarget by setting `target`: the velocity carries over,
 * so an interrupted move redirects instead of restarting.
 */
export interface Spring {
  readonly value: number
  readonly velocity: number
  readonly target: number
  readonly frequency: number
  readonly damping: number
}

/** When a step starts: after the previous one (default), at a time, or on a word of the narration (a cue). */
export type Start =
  | { readonly _tag: "After" }
  | { readonly _tag: "At"; readonly time: number }
  | { readonly _tag: "Cue"; readonly word: string }

/** One step of a timeline. */
export type Step =
  & { readonly start?: Start | undefined }
  & (
    | { readonly _tag: "Show"; readonly scene: Scene.Scene; readonly transition?: TransitionOptions | undefined }
    /** Parts appear on the layout already drawn; lines grow from their start (`Scene.trim`). */
    | { readonly _tag: "Reveal"; readonly parts: ReadonlyArray<string>; readonly duration: number }
    | { readonly _tag: "Hold"; readonly duration: number }
    | { readonly _tag: "Camera"; readonly frame: ReadonlyArray<string>; readonly duration: number }
    /**
     * A mark (the character) moving at even speed (R-CHAR-08) through named scene points, along any outline (a drawn
     * line's, `Scene.outline`) or over `Scene.surfaces`; `from` and `to` trim the path to shares of its length.
     */
    | {
      readonly _tag: "Along"
      readonly mark: string
      readonly through: ReadonlyArray<string> | Scene.Outline
      readonly from?: number | undefined
      readonly to?: number | undefined
      readonly duration: number
    }
    /** Marks the caller draws over the scene; `reduced` is their form for less motion (R-CHAR-36). */
    | {
      readonly _tag: "Overlay"
      readonly at: (t: number) => ReadonlyArray<Scene.Mark>
      readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
      readonly duration: number
    }
  )

export interface Timeline {
  readonly duration: number
  readonly steps: ReadonlyArray<Step>
  /** The scene at `time` in ms, with overlays drawn on top. Plain; seekable. */
  readonly at: (time: number) => Scene.Scene
}

/** What a live timeline reports as it plays (R-CHAR-23): a step started, reached its target, or finished. */
export type LiveEvent =
  | { readonly _tag: "Started"; readonly step: number; readonly time: number }
  | { readonly _tag: "Arrived"; readonly step: number; readonly time: number }
  | {
    readonly _tag: "Finished"
    /** The step's place in the order steps were appended. */
    readonly step: number
    readonly time: number
    /** Whether the step was cut short by `interrupt`. */
    readonly interrupted: boolean
  }

/** A handle to a live, interruptible timeline (`Motion.live`). */
export interface LiveTimeline {
  readonly append: (steps: ReadonlyArray<Step>) => Effect.Effect<void>
  readonly interrupt: (steps: ReadonlyArray<Step>) => Effect.Effect<void>
  readonly close: Effect.Effect<void>
  readonly frames: Stream.Stream<Scene.Scene>
  readonly events: Stream.Stream<LiveEvent>
}

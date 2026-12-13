/** The motion types `Motion` shares with its implementation (`./*.ts` here); `Motion` re-exports them. */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Duration from "effect/Duration"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type { Fps } from "./signal.ts"

/** The brand every timeline carries. */
export const TimelineTypeId = "~effect-diagram/motion/Timeline" as const
export type TimelineTypeId = typeof TimelineTypeId

/**
 * How a clip's value meets what earlier clips write to the same channel of the same target (WAAPI): `replace` wins
 * over them from its start, `add` and `accumulate` lay its change over theirs.
 */
export type Composite = "replace" | "add" | "accumulate"

/**
 * What a clip does to earlier clips on its targets (GSAP): `none` leaves them (two `replace` clips overlapping on a
 * channel is then a problem the timeline reports), `auto` cuts the channels it writes from its start, `all` cuts
 * every channel they write.
 */
export type Overwrite = "none" | "auto" | "all"

/** How marks pair across two scenes; `near` pairs what is left by nearest position (R-CHAR-18). */
export type Match = "id" | "part" | "key" | "row" | "near"

/** How a value moves from where it was to where it goes (`Look.CurveSpec`): a name, a Bezier, a spring or steps. */
export type Curve = Look.CurveSpec

/** How a target enters or leaves (`Look.Preset`): a preset's name, or a pose to enter from. */
export type Preset = Look.Preset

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
  /** The curve every pair moves along; `ease-in-out` unless given. */
  readonly easing?: Curve | undefined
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

/**
 * When a step starts: after the step before it ends (the default), with it, at a time, or on a word of the narration
 * (a cue); `offset` ms after that (before, when it is negative). In a `parallel`, a step with no start starts with
 * the parallel.
 */
export type Start =
  | { readonly _tag: "After"; readonly offset?: number | undefined }
  | { readonly _tag: "With"; readonly offset?: number | undefined }
  | { readonly _tag: "At"; readonly time: number }
  | { readonly _tag: "Cue"; readonly word: string; readonly offset?: number | undefined }

/**
 * How a step's targets take turns: `each` ms apart, in the order the step names them (`first`, the default), from the
 * last, from the centre out, from both edges in, or shuffled (the same per `seed`); `easing` spreads the delays along
 * a curve. The step lasts until its last target is done.
 */
export type Stagger =
  | number
  | {
    readonly each: number
    readonly from?: "first" | "last" | "center" | "edges" | "random" | undefined
    readonly easing?: Curve | undefined
    readonly seed?: number | undefined
  }

/**
 * A moment of an `Animate`, relative to how the target is drawn: posed (`Scene.Pose`, about the target's box), at a
 * share of its opacity, blurred by px, its open lines drawn to a share of their length. `at` is its share of the
 * step (spread evenly when not given); `curve` (or `easing`, the same) is the curve from the moment before.
 */
export interface Keyframe {
  readonly at?: number | undefined
  readonly pose?: Scene.Pose | undefined
  readonly opacity?: number | undefined
  readonly blur?: number | undefined
  readonly trim?: number | undefined
  readonly curve?: Curve | undefined
  readonly easing?: Curve | undefined
}

/**
 * A moment's stress that ends where it began: a beat of scale (`pulse`), a shake from side to side, a bob up and down
 * (`float`, the length of a hold), a lean and back (`tilt`), or the targets lifted while the rest dims (`highlight`).
 */
export type EmphasisName = "pulse" | "shake" | "float" | "tilt" | "highlight"

/**
 * One step of a timeline. Targets name marks by id, parts by key, or groups by id (all a group holds). Reveals,
 * hides, animations and emphasis play on whatever scene is showing.
 */
export type Step =
  & { readonly start?: Start | undefined }
  & (
    /**
     * A scene shown, by `transition` from the one before. It starts a fresh camera: a camera before it eases back to
     * the whole scene over the transition, unless `preserveCamera` keeps it framing.
     */
    | {
      readonly _tag: "Show"
      readonly scene: Scene.Scene
      readonly transition?: TransitionOptions | undefined
      readonly preserveCamera?: boolean | undefined
    }
    /**
     * Targets appear on the layout already drawn, hidden until then: by `preset` (the timeline's `reveal`, else
     * `draw`: lines grow from their start and the rest fades in), along `easing` (the preset's unless given).
     */
    | {
      readonly _tag: "Reveal"
      readonly targets: ReadonlyArray<string>
      readonly duration: number
      readonly preset?: Preset | undefined
      readonly easing?: Curve | undefined
      readonly stagger?: Stagger | undefined
    }
    /** A reveal read backward: the targets leave by the preset, and stay gone. */
    | {
      readonly _tag: "Hide"
      readonly targets: ReadonlyArray<string>
      readonly duration: number
      readonly preset?: Preset | undefined
      readonly easing?: Curve | undefined
      readonly stagger?: Stagger | undefined
    }
    /** Targets moved, faded, blurred or drawn through keyframes from how they are drawn; the last holds after. */
    | {
      readonly _tag: "Animate"
      readonly targets: ReadonlyArray<string>
      readonly keyframes: ReadonlyArray<Keyframe>
      readonly duration: number
      /** The curve between keyframes that give none; `ease-in-out` unless given. */
      readonly easing?: Curve | undefined
      readonly stagger?: Stagger | undefined
      /** How it meets earlier animations of its targets' channels: laid over them (`add`) unless given. */
      readonly composite?: Composite | undefined
      /** What it cuts of earlier animations of its targets: nothing (`none`) unless given. */
      readonly overwrite?: Overwrite | undefined
    }
    /** Targets stressed and back (`amount` scales how much, 1 unless given). */
    | {
      readonly _tag: "Emphasis"
      readonly targets: ReadonlyArray<string>
      readonly preset: EmphasisName
      readonly duration: number
      readonly amount?: number | undefined
      readonly stagger?: Stagger | undefined
    }
    | { readonly _tag: "Hold"; readonly duration: number }
    /**
     * A camera that frames marks, parts or groups (none: the whole scene), a box of the scene, or `"all"` it draws,
     * `padding` px around (24 unless given), into the timeline's frame's safe box (the scene without a frame), its
     * zoom kept from `minZoom` to `maxZoom`, turned `rotate` degrees clockwise. It keeps its frame until the next.
     */
    | {
      readonly _tag: "Camera"
      readonly frame: ReadonlyArray<string> | Scene.Box | "all"
      readonly duration: number
      readonly padding?: number | undefined
      readonly easing?: Curve | undefined
      readonly minZoom?: number | undefined
      readonly maxZoom?: number | undefined
      readonly rotate?: number | undefined
      /** Whether it keeps framing its targets as they move (each frame), not only where they are as it starts. */
      readonly follow?: boolean | undefined
    }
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
    /** Steps that start together (each with the parallel, unless it says otherwise); it ends with the last of them. */
    | { readonly _tag: "Parallel"; readonly steps: ReadonlyArray<Step> }
    /** Steps one after another, from when the sequence starts; it ends with the last of them. */
    | { readonly _tag: "Sequence"; readonly steps: ReadonlyArray<Step> }
  )

/**
 * What a timeline's frames need before they are drawn (spec 06): the fonts and images every frame draws, each image
 * at the largest size a camera shows it, and the grain seeds; `dynamic` when some frame draws marks only known as it
 * is drawn (an overlay, a signal's scene), so the list can't be complete.
 */
export interface ResourceManifest {
  readonly dynamic: boolean
  readonly fonts: ReadonlyArray<string>
  readonly images: ReadonlyArray<
    { readonly href: string; readonly maxDecodeWidth: number; readonly maxDecodeHeight: number }
  >
  readonly grainSeeds: ReadonlyArray<number>
}

/**
 * A pure, seekable timeline (`Pipeable`, `Inspectable`): the scene at any time, by `at` (a `Duration.Input`), by
 * `sample` (ms) or by `atFrame` (a whole frame at a rational rate).
 */
export interface Timeline extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TimelineTypeId]: TimelineTypeId
  /** Its length in ms. */
  readonly durationMs: number
  /** Its length. */
  readonly duration: Duration.Duration
  /** The steps it plays, each with its start. */
  readonly steps: ReadonlyArray<Step>
  /** The fixed viewport every scene takes, when the timeline was given one. */
  readonly viewport?: Viewport.Viewport | undefined
  /** Its labels and their times in ms. */
  readonly labels: ReadonlyMap<string, number>
  /** What building it found: clips that overlap on a channel without saying how, labels and cues naming nothing. */
  readonly problems: ReadonlyArray<Problem.Problem>
  /** The fonts, images and grain its frames draw. */
  readonly manifest: () => ResourceManifest
  /** The scene at `time` (a number is ms), with overlays drawn on top. */
  readonly at: (time: Duration.Input) => Scene.Scene
  /** The scene at `ms`: the kernel `at` parses into. */
  readonly sample: (ms: number) => Scene.Scene
  /** The scene on frame `frame` at `fps` (`[30000, 1001]` is 29.97 exactly), its time from the rate's integers. */
  readonly atFrame: (frame: number, fps: Fps) => Scene.Scene
}

/** What a timeline is built with besides its steps. */
export interface TimelineOptions {
  /** Words and when they are said, for steps that start on a cue. */
  readonly narration?: ReadonlyArray<{ readonly word: string; readonly time: number }> | undefined
  /**
   * A fixed viewport: every scene takes its size, a shown scene of another size takes it by the viewport's fit, and
   * a camera frames what it names into the viewport's safe box.
   */
  readonly viewport?: Viewport.Viewport | undefined
  /** Presets by name, over the built-in ones. */
  readonly presets?: Readonly<Record<string, Look.PosePreset>> | undefined
  /** The preset a reveal or a hide takes when it names none: `draw` unless given (pass a look's `motion.reveal`). */
  readonly reveal?: Preset | undefined
}

/** A problem a timeline shows, and from when to when (ms). */
export interface Finding {
  readonly start: number
  readonly end: number
  readonly problem: Problem.Problem
}

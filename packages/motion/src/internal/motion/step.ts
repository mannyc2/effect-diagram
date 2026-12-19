/**
 * The step AST every timeline plays, and what motion's modules share: the types `Motion` re-exports, where each step
 * sits on the time line (`place`), the channels a clip writes, the ids copies of a mark take (`copyId`), a time
 * parsed once (`ms`), and the prototype each of motion's values is made on (`protoOf`).
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Curves from "@effect-diagram/morph/Curve"
import type * as Transitions from "@effect-diagram/morph/Transition"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import type * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type { Position } from "../../Position.ts"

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

/**
 * How a value moves from where it was to where it goes: a curve as data (`Look.CurveSpec`: a name, a Bezier, a spring
 * or steps), or a curve itself (`@effect-diagram/morph/Curve`: `Curve.spring`, `Curve.custom`...), as a transition
 * takes either. A timeline's spec (`SpecSchema`) keeps data alone.
 */
export type Curve = Look.CurveSpec | Curves.Curve

/** How a target enters or leaves (`Look.Preset`): a preset's name, or a pose to enter from. */
export type Preset = Look.Preset

/** A transition between two scenes (`@effect-diagram/morph/Transition`). */
export type Transition = Transitions.Transition

/** How a transition plays (`@effect-diagram/morph/Transition`). */
export type TransitionOptions = Transitions.TransitionOptions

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
      /** How it flies there: `Camera.interpolate`'s van Wijk–Nuij or log-zoom path; the boxes mixed when none. */
      readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined
      /** How far a van Wijk–Nuij flight zooms out to pan: its ρ (1.42). */
      readonly rho?: number | undefined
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
    /**
     * Marks the caller draws over the scene; `reduced` is their form for less motion (R-CHAR-36). `scene`, when the
     * marks are a scene's, is read instead of `at`: its groups, palette and defs are drawn with its marks.
     */
    | {
      readonly _tag: "Overlay"
      readonly at: (t: number) => ReadonlyArray<Scene.Mark>
      readonly scene?: ((t: number) => Scene.Scene) | undefined
      readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
      readonly duration: number
    }
    /** Steps that start together (each with the parallel, unless it says otherwise); it ends with the last of them. */
    | { readonly _tag: "Parallel"; readonly steps: ReadonlyArray<Step> }
    /** Steps one after another, from when the sequence starts; it ends with the last of them. */
    | { readonly _tag: "Sequence"; readonly steps: ReadonlyArray<Step> }
  )

/** The steps, told apart by tag: take a guard once, where it is used (`isStep("Show")`). */
const { $is: stepIs } = /*#__PURE__*/ Data.taggedEnum<Step>()
export const isStep: Data.TaggedEnum.Constructor<Step>["$is"] = stepIs
const isParallel = /*#__PURE__*/ isStep("Parallel")
const isSequence = /*#__PURE__*/ isStep("Sequence")
/** Whether a step is a parallel or a sequence: steps of its own, not a leaf. */
export const isGroup = /*#__PURE__*/ Predicate.or(isParallel, isSequence)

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
  readonly manifest: () => Scene.Manifest
  /** The scene at `time` (a number is ms), with overlays drawn on top. */
  readonly at: (time: Duration.Input) => Scene.Scene
  /** The scene at `ms`: the kernel `at` parses into. */
  readonly sample: (ms: number) => Scene.Scene
  /** The scene on frame `frame` at `fps` (`[30000, 1001]` is 29.97 exactly), its time from the rate's integers. */
  readonly atFrame: (frame: number, fps: Units.Fps) => Scene.Scene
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

// ── Clips ───────────────────────────────────────────────────────────────────────────────────────────

export const ClipTypeId = "~effect-diagram/motion/Clip" as const
export type ClipTypeId = typeof ClipTypeId

/** What a clip acts on: a visual's ref, a part, a selection of parts, a mark, part or group id, or several. */
export type Target =
  | Visual.Ref
  | Part.Ref
  | Part.Select
  | string
  | ReadonlyArray<Visual.Ref | Part.Ref | string>

/**
 * A piece of motion with no place yet (`Pipeable`, `Inspectable`). Iterable, as an Effect is: `yield* clip` in a
 * `Motion.gen` body places it (it yields itself, once, and gives nothing back).
 */
export interface Clip extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [ClipTypeId]: ClipTypeId
  /** Its name: what it is (`reveal`, `all`...); placed, its id is `<n>:<name>`. */
  readonly id: string
  /** Its length in ms, alone (a `show` that is a timeline's first lasts no time there). */
  readonly durationMs: number
  /** The clip itself, once: what `yield*` hands a `Motion.gen` body's timeline. */
  readonly [Symbol.iterator]: () => Generator<Clip, void, unknown>
}

/** Where a clip with a place of its own goes: a position, or a word of the narration. */
export type Anchor = Position | { readonly _tag: "Cue"; readonly word: string; readonly offsetMs: number }

/** A timeline's clips, each with its place and how it writes over earlier ones, and what the timeline is built with. */
export interface Source {
  readonly entries: ReadonlyArray<Entry>
  readonly options: TimelineOptions
  readonly fade?: number | undefined
}

/** A clip as added to a timeline: its place, and how its animations meet earlier ones. */
export interface Entry {
  readonly clip: Clip
  readonly position: Anchor | undefined
  readonly composite?: Composite | undefined
  readonly overwrite?: Overwrite | undefined
}

/** A problem a timeline shows, and from when to when (ms). */
export interface Finding {
  readonly start: number
  readonly end: number
  readonly problem: Problem.Problem
  /**
   * The id of the clip active at or responsible for this finding, if any: the clip whose step names what nothing has;
   * for a problem the frames show, the clip at work as it first shows, one acting on the mark before a camera's, and a
   * camera's before the show's. The ids are `Motion.windows`'; a film's findings have none.
   */
  readonly clipId?: string | undefined
}

// ── Shared kit ──────────────────────────────────────────────────────────────────────────────────────

/**
 * What a clip writes of a target, for the timeline to find two clips replacing the same: when it shows
 * (`visibility`), where it is (`position`), and what keyframes animate (`pose`, `opacity`, `blur`, `trim`).
 */
export type Channel = "visibility" | "position" | KeyframeChannel

/** The channels a keyframe animates. */
export type KeyframeChannel = "pose" | "opacity" | "blur" | "trim"

/** Every keyframe channel, in the order a clip names them. */
export const KEYFRAME_CHANNELS: ReadonlyArray<KeyframeChannel> = ["pose", "opacity", "blur", "trim"]

/** The keyframe channels some keyframes write. */
export const channelsOf = (keyframes: ReadonlyArray<Keyframe>): ReadonlyArray<KeyframeChannel> =>
  Array.filter(KEYFRAME_CHANNELS, (c) => Array.some(keyframes, (k) => k[c] !== undefined))

/**
 * The id of a copy of `base` motion draws (`<base>~<tag>`): a flash's `id~flash0`, a camera's `~camera`, a host
 * group's `id~o1`. One form, so a copy never takes a mark's own id.
 */
export const copyId = (base: string, tag: string | number): string => `${base}~${tag}`

/** The first copy id of `base` (`~<prefix>1`, `~<prefix>2`...) that `taken` doesn't hold. */
export const freshCopyId = (base: string, prefix: string, taken: ReadonlySet<string>): string => {
  let n = 1
  while (taken.has(copyId(base, `${prefix}${n}`))) n++
  return copyId(base, `${prefix}${n}`)
}

/** Whether a mark answers to a name: its id, its part's key, or a part it shows. */
export const answers = (m: Scene.Mark, name: string): boolean =>
  m.id === name || m.part === name || m.parts?.includes(name) === true

/** Whether a name picks something in a scene: a mark that answers to it, or a group by id. */
export const picksIn = (scene: Scene.Scene, name: string): boolean =>
  Array.some(scene.marks, (m) => answers(m, name)) ||
  (scene.groups !== undefined && Array.some(scene.groups, (g) => g.id === name))

/** A time as given (`Duration.Input`, a number is ms), parsed once into ms and checked for its kind. */
export const ms = (input: Duration.Input, kind: Units.DurationKind = "clip"): number => Units.millisUnsafe(input, kind)

/**
 * The prototype one of motion's values is made on: Effect's `pipe`, and `toJSON`, `toString` and `inspect` as `json`
 * gives it, with `own` (its brand, its methods) over them.
 */
export const protoOf = <A>(json: (self: A) => unknown, own: object): object =>
  Object.assign(
    Object.create(Pipeable.Prototype),
    {
      toJSON(this: A) {
        return json(this)
      },
      toString(this: A) {
        return Inspectable.toStringUnknown(json(this))
      },
      [Inspectable.NodeInspectSymbol](this: A) {
        return json(this)
      }
    },
    own
  )

// ── Placing steps ───────────────────────────────────────────────────────────────────────────────────

/**
 * Where each step sits on the time line: after the step before it (or with it, at a time, on a narrated word, an
 * offset from there); a parallel's steps together, a sequence's one after another, each ending with its last. Pure.
 */
export type Window = { readonly start: number; readonly end: number }
export type Narration = ReadonlyArray<{ readonly word: string; readonly time: number }>
/** A step that is not a parallel or a sequence. */
export type Leaf = Exclude<Step, { readonly _tag: "Parallel" | "Sequence" }>

/** A leaf where it sits, the top-level step it belongs to, and where it is in the steps (`/steps/2/steps/0`). */
export interface Spot extends Window {
  readonly step: Leaf
  readonly top: number
  readonly path: string
}

/** Where the steps before one put it: the end of the one before, its start, and the start of the group they are in. */
interface Cursor {
  readonly cursor: number
  readonly previous: number
  readonly origin: number
  readonly parallel: boolean
}

/** When the narration says `word` first, if it does: where a step's `Cue` start and a clip's `Cue` anchor both go. */
export const cueAt = (narration: Narration, word: string): Option.Option<number> =>
  Option.map(Array.findFirst(narration, (w) => w.word === word), (w) => w.time)

const offsetOf = (s: { readonly offset?: number | undefined }) =>
  s.offset !== undefined && Number.isFinite(s.offset) ? s.offset : 0

/** The starts, told apart by tag. */
const { $is: startIs, $match: startMatch } = /*#__PURE__*/ Data.taggedEnum<Start>()
export const isStart: Data.TaggedEnum.Constructor<Start>["$is"] = startIs
export const matchStart: Data.TaggedEnum.Constructor<Start>["$match"] = startMatch

/** When a step starts: a time that is not finite, or a word nobody says, leaves it where it would have started. */
export const startOf = (s: Start | undefined, narration: Narration, at: Cursor): number => {
  if (s === undefined) return at.parallel ? at.origin : at.cursor
  return matchStart(s, {
    After: (after) => at.cursor + offsetOf(after),
    With: (along) => at.previous + offsetOf(along),
    At: (fixed) => (Number.isFinite(fixed.time) ? fixed.time : at.cursor),
    Cue: (cue) =>
      Option.match(cueAt(narration, cue.word), {
        onNone: () => at.cursor,
        onSome: (time) => time + offsetOf(cue)
      })
  })
}

/**
 * Every leaf where it starts and ends, in the order the steps give them, and each top-level step's window. `length`
 * says how long a leaf placed at `start` lasts (a show's depends on the shows before it).
 */
export const place = (
  steps: ReadonlyArray<Step>,
  narration: Narration,
  length: (step: Leaf, start: number) => number
): { readonly spots: ReadonlyArray<Spot>; readonly windows: Array<Window> } => {
  const spots: Array<Spot> = []
  const windows: Array<Window> = []
  // A group's window, and where what follows it starts: a parallel's end, a sequence's last step's end (so
  // `after` sequencing is associative, negative offsets included).
  const walk = (
    list: ReadonlyArray<Step>,
    at: Cursor,
    top: number | undefined,
    path: string
  ): Window & { readonly tail: number } => {
    let cursor = at.cursor
    let previous = at.previous
    let end = at.origin
    Array.forEach(list, (step, i) => {
      const start = startOf(step.start, narration, { ...at, cursor, previous })
      const here = `${path}/${i}`
      const t = top ?? i
      let w: Window
      let tail: number
      if (isGroup(step)) {
        const inner = { cursor: start, previous: start, origin: start, parallel: isParallel(step) }
        const g = walk(step.steps, inner, t, `${here}/steps`)
        w = { start: g.start, end: g.end }
        tail = isSequence(step) ? g.tail : g.end
      } else {
        w = { start, end: start + length(step, start) }
        tail = w.end
        spots.push({ ...w, step, top: t, path: here })
      }
      if (top === undefined) windows.push(w)
      previous = w.start
      cursor = tail
      end = Math.max(end, w.end)
    })
    return { start: at.origin, end, tail: list.length === 0 ? at.origin : cursor }
  }
  walk(steps, { cursor: 0, previous: 0, origin: 0, parallel: false }, undefined, "/steps")
  return { spots, windows }
}

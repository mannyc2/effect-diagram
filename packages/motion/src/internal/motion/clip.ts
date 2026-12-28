/**
 * Clips (spec 03 §3.5): steps made by constructors, which take what code has at hand (a visual, refs of its parts, a
 * `Duration`, a share of a length) and give the step a file would hold. A clip has no place until it is added to a
 * timeline, or an `anchored` one's own.
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type { Position } from "../../Position.ts"
import { lengthOf, nameOf } from "./place.ts"
import type * as Motion from "./step.ts"
import { type Clip, ClipTypeId, ms, type Of, type Step, type Target, type Targets } from "./step.ts"
import { stepOf } from "./timeline.ts"
import { DURATION } from "./tween.ts"

class ClipImpl extends Inspectable.Class implements Clip {
  readonly [ClipTypeId]: typeof ClipTypeId = ClipTypeId
  readonly step: Step
  constructor(step: Step) {
    super()
    this.step = step
  }
  get id() {
    return nameOf(this.step)
  }
  get durationMs() {
    return lengthOf(this.step)
  }
  *[Symbol.iterator](): Generator<Clip, void, unknown> {
    yield this
  }
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return Pipeable.pipeArguments(this, arguments)
  }
  toJSON() {
    return { _id: "Clip", id: this.id, durationMs: this.durationMs }
  }
}

/** A step as a clip. */
export const make = (step: Step): Clip => new ClipImpl(step)

/** Whether a value is a clip. Total: any value may be asked. */
export const isClip = (u: unknown): u is Clip => Predicate.hasProperty(u, ClipTypeId) && u[ClipTypeId] === ClipTypeId

// ── What constructors take ──────────────────────────────────────────────────────────────────────────

/** How targets or clips take turns: a share of a length apart (Manim's `lagRatio`). */
type Lag = { readonly lagRatio: number }

const isMany = (t: Target): t is ReadonlyArray<Visual.Ref | Part.Ref | string> => Array.isArray(t)
const isVisualRef = (u: unknown): u is Visual.Ref => Predicate.hasProperty(u, Visual.RefTypeId)
const isSelect = (t: Exclude<Target, string>): t is Part.Select =>
  !isMany(t) && !isVisualRef(t) && !(Predicate.hasProperty(t, "id") && Predicate.isString(t.id))
const isBox = (u: unknown): u is Scene.Box => Predicate.hasProperty(u, "width") && Predicate.hasProperty(u, "height")
const isLag = (s: Duration.Input | Lag): s is Lag =>
  Predicate.hasProperty(s, "lagRatio") && Predicate.isNumber(s.lagRatio)

const idOf = (t: Visual.Ref | Part.Ref | string): string =>
  Predicate.isString(t) ? t : isVisualRef(t) ? t.id : `${t.collection}/${t.id}`

/**
 * A target as a step names it: ids, or a selection, made once it is known what scene shows (by id, role, class and
 * collection: `where` and `type` need a model, and pick nothing out here).
 */
const targetsOf = (target: Target): Targets => {
  if (Predicate.isString(target)) return [target]
  if (isSelect(target)) return target
  return isMany(target) ? Array.dedupe(Array.map(target, idOf)) : [idOf(target)]
}

const sceneOf = (s: Scene.Scene | Visual.PreparedVisual): Scene.Scene => (Scene.isScene(s) ? s : s.scene)

/** What a constructor takes besides its target: a step's own options, its time a `Duration.Input`. */
type Options<T extends Step["_tag"], Named extends string = never> =
  & { readonly duration: Duration.Input }
  & Omit<Of<T>, "_tag" | "start" | "targets" | "duration" | Named>

/** The fields every step on targets has. */
const on = (target: Target, duration: Duration.Input) => ({ targets: targetsOf(target), duration: ms(duration) })

// ── Constructors ────────────────────────────────────────────────────────────────────────────────────

/** A scene shown, by `transition` from the scene before; a fresh camera unless `preserveCamera`. */
export const show = (
  scene: Scene.Scene | Visual.PreparedVisual,
  options?: {
    readonly duration?: Duration.Input | undefined
    readonly transition?: Motion.TransitionOptions | undefined
    readonly preserveCamera?: boolean | undefined
  }
): Clip => {
  const duration = options?.duration ?? options?.transition?.duration
  return make({
    _tag: "Show",
    scene: sceneOf(scene),
    transition: { ...options?.transition, ...(duration !== undefined && { duration: ms(duration) }) },
    preserveCamera: options?.preserveCamera
  })
}

/** One scene morphing into another: `from` shown, then `to` by a transition (`options`). */
export const morph = (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: Motion.TransitionOptions
): Clip => seq([show(from), show(to, { transition: options })])

/** Nothing for a while. */
export const hold = (duration: Duration.Input): Clip => make({ _tag: "Hold", duration: ms(duration) })

/** How targets enter or leave: a step's options, taking turns by a time, by `lagRatio` or in an order. */
type Entering = Options<"Reveal", "stagger"> & {
  readonly stagger?: Duration.Input | Lag | Motion.Stagger | undefined
}

const entering = (target: Target, options: Entering) => {
  const { duration, stagger: s } = options
  const stagger = s === undefined || Predicate.hasProperty(s, "each")
    ? s
    : isLag(s)
    ? Math.max(0, s.lagRatio) * ms(duration)
    : ms(s)
  return { ...options, ...on(target, duration), stagger }
}

/** Targets appear on the scene already drawn, hidden until then, by `preset`; `stagger` by ms or `lagRatio`. */
export const reveal = (target: Target, options: Entering): Clip =>
  make({ _tag: "Reveal", ...entering(target, options) })

/** Targets leave by `preset`, and stay gone. */
export const hide = (target: Target, options: Entering): Clip => make({ _tag: "Hide", ...entering(target, options) })

/**
 * Targets moved, faded, blurred or drawn through keyframes; the last holds after. It replaces what earlier clips write
 * to the same channels from its start (`composite: "replace"`, the default), going on from how they have the target by
 * then unless its first keyframe is `at` 0, or lays over it (`add`, `accumulate`); `overwrite` says it cuts them, so
 * overlapping is meant (else overlapping `replace` clips are a problem).
 */
export const animate = (
  target: Target,
  keyframes: ReadonlyArray<Motion.Keyframe>,
  options: Options<"Animate", "keyframes">
): Clip =>
  make({
    _tag: "Animate",
    ...options,
    ...on(target, options.duration),
    keyframes,
    composite: options.composite ?? "replace"
  })

/** Targets stressed and back (`amount`, 1 unless given). */
export const emphasis = (
  target: Target,
  preset: Motion.EmphasisName,
  options: Options<"Emphasis", "preset">
): Clip => make({ _tag: "Emphasis", ...options, ...on(target, options.duration), preset })

/** A flash of light travelling along each target's outline (Manim's `ShowPassingFlash`): `width` a share of it. */
export const passingFlash = (target: Target, options: Options<"PassingFlash">): Clip =>
  make({ _tag: "PassingFlash", ...options, ...on(target, options.duration) })

/** A frame drawn around the targets and taken away again (Manim's `Circumscribe`). */
export const circumscribe = (target: Target, options: Options<"Circumscribe">): Clip =>
  make({ _tag: "Circumscribe", ...options, ...on(target, options.duration) })

/** The targets lifted and everything else dimmed to `dimOpacity` (0.3), and back. */
export const spotlight = (target: Target, options: Options<"Spotlight">): Clip =>
  make({ _tag: "Spotlight", ...options, ...on(target, options.duration) })

/** What a camera takes besides what it frames: a step's own options, one `zoom` for its limits. */
interface CameraOptions extends Options<"Camera", "frame" | "minZoom" | "maxZoom" | "follow"> {
  readonly focus?: Target | Scene.Box | undefined
  readonly follow?: Target | undefined
  readonly zoom?: number | undefined
}

/**
 * A camera onto `focus` (targets, a box, or `"all"` that is drawn, as it is unless given), following `follow`'s
 * targets as they move, at `zoom`, turned `rotate`, flying by `mode` (van Wijk–Nuij with its `rho`, or log-zoom; the
 * boxes mixed when none); `"reset"` back to the whole scene.
 */
export const camera = (
  target: "reset" | CameraOptions,
  resetOptions?: { readonly duration: Duration.Input; readonly curve?: Motion.Curve | undefined }
): Clip => {
  if (target === "reset") {
    const duration = ms(resetOptions?.duration ?? DURATION)
    return make({ _tag: "Camera", frame: "home", duration, curve: resetOptions?.curve })
  }
  const { focus = "all", follow, zoom, ...options } = target
  const onto = follow ?? focus
  const frame = onto === "all" || (Array.isArray(onto) && onto.length === 0)
    ? "all"
    : isBox(onto)
    ? onto
    : targetsOf(onto)
  return make({
    ...options,
    _tag: "Camera",
    frame,
    duration: ms(target.duration),
    minZoom: zoom,
    maxZoom: zoom,
    follow: follow !== undefined
  })
}

/**
 * Each target moved at even speed through named points or along an outline, `from` to `to` of its length, its middle on
 * the way: a mark, or a part or a group (all it holds) as one thing. Several named one by one each go there.
 */
export const along = (
  target: Target,
  path: ReadonlyArray<string> | Scene.Outline,
  options: Options<"Along", "through">
): Clip => make({ _tag: "Along", ...options, ...on(target, options.duration), through: path })

/** Marks drawn over the scene by `at` (ms into the clip), or a scene; `reduced` is their form for less motion. */
export const overlay = (options: Options<"Overlay", "name" | "reads" | "dynamic">): Clip =>
  make({ _tag: "Overlay", ...options, duration: ms(options.duration) })

const stepsOf = (clips: ReadonlyArray<Clip>): ReadonlyArray<Step> => Array.map(clips, (c) => c.step)

/** Clips that start together; it ends with the last. */
export const all = (clips: ReadonlyArray<Clip>): Clip => make({ _tag: "Parallel", steps: stepsOf(clips) })

/** Clips one after another; it ends with the last. */
export const seq = (clips: ReadonlyArray<Clip>): Clip => make({ _tag: "Sequence", steps: stepsOf(clips) })

/** How `stagger` spaces clips: `each` ms apart, or a share of their length apart (Manim's `lagRatio`). */
export type StaggerOptions =
  & (
    | { readonly each: Duration.Input; readonly lagRatio?: never }
    | { readonly lagRatio: number; readonly each?: never }
  )
  & Omit<Exclude<Motion.Stagger, number>, "each">

/**
 * Clips taking turns: `each` ms apart, or `lagRatio` of their length apart (Manim's `LaggedStart`), from the first,
 * the last, the centre, the edges or shuffled (per `seed`); `curve` spreads the delays. One of `each` and `lagRatio`.
 */
export const stagger = (clips: ReadonlyArray<Clip>, { each, lagRatio, ...order }: StaggerOptions): Clip => {
  const mean = Option.getOrElse(
    Number.divide(Number.sumAll(Array.map(clips, (c) => c.durationMs)), clips.length),
    () => 0
  )
  const apart = each === undefined ? Math.max(0, lagRatio) * mean : ms(each)
  return make({ _tag: "Parallel", steps: stepsOf(clips), stagger: { ...order, each: apart } })
}

/** A label at a clip's place: a time `atLabel` can name. */
export const label = (name: string): Clip => make({ _tag: "Label", name })

/** A clip with a place of its own, which wins over the place it is added at. */
export const anchored = (clip: Clip, start: Position): Clip => make({ ...clip.step, start })

/** A timeline or a clip as a clip: a timeline's steps as one, under the name `timeline`. */
export const clipOf = (u: Clip | Motion.Timeline): Clip => (isClip(u) ? u : make(stepOf(u)))

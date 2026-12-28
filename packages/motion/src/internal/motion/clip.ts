/**
 * Clips as data (spec 03 §3.5). A clip is a piece of motion with no place yet, held as a `Node`: a step to be placed (a
 * show, a reveal, an animation, a camera...), a group of clips (`All`, `Seq`, `Stagger`), a label, or a clip with a
 * place of its own (`At`: `m.at`, `m.onCue`). The nodes a file or a model can write are the spec's (`ClipSpec`,
 * decoded by `SpecSchema`), and each is a node as it is; the rest carry code (an overlay's function, a curve, a ref, a
 * timeline's steps). The constructors make nodes; `compile.ts` compiles them, with one switch.
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Match from "effect/Match"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { type Position, PositionSchema } from "../../Position.ts"
import { delays } from "./presets.ts"
import type * as Motion from "./step.ts"
import { type Anchor, type Clip, ClipTypeId, ms, protoOf, type Target } from "./step.ts"
import { DURATION } from "./tween.ts"

// ── The clip AST ─────────────────────────────────────────────────────────────────────────────────────

/** Targets as data: ids of marks, parts or groups. */
export type TargetSpec = string | ReadonlyArray<string>

/** A keyframe as data. */
export interface KeyframeSpec {
  readonly at?: number | undefined
  readonly pose?: {
    readonly x?: number | undefined
    readonly y?: number | undefined
    readonly rotate?: number | undefined
    readonly scale?: number | undefined
  } | undefined
  readonly opacity?: number | undefined
  readonly blur?: number | undefined
  readonly trim?: number | undefined
}

/** A clip as data: the nodes a spec can hold, each a `Node` as it is. */
export type ClipSpec =
  | {
    readonly _tag: "Show"
    readonly scene: Scene.Scene
    readonly duration?: number | undefined
    readonly preserveCamera?: boolean | undefined
  }
  | { readonly _tag: "Hold"; readonly duration: number }
  | {
    readonly _tag: "Reveal" | "Hide"
    readonly target: TargetSpec
    readonly duration: number
    readonly preset?: string | undefined
    readonly stagger?: number | undefined
  }
  | {
    readonly _tag: "Animate"
    readonly target: TargetSpec
    readonly keyframes: ReadonlyArray<KeyframeSpec>
    readonly duration: number
    readonly composite?: Motion.Composite | undefined
    readonly overwrite?: Motion.Overwrite | undefined
  }
  | {
    readonly _tag: "Emphasis"
    readonly target: TargetSpec
    readonly preset: Motion.EmphasisName
    readonly duration: number
    readonly amount?: number | undefined
  }
  | { readonly _tag: "PassingFlash"; readonly target: TargetSpec; readonly duration: number }
  | { readonly _tag: "Circumscribe"; readonly target: TargetSpec; readonly duration: number }
  | { readonly _tag: "Spotlight"; readonly target: TargetSpec; readonly duration: number }
  | {
    readonly _tag: "Camera"
    readonly focus?: TargetSpec | undefined
    readonly zoom?: number | undefined
    readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined
    readonly rho?: number | undefined
    readonly duration: number
  }
  | { readonly _tag: "Label"; readonly name: string }
  | { readonly _tag: "All" | "Seq"; readonly clips: ReadonlyArray<ClipSpec> }
  | { readonly _tag: "Stagger"; readonly clips: ReadonlyArray<ClipSpec>; readonly each: number }

/** How targets take turns: ms apart, or a share of the clip's length apart (Manim's `lagRatio`). */
type Lag = { readonly lagRatio: number }

/**
 * A clip as data, its times in ms (checked again as they are read, so a spec's are checked as a constructor's are).
 * Every `ClipSpec` is a node as it is; a node a spec can't hold carries code: a curve, an overlay's marks, a timeline's
 * steps, a place of its own.
 */
export type Node =
  | {
    readonly _tag: "Show"
    readonly scene: Scene.Scene
    readonly duration?: number | undefined
    readonly transition?: Motion.TransitionOptions | undefined
    readonly preserveCamera?: boolean | undefined
  }
  | { readonly _tag: "Hold"; readonly duration: number }
  | {
    readonly _tag: "Reveal" | "Hide"
    readonly target: Target
    readonly duration: number
    readonly preset?: Motion.Preset | undefined
    readonly curve?: Motion.Curve | undefined
    readonly stagger?: number | Lag | undefined
  }
  | {
    readonly _tag: "Animate"
    readonly target: Target
    readonly keyframes: ReadonlyArray<Motion.Keyframe>
    readonly duration: number
    readonly curve?: Motion.Curve | undefined
    readonly composite?: Motion.Composite | undefined
    readonly overwrite?: Motion.Overwrite | undefined
  }
  | {
    readonly _tag: "Emphasis"
    readonly target: Target
    readonly preset: Motion.EmphasisName
    readonly duration: number
    readonly amount?: number | undefined
  }
  | {
    readonly _tag: "PassingFlash"
    readonly target: Target
    readonly duration: number
    readonly width?: number | undefined
    readonly color?: string | undefined
  }
  | {
    readonly _tag: "Circumscribe"
    readonly target: Target
    readonly duration: number
    readonly color?: string | undefined
    readonly padding?: number | undefined
    readonly shape?: "rect" | "ellipse" | undefined
  }
  | {
    readonly _tag: "Spotlight"
    readonly target: Target
    readonly duration: number
    readonly dimOpacity?: number | undefined
  }
  | {
    readonly _tag: "Camera"
    readonly duration: number
    /** Back to the whole scene: the focus and the rest left out. */
    readonly reset?: boolean | undefined
    readonly focus?: Target | Scene.Box | undefined
    readonly follow?: Target | undefined
    readonly zoom?: number | undefined
    readonly rotate?: number | undefined
    readonly padding?: number | undefined
    readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined
    readonly rho?: number | undefined
    readonly curve?: Motion.Curve | undefined
  }
  | {
    readonly _tag: "Along"
    readonly target: Target
    readonly path: ReadonlyArray<string> | Scene.Outline
    readonly duration: number
    readonly from?: number | undefined
    readonly to?: number | undefined
  }
  | Overlay
  | { readonly _tag: "Label"; readonly name: string }
  | { readonly _tag: "All" | "Seq"; readonly clips: ReadonlyArray<Node> }
  | {
    readonly _tag: "Stagger"
    readonly clips: ReadonlyArray<Node>
    readonly each: number
    readonly from?: "first" | "last" | "center" | "edges" | "random" | undefined
    readonly curve?: Motion.Curve | undefined
    readonly seed?: number | undefined
  }
  | { readonly _tag: "At"; readonly clip: Node; readonly anchor: Anchor }
  | { readonly _tag: "Steps"; readonly steps: ReadonlyArray<Motion.Step>; readonly duration: number }

/** Marks drawn over the scene: an `overlay`'s, or a signal's (`clipSignal.ts`). */
export interface Overlay {
  readonly _tag: "Overlay"
  /** What made it (`overlay`, `fromSignal`, `visualSignal`): the clip's name. */
  readonly name: string
  readonly duration: number
  readonly at: (t: number) => ReadonlyArray<Scene.Mark>
  readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
  readonly scene?: ((t: number) => Scene.Scene) | undefined
  /** Whether its frames draw marks only known as they are drawn (asked once a manifest is, when a function). */
  readonly dynamic: boolean | (() => boolean)
  /** A scene its timeline's manifest should read. */
  readonly manifest?: (() => Scene.Scene) | undefined
}

export type Stagger = Extract<Node, { readonly _tag: "Stagger" }>

/** A clip's name: what it is, as `Clip.id` says (`reveal`, `passingFlash`, `label:intro`...). */
export const nameOf: (node: Node) => string = /*#__PURE__*/ Match.type<Node>().pipe(
  /*#__PURE__*/ Match.tag("Overlay", (node) => node.name),
  /*#__PURE__*/ Match.tag("Label", (node) => `label:${node.name}`),
  /*#__PURE__*/ Match.tag("At", (node) => nameOf(node.clip)),
  /*#__PURE__*/ Match.tag("Steps", () => "timeline"),
  /*#__PURE__*/ Match.tag("PassingFlash", () => "passingFlash"),
  /*#__PURE__*/ Match.orElse((node) => String.toLowerCase(node._tag))
)

/** A target that names what it acts on itself: all but a selection, which only a scene answers. */
type Named = Visual.Ref | Part.Ref | string | ReadonlyArray<Visual.Ref | Part.Ref | string>

const isMany = (t: Target): t is ReadonlyArray<Visual.Ref | Part.Ref | string> => Array.isArray(t)

/** Whether a target is a selection. */
export const isSelect = (t: Target): t is Part.Select =>
  !Predicate.isString(t) && !isMany(t) && !Predicate.hasProperty(t, Visual.RefTypeId) &&
  !(Predicate.hasProperty(t, "collection") && Predicate.hasProperty(t, "id"))

/** The names a target gives itself, each once: ids of marks, parts and groups. */
export const namesIn = (target: Named): ReadonlyArray<string> =>
  Predicate.isString(target)
    ? [target]
    : isMany(target)
    ? Array.dedupe(Array.flatMap(target, namesIn))
    : Predicate.hasProperty(target, Visual.RefTypeId)
    ? [target.id]
    : [`${target.collection}/${target.id}`]

/** How far apart a reveal's or a hide's targets start, in ms: its stagger, or that share of its length. */
export const apartOf = ({ duration, stagger }: Extract<Node, { readonly _tag: "Reveal" | "Hide" }>): number =>
  stagger === undefined ? 0 : Predicate.isNumber(stagger) ? ms(stagger) : Math.max(0, stagger.lagRatio) * ms(duration)

/** The delays of a stagger's clips, in ms from its start. */
export const delaysOf = (node: Stagger): ReadonlyArray<number> =>
  delays(node.clips.length, {
    each: ms(node.each),
    ...(node.from === undefined ? {} : { from: node.from }),
    ...(node.curve === undefined ? {} : { easing: node.curve }),
    ...(node.seed === undefined ? {} : { seed: node.seed })
  })

/**
 * A clip's length in ms, alone; its times checked as they are read. A selection counts as one target: only a scene says
 * how many it picks. `All` and `Seq` share a node, its `_tag` either name: a pattern on the tag (`Match.when`) narrows
 * to each, where `Match.tag` on one name narrows to nothing.
 */
export const lengthOf: (node: Node) => number = /*#__PURE__*/ Match.type<Node>().pipe(
  /*#__PURE__*/ Match.tag("Show", (node) => (node.duration === undefined ? DURATION : ms(node.duration))),
  /*#__PURE__*/ Match.tag("Label", () => 0),
  /*#__PURE__*/ Match.tag("At", (node) => lengthOf(node.clip)),
  /*#__PURE__*/ Match.when({ _tag: "All" }, (node) => Math.max(0, ...Array.map(node.clips, lengthOf))),
  /*#__PURE__*/ Match.when({ _tag: "Seq" }, (node) => Array.reduce(node.clips, 0, (n, c) => n + lengthOf(c))),
  /*#__PURE__*/ Match.tag("Stagger", (node) => {
    const ds = delaysOf(node)
    return Math.max(0, ...Array.map(node.clips, (c, i) => (ds[i] ?? 0) + lengthOf(c)))
  }),
  // Made in code alone, their lengths given as they are (a signal's may be endless).
  /*#__PURE__*/ Match.tag("Steps", "Overlay", (node) => Math.max(0, node.duration)),
  /*#__PURE__*/ Match.tag("Reveal", "Hide", (node) => {
    const targets = isSelect(node.target) ? 1 : namesIn(node.target).length
    return ms(node.duration) + Math.max(0, targets - 1) * apartOf(node)
  }),
  /*#__PURE__*/ Match.orElse((node) => ms(node.duration))
)

interface Impl extends Clip {
  readonly node: Node
}

const ClipProto = /*#__PURE__*/ protoOf<Impl>(
  (c) => ({ _id: "Clip", id: c.id, durationMs: c.durationMs, body: c.node._tag }),
  {
    [ClipTypeId]: ClipTypeId,
    *[Symbol.iterator](this: Impl): Generator<Clip, void, unknown> {
      yield this
    }
  }
)

/** A node as a clip: its length worked out, unless the caller knows it. */
export const make = (node: Node, durationMs: number = lengthOf(node)): Clip =>
  Object.assign(Object.create(ClipProto), { id: nameOf(node), durationMs: Math.max(0, durationMs), node })

/** Whether a value is a clip. Total: any value may be asked. */
export const isClip = (u: unknown): u is Clip => Predicate.hasProperty(u, ClipTypeId) && u[ClipTypeId] === ClipTypeId

const isImpl = (c: Clip): c is Impl => Predicate.hasProperty(c, "node")

/** A clip's node: what it is, as data (a clip made elsewhere is nothing). */
export const nodeOf = (c: Clip): Node => (isImpl(c) ? c.node : { _tag: "Seq", clips: [] })

// ── Constructors ────────────────────────────────────────────────────────────────────────────────────

const sceneOf = (s: Scene.Scene | Visual.PreparedVisual): Scene.Scene => (Scene.isScene(s) ? s : s.scene)

const isLag = (s: Duration.Input | Lag): s is Lag =>
  Predicate.hasProperty(s, "lagRatio") && Predicate.isNumber(s.lagRatio)

/** A scene shown, by `transition` from the scene before; a fresh camera unless `preserveCamera`. */
export const show = (
  scene: Scene.Scene | Visual.PreparedVisual,
  options?: {
    readonly duration?: Duration.Input | undefined
    readonly transition?: Motion.TransitionOptions | undefined
    readonly preserveCamera?: boolean | undefined
  }
): Clip => {
  const given = options?.duration ?? options?.transition?.duration
  return make({
    _tag: "Show",
    scene: sceneOf(scene),
    duration: given === undefined ? undefined : ms(given),
    transition: options?.transition,
    preserveCamera: options?.preserveCamera
  })
}

/** One scene morphing into another: `from` shown, then `to` by a transition (`options`). */
export const morph = (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: Motion.TransitionOptions
): Clip => seq([show(from), show(to, options === undefined ? undefined : { transition: options })])

/** Nothing for a while. */
export const hold = (duration: Duration.Input): Clip => make({ _tag: "Hold", duration: ms(duration) })

const entering = (_tag: "Reveal" | "Hide") =>
(
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly preset?: Motion.Preset | undefined
    readonly curve?: Motion.Curve | undefined
    readonly stagger?: Duration.Input | Lag | undefined
  }
): Clip => {
  const s = options.stagger
  return make({
    _tag,
    target,
    duration: ms(options.duration),
    preset: options.preset,
    curve: options.curve,
    stagger: s === undefined ? undefined : isLag(s) ? { lagRatio: s.lagRatio } : ms(s)
  })
}

/** Targets appear on the scene already drawn, hidden until then, by `preset`; `stagger` by ms or `lagRatio`. */
export const reveal = /*#__PURE__*/ entering("Reveal")

/** Targets leave by `preset`, and stay gone. */
export const hide = /*#__PURE__*/ entering("Hide")

/**
 * Targets moved, faded, blurred or drawn through keyframes; the last holds after. It replaces what earlier clips write
 * to the same channels from its start (`composite: "replace"`, the default) or lays over it (`add`, `accumulate`);
 * `overwrite` says it cuts them, so overlapping is meant (else overlapping `replace` clips are a problem).
 */
export const animate = (
  target: Target,
  keyframes: ReadonlyArray<Motion.Keyframe>,
  options: {
    readonly duration: Duration.Input
    readonly curve?: Motion.Curve | undefined
    readonly composite?: Motion.Composite | undefined
    readonly overwrite?: Motion.Overwrite | undefined
  }
): Clip =>
  make({
    _tag: "Animate",
    target,
    keyframes,
    duration: ms(options.duration),
    curve: options.curve,
    composite: options.composite,
    overwrite: options.overwrite
  })

/** Targets stressed and back (`amount`, 1 unless given). */
export const emphasis = (
  target: Target,
  preset: Motion.EmphasisName,
  options: { readonly duration: Duration.Input; readonly amount?: number | undefined }
): Clip => make({ _tag: "Emphasis", target, preset, duration: ms(options.duration), amount: options.amount })

/** A flash of light travelling along each target's outline (Manim's `ShowPassingFlash`): `width` a share of it. */
export const passingFlash = (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly width?: number | undefined
    readonly color?: string | undefined
  }
): Clip =>
  make({ _tag: "PassingFlash", target, duration: ms(options.duration), width: options.width, color: options.color })

/** A frame drawn around the targets and taken away again (Manim's `Circumscribe`). */
export const circumscribe = (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly color?: string | undefined
    readonly padding?: number | undefined
    readonly shape?: "rect" | "ellipse" | undefined
  }
): Clip =>
  make({
    _tag: "Circumscribe",
    target,
    duration: ms(options.duration),
    color: options.color,
    padding: options.padding,
    shape: options.shape
  })

/** The targets lifted and everything else dimmed to `dimOpacity` (0.3), and back. */
export const spotlight = (
  target: Target,
  options: { readonly duration: Duration.Input; readonly dimOpacity?: number | undefined }
): Clip => make({ _tag: "Spotlight", target, duration: ms(options.duration), dimOpacity: options.dimOpacity })

/**
 * A camera onto `focus` (targets, a box, or `"all"` drawn; the whole scene unless given), following `follow`'s
 * targets as they move, at `zoom`, turned `rotate`, flying by `mode` (van Wijk–Nuij with its `rho`, or log-zoom; the
 * boxes mixed when none); `"reset"` back to the whole scene.
 */
export const camera = (
  target: "reset" | {
    readonly focus?: Target | Scene.Box | undefined
    readonly follow?: Target | undefined
    readonly zoom?: number | undefined
    readonly rotate?: number | undefined
    readonly padding?: number | undefined
    readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined
    readonly rho?: number | undefined
    readonly curve?: Motion.Curve | undefined
    readonly duration: Duration.Input
  },
  resetOptions?: { readonly duration: Duration.Input; readonly curve?: Motion.Curve | undefined }
): Clip =>
  target === "reset"
    ? make({
      _tag: "Camera",
      reset: true,
      duration: ms(resetOptions?.duration ?? DURATION),
      curve: resetOptions?.curve
    })
    : make({ ...target, _tag: "Camera", duration: ms(target.duration) })

/** Each target mark moved at even speed through named points or along an outline, `from` to `to` of its length. */
export const along = (
  target: Target,
  path: ReadonlyArray<string> | Scene.Outline,
  options: {
    readonly duration: Duration.Input
    readonly from?: number | undefined
    readonly to?: number | undefined
  }
): Clip => make({ _tag: "Along", target, path, duration: ms(options.duration), from: options.from, to: options.to })

/** Marks drawn over the scene by `at` (ms into the clip); `reduced` is their form for less motion. */
export const overlay = (
  options: {
    readonly duration: Duration.Input
    readonly at: (t: number) => ReadonlyArray<Scene.Mark>
    readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
  }
): Clip =>
  make({
    _tag: "Overlay",
    name: "overlay",
    duration: ms(options.duration),
    at: options.at,
    reduced: options.reduced,
    dynamic: true
  })

/** An overlay as a clip: what the signal clips (`clipSignal.ts`) make. */
export const overlayClip = (node: Overlay): Clip => make(node)

/** Clips that start together; it ends with the last. */
export const all = (clips: ReadonlyArray<Clip>): Clip =>
  make({ _tag: "All", clips: Array.map(clips, nodeOf) }, Math.max(0, ...Array.map(clips, (c) => c.durationMs)))

/** Clips one after another; it ends with the last. */
export const seq = (clips: ReadonlyArray<Clip>): Clip =>
  make({ _tag: "Seq", clips: Array.map(clips, nodeOf) }, Array.reduce(clips, 0, (n, c) => n + c.durationMs))

/** How `stagger` spaces clips: `each` ms apart, or a share of their length apart (Manim's `lagRatio`). */
export type StaggerOptions =
  & (
    | { readonly each: Duration.Input; readonly lagRatio?: never }
    | { readonly lagRatio: number; readonly each?: never }
  )
  & {
    readonly from?: "first" | "last" | "center" | "edges" | "random" | undefined
    readonly curve?: Motion.Curve | undefined
    readonly seed?: number | undefined
  }

/**
 * Clips taking turns: `each` ms apart, or `lagRatio` of their length apart (Manim's `LaggedStart`), from the first,
 * the last, the centre, the edges or shuffled (per `seed`); `curve` spreads the delays. One of `each` and `lagRatio`.
 */
export const stagger = (clips: ReadonlyArray<Clip>, options: StaggerOptions): Clip => {
  const mean = Option.getOrElse(
    Number.divide(Number.sumAll(Array.map(clips, (c) => c.durationMs)), clips.length),
    () => 0
  )
  const node: Stagger = {
    _tag: "Stagger",
    clips: Array.map(clips, nodeOf),
    each: options.lagRatio !== undefined ? Math.max(0, options.lagRatio) * mean : ms(options.each),
    from: options.from,
    curve: options.curve,
    seed: options.seed
  }
  const ds = delaysOf(node)
  return make(node, Math.max(0, ...Array.map(clips, (c, i) => (ds[i] ?? 0) + c.durationMs)))
}

/** A label at a clip's place: a time `atLabel` can name. */
export const labelClip = (name: string): Clip => make({ _tag: "Label", name })

/** A clip with a place of its own, which wins over the place it is added at. */
export const anchored = (clip: Clip, anchor: Anchor): Clip =>
  make({ _tag: "At", clip: nodeOf(clip), anchor }, clip.durationMs)

/** A timeline or a clip as a clip: a timeline's steps as one clip, their times counted from where it is placed. */
export const clipOf = (u: Clip | Motion.Timeline): Clip =>
  isClip(u) ? u : make({ _tag: "Steps", steps: u.steps, duration: u.durationMs })

// ── Specs ───────────────────────────────────────────────────────────────────────────────────────────

/** A timeline as data: its clips with their places, its viewport and its narration. */
export interface Spec {
  readonly clips: ReadonlyArray<{ readonly clip: ClipSpec; readonly position?: Position | undefined }>
  readonly viewport?: Viewport.Viewport | undefined
  readonly narration?: ReadonlyArray<{ readonly word: string; readonly time: number }> | undefined
}

const TargetSchema: Schema.Codec<TargetSpec> = /*#__PURE__*/ Schema.Union([
  Schema.String,
  /*#__PURE__*/ Schema.Array(Schema.String)
])
const Ms = /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0))
const optKey = <S extends Schema.Top>(s: S) => Schema.optionalKey(s)

const KeyframeSchema: Schema.Codec<KeyframeSpec> = /*#__PURE__*/ Schema.Struct({
  at: /*#__PURE__*/ optKey(Schema.Finite),
  pose: /*#__PURE__*/ optKey(/*#__PURE__*/ Schema.Struct({
    x: /*#__PURE__*/ optKey(Schema.Finite),
    y: /*#__PURE__*/ optKey(Schema.Finite),
    rotate: /*#__PURE__*/ optKey(Schema.Finite),
    scale: /*#__PURE__*/ optKey(Schema.Finite)
  })),
  opacity: /*#__PURE__*/ optKey(Schema.Finite),
  blur: /*#__PURE__*/ optKey(Schema.Finite),
  trim: /*#__PURE__*/ optKey(Schema.Finite)
})

const ClipSchema: Schema.Codec<ClipSpec, unknown> = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.TaggedStruct("Show", {
    scene: Scene.Schema,
    duration: /*#__PURE__*/ optKey(Ms),
    preserveCamera: /*#__PURE__*/ optKey(Schema.Boolean)
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Hold", { duration: Ms }),
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literals(["Reveal", "Hide"]),
    target: TargetSchema,
    duration: Ms,
    preset: /*#__PURE__*/ optKey(Schema.String),
    stagger: /*#__PURE__*/ optKey(Ms)
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Animate", {
    target: TargetSchema,
    keyframes: /*#__PURE__*/ Schema.Array(KeyframeSchema),
    duration: Ms,
    composite: /*#__PURE__*/ optKey(/*#__PURE__*/ Schema.Literals(["replace", "add", "accumulate"])),
    overwrite: /*#__PURE__*/ optKey(/*#__PURE__*/ Schema.Literals(["none", "auto", "all"]))
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Emphasis", {
    target: TargetSchema,
    preset: /*#__PURE__*/ Schema.Literals(["pulse", "shake", "float", "tilt", "highlight"]),
    duration: Ms,
    amount: /*#__PURE__*/ optKey(Schema.Finite)
  }),
  /*#__PURE__*/ Schema.TaggedStruct("PassingFlash", { target: TargetSchema, duration: Ms }),
  /*#__PURE__*/ Schema.TaggedStruct("Circumscribe", { target: TargetSchema, duration: Ms }),
  /*#__PURE__*/ Schema.TaggedStruct("Spotlight", { target: TargetSchema, duration: Ms }),
  /*#__PURE__*/ Schema.TaggedStruct("Camera", {
    focus: /*#__PURE__*/ optKey(TargetSchema),
    zoom: /*#__PURE__*/ optKey(Schema.Finite),
    mode: /*#__PURE__*/ optKey(/*#__PURE__*/ Schema.Literals(["van-wijk-nuij", "log-zoom"])),
    rho: /*#__PURE__*/ optKey(Schema.Finite),
    duration: Ms
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Label", { name: Schema.String }),
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literals(["All", "Seq"]),
    clips: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.suspend((): Schema.Codec<ClipSpec, unknown> => ClipSchema))
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Stagger", {
    clips: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.suspend((): Schema.Codec<ClipSpec, unknown> => ClipSchema)),
    each: Ms
  })
])

/** A timeline as data, checked on decode. */
export const SpecSchema: Schema.Codec<Spec, unknown> = /*#__PURE__*/ Schema.Struct({
  clips: /*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({ clip: ClipSchema, position: /*#__PURE__*/ optKey(PositionSchema) })
  ),
  viewport: /*#__PURE__*/ optKey(Viewport.Schema),
  narration: /*#__PURE__*/ optKey(
    /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({ word: Schema.String, time: Ms }))
  )
})

/** A clip spec is the node it describes, as it is. */
export const specNode = (c: ClipSpec): Node => c

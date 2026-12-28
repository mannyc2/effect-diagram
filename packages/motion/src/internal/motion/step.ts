/**
 * The one language of a timeline: its steps, as data. One declaration gives the steps' types and the codec a file or a
 * model writes them by; what only code can say (a curve object, a transition's key function, an overlay's marks) is laid
 * over it. A clip (`clip.ts`) is a step made by a constructor. With it, what motion's modules share: the types `Motion`
 * re-exports, the ids copies of a mark take (`copyId`), a time parsed once (`ms`), and the prototype each of motion's
 * values is made on (`protoOf`).
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Curves from "@effect-diagram/morph/Curve"
import type * as Transitions from "@effect-diagram/morph/Transition"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import type * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import { type Position, PositionSchema } from "../../Position.ts"
import * as Cues from "./cue.ts"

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

/** When a step starts: after the one before it ends (the default), or at another place (`Position`). */
export type Start = Position

// ── Steps ───────────────────────────────────────────────────────────────────────────────────────────

const Ms = /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0))
const start = /*#__PURE__*/ Schema.optional(PositionSchema)
const number = /*#__PURE__*/ Schema.optional(Schema.Finite)
const curve = /*#__PURE__*/ Schema.optional(Look.CurveSpecSchema)
const color = /*#__PURE__*/ Schema.optional(Schema.String)
const name = /*#__PURE__*/ Schema.optional(Schema.String)
const flag = /*#__PURE__*/ Schema.optional(Schema.Boolean)

/**
 * Marks picked on the scene showing: those by one of `ids` (a mark's or its part's), of a role, of a class, of a
 * collection, all that is given at once. One of the four has to be: a selection by none would pick every mark.
 */
const Selection = /*#__PURE__*/ Schema.Struct({
  ids: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Schema.String)),
  role: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Literals(Part.MARK_ROLES)),
  class: /*#__PURE__*/ Schema.optional(Schema.String),
  collection: /*#__PURE__*/ Schema.optional(Schema.String)
}).check(
  /*#__PURE__*/ Schema.makeFilter((s) =>
    Array.some([s.ids, s.role, s.class, s.collection], (given) => given !== undefined)
      ? undefined
      : "expected ids, a role, a class or a collection"
  )
).annotate({ identifier: "Selection" })

/** What a step acts on: marks by id, parts by key and groups by id (all a group holds), or a selection of marks. */
const Targets = /*#__PURE__*/ Schema.Union([/*#__PURE__*/ Schema.Array(Schema.String), Selection])
export type Targets = typeof Targets.Type

/**
 * How an `Animate`'s value meets what earlier ones write to the same channel of the same target (WAAPI): `replace` wins
 * over them from its start (what `Motion.animate` says unless told), and goes on from the value they give by then unless
 * its first keyframe is at 0; `add` and `accumulate` lay its change over theirs.
 * A step that says neither this nor `overwrite` goes on from those that are over, and wins over one still playing (a
 * problem the timeline then reports). On a `Reveal`, a `Hide` or an `Along` it only says that an overlap is meant.
 */
const Composite = /*#__PURE__*/ Schema.Literals(["replace", "add", "accumulate"])
export type Composite = typeof Composite.Type

/**
 * What an `Animate` does to earlier ones on its targets (GSAP): `none` leaves them (two that `replace` one channel at
 * once are then a problem the timeline reports), `auto` cuts the channels it writes from its start, `all` cuts every
 * channel they write. On a `Reveal`, a `Hide` or an `Along` it only says that an overlap is meant.
 */
const Overwrite = /*#__PURE__*/ Schema.Literals(["none", "auto", "all"])
export type Overwrite = typeof Overwrite.Type

/**
 * How targets or steps take turns: `each` ms apart, in the order they are given (`first`, the default), from the last,
 * from the centre out, from both edges in, or shuffled (the same per `seed`); `curve` spreads the delays along it.
 */
const StaggerSchema = /*#__PURE__*/ Schema.Union([
  Ms,
  /*#__PURE__*/ Schema.Struct({
    each: Ms,
    from: /*#__PURE__*/ Schema.optional(
      /*#__PURE__*/ Schema.Literals(["first", "last", "center", "edges", "random"])
    ),
    curve,
    seed: number
  })
])
const stagger = /*#__PURE__*/ Schema.optional(StaggerSchema)

const pair = /*#__PURE__*/ Schema.Tuple([Schema.Finite, Schema.Finite])

/** `Scene.Pose` in finite numbers alone: a scene's own takes the others, which its JSON has as words. */
const PoseSchema = /*#__PURE__*/ Schema.Struct({
  x: number,
  y: number,
  rotate: number,
  scale: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Union([Schema.Finite, pair])),
  skew: /*#__PURE__*/ Schema.optional(pair),
  origin: /*#__PURE__*/ Schema.optional(
    /*#__PURE__*/ Schema.Union([
      /*#__PURE__*/ Schema.Literals([
        "center",
        "top-left",
        "top",
        "top-right",
        "left",
        "right",
        "bottom-left",
        "bottom",
        "bottom-right"
      ]),
      pair,
      /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
    ])
  )
})

/**
 * A moment of an `Animate`, relative to how the target is drawn: posed (`Scene.Pose`, about the target's box), at a
 * share of its opacity, blurred by px, its open lines drawn to a share of their length. `at` is its share of the
 * step (spread evenly when not given); `curve` is the curve from the moment before.
 */
const KeyframeSchema = /*#__PURE__*/ Schema.Struct({
  at: number,
  pose: /*#__PURE__*/ Schema.optional(PoseSchema),
  opacity: number,
  blur: number,
  trim: number,
  curve
})

/**
 * A moment's stress that ends where it began: a beat of scale (`pulse`), a shake from side to side, a bob up and down
 * (`float`, the length of a hold), a lean and back (`tilt`), or the targets lifted while the rest dims (`highlight`).
 */
const EmphasisName = /*#__PURE__*/ Schema.Literals(["pulse", "shake", "float", "tilt", "highlight"])
export type EmphasisName = typeof EmphasisName.Type

/** The fields of a step on targets, with its own. */
const on = <const F extends Schema.Struct.Fields>(own: F) => ({ start, targets: Targets, duration: Ms, ...own })
/** The fields of a step that writes a channel of its targets, with how it meets earlier ones. */
const writing = <const F extends Schema.Struct.Fields>(own: F) =>
  on({ curve, stagger, composite: Schema.optional(Composite), overwrite: Schema.optional(Overwrite), ...own })
const entering = /*#__PURE__*/ writing({ preset: /*#__PURE__*/ Schema.optional(Look.PresetSchema) })

/** The steps a file or a model can write, but for steps of steps. They play on whatever scene is showing. */
const Leaves = /*#__PURE__*/ Schema.TaggedUnion({
  /**
   * A scene shown, by `transition` from the one before. It starts a fresh camera: a camera before it eases back to the
   * whole scene over the transition, unless `preserveCamera` keeps it framing.
   */
  Show: {
    start,
    scene: Scene.Schema,
    transition: /*#__PURE__*/ Schema.optional(
      /*#__PURE__*/ Schema.Struct({
        duration: /*#__PURE__*/ Schema.optional(Ms),
        curve,
        stagger: /*#__PURE__*/ Schema.optional(Ms)
      })
    ),
    preserveCamera: flag
  },
  Hold: { start, duration: Ms },
  /** A time `AtLabel` names. */
  Label: { start, name: Schema.String },
  /**
   * Targets appear on the layout already drawn, hidden until then: by `preset` (the timeline's `reveal`, else `draw`:
   * lines grow from their start and the rest fades in), along `curve` (the preset's unless given).
   */
  Reveal: entering,
  /** A reveal read backward: the targets leave by the preset, and stay gone. */
  Hide: entering,
  /**
   * Targets moved, faded, blurred or drawn through keyframes, from how they are drawn or how one it replaces has them;
   * the last holds after, and one that comes when it is over adds to it unless told to replace it (`composite`).
   * `curve` goes between keyframes that give none (`ease-in-out` unless given).
   */
  Animate: /*#__PURE__*/ writing({ keyframes: /*#__PURE__*/ Schema.Array(KeyframeSchema) }),
  /** Targets stressed and back (`amount` scales how much, 1 unless given). */
  Emphasis: /*#__PURE__*/ on({ preset: EmphasisName, amount: number, stagger }),
  /** A flash of light travelling along each target's outline: `width` a share of it (0.2). */
  PassingFlash: /*#__PURE__*/ on({ width: number, color }),
  /** A frame drawn around the targets, `padding` px off (8), and taken away again. */
  Circumscribe: /*#__PURE__*/ on({
    color,
    padding: number,
    shape: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Literals(["rect", "ellipse"]))
  }),
  /** The targets lifted and everything else dimmed to `dimOpacity` (0.3), and back. */
  Spotlight: /*#__PURE__*/ on({ dimOpacity: number }),
  /**
   * A camera that frames its targets, a box of the scene, `"all"` it draws, or the whole scene as held (`"home"`),
   * `padding` px around (24 unless given), into the timeline's viewport's safe box (the scene without one), its zoom
   * kept from `minZoom` to `maxZoom`, turned `rotate` degrees clockwise. It keeps its frame until the next.
   */
  Camera: {
    start,
    duration: Ms,
    frame: /*#__PURE__*/ Schema.Union([
      /*#__PURE__*/ Schema.Literals(["all", "home"]),
      /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite }),
      Targets
    ]),
    padding: number,
    curve,
    minZoom: number,
    maxZoom: number,
    rotate: number,
    /** Whether it keeps framing its targets as they move (each frame), not only where they are as it starts. */
    follow: flag,
    /** How it flies there: `Camera.interpolate`'s van Wijk–Nuij or log-zoom path; the boxes mixed when none. */
    mode: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Literals(["van-wijk-nuij", "log-zoom"])),
    /** How far a van Wijk–Nuij flight zooms out to pan: its ρ (1.42). */
    rho: number
  }
})
type LeafSpec = typeof Leaves.Type
export type KeyframeSpec = typeof KeyframeSchema.Type

/** A keyframe in code: along a curve itself or one as data. */
export interface Keyframe extends Omit<KeyframeSpec, "pose" | "curve"> {
  readonly pose?: Scene.Pose | undefined
  readonly curve?: Curve | undefined
}

/** How targets or steps take turns, in code: ms apart, or in an order, along a curve itself or one as data. */
export type Stagger =
  | number
  | Omit<Exclude<typeof StaggerSchema.Type, number>, "curve"> & { readonly curve?: Curve | undefined }

/** What a step says in code where data says less: a curve itself, any of a transition's options. */
interface InCode {
  readonly curve: Curve | undefined
  readonly stagger: Stagger | undefined
  readonly keyframes: ReadonlyArray<Keyframe>
  readonly transition: TransitionOptions | undefined
}
type Coded<S> = S extends unknown ? { readonly [K in keyof S]: K extends keyof InCode ? InCode[K] : S[K] } : never

/** A step code alone can write. */
interface Code {
  readonly start?: Start | undefined
  readonly duration: number
}

/**
 * Targets (the character) moving at even speed through named scene points, along any outline (a drawn
 * line's, `Scene.outline`) or over `Scene.surfaces`, each with its middle on the way, a part or a group as one thing;
 * `from` and `to` trim the path to shares of its length.
 */
interface Along extends Code {
  readonly _tag: "Along"
  readonly targets: Targets
  readonly through: ReadonlyArray<string> | Scene.Outline
  readonly from?: number | undefined
  readonly to?: number | undefined
  readonly composite?: Composite | undefined
  readonly overwrite?: Overwrite | undefined
}

/** What an overlay draws at a time: marks, or a scene, whose groups, palette and defs are drawn with its marks. */
export type Drawn = Scene.Scene | ReadonlyArray<Scene.Mark>

/** What the caller draws over the scene, ms into the step; `reduced` is its form for less motion. */
interface Overlay extends Code {
  readonly _tag: "Overlay"
  readonly at: (t: number) => Drawn
  readonly reduced?: ((t: number) => Drawn) | undefined
  /** What made it (`fromSignal`, `visualSignal`), for its id; `overlay` unless given. */
  readonly name?: string | undefined
  /** A scene its timeline's manifest reads. */
  readonly reads?: Scene.Scene | undefined
  /** `false` when its frames need nothing `reads` doesn't hold, so its timeline's manifest is static. */
  readonly dynamic?: boolean | undefined
}

/** Steps that start together, or take turns by `stagger`, unless one says otherwise; it ends with the last of them. */
interface Parallel<S, T> {
  readonly _tag: "Parallel"
  /** Gives the group a place of its own beside its steps': a window (`Motion.windows`) and a player's `Started`. */
  readonly name?: string | undefined
  readonly start?: Start | undefined
  readonly steps: ReadonlyArray<S>
  readonly stagger?: T | undefined
}

/** Steps one after another; it ends with the last of them. */
interface Sequence<S> {
  readonly _tag: "Sequence"
  /** As a parallel's. */
  readonly name?: string | undefined
  readonly start?: Start | undefined
  readonly steps: ReadonlyArray<S>
}

/** A step that is not a parallel or a sequence. */
export type Leaf = Coded<LeafSpec> | Along | Overlay

/**
 * One step of a timeline. Targets name marks by id, parts by key, or groups by id (all a group holds). Reveals,
 * hides, animations and emphasis play on whatever scene is showing.
 */
export type Step = Leaf | Parallel<Step, Stagger> | Sequence<Step>

/** A step as a file or a model writes it: each is a `Step` as it is. */
export type StepSpec = LeafSpec | Parallel<StepSpec, typeof StaggerSchema.Type> | Sequence<StepSpec>

/** The step of a tag. */
export type Of<T extends Step["_tag"]> = Extract<Step, { readonly _tag: T }>

/** Every step in one union, a group's beside the others: told apart by tag, so a fault in a group's step is told there. */
const stepSchema = (): Schema.Codec<StepSpec, unknown> =>
  Schema.Union([
    ...Record.values(Leaves.cases),
    Schema.TaggedStruct("Parallel", {
      name,
      start,
      steps: Schema.Array(Schema.suspend(() => StepSchema)),
      stagger
    }),
    Schema.TaggedStruct("Sequence", {
      name,
      start,
      steps: Schema.Array(Schema.suspend(() => StepSchema))
    })
  ])
const StepSchema = /*#__PURE__*/ stepSchema()

/** A timeline as data: its steps, its viewport and its narration. */
export interface Spec {
  readonly steps: ReadonlyArray<StepSpec>
  readonly viewport?: Viewport.Viewport | undefined
  readonly narration?: Cues.Narration | undefined
}

/**
 * An object's Schema that refuses a key it has no field for, at any depth, whoever reads it. For Effect that is an
 * option of the reader's, and a key it drops is gone before a check sees it: so this check is of the input, read again
 * with that option. The fields stay the nodes they are, so a JSON Schema writes a recursive one once.
 */
const closed = <A>(
  schema: Schema.Codec<A, unknown> & { readonly ast: SchemaAST.Objects }
): Schema.Codec<A, unknown> => {
  const { annotations, checks, context, encoding, indexSignatures, propertySignatures } = schema.ast
  const read = Schema.decodeUnknownResult(schema)
  const noOther = Schema.makeFilter((input: unknown, _, options) => {
    if (options.onExcessProperty === "error") return undefined
    const strict = read(input, { ...options, onExcessProperty: "error" })
    return Result.isFailure(strict) ? strict.failure.issue : undefined
  })
  return Schema.make(
    new SchemaAST.Objects(propertySignatures, indexSignatures, annotations, checks, encoding, context, [noOther])
  )
}

/**
 * A timeline as data, checked on decode: its steps, its viewport and narration (for a model to write, a file to keep, a
 * test to round-trip). `Motion.fromSpec` plays one. A key no step has is refused by its name, whoever reads the spec: a
 * misspelt one, or an older version's, would else be left out and the step play without it.
 */
export const SpecSchema: Schema.Codec<Spec, unknown> = /*#__PURE__*/ closed(
  /*#__PURE__*/ Schema.Struct({
    steps: /*#__PURE__*/ Schema.Array(StepSchema),
    viewport: /*#__PURE__*/ Schema.optional(Viewport.Schema),
    narration: /*#__PURE__*/ Schema.optional(
      /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({ line: Cues.Line, word: Schema.String, time: Ms }))
    )
  })
)

/** The steps, told apart by tag: take a guard once, where it is used (`isStep("Show")`). */
const { $is: stepIs, $match: stepMatch } = /*#__PURE__*/ Data.taggedEnum<Step>()
export const isStep: Data.TaggedEnum.Constructor<Step>["$is"] = stepIs
export const matchStep: Data.TaggedEnum.Constructor<Step>["$match"] = stepMatch

/** Whether a step holds steps: a parallel or a sequence. */
export const isGroup = (step: Step): step is Of<"Parallel" | "Sequence"> => "steps" in step

/** A timeline given to another as one step, with what it was built with: its narration is said from where it starts. */
export interface Given extends Parallel<Step, Stagger> {
  readonly options: TimelineOptions
}

/** Whether a step is a timeline with presets or a narration of its own. */
export const isGiven = (step: Step): step is Given => "options" in step

// ── Timelines ───────────────────────────────────────────────────────────────────────────────────────

/** The brand every timeline carries. */
export const TimelineTypeId = "~effect-diagram/motion/Timeline" as const
export type TimelineTypeId = typeof TimelineTypeId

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
  /** The steps it plays, as they were given. */
  readonly steps: ReadonlyArray<Step>
  /** The fixed viewport every scene takes, when the timeline was given one. */
  readonly viewport?: Viewport.Viewport | undefined
  /** Its labels and their times in ms. */
  readonly labels: ReadonlyMap<string, number>
  /** What placing its steps found: steps that overlap on a channel without saying how, starts that name nothing. */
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
  readonly narration?: Cues.Narration | undefined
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
  /**
   * The id of the step active at or responsible for this finding, if any: the one that names what nothing has; for a
   * problem the frames show, the step at work as it first shows, one acting on the mark before a camera's, and a
   * camera's before the show's. The ids are `Motion.windows`'; a film's findings have none.
   */
  readonly clipId?: string | undefined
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
 * A step made by a constructor (`Pipeable`, `Inspectable`). Iterable, as an Effect is: `yield* clip` in a `Motion.gen`
 * body places it (it yields itself, once, and gives nothing back).
 */
export interface Clip extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [ClipTypeId]: ClipTypeId
  /** The step it is. */
  readonly step: Step
  /** Its name: what it is (`reveal`, `passingFlash`, `label:<name>`...); placed, its id is `<n>:<name>`. */
  readonly id: string
  /** Its length in ms, alone (a `show` that is a timeline's first lasts no time there). */
  readonly durationMs: number
  /** The clip itself, once: what `yield*` hands a `Motion.gen` body's timeline. */
  readonly [Symbol.iterator]: () => Generator<Clip, void, unknown>
}

// ── Shared kit ──────────────────────────────────────────────────────────────────────────────────────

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

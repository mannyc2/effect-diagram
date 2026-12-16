/**
 * Clips (spec 03 §3.5): what a clip is (a piece of motion with no place yet), its targets and the names they give
 * on a scene, and the groups clips make (`all`, `seq`, `stagger`), labels and clips with a place of their own.
 * `clip.ts` compiles them.
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import type * as Position from "../../Position.ts"
import type * as Motion from "./motionTypes.ts"
import { delays } from "./presets.ts"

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
export type Anchor = Position.Position | { readonly _tag: "Cue"; readonly word: string; readonly offsetMs: number }

/** A step as a clip builds it once it knows its target's names, the scene showing then, and its own id. */
type Build = (names: ReadonlyArray<string>, scene: Scene.Scene, id: string) => Motion.Step

/** What a clip writes: a channel of each target, how it meets earlier writes and what it cuts of them. */
export interface Writes {
  readonly channels: ReadonlyArray<string>
  readonly composite: Motion.Composite
  readonly overwrite: Motion.Overwrite
}

type Body =
  | {
    readonly _tag: "Step"
    readonly target: Target | undefined
    readonly build: Build
    readonly writes: Writes | undefined
    /**
     * Whether its frames draw marks only known as they are drawn (asked once a manifest is, when a function); and a
     * scene its manifest should read.
     */
    readonly dynamic: boolean | (() => boolean)
    readonly scene: (() => Scene.Scene) | undefined
  }
  | { readonly _tag: "All" | "Seq"; readonly clips: ReadonlyArray<Impl> }
  | { readonly _tag: "Stagger"; readonly clips: ReadonlyArray<Impl>; readonly delays: ReadonlyArray<number> }
  | { readonly _tag: "Label"; readonly name: string }
  | { readonly _tag: "At"; readonly clip: Impl; readonly anchor: Anchor }
  | { readonly _tag: "Steps"; readonly steps: ReadonlyArray<Motion.Step> }

export interface Impl extends Clip {
  readonly body: Body
}

const json = (c: Impl): Record<string, unknown> => ({
  _id: "Clip",
  id: c.id,
  durationMs: c.durationMs,
  body: c.body._tag
})

const ClipProto = {
  [ClipTypeId]: ClipTypeId,
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  },
  toJSON(this: Impl) {
    return json(this)
  },
  toString(this: Impl) {
    return Inspectable.toStringUnknown(json(this))
  },
  [Inspectable.NodeInspectSymbol](this: Impl) {
    return json(this)
  },
  *[Symbol.iterator](this: Impl): Generator<Clip, void, unknown> {
    yield this
  }
}

const make = (id: string, durationMs: number, body: Body): Impl =>
  Object.assign(Object.create(ClipProto), { id, durationMs: Math.max(0, durationMs), body })

/** Whether a value is a clip. Total: any value may be asked. */
export const isClip = (u: unknown): u is Clip => Predicate.hasProperty(u, ClipTypeId) && u[ClipTypeId] === ClipTypeId

// oxlint-disable-next-line typescript/consistent-type-assertions -- every clip is made by `make`, so is an Impl
export const implOf = (c: Clip): Impl => c as Impl

export const ms = (input: Duration.Input, kind: Units.DurationKind = "clip"): number => Units.millisUnsafe(input, kind)

/** A step clip of `durationMs`, acting on `target`. */
export const step = (
  id: string,
  durationMs: number,
  target: Target | undefined,
  build: Build,
  writes?: Writes,
  hints?: { readonly dynamic?: boolean | (() => boolean); readonly scene?: () => Scene.Scene }
): Impl =>
  make(id, durationMs, {
    _tag: "Step",
    target,
    build,
    writes,
    dynamic: hints?.dynamic ?? false,
    scene: hints?.scene
  })

// ── Targets ─────────────────────────────────────────────────────────────────────

const isVisualRef = (u: unknown): u is Visual.Ref => Predicate.hasProperty(u, Visual.RefTypeId)
const isMany = (t: Target): t is ReadonlyArray<Visual.Ref | Part.Ref | string> => Array.isArray(t)
const isPartRef = (u: unknown): u is Part.Ref =>
  Predicate.hasProperty(u, "collection") && Predicate.hasProperty(u, "id") && Predicate.isString(u.id)

/** A selection's marks on a scene: by id, role, class and collection (its model's `where` and `type` need a model). */
const selected = (select: Part.Select, scene: Scene.Scene): ReadonlyArray<string> =>
  Array.map(
    Array.filter(scene.marks, (m) =>
      (select.ids === undefined || select.ids.includes(m.id) ||
        (m.part !== undefined && select.ids.includes(m.part))) &&
      (select.role === undefined || m.role === select.role) &&
      (select.class === undefined || m.class === select.class) &&
      (select.collection === undefined || String.startsWith(`${select.collection}/`)(m.part ?? m.id))),
    (m) => m.id
  )

/** The names a target gives on a scene: ids of marks, parts and groups, as steps name them. */
export const namesOf = (target: Target | undefined, scene: Scene.Scene): ReadonlyArray<string> => {
  if (target === undefined) return []
  if (Predicate.isString(target)) return [target]
  if (isMany(target)) return Array.dedupe(Array.flatMap(target, (t) => namesOf(t, scene)))
  if (isVisualRef(target)) return [target.id]
  if (isPartRef(target)) return [`${target.collection}/${target.id}`]
  return selected(target, scene)
}

// ── Groups ──────────────────────────────────────────────────────────────────────

/** Clips that start together; it ends with the last. */
export const all = (clips: ReadonlyArray<Clip>): Clip =>
  make("all", Math.max(0, ...Array.map(clips, (c) => c.durationMs)), { _tag: "All", clips: Array.map(clips, implOf) })

/** Clips one after another; it ends with the last. */
export const seq = (clips: ReadonlyArray<Clip>): Clip =>
  make("seq", Array.reduce(clips, 0, (n, c) => n + c.durationMs), { _tag: "Seq", clips: Array.map(clips, implOf) })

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

/** Clips taking turns: each starting `each` ms (or `lagRatio` of their mean length) after the one before. */
export const stagger = (clips: ReadonlyArray<Clip>, options: StaggerOptions): Clip => {
  const mean = Option.getOrElse(
    Number.divide(Number.sumAll(Array.map(clips, (c) => c.durationMs)), clips.length),
    () => 0
  )
  const each = options.lagRatio !== undefined ? Math.max(0, options.lagRatio) * mean : ms(options.each)
  const ds = delays(clips.length, {
    each,
    ...(options.from === undefined ? {} : { from: options.from }),
    ...(options.curve === undefined ? {} : { easing: options.curve }),
    ...(options.seed === undefined ? {} : { seed: options.seed })
  })
  const end = Math.max(0, ...Array.map(clips, (c, i) => (ds[i] ?? 0) + c.durationMs))
  return make("stagger", end, { _tag: "Stagger", clips: Array.map(clips, implOf), delays: ds })
}

/** A label at a clip's place: a time `atLabel` can name. */
export const labelClip = (name: string): Clip => make(`label:${name}`, 0, { _tag: "Label", name })

/** A clip with a place of its own, which wins over the place it is added at. */
export const anchored = (clip: Clip, anchor: Anchor): Clip =>
  make(clip.id, clip.durationMs, { _tag: "At", clip: implOf(clip), anchor })

/** A timeline's steps as one clip, their times counted from where it is placed. */
export const stepsClip = (tl: Motion.Timeline): Impl =>
  make("timeline", tl.durationMs, { _tag: "Steps", steps: tl.steps })

/** A timeline or a clip as a clip. */
export const clipOf = (u: Clip | Motion.Timeline): Clip => (isClip(u) ? u : stepsClip(u))

/** A timeline's clips, each with its place and how it writes over earlier ones, and what the timeline is built with. */
export interface Spec {
  readonly entries: ReadonlyArray<{
    readonly clip: Clip
    readonly position: Anchor | undefined
    readonly composite?: Motion.Composite | undefined
    readonly overwrite?: Motion.Overwrite | undefined
  }>
  readonly options: Motion.TimelineOptions
  readonly fade?: number | undefined
}

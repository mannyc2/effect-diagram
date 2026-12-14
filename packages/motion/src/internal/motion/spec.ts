/**
 * A timeline as data (`Motion.SpecSchema`): its clips by kind, each with its place, for a model to write, a file to
 * keep and a test to round-trip. It holds what is data (scenes, targets by id, times in ms, presets and curves by
 * name); clips made of functions (overlays, signals) have no spec. `fromSpec` compiles one as the clip constructors do.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import { type Position, PositionSchema } from "../../Position.ts"
import * as Clips from "./clip.ts"
import type * as Motion from "./motionTypes.ts"

/** Targets as data: ids of marks, parts or groups. */
export type TargetSpec = string | ReadonlyArray<string>

/** A clip as data. */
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

/** A timeline as data: its clips with their places, its viewport and its narration. */
export interface Spec {
  readonly clips: ReadonlyArray<{ readonly clip: ClipSpec; readonly position?: Position | undefined }>
  readonly viewport?: Viewport.Viewport | undefined
  readonly narration?: ReadonlyArray<{ readonly word: string; readonly time: number }> | undefined
}

const Target: Schema.Codec<TargetSpec> = /*#__PURE__*/ Schema.Union([
  Schema.String,
  /*#__PURE__*/ Schema.Array(Schema.String)
])
const Ms = Schema.Finite
const opt = <S extends Schema.Top>(s: S) => Schema.optionalKey(s)

const Keyframe: Schema.Codec<KeyframeSpec> = /*#__PURE__*/ Schema.Struct({
  at: /*#__PURE__*/ opt(Schema.Finite),
  pose: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Struct({
    x: /*#__PURE__*/ opt(Schema.Finite),
    y: /*#__PURE__*/ opt(Schema.Finite),
    rotate: /*#__PURE__*/ opt(Schema.Finite),
    scale: /*#__PURE__*/ opt(Schema.Finite)
  })),
  opacity: /*#__PURE__*/ opt(Schema.Finite),
  blur: /*#__PURE__*/ opt(Schema.Finite),
  trim: /*#__PURE__*/ opt(Schema.Finite)
})

const Clip: Schema.Codec<ClipSpec, unknown> = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.TaggedStruct("Show", {
    scene: Scene.Schema,
    duration: /*#__PURE__*/ opt(Ms),
    preserveCamera: /*#__PURE__*/ opt(Schema.Boolean)
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Hold", { duration: Ms }),
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literals(["Reveal", "Hide"]),
    target: Target,
    duration: Ms,
    preset: /*#__PURE__*/ opt(Schema.String),
    stagger: /*#__PURE__*/ opt(Ms)
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Animate", {
    target: Target,
    keyframes: /*#__PURE__*/ Schema.Array(Keyframe),
    duration: Ms,
    composite: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Literals(["replace", "add", "accumulate"])),
    overwrite: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Literals(["none", "auto", "all"]))
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Emphasis", {
    target: Target,
    preset: /*#__PURE__*/ Schema.Literals(["pulse", "shake", "float", "tilt", "highlight"]),
    duration: Ms,
    amount: /*#__PURE__*/ opt(Schema.Finite)
  }),
  /*#__PURE__*/ Schema.TaggedStruct("PassingFlash", { target: Target, duration: Ms }),
  /*#__PURE__*/ Schema.TaggedStruct("Circumscribe", { target: Target, duration: Ms }),
  /*#__PURE__*/ Schema.TaggedStruct("Spotlight", { target: Target, duration: Ms }),
  /*#__PURE__*/ Schema.TaggedStruct("Camera", {
    focus: /*#__PURE__*/ opt(Target),
    zoom: /*#__PURE__*/ opt(Schema.Finite),
    mode: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Literals(["van-wijk-nuij", "log-zoom"])),
    rho: /*#__PURE__*/ opt(Schema.Finite),
    duration: Ms
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Label", { name: Schema.String }),
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literals(["All", "Seq"]),
    clips: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.suspend((): Schema.Codec<ClipSpec, unknown> => Clip))
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Stagger", {
    clips: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.suspend((): Schema.Codec<ClipSpec, unknown> => Clip)),
    each: Ms
  })
])

/** A timeline as data, checked on decode. */
export const SpecSchema: Schema.Codec<Spec, unknown> = /*#__PURE__*/ Schema.Struct({
  clips: /*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({ clip: Clip, position: /*#__PURE__*/ opt(PositionSchema) })
  ),
  viewport: /*#__PURE__*/ opt(Viewport.Schema),
  narration: /*#__PURE__*/ opt(
    /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({ word: Schema.String, time: Schema.Finite }))
  )
})

type Aimed = Extract<
  ClipSpec,
  { readonly _tag: "Reveal" | "Hide" | "Animate" | "Emphasis" | "PassingFlash" | "Circumscribe" | "Spotlight" }
>

/** A spec of a clip aimed at a target as the clip it describes. */
const aimedOf = (c: Aimed): Clips.Clip => {
  switch (c._tag) {
    case "Reveal":
    case "Hide":
      return (c._tag === "Reveal" ? Clips.reveal : Clips.hide)(c.target, {
        duration: c.duration,
        ...(c.preset === undefined ? {} : { preset: c.preset }),
        ...(c.stagger === undefined ? {} : { stagger: c.stagger })
      })
    case "Animate":
      return Clips.animate(c.target, c.keyframes, {
        duration: c.duration,
        ...(c.composite === undefined ? {} : { composite: c.composite }),
        ...(c.overwrite === undefined ? {} : { overwrite: c.overwrite })
      })
    case "Emphasis":
      return Clips.emphasis(c.target, c.preset, {
        duration: c.duration,
        ...(c.amount === undefined ? {} : { amount: c.amount })
      })
    case "PassingFlash":
      return Clips.passingFlash(c.target, { duration: c.duration })
    case "Circumscribe":
      return Clips.circumscribe(c.target, { duration: c.duration })
    case "Spotlight":
      return Clips.spotlight(c.target, { duration: c.duration })
  }
}

/** A clip spec as the clip it describes. */
export const clipOfSpec = (c: ClipSpec): Clips.Clip => {
  switch (c._tag) {
    case "Show":
      return Clips.show(c.scene, {
        ...(c.duration === undefined ? {} : { duration: c.duration }),
        ...(c.preserveCamera === undefined ? {} : { preserveCamera: c.preserveCamera })
      })
    case "Hold":
      return Clips.hold(c.duration)
    case "Camera":
      return Clips.camera({
        duration: c.duration,
        ...(c.focus === undefined ? {} : { focus: c.focus }),
        ...(c.zoom === undefined ? {} : { zoom: c.zoom }),
        ...(c.mode === undefined ? {} : { mode: c.mode }),
        ...(c.rho === undefined ? {} : { rho: c.rho })
      })
    case "Label":
      return Clips.labelClip(c.name)
    case "All":
      return Clips.all(Array.map(c.clips, clipOfSpec))
    case "Seq":
      return Clips.seq(Array.map(c.clips, clipOfSpec))
    case "Stagger":
      return Clips.stagger(Array.map(c.clips, clipOfSpec), { each: c.each })
    default:
      return aimedOf(c)
  }
}

/** A timeline from its spec, compiled as the clip constructors compile. */
export const fromSpec = (spec: Spec): Motion.Timeline =>
  Clips.compile({
    entries: Array.map(spec.clips, (e) => ({ clip: clipOfSpec(e.clip), position: e.position })),
    options: {
      ...(spec.viewport === undefined ? {} : { viewport: spec.viewport }),
      ...(spec.narration === undefined ? {} : { narration: spec.narration })
    }
  })

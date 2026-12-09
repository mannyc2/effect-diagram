/**
 * The words a look's motion is written in: the curves a value moves along and the presets a part enters and leaves
 * by, with their Schemas. They sit with the look because a look names its own (`Look.motion`); `Motion` reads them.
 * Each Schema is one marked call, so a page that reads only some of them ships only those.
 */
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import type * as Scene from "../scene/sceneTypes.ts"

/**
 * Curves by name: CSS's (`linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`); `spring`, critically damped, which
 * never passes its end; springs with character (`snappy` lands quick and firm, `bouncy` overshoots and rings,
 * `gentle` settles slowly); `overshoot`, which passes its end once and comes back; and `anticipate`, which pulls
 * back before it goes.
 */
export type CurveName =
  | "linear"
  | "ease"
  | "ease-in"
  | "ease-out"
  | "ease-in-out"
  | "spring"
  | "snappy"
  | "bouncy"
  | "gentle"
  | "overshoot"
  | "anticipate"

/**
 * How a value moves from where it was to where it goes: a share of the time in, a share of the way out. Besides the
 * names, a cubic Bezier as CSS writes one (x in 0 to 1); a spring in real time, its natural `frequency` in Hz and its
 * `damping` ratio (under 1 it overshoots), what is left of it at the end taken out so it lands; and `count` steps as
 * CSS's `steps()` takes them. A curve may run past its end or before its start: places and sizes follow it, opacity
 * stays from 0 to 1.
 */
export type Curve =
  | CurveName
  | { readonly _tag: "Bezier"; readonly points: readonly [x1: number, y1: number, x2: number, y2: number] }
  | {
    readonly _tag: "Spring"
    readonly frequency: number
    readonly damping: number
    /** Its speed at the start, in shares of the way per second: it is already moving. */
    readonly velocity?: number | undefined
  }
  | { readonly _tag: "Steps"; readonly count: number; readonly jump?: "start" | "end" | "none" | "both" | undefined }

/** A side of a box, or the way something moves toward it. */
export type Direction = "left" | "right" | "up" | "down"

/**
 * How a part enters, as data: where it starts from, relative to where it is drawn (a reveal moves it from there to
 * its place; a hide, read backward, from its place to there). `from` poses it about its box (moved by `x`, `y`;
 * scaled, turned and skewed about `origin`); `opacity` is its opacity at the start (0 unless given); `blur` blurs it
 * by that many px at the start; `wipe` uncovers it moving that way; `draw` grows its open lines from their start.
 * `fade` is the share of the time its opacity takes (all of it unless given: a pop is seen at once, then settles).
 * With `alternate`, every other target turns and moves the other way.
 */
export interface PosePreset {
  readonly _tag: "Pose"
  readonly from?: Scene.Pose | undefined
  readonly opacity?: number | undefined
  readonly blur?: number | undefined
  readonly wipe?: Direction | undefined
  readonly draw?: boolean | undefined
  readonly easing?: Curve | undefined
  readonly fade?: number | undefined
  readonly alternate?: boolean | undefined
}

/** The presets every timeline knows (`Motion.builtinPresets` holds them as `PosePreset`s). */
export type PresetName =
  | "fade"
  | "draw"
  | "pop"
  | "slap"
  | "stamp"
  | "rise"
  | "drop"
  | "slide"
  | "flip"
  | "wipe"
  | "unroll"

/** A preset by name (a built-in one, or one `Motion.register` or the timeline's `presets` gives), or as data. */
// oxlint-disable-next-line typescript/no-empty-object-type -- `string & {}` keeps the names offered while any string is taken
export type Preset = PresetName | (string & {}) | PosePreset

/** A finite number from `min` to `max`. */
const within = (min: number, max: number) =>
  Schema.Finite.check(Schema.makeFilter((n: number) => Number.between(n, { minimum: min, maximum: max }), {
    expected: `from ${min} to ${max}`,
    toJsonSchema: () => ({ minimum: min, maximum: max }),
    arbitraryConstraint: { minimum: min, maximum: max, order: Order.Number }
  }))

/** The curve names, in the docs' order. */
export const CURVES: ReadonlyArray<CurveName> = [
  "linear",
  "ease",
  "ease-in",
  "ease-out",
  "ease-in-out",
  "spring",
  "snappy",
  "bouncy",
  "gentle",
  "overshoot",
  "anticipate"
]

/** A curve: a name, a Bezier, a spring or steps. */
// dprint-ignore: the fields of each curve, a few per line
export const Curve: Schema.Codec<Curve> = /*#__PURE__*/ (() => {
  const opt = Schema.optionalKey
  return Schema.Union([
    Schema.Literals(CURVES),
    Schema.TaggedStruct("Bezier", { points: Schema.Tuple([within(0, 1), within(-4, 4), within(0, 1), within(-4, 4)]) }),
    Schema.TaggedStruct("Spring", { frequency: within(0.05, 50), damping: within(0, 4), velocity: opt(within(-500, 500)) }),
    Schema.TaggedStruct("Steps", {
      count: within(1, 1000).check(Schema.isInt()), jump: opt(Schema.Literals(["start", "end", "none", "both"]))
    })
  ]).annotate({ identifier: "Curve" })
})()

/** A preset: a name, or a pose to enter from. */
// dprint-ignore: the fields of a pose, a few per line
export const Preset: Schema.Codec<Preset> = /*#__PURE__*/ (() => {
  const opt = Schema.optionalKey
  const [far, scale, share] = [within(-10_000, 10_000), within(-64, 64), within(0, 1)]
  const origin = Schema.Union([
    Schema.Literals(["center", "top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"]),
    Schema.Tuple([within(-4, 4), within(-4, 4)]), Schema.Struct({ x: far, y: far })
  ])
  const from = Schema.Struct({
    x: opt(far), y: opt(far), scale: opt(Schema.Union([scale, Schema.Tuple([scale, scale])])),
    rotate: opt(within(-3600, 3600)), skew: opt(Schema.Tuple([within(-89, 89), within(-89, 89)])), origin: opt(origin)
  })
  const pose = Schema.TaggedStruct("Pose", {
    from: opt(from), opacity: opt(share), blur: opt(within(0, 128)),
    wipe: opt(Schema.Literals(["left", "right", "up", "down"])), draw: opt(Schema.Boolean), easing: opt(Curve),
    fade: opt(share), alternate: opt(Schema.Boolean)
  })
  return Schema.Union([Schema.String, pose]).annotate({ identifier: "Preset" })
})()

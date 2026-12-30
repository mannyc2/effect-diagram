/**
 * What a target looks like at a moment of a step, relative to how it is drawn: entering or leaving by a preset,
 * through an animation's keyframes, or stressed by an emphasis; and when each of a step's targets takes its turn.
 * The built-in presets are data, as a user's are. Pure.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import { lerp } from "@effect-diagram/scene/Geometry"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import { constant } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { clamp01, curveOf, nonNeg } from "./curve.ts"
import type * as Motion from "./step.ts"

/** A target as it is at a moment, against how it is drawn: posed, at a share of its opacity, blurred, cut, drawn. */
export interface State {
  readonly pose: Scene.Pose | undefined
  readonly opacity: number
  readonly blur: number
  readonly wipe: { readonly direction: Look.Direction; readonly share: number } | undefined
  /** The share of its open lines drawn, when the moment draws them. */
  readonly trim: number | undefined
}

/** A target as it is drawn: what a step does to it is told against this. */
export const REST: State = { pose: undefined, opacity: 1, blur: 0, wipe: undefined, trim: undefined }

/** A preset made ready to play: its pose and its curve built once, and whether it moves anything (else it only fades or draws). */
export interface Entrance {
  readonly pose: (p: number) => Scene.Pose | undefined
  readonly opacity: number
  readonly blur: number
  readonly wipe: Look.Direction | undefined
  readonly draw: boolean
  readonly fade: number
  readonly ease: (x: number) => number
  readonly kinetic: boolean
}

/** The presets every timeline knows. */
export const BUILTIN: Readonly<Record<Look.PresetName, Look.PosePreset>> = {
  fade: { _tag: "Pose", easing: "linear" },
  draw: { _tag: "Pose", draw: true, easing: "linear" },
  pop: { _tag: "Pose", from: { scale: 0.6 }, easing: "bouncy", fade: 0.35 },
  slap: {
    _tag: "Pose",
    from: { scale: 1.45, rotate: 8, y: -24 },
    easing: { _tag: "Spring", frequency: 3.5, damping: 0.42, velocity: 4 },
    fade: 0.2,
    alternate: true
  },
  stamp: {
    _tag: "Pose",
    from: { scale: 1.6 },
    easing: { _tag: "Bezier", points: [0.68, -0.55, 0.265, 1.55] },
    fade: 0.15
  },
  rise: { _tag: "Pose", from: { y: 24 }, easing: "ease-out" },
  drop: { _tag: "Pose", from: { y: -24 }, easing: "ease-out" },
  slide: { _tag: "Pose", from: { x: -40 }, easing: "ease-out" },
  flip: { _tag: "Pose", from: { scale: [0, 1] }, easing: "ease-out", fade: 0.3 },
  wipe: { _tag: "Pose", wipe: "right", opacity: 1, easing: "ease-in-out" },
  unroll: { _tag: "Pose", from: { scale: [1, 0], origin: "top" }, easing: "ease-out", fade: 0.3 }
}

/** The preset a name gives: the timeline's own first, then the built-in ones; none for a name neither knows. */
export const presetOf = (
  name: string,
  own: Readonly<Record<string, Look.PosePreset>> | undefined
): Look.PosePreset | undefined => {
  const known: Readonly<Record<string, Look.PosePreset>> = BUILTIN
  const mine = own === undefined ? Option.none() : Record.get(own, name)
  return Option.getOrUndefined(Option.orElse(mine, () => Record.get(known, name)))
}

/** Whether a pose holds a target as it is drawn. */
export const still = ({ rotate, scale = 1, skew = [0, 0], x, y }: Scene.Pose): boolean =>
  Array.every([x, y, rotate, ...skew], (v) => (v ?? 0) === 0) && Array.every(Array.ensure(scale), (s) => s === 1)

/** Every other target turned and moved the other way. */
const mirrored = (pose: Scene.Pose): Scene.Pose => ({
  ...pose,
  ...(pose.x !== undefined && { x: -pose.x }),
  ...(pose.rotate !== undefined && { rotate: -pose.rotate }),
  ...(pose.skew !== undefined && { skew: [-pose.skew[0], -pose.skew[1]] })
})

/** A pose `p` of the way from one to another: past either when a curve runs past. */
const between = (from: Scene.Pose, to: Scene.Pose): (p: number) => Scene.Pose => {
  const mix = Morph.poses([from, to])
  return (p) => mix([1 - p, p])
}

/** A preset ready to play for the `index`th target of a step `duration` ms long, along `curve` when the step gives one. */
export const entrance = (
  p: Look.PosePreset,
  duration: number,
  index: number,
  curve: Motion.Curve | undefined
): Entrance => {
  const from = p.from !== undefined && p.alternate === true && index % 2 === 1 ? mirrored(p.from) : p.from
  const blur = nonNeg(p.blur, 0)
  return {
    pose: from === undefined ? () => undefined : between(from, {}),
    opacity: clamp01(p.opacity ?? 0),
    blur,
    wipe: p.wipe,
    draw: p.draw === true,
    fade: clamp01(p.fade ?? 1),
    ease: curveOf(curve ?? p.easing, duration),
    kinetic: !still(from ?? {}) || blur > 0 || p.wipe !== undefined
  }
}

/** The opacity a preset gives at `x` of its time: from its start opacity to as drawn over its `fade` share. */
export const alphaOf = (e: Entrance, x: number): number => lerp(e.opacity, 1, e.fade > 0 ? clamp01(x / e.fade) : 1)

/** A target `x` of the way through entering (0 hidden, 1 as drawn); a hide reads it from 1 down to 0. */
export const entering = (e: Entrance, x: number): State => {
  const p = e.ease(x)
  return {
    pose: e.pose(p),
    opacity: alphaOf(e, x),
    blur: Math.max(0, e.blur * (1 - p)),
    wipe: e.wipe === undefined ? undefined : { direction: e.wipe, share: clamp01(p) },
    trim: e.draw ? clamp01(p) : undefined
  }
}

const sides = (s: Scene.Pose["scale"]): readonly [number, number] => (typeof s === "number" ? [s, s] : s ?? [1, 1])

/** A pose held in another: moves and turns added, scales multiplied. Exact where both are about the middle of the box. */
const posedIn = (outer: Scene.Pose, inner: Scene.Pose): Scene.Pose => {
  const [ax, ay] = sides(outer.scale)
  const [bx, by] = sides(inner.scale)
  const [ak, al] = outer.skew ?? [0, 0]
  const [bk, bl] = inner.skew ?? [0, 0]
  return {
    x: (outer.x ?? 0) + (inner.x ?? 0),
    y: (outer.y ?? 0) + (inner.y ?? 0),
    rotate: (outer.rotate ?? 0) + (inner.rotate ?? 0),
    scale: [ax * bx, ay * by],
    skew: [ak + bk, al + bl],
    origin: outer.origin ?? inner.origin
  }
}

/** How a target looks held in one state inside another, as two animations of it that add up hold it. */
export const heldIn = (outer: State, inner: State): State => ({
  pose: outer.pose === undefined || inner.pose === undefined
    ? outer.pose ?? inner.pose
    : posedIn(outer.pose, inner.pose),
  opacity: outer.opacity * inner.opacity,
  blur: Math.hypot(outer.blur, inner.blur),
  wipe: outer.wipe ?? inner.wipe,
  trim: outer.trim === undefined || inner.trim === undefined ? outer.trim ?? inner.trim : outer.trim * inner.trim
})

/** What keyframes animate, in the order a step names them. */
export const KEYFRAME_CHANNELS = ["pose", "opacity", "blur", "trim"] as const
export type KeyframeChannel = (typeof KEYFRAME_CHANNELS)[number]

/** The channels some keyframes write. */
export const keyframeChannels = (frames: ReadonlyArray<Motion.Keyframe>): ReadonlyArray<KeyframeChannel> =>
  Array.filter(KEYFRAME_CHANNELS, (c) => Array.some(frames, (k) => k[c] !== undefined))

/**
 * One channel of an animation: its value at each keyframe (what one leaves out carried from the one before, by `next`),
 * and the way (`mix`) from the value before the `i`th to it. Before the first keyframe that gives it, it is what it
 * starts `from`; one no keyframe gives is at `rest`.
 */
const track = <A, B>(
  frames: ReadonlyArray<Motion.Keyframe>,
  rest: A,
  next: (before: A | undefined, k: Motion.Keyframe) => A | undefined,
  mix: (a: A, b: A) => (p: number) => B
): (i: number, p: number, from: A) => B => {
  const values = Array.scan(frames, undefined, next)
  const way = (i: number, from: A) => mix(values[i - 1] ?? from, values[i] ?? from)
  const ways = Array.map(values, (_, i) => way(i, rest))
  const given = values[frames.length] !== undefined
  return (i, p, from) => (given && from !== rest ? way(i, from) : ways[i] ?? way(i, rest))(p)
}

/** A pose that moves nothing. */
const STILL: Scene.Pose = {}

/**
 * An animation's keyframes made ready: from how the target is by then (`from`, as it is drawn unless given), or from the
 * first where it is at 0, through each, at its share of the step or spread evenly; the last holds after.
 */
export const keyframes = (
  frames: ReadonlyArray<Motion.Keyframe>,
  duration: number,
  curve: Motion.Curve | undefined
): (x: number, from?: () => State) => State => {
  const n = frames.length
  const first = frames[0]?.at === 0
  const spread = (i: number) => (first ? (n > 1 ? i / (n - 1) : 1) : (i + 1) / n)
  const ats = Array.scan(frames.entries(), 0, (before, [i, k]) => Math.max(before, clamp01(k.at ?? spread(i))))
  const eases = Array.map(frames, (k) => curveOf(k.curve ?? curve, duration))
  const pose = track(
    frames,
    STILL,
    (before: Scene.Pose | undefined, k) => (k.pose === undefined ? before : { ...before, ...k.pose }),
    between
  )
  const opacity = track(
    frames,
    REST.opacity,
    (before: number | undefined, k) => k.opacity ?? before,
    (a, b) => (p) => clamp01(lerp(a, b, clamp01(p)))
  )
  const blur = track(
    frames,
    REST.blur,
    (before: number | undefined, k) => k.blur ?? before,
    (a, b) => (p) => Math.max(0, lerp(a, b, p))
  )
  const trim = track(
    frames,
    1,
    (before: number | undefined, k) => k.trim ?? before,
    (a, b) => (p) => a === 1 && b === 1 ? undefined : clamp01(lerp(a, b, p))
  )
  return (x, from = constant(REST)) => {
    const i = Option.getOrElse(Array.findFirstIndex(ats, (at, j) => j > (first ? 1 : 0) && at >= x), () => n)
    const start = ats[i - 1] ?? 0
    const end = ats[i] ?? 0
    const p = end > start && x <= end ? (eases[i - 1] ?? clamp01)(clamp01((x - start) / (end - start))) : 1
    // At its last keyframe it is what that says, wherever it came from.
    const was = i === n && p === 1 ? REST : from()
    return {
      ...REST,
      pose: pose(i, p, was.pose ?? STILL),
      opacity: opacity(i, p, was.opacity),
      blur: blur(i, p, was.blur),
      trim: trim(i, p, was.trim ?? 1)
    }
  }
}

/** How much a highlight dims what it doesn't name, at amount 1 (a spotlight's amount is worked from it). */
export const HIGHLIGHT_DIM = 0.7

const smooth = (u: number) => u * u * (3 - 2 * u)
/** Up over the first fifth, held, down over the last. */
const envelope = (x: number) => smooth(clamp01(x / 0.2)) * smooth(clamp01((1 - x) / 0.2))

/**
 * An emphasis at `x` of a step `duration` ms long, `amount` times its usual size: the pose of its targets and how far
 * every other mark dims (a highlight's), by `most` at most.
 */
export const emphasis = (
  name: Motion.EmphasisName,
  duration: number,
  amount: number,
  most = 0.9
): (x: number) => { readonly pose: Scene.Pose; readonly dim: number } => {
  const times = (each: number) => Math.max(1, Math.round(duration / each))
  switch (name) {
    case "pulse": {
      const n = times(600)
      return (x) => ({ pose: { scale: 1 + 0.1 * amount * Math.abs(Math.sin(Math.PI * n * x)) }, dim: 0 })
    }
    case "shake": {
      const n = times(125)
      return (x) => ({ pose: { x: 6 * amount * Math.sin(2 * Math.PI * n * x) * (1 - x) }, dim: 0 })
    }
    case "float": {
      const n = times(1600)
      return (x) => ({ pose: { y: -8 * amount * Math.sin(2 * Math.PI * n * x) }, dim: 0 })
    }
    case "tilt":
      return (x) => ({ pose: { rotate: 6 * amount * Math.sin(Math.PI * x) }, dim: 0 })
    case "highlight":
      return (x) => {
        const e = envelope(x)
        return { pose: { scale: 1 + 0.06 * amount * e }, dim: Math.min(most, HIGHLIGHT_DIM * amount) * e }
      }
  }
}

/** A seeded shuffle's order (mulberry32): the same seed, the same order. */
const shuffled = (n: number, seed: number): ReadonlyArray<number> => {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = Array.makeBy(n, (i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const atJ = out[j] ?? j
    out[j] = out[i] ?? i
    out[i] = atJ
  }
  return out
}

/** How long each of `n` waits for its turn, in ms. */
export const delays = (n: number, stagger: Motion.Stagger | undefined): ReadonlyArray<number> => {
  const s = typeof stagger === "number" ? { each: stagger } : stagger
  const each = nonNeg(s?.each, 0)
  // Effect's makeBy makes one element for n under 1.
  if (n <= 0) return []
  if (s === undefined || n <= 1 || each === 0) return Array.makeBy(n, () => 0)
  const mid = (n - 1) / 2
  const from = s.from ?? "first"
  const order = from === "random" ? shuffled(n, Math.floor(nonNeg(s.seed, 0))) : []
  const raw = Array.makeBy(n, (i) => {
    const away = Math.abs(i - mid)
    return { first: i, last: n - 1 - i, center: away, edges: mid - away, random: order[i] ?? i }[from]
  })
  const least = Number.ReducerMin.combineAll(raw)
  const ranks = Array.map(raw, (r) => r - least)
  const most = Number.ReducerMax.combineAll(ranks)
  const spread = s.curve === undefined || most === 0 ? undefined : curveOf(s.curve, most * each)
  return Array.map(ranks, (r) => Math.max(0, spread === undefined ? r : most * spread(r / most)) * each)
}

// ── registry ─────────────────────────────────────────────────────────────────────────────────────────

/** Presets a host offers by name: what `Motion.register` adds, for players and the timelines built with them. */
export interface Registry {
  readonly presets: Readonly<Record<string, Look.PosePreset>>
}

/** Empty by default: the built-in presets need no registry. */
export class Presets extends /*#__PURE__*/ Context.Reference<Registry>("effect-diagram/Motion/Presets", {
  defaultValue: () => ({ presets: {} })
}) {}

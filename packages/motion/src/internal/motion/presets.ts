/**
 * What a target looks like at a moment of a step, relative to how it is drawn: entering or leaving by a preset,
 * through an animation's keyframes, or stressed by an emphasis; and when each of a step's targets takes its turn.
 * The built-in presets are data, as a user's are. Pure.
 */
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { type About, clamp01, curveOf, lerp, nonNeg, originAt } from "./curve.ts"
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

/** A preset made ready to play: its curve built once, and whether it moves anything (else it only fades or draws). */
export interface Entrance {
  readonly from: Scene.Pose | undefined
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

const still = (pose: Scene.Pose | undefined): boolean =>
  pose === undefined ||
  ((pose.x ?? 0) === 0 && (pose.y ?? 0) === 0 && (pose.rotate ?? 0) === 0 &&
    (pose.scale === undefined || pose.scale === 1 ||
      (typeof pose.scale !== "number" && Array.every(pose.scale, (s) => s === 1))) &&
    (pose.skew === undefined || Array.every(pose.skew, (k) => k === 0)))

/** Every other target turned and moved the other way. */
const mirrored = (pose: Scene.Pose): Scene.Pose => ({
  ...pose,
  ...(pose.x !== undefined && { x: -pose.x }),
  ...(pose.rotate !== undefined && { rotate: -pose.rotate }),
  ...(pose.skew !== undefined && { skew: [-pose.skew[0], -pose.skew[1]] })
})

/** A preset ready to play for the `index`th target of a step `duration` ms long, along `easing` when the step gives one. */
export const entrance = (
  p: Look.PosePreset,
  duration: number,
  index: number,
  easing: Motion.Curve | undefined
): Entrance => {
  const from = p.from !== undefined && p.alternate === true && index % 2 === 1 ? mirrored(p.from) : p.from
  const blur = nonNeg(p.blur, 0)
  return {
    from,
    opacity: clamp01(p.opacity ?? 0),
    blur,
    wipe: p.wipe,
    draw: p.draw === true,
    fade: clamp01(p.fade ?? 1),
    ease: curveOf(easing ?? p.easing, duration),
    kinetic: !still(from) || blur > 0 || p.wipe !== undefined
  }
}

/** A pose `p` of the way from `from` to as drawn: past its end when the curve runs past. */
const toward = (from: Scene.Pose | undefined, p: number): Scene.Pose | undefined => {
  if (from === undefined) return undefined
  const k = 1 - p
  const pair = (s: readonly [number, number]): readonly [number, number] => [lerp(s[0], 1, p), lerp(s[1], 1, p)]
  const scale = from.scale === undefined
    ? undefined
    : typeof from.scale === "number"
    ? lerp(from.scale, 1, p)
    : pair(from.scale)
  return {
    ...(from.x !== undefined && { x: from.x * k }),
    ...(from.y !== undefined && { y: from.y * k }),
    ...(scale !== undefined && { scale }),
    ...(from.rotate !== undefined && { rotate: from.rotate * k }),
    ...(from.skew !== undefined && { skew: [from.skew[0] * k, from.skew[1] * k] }),
    ...(from.origin !== undefined && { origin: from.origin })
  }
}

/** The opacity a preset gives at `x` of its time: from its start opacity to as drawn over its `fade` share. */
export const alphaOf = (e: Entrance, x: number): number => lerp(e.opacity, 1, e.fade > 0 ? clamp01(x / e.fade) : 1)

/** A target `x` of the way through entering (0 hidden, 1 as drawn); a hide reads it from 1 down to 0. */
export const entering = (e: Entrance, x: number): State => {
  const p = e.ease(x)
  return {
    pose: toward(e.from, p),
    opacity: alphaOf(e, x),
    blur: Math.max(0, e.blur * (1 - p)),
    wipe: e.wipe === undefined ? undefined : { direction: e.wipe, share: clamp01(p) },
    trim: e.draw ? clamp01(p) : undefined
  }
}

/** A target as drawn, entering nothing. */
const STILL: Entrance = {
  from: undefined,
  opacity: 1,
  blur: 0,
  wipe: undefined,
  draw: false,
  fade: 1,
  ease: clamp01,
  kinetic: false
}

/** Numbers of a keyframe, each carried from the one before when it gives none. */
interface Moment {
  readonly at: number
  readonly x: number
  readonly y: number
  readonly sx: number
  readonly sy: number
  readonly rotate: number
  readonly kx: number
  readonly ky: number
  readonly about: About
  readonly opacity: number
  readonly blur: number
  readonly trim: number
  readonly ease: (x: number) => number
}

const DRAWN: Omit<Moment, "at" | "ease"> = {
  x: 0,
  y: 0,
  sx: 1,
  sy: 1,
  rotate: 0,
  kx: 0,
  ky: 0,
  about: { origin: undefined, turns: false },
  opacity: 1,
  blur: 0,
  trim: 1
}

type Numbers = Omit<Moment, "at" | "ease">

/** A keyframe's pose as numbers, each carried from the moment before when it gives none. */
const poseOf = (p: Scene.Pose, before: Numbers) => {
  const s = p.scale
  const origin = p.origin ?? before.about.origin
  const [sx, sy] = s === undefined ? [before.sx, before.sy] : typeof s === "number" ? [s, s] : s
  const rotate = p.rotate ?? before.rotate
  const [kx, ky] = p.skew ?? [before.kx, before.ky]
  return {
    x: p.x ?? before.x,
    y: p.y ?? before.y,
    sx,
    sy,
    rotate,
    kx,
    ky,
    about: { origin, turns: sx !== 1 || sy !== 1 || rotate !== 0 || kx !== 0 || ky !== 0 }
  }
}

const momentOf = (k: Motion.Keyframe, before: Numbers, at: number, ease: (x: number) => number): Moment => ({
  ...before,
  ...(k.pose !== undefined && poseOf(k.pose, before)),
  at,
  opacity: k.opacity ?? before.opacity,
  blur: k.blur ?? before.blur,
  trim: k.trim ?? before.trim,
  ease
})

/**
 * An animation's keyframes made ready: from how the target is drawn (unless the first is at 0) through each, at its
 * share of the step or spread evenly; the last holds after.
 */
export const keyframes = (
  frames: ReadonlyArray<Motion.Keyframe>,
  duration: number,
  easing: Motion.Curve | undefined
): (x: number) => State => {
  const n = frames.length
  const first = frames[0]?.at === 0
  const moments: Array<Moment> = first ? [] : [{ ...DRAWN, at: 0, ease: clamp01 }]
  Array.forEach(frames, (k, i) => {
    const spread = first ? (n > 1 ? i / (n - 1) : 1) : (i + 1) / n
    const at = Math.max(moments[moments.length - 1]?.at ?? 0, clamp01(k.at ?? spread))
    moments.push(
      momentOf(k, moments[moments.length - 1] ?? DRAWN, at, curveOf(k.curve ?? k.easing ?? easing, duration))
    )
  })
  return (x) => {
    let i = 1
    while (i < moments.length && (moments[i]?.at ?? 1) < x) i++
    const a = moments[Math.max(0, i - 1)]
    const b = moments[Math.min(i, moments.length - 1)]
    if (a === undefined || b === undefined) return entering(STILL, 1)
    const span = b.at - a.at
    const p = span > 0 ? b.ease(clamp01((x - a.at) / span)) : 1
    const m = (k: "x" | "y" | "sx" | "sy" | "rotate" | "kx" | "ky") => lerp(a[k], b[k], p)
    // No origin is no key: the scene's Schema reads a key that is there, so a frame still goes through it.
    const origin = originAt(a.about, b.about, p)
    return {
      pose: {
        x: m("x"),
        y: m("y"),
        scale: [m("sx"), m("sy")],
        rotate: m("rotate"),
        skew: [m("kx"), m("ky")],
        ...(origin !== undefined && { origin })
      },
      opacity: clamp01(lerp(a.opacity, b.opacity, clamp01(p))),
      blur: Math.max(0, lerp(a.blur, b.blur, p)),
      wipe: undefined,
      trim: a.trim === 1 && b.trim === 1 ? undefined : clamp01(lerp(a.trim, b.trim, p))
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
 * every other mark dims (a highlight's).
 */
export const emphasis = (
  name: Motion.EmphasisName,
  duration: number,
  amount: number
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
        return { pose: { scale: 1 + 0.06 * amount * e }, dim: Math.min(0.9, HIGHLIGHT_DIM * amount) * e }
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

/** When each of `n` targets starts after its step does, in ms. */
export const delays = (n: number, stagger: Motion.Stagger | undefined): ReadonlyArray<number> => {
  const s = typeof stagger === "number" ? { each: stagger } : stagger
  const each = nonNeg(s?.each, 0)
  // Effect's makeBy makes one element for n under 1.
  if (n <= 0) return []
  if (s === undefined || n <= 1 || each === 0) return Array.makeBy(n, () => 0)
  const mid = (n - 1) / 2
  const from = s.from ?? "first"
  const order = from === "random" ? shuffled(n, Math.floor(nonNeg(s.seed, 0))) : undefined
  const raw = Array.makeBy(n, (i) => {
    switch (from) {
      case "last":
        return n - 1 - i
      case "center":
        return Math.abs(i - mid)
      case "edges":
        return mid - Math.abs(i - mid)
      case "random":
        return order?.[i] ?? i
      default:
        return i
    }
  })
  const least = Number.ReducerMin.combineAll(raw)
  const ranks = Array.map(raw, (r) => r - least)
  const most = Number.ReducerMax.combineAll(ranks)
  const spread = s.easing === undefined || most === 0 ? undefined : curveOf(s.easing, most * each)
  return Array.map(ranks, (r) => (spread === undefined ? r : most * spread(r / most)) * each)
}

// ── registry ─────────────────────────────────────────────────────────────────────────────────────────

/** The presets a host offers by name (`Motion.Presets`): read by a player and by timelines built with them. */
/** Presets a host offers by name: what `Motion.register` adds, for players and the timelines built with them. */
export interface Registry {
  readonly presets: Readonly<Record<string, Look.PosePreset>>
}

/** Empty by default: the built-in presets need no registry. */
export class Presets extends /*#__PURE__*/ Context.Reference<Registry>("effect-diagram/Motion/Presets", {
  defaultValue: () => ({ presets: {} })
}) {}

/**
 * The clips that are steps (spec 03 §3.5): shows, holds, reveals, animations, emphasis, flashes, outlines,
 * spotlights, cameras, paths and overlays, each built on the scene showing when it is placed.
 */
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Predicate from "effect/Predicate"
import { type Clip, ms, seq, step, type Target, type Writes } from "./clipCore.ts"
import type * as Motion from "./motionTypes.ts"
import { DURATION } from "./tween.ts"

// ── Atomic clips ────────────────────────────────────────────────────────────────

const sceneOf = (s: Scene.Scene | Visual.PreparedVisual): Scene.Scene => (Scene.isScene(s) ? s : s.scene)

/** A scene shown, by `transition` from the scene before; a fresh camera unless `preserveCamera`. */
export const show = (
  scene: Scene.Scene | Visual.PreparedVisual,
  options?: {
    readonly duration?: Duration.Input | undefined
    readonly transition?: Motion.TransitionOptions | undefined
    readonly preserveCamera?: boolean | undefined
  }
): Clip => {
  const d = options?.duration !== undefined
    ? ms(options.duration)
    : options?.transition?.duration === undefined
    ? undefined
    : ms(options.transition.duration)
  const transition = d === undefined ? options?.transition : { ...options?.transition, duration: d }
  return step("show", d ?? DURATION, undefined, () => ({
    _tag: "Show",
    scene: sceneOf(scene),
    ...(transition === undefined ? {} : { transition }),
    ...(options?.preserveCamera === true ? { preserveCamera: true } : {})
  }))
}

/** One scene morphing into another: `from` shown, then `to` by a transition (`options`). */
export const morph = (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: Motion.TransitionOptions
): Clip => seq([show(from), show(to, options === undefined ? undefined : { transition: options })])

/** Nothing for a while. */
export const hold = (duration: Duration.Input): Clip => {
  const d = ms(duration)
  return step("hold", d, undefined, () => ({ _tag: "Hold", duration: d }))
}

type StaggerInput = Duration.Input | { readonly lagRatio: number } | undefined

const isLag = (s: StaggerInput): s is { readonly lagRatio: number } =>
  Predicate.hasProperty(s, "lagRatio") && Predicate.isNumber(s.lagRatio)

const staggerOf = (stagger: StaggerInput, d: number): Motion.Stagger | undefined =>
  stagger === undefined ? undefined : isLag(stagger) ? Math.max(0, stagger.lagRatio) * d : ms(stagger)

const VISIBILITY: Writes = { channels: ["visibility"], composite: "replace", overwrite: "none" }

const entering = (tag: "Reveal" | "Hide") =>
(
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly preset?: Look.Preset | undefined
    readonly curve?: Look.CurveSpec | undefined
    readonly stagger?: StaggerInput
  }
): Clip => {
  const d = ms(options.duration)
  const stagger = staggerOf(options.stagger, d)
  return step(tag === "Reveal" ? "reveal" : "hide", d, target, (names) => {
    const common = {
      targets: names,
      duration: d,
      ...(options.preset === undefined ? {} : { preset: options.preset }),
      ...(options.curve === undefined ? {} : { easing: options.curve }),
      ...(stagger === undefined ? {} : { stagger })
    }
    return tag === "Reveal" ? { _tag: "Reveal", ...common } : { _tag: "Hide", ...common }
  }, VISIBILITY)
}

/** Targets appear on the scene already drawn, hidden until then, by `preset`. */
export const reveal = /*#__PURE__*/ entering("Reveal")

/** Targets leave by `preset`, and stay gone. */
export const hide = /*#__PURE__*/ entering("Hide")

const CHANNELS = ["pose", "opacity", "blur", "trim"] as const

/** Targets moved, faded, blurred or drawn through keyframes; the last holds after. `replace` unless `composite`. */
export const animate = (
  target: Target,
  keyframes: ReadonlyArray<Motion.Keyframe>,
  options: {
    readonly duration: Duration.Input
    readonly curve?: Look.CurveSpec | undefined
    readonly composite?: Motion.Composite | undefined
    readonly overwrite?: Motion.Overwrite | undefined
  }
): Clip => {
  const d = ms(options.duration)
  const frames = keyframes
  const writes: Writes = {
    channels: Array.filter(CHANNELS, (c) => Array.some(keyframes, (k) => k[c] !== undefined)),
    composite: options.composite ?? "replace",
    overwrite: options.overwrite ?? "none"
  }
  return step("animate", d, target, (names) => ({
    _tag: "Animate",
    targets: names,
    keyframes: frames,
    duration: d,
    composite: writes.composite,
    overwrite: writes.overwrite,
    ...(options.curve === undefined ? {} : { easing: options.curve })
  }), writes)
}

/** Targets stressed and back (`amount`, 1 unless given). */
export const emphasis = (
  target: Target,
  preset: Motion.EmphasisName,
  options: { readonly duration: Duration.Input; readonly amount?: number | undefined }
): Clip => {
  const d = ms(options.duration)
  return step("emphasis", d, target, (names) => ({
    _tag: "Emphasis",
    targets: names,
    preset,
    duration: d,
    ...(options.amount === undefined ? {} : { amount: options.amount })
  }))
}

const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x)

/** The marks a step's names pick on a scene, by mark id, part or group. */
const picked = (scene: Scene.Scene, names: ReadonlyArray<string>): ReadonlyArray<Scene.Mark> =>
  Array.filter(scene.marks, (m) =>
    names.includes(m.id) || (m.part !== undefined && names.includes(m.part)) ||
    (m.group !== undefined && names.includes(m.group)) || Array.some(m.parts ?? [], (p) => names.includes(p)))

const pathMark = (id: string, outline: Scene.Outline, color: string, width: number): Scene.Mark => ({
  _tag: "Path",
  id,
  role: "decoration",
  outline,
  paint: { fill: "none", stroke: color, strokeWidth: width }
})

/** A flash of light travelling along each target's outline (Manim's `ShowPassingFlash`): `width` a share of it. */
export const passingFlash = (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly width?: number | undefined
    readonly color?: string | undefined
  }
): Clip => {
  const d = ms(options.duration)
  const [w, color] = [clamp01(options.width ?? 0.2), options.color ?? "accent"]
  return step("passingFlash", d, target, (names, scene, id) => {
    const outlines = Array.map(picked(scene, names), (m) => Scene.outline(m))
    return {
      _tag: "Overlay",
      duration: d,
      at: (t) => {
        const head = (d > 0 ? t / d : 1) * (1 + w)
        const [from, to] = [clamp01(head - w), clamp01(head)]
        return to <= from
          ? []
          : Array.map(outlines, (o, i) => pathMark(`${id}~flash${i}`, Scene.trim(o, from, to), color, 3))
      },
      reduced: () => []
    }
  })
}

const ellipseOutline = (b: Scene.Box): Scene.Outline =>
  Scene.polyline(
    Array.makeBy(48, (i) => {
      const a = (2 * Math.PI * i) / 48
      return {
        x: b.x + b.width / 2 + (b.width / 2) * Math.cos(a),
        y: b.y + b.height / 2 + (b.height / 2) * Math.sin(a)
      }
    }),
    { closed: true }
  )

const rectOutline = (b: Scene.Box): Scene.Outline =>
  Scene.polyline([
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height }
  ], { closed: true })

/** A frame drawn around the targets and taken away again (Manim's `Circumscribe`). */
export const circumscribe = (
  target: Target,
  options: {
    readonly duration: Duration.Input
    readonly color?: string | undefined
    readonly padding?: number | undefined
    readonly shape?: "rect" | "ellipse" | undefined
  }
): Clip => {
  const d = ms(options.duration)
  const color = options.color ?? "accent"
  return step("circumscribe", d, target, (names, scene, id) => {
    const marks = picked(scene, names)
    const box = marks.length === 0 ? undefined : Scene.bounds(marks)
    const pad = options.padding ?? 8
    const o = box === undefined
      ? undefined
      : (options.shape === "ellipse" ? ellipseOutline : rectOutline)({
        x: box.x - pad,
        y: box.y - pad,
        width: box.width + 2 * pad,
        height: box.height + 2 * pad
      })
    return {
      _tag: "Overlay",
      duration: d,
      at: (t) => {
        if (o === undefined) return []
        const x = d > 0 ? t / d : 1
        const [from, to] = x < 0.5 ? [0, clamp01(2 * x)] : [clamp01(2 * x - 1), 1]
        return to <= from ? [] : [pathMark(`${id}~circle`, Scene.trim(o, from, to), color, 2)]
      },
      reduced: () => []
    }
  })
}

/** The targets lifted and everything else dimmed to `dimOpacity` (0.3), and back. */
export const spotlight = (
  target: Target,
  options: { readonly duration: Duration.Input; readonly dimOpacity?: number | undefined }
): Clip => {
  const d = ms(options.duration)
  const amount = (1 - clamp01(options.dimOpacity ?? 0.3)) / 0.7
  return step("spotlight", d, target, (names) => ({
    _tag: "Emphasis",
    targets: names,
    preset: "highlight",
    duration: d,
    amount
  }))
}

/**
 * A camera: onto `focus` (targets, a box, or `"all"` drawn; the whole scene unless given), following `follow`'s
 * targets as they move, at `zoom`, turned `rotate`, flying by `mode` (van Wijk–Nuij with its `rho`, or log-zoom; the
 * boxes mixed when none); `"reset"` back to the whole scene.
 */
const isBox = (u: unknown): u is Scene.Box => Predicate.hasProperty(u, "width") && Predicate.hasProperty(u, "height")

export const camera = (
  target: "reset" | {
    readonly focus?: Target | Scene.Box | undefined
    readonly follow?: Target | undefined
    readonly zoom?: number | undefined
    readonly rotate?: number | undefined
    readonly padding?: number | undefined
    readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined
    readonly rho?: number | undefined
    readonly curve?: Look.CurveSpec | undefined
    readonly duration: Duration.Input
  },
  resetOptions?: { readonly duration: Duration.Input; readonly curve?: Look.CurveSpec | undefined }
): Clip => {
  if (target === "reset") {
    const d = ms(resetOptions?.duration ?? DURATION)
    return step("camera", d, undefined, (_, scene) => ({
      _tag: "Camera",
      frame: { x: 0, y: 0, width: scene.width, height: scene.height },
      duration: d,
      padding: 0,
      ...(resetOptions?.curve === undefined ? {} : { easing: resetOptions.curve })
    }))
  }
  const d = ms(target.duration)
  const focus = target.follow ?? target.focus
  const box = isBox(focus) ? focus : undefined
  return step("camera", d, focus === "all" || isBox(focus) ? undefined : focus, (names) => ({
    _tag: "Camera",
    frame: focus === undefined || focus === "all"
      ? "all"
      : box !== undefined
      ? box
      : names.length === 0
      ? "all"
      : names,
    duration: d,
    ...(target.padding === undefined ? {} : { padding: target.padding }),
    ...(target.zoom === undefined ? {} : { minZoom: target.zoom, maxZoom: target.zoom }),
    ...(target.rotate === undefined ? {} : { rotate: target.rotate }),
    ...(target.curve === undefined ? {} : { easing: target.curve }),
    ...(target.follow === undefined ? {} : { follow: true }),
    ...(target.mode === undefined ? {} : { mode: target.mode }),
    ...(target.rho === undefined ? {} : { rho: target.rho })
  }))
}

/** Each target mark moved at even speed through named points or along an outline, `from` to `to` of its length. */
export const along = (
  target: Target,
  path: ReadonlyArray<string> | Scene.Outline,
  options: {
    readonly duration: Duration.Input
    readonly from?: number | undefined
    readonly to?: number | undefined
  }
): Clip => {
  const d = ms(options.duration)
  const leg = (mark: string): Motion.Step => ({
    _tag: "Along",
    mark,
    through: path,
    duration: d,
    ...(options.from === undefined ? {} : { from: options.from }),
    ...(options.to === undefined ? {} : { to: options.to })
  })
  return step("along", d, target, (names) =>
    names.length === 1 && names[0] !== undefined
      ? leg(names[0])
      : { _tag: "Parallel", steps: Array.map(names, leg) }, {
    channels: ["position"],
    composite: "replace",
    overwrite: "none"
  })
}

/** Marks drawn over the scene by `at` (ms into the clip); `reduced` is their form for less motion. */
export const overlay = (
  options: {
    readonly duration: Duration.Input
    readonly at: (t: number) => ReadonlyArray<Scene.Mark>
    readonly reduced?: ((t: number) => ReadonlyArray<Scene.Mark>) | undefined
  }
): Clip => {
  const d = ms(options.duration)
  return step(
    "overlay",
    d,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: d,
      at: options.at,
      ...(options.reduced === undefined ? {} : { reduced: options.reduced })
    }),
    undefined,
    { dynamic: true }
  )
}

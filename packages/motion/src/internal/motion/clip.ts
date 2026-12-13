/**
 * Clips and the timelines they compile to (spec 03 §3.5). A clip is a piece of motion with no place yet: a step to be
 * placed, a group of clips (`all`, `seq`, `stagger`), a label, or a clip with a place of its own (`m.at`, `m.onCue`).
 * A timeline is its clips in the order they were added, each with a `Position`; compiling places each at a time,
 * resolves its targets on the scene showing then, and hands the placed steps to the step engine (`timeline.ts`),
 * so a timeline of clips draws exactly what the same steps draw.
 *
 * Every clip placed gets an id of its own, `<n>:<name>`, numbered in the order clips are placed: two identical clips
 * at one time are two clips. Two `replace` clips writing one channel of one target over overlapping times are a
 * problem the timeline reports (`motion/overlap`) unless the later one says how it overwrites.
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import type * as Position from "../../Position.ts"
import type * as Motion from "./motionTypes.ts"
import { place } from "./place.ts"
import { delays } from "./presets.ts"
import type * as Signals from "./signal.ts"
import { insideOf, lengthOf, type Meta, placedOf, timeline } from "./timeline.ts"
import { DURATION } from "./tween.ts"

export const ClipTypeId = "~effect-diagram/motion/Clip" as const
export type ClipTypeId = typeof ClipTypeId

/** What a clip acts on: a visual's ref, a part, a selection of parts, a mark, part or group id, or several. */
export type Target =
  | Visual.Ref
  | Part.Ref
  | Part.Select
  | string
  | ReadonlyArray<Visual.Ref | Part.Ref | string>

/** A piece of motion with no place yet (`Pipeable`, `Inspectable`). */
export interface Clip extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [ClipTypeId]: ClipTypeId
  /** Its name: what it is (`reveal`, `all`...); placed, its id is `<n>:<name>`. */
  readonly id: string
  /** Its length in ms, alone (a `show` that is a timeline's first lasts no time there). */
  readonly durationMs: number
}

/** Where a clip with a place of its own goes: a position, or a word of the narration. */
export type Anchor = Position.Position | { readonly _tag: "Cue"; readonly word: string; readonly offsetMs: number }

/** A step as a clip builds it once it knows its target's names, the scene showing then, and its own id. */
type Build = (names: ReadonlyArray<string>, scene: Scene.Scene, id: string) => Motion.Step

/** What a clip writes: a channel of each target, how it meets earlier writes and what it cuts of them. */
interface Writes {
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
    /** Whether its frames draw marks only known as they are drawn; and a scene its manifest should read. */
    readonly dynamic: boolean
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
  }
}

const make = (id: string, durationMs: number, body: Body): Impl =>
  Object.assign(Object.create(ClipProto), { id, durationMs: Math.max(0, durationMs), body })

/** Whether a value is a clip. Total: any value may be asked. */
export const isClip = (u: unknown): u is Clip => Predicate.hasProperty(u, ClipTypeId) && u[ClipTypeId] === ClipTypeId

const implOf = (c: Clip): Impl => c as Impl

const ms = (input: Duration.Input, kind: Units.DurationKind = "clip"): number => Units.millisUnsafe(input, kind)

/** A step clip of `durationMs`, acting on `target`. */
const step = (
  id: string,
  durationMs: number,
  target: Target | undefined,
  build: Build,
  writes?: Writes,
  hints?: { readonly dynamic?: boolean; readonly scene?: () => Scene.Scene }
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
      (select.collection === undefined || (m.part ?? m.id).startsWith(`${select.collection}/`))),
    (m) => m.id
  )

/** The names a target gives on a scene: ids of marks, parts and groups, as steps name them. */
export const namesOf = (target: Target | undefined, scene: Scene.Scene): ReadonlyArray<string> => {
  if (target === undefined) return []
  if (Predicate.isString(target)) return [target]
  if (Array.isArray(target)) return Array.dedupe(Array.flatMap(target, (t) => namesOf(t as Target, scene)))
  if (isVisualRef(target)) return [target.id]
  if (isPartRef(target)) return [`${target.collection}/${target.id}`]
  return selected(target as Part.Select, scene)
}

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
  const d = options?.duration === undefined ? options?.transition?.duration : ms(options.duration)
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

const staggerOf = (stagger: StaggerInput, d: number): Motion.Stagger | undefined =>
  stagger === undefined
    ? undefined
    : Predicate.hasProperty(stagger, "lagRatio") && Predicate.isNumber(stagger.lagRatio)
    ? Math.max(0, stagger.lagRatio) * d
    : ms(stagger as Duration.Input)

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
export const reveal = entering("Reveal")

/** Targets leave by `preset`, and stay gone. */
export const hide = entering("Hide")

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
    (m.group !== undefined && names.includes(m.group)) || (m.parts?.some((p) => names.includes(p)) ?? false))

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
 * targets as they move, at `zoom`, turned `rotate`; `"reset"` back to the whole scene.
 */
export const camera = (
  target: "reset" | {
    readonly focus?: Target | Scene.Box | "all" | undefined
    readonly follow?: Target | undefined
    readonly zoom?: number | undefined
    readonly rotate?: number | undefined
    readonly padding?: number | undefined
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
  const isBox = Predicate.hasProperty(focus, "width") && Predicate.hasProperty(focus, "height")
  return step("camera", d, focus === "all" || isBox ? undefined : focus as Target | undefined, (names) => ({
    _tag: "Camera",
    frame: focus === undefined || focus === "all"
      ? "all"
      : isBox
      ? focus as Scene.Box
      : names.length === 0
      ? "all"
      : names,
    duration: d,
    ...(target.padding === undefined ? {} : { padding: target.padding }),
    ...(target.zoom === undefined ? {} : { minZoom: target.zoom, maxZoom: target.zoom }),
    ...(target.rotate === undefined ? {} : { rotate: target.rotate }),
    ...(target.curve === undefined ? {} : { easing: target.curve }),
    ...(target.follow === undefined ? {} : { follow: true })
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

/** A signal of scenes drawn over what shows, for its length. */
export const fromSignal = (signal: Signals.Signal<Scene.Scene>): Clip =>
  step(
    "fromSignal",
    signal.durationMs,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: signal.durationMs,
      at: (t) => signal.sample(t).marks
    }),
    undefined,
    { dynamic: true }
  )

/** Keys of a visual's options that only paint: a change to them moves nothing. */
const PAINT = new Set(["fill", "stroke", "strokeWidth", "dash", "dashOffset", "opacity", "color"])

/** A visual's tree as data: each node's own fields, its children's, through `toJSON`. */
const treeOf = (u: unknown): unknown => {
  const v = Predicate.hasProperty(u, "toJSON") && Predicate.isFunction(u.toJSON) ? u.toJSON() : u
  if (Array.isArray(v)) return Array.map(v, treeOf)
  if (!Predicate.isObject(v)) return v
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v)) out[k] = treeOf(x)
  return out
}

/** A tree with its paint left out: what a paint-only change keeps the same. */
const shapeOf = (u: unknown): unknown => {
  if (Array.isArray(u)) return Array.map(u, shapeOf)
  if (!Predicate.isObject(u)) return u
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(u)) if (!PAINT.has(k)) out[k] = shapeOf(x)
  return out
}

/** Whether two trees of data are the same, field by field. */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  }
  if (!Predicate.isObject(a) || !Predicate.isObject(b)) return false
  const [ka, kb] = [Object.keys(a), Object.keys(b)]
  const [ra, rb] = [a as Record<string, unknown>, b as Record<string, unknown>]
  return ka.length === kb.length && ka.every((k) => same(ra[k], rb[k]))
}

/**
 * Each node's paint, from its options (a text's `color` is its fill), under the id its mark is drawn with: its own id,
 * else its first name, else its place in the tree (`v`, `v.0`, `v.0.1`: a child's index under its parent's), as
 * `Visual` names the marks it draws.
 */
const paintsOf = (tree: unknown, key = "v", out = new Map<string, Record<string, unknown>>()) => {
  if (!Predicate.isObject(tree) || Array.isArray(tree)) return out
  const node = tree as Record<string, unknown>
  const names = node["names"]
  const first = Array.isArray(names) ? names[0] : undefined
  const id = Predicate.isString(node["id"]) ? node["id"] : Predicate.isString(first) ? first : key
  const options = node["options"]
  if (Predicate.isObject(options)) {
    const paint: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(options)) {
      if (PAINT.has(k) && x !== undefined) paint[k === "color" ? "fill" : k] = x
    }
    if (Object.keys(paint).length > 0) out.set(id, paint)
  }
  const children = node["children"]
  if (Array.isArray(children)) children.forEach((c, i) => paintsOf(c, `${key}.${i}`, out))
  else if (Predicate.isObject(node["child"])) paintsOf(node["child"], `${key}.0`, out)
  return out
}

/**
 * A visual drawn from a signal's value, over what shows. Its props say what the value changes: paint only (colour,
 * opacity: the visual is laid out once, as its first value draws it, and each frame repaints it), its local geometry or
 * its layout (laid out each frame); `auto` compares the first and last values' visuals.
 */
export const visualSignal = <A>(
  signal: Signals.Signal<A>,
  render: (value: A) => Visual.Visual<"sync">,
  options?: {
    readonly props?: "auto" | "paint-only" | "local-geometry" | "layout" | undefined
    readonly measure?: Text.Measure | undefined
  }
): Clip => {
  const measure = options?.measure ?? Text.measureBuiltin
  const lay = (v: Visual.Visual<"sync">): Scene.Scene =>
    Result.getOrElse(Visual.compileSync(v, { measure }), () => Scene.empty(0, 0))
  const props = options?.props ?? "auto"
  let mode: "paint-only" | "layout" | undefined = props === "auto"
    ? undefined
    : props === "paint-only"
    ? props
    : "layout"
  const modeOf = (): "paint-only" | "layout" =>
    mode ??= same(
        shapeOf(treeOf(render(signal.sample(0)))),
        shapeOf(treeOf(render(signal.sample(signal.durationMs))))
      )
      ? "paint-only"
      : "layout"
  let base: Scene.Scene | undefined
  const prepared = (): Scene.Scene => (base ??= lay(render(signal.sample(0))))
  const at = (t: number): ReadonlyArray<Scene.Mark> => {
    if (modeOf() === "layout") return lay(render(signal.sample(t))).marks
    const paints = paintsOf(treeOf(render(signal.sample(t))))
    return Array.map(prepared().marks, (m) => {
      const p = paints.get(m.id)
      return p === undefined ? m : { ...m, paint: { ...m.paint, ...p } }
    })
  }
  const paintOnly = props === "paint-only" || (props === "auto" && modeOf() === "paint-only")
  return step(
    "visualSignal",
    signal.durationMs,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: signal.durationMs,
      at
    }),
    undefined,
    paintOnly ? { dynamic: false, scene: prepared } : { dynamic: true }
  )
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
    readonly curve?: Look.CurveSpec | undefined
    readonly seed?: number | undefined
  }

/** Clips taking turns: each starting `each` ms (or `lagRatio` of their mean length) after the one before. */
export const stagger = (clips: ReadonlyArray<Clip>, options: StaggerOptions): Clip => {
  const mean = clips.length === 0 ? 0 : Array.reduce(clips, 0, (n, c) => n + c.durationMs) / clips.length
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
const stepsClip = (tl: Motion.Timeline): Impl => make("timeline", tl.durationMs, { _tag: "Steps", steps: tl.steps })

/** A timeline or a clip as a clip. */
export const clipOf = (u: Clip | Motion.Timeline): Clip => (isClip(u) ? u : stepsClip(u))

// ── Compiling ───────────────────────────────────────────────────────────────────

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

interface Placed {
  readonly start: number
  readonly end: number
  /** Where what follows it starts: a group's last clip's end. */
  readonly tail: number
  readonly label: boolean
}

interface Write extends Writes {
  readonly id: string
  readonly name: string
  readonly start: number
  readonly end: number
}

interface Ctx {
  readonly options: Motion.TimelineOptions
  readonly out: Array<Motion.Step>
  readonly shows: Array<{ readonly start: number; readonly scene: Scene.Scene }>
  readonly labels: Map<string, number>
  readonly problems: Array<Problem.Problem>
  readonly writes: Array<Write>
  readonly clips: Array<{ readonly id: string; readonly start: number; readonly end: number }>
  readonly scenes: Array<() => Scene.Scene>
  override: { readonly composite?: Motion.Composite | undefined; readonly overwrite?: Motion.Overwrite | undefined }
  dynamic: boolean
  count: number
}

const shift = (s: Motion.Step, by: number): Motion.Step => {
  const moved = s.start?._tag === "At" ? { ...s, start: { _tag: "At" as const, time: s.start.time + by } } : s
  return moved._tag === "Parallel" || moved._tag === "Sequence"
    ? { ...moved, steps: Array.map(moved.steps, (c) => shift(c, by)) }
    : moved
}

/** Where a placed step sits: placed as the step engine places it, a show lasting no time when it is the first. */
const windowOf = (s: Motion.Step, ctx: Ctx): { readonly start: number; readonly end: number } => {
  const starts = Array.map(ctx.shows, (x) => x.start)
  const placed = place([s], ctx.options.narration ?? [], (leaf, start) =>
    leaf._tag === "Show"
      ? Array.some(starts, (t) => t <= start) ? Math.max(0, leaf.transition?.duration ?? DURATION) : 0
      : lengthOf(leaf))
  for (const spot of placed.spots) {
    if (spot.step._tag === "Show") ctx.shows.push({ start: spot.start, scene: spot.step.scene })
  }
  return placed.windows[0] ?? { start: 0, end: 0 }
}

/** The scene showing at a time, as compiled so far. */
const showingAt = (ctx: Ctx, time: number): Scene.Scene => {
  let scene: Scene.Scene | undefined
  for (const s of ctx.shows) if (s.start <= time) scene = s.scene
  return scene ?? ctx.shows[0]?.scene ?? Scene.empty(0, 0)
}

/** When an anchor puts a clip of `self` ms, after `prev` and with the timeline ending at `end` so far. */
const resolve = (anchor: Anchor | undefined, prev: Placed, end: number, self: number, ctx: Ctx, at: string): number => {
  const finite = (x: number) => (Number.isFinite(x) ? x : 0)
  if (anchor === undefined) return prev.tail
  switch (anchor._tag) {
    case "AfterPrevious":
      return prev.tail + finite(anchor.offsetMs)
    case "WithPrevious":
      return prev.start + finite(anchor.offsetMs)
    case "AtEnd":
      return end + finite(anchor.offsetMs)
    case "Absolute":
      return finite(anchor.atMs)
    case "Percent":
      return anchor.of === "previous"
        ? prev.start + ((prev.end - prev.start) * finite(anchor.percent)) / 100
        : prev.tail + (self * finite(anchor.percent)) / 100
    case "AtLabel": {
      const t = ctx.labels.get(anchor.label)
      if (t !== undefined) return t + finite(anchor.offsetMs)
      ctx.problems.push(Problem.make("motion/unknown-label", at, `no label is named ${anchor.label}`))
      return end
    }
    case "Cue": {
      const said = Array.findFirst(ctx.options.narration ?? [], (w) => w.word === anchor.word)
      if (said._tag === "Some") return said.value.time + finite(anchor.offsetMs)
      ctx.problems.push(Problem.make("motion/unknown-cue", at, `the narration never says ${anchor.word}`))
      return prev.tail
    }
  }
}

/** A clip placed at `start`: its steps out, its id and window kept, and its window and tail. */
const compileAt = (clip: Impl, start: number, ctx: Ctx, at: string): Placed => {
  const body = clip.body
  switch (body._tag) {
    case "Step": {
      const id = `${ctx.count++}:${clip.id}`
      const scene = showingAt(ctx, start)
      const names = namesOf(body.target, scene)
      const built = body.build(names, scene, id)
      const s = built._tag === "Animate"
        ? {
          ...built,
          composite: ctx.override.composite ?? built.composite,
          overwrite: ctx.override.overwrite ?? built.overwrite
        }
        : built
      const placed: Motion.Step = { ...s, start: { _tag: "At", time: start } }
      ctx.out.push(placed)
      const w = windowOf(placed, ctx)
      ctx.clips.push({ id, ...w })
      if (body.dynamic) ctx.dynamic = true
      if (body.scene !== undefined) ctx.scenes.push(body.scene)
      if (body.writes !== undefined) {
        const writes = {
          ...body.writes,
          composite: ctx.override.composite ?? body.writes.composite,
          overwrite: ctx.override.overwrite ?? body.writes.overwrite
        }
        for (const name of names) ctx.writes.push({ ...writes, id, name, ...w })
      }
      return { ...w, tail: w.end, label: false }
    }
    case "Steps": {
      const id = `${ctx.count++}:${clip.id}`
      const placed: Motion.Step = {
        _tag: "Sequence",
        steps: Array.map(body.steps, (s) => shift(s, start)),
        start: { _tag: "At", time: start }
      }
      ctx.out.push(placed)
      const w = windowOf(placed, ctx)
      ctx.clips.push({ id, ...w })
      if (Array.some(body.steps, (s) => s._tag === "Overlay")) ctx.dynamic = true
      return { ...w, tail: w.end, label: false }
    }
    case "Label":
      ctx.labels.set(body.name, start)
      return { start, end: start, tail: start, label: true }
    case "At":
      return compileAt(body.clip, start, ctx, at)
    case "All":
    case "Stagger": {
      let end = start
      Array.forEach(body.clips, (c, i) => {
        const delay = body._tag === "Stagger" ? body.delays[i] ?? 0 : 0
        end = Math.max(end, compileAt(c, start + delay, ctx, `${at}/clips/${i}`).end)
      })
      return { start, end, tail: end, label: false }
    }
    case "Seq": {
      let prev: Placed = { start, end: start, tail: start, label: false }
      let end = start
      Array.forEach(body.clips, (c, i) => {
        const here = `${at}/clips/${i}`
        const t = c.body._tag === "At" ? resolve(c.body.anchor, prev, end, c.durationMs, ctx, here) : prev.tail
        const p = compileAt(c, t, ctx, here)
        end = Math.max(end, p.end)
        if (!p.label) prev = p
      })
      return { start, end, tail: prev.tail, label: false }
    }
  }
}

const overlaps = (writes: ReadonlyArray<Write>): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  Array.forEach(writes, (b, j) => {
    if (b.composite !== "replace" || b.overwrite !== "none") return
    for (const a of writes.slice(0, j)) {
      const [from, to] = [Math.max(a.start, b.start), Math.min(a.end, b.end)]
      if (a.id === b.id || a.name !== b.name || a.composite !== "replace" || to <= from) continue
      const shared = Array.filter(b.channels, (c) => a.channels.includes(c))
      if (shared.length === 0) continue
      out.push(Problem.make(
        "motion/overlap",
        `/clips/${b.id}`,
        `${b.id} and ${a.id} both replace the ${Array.join(shared, " and ")} of ${b.name} from ${from} to ${to} ms: ` +
          `give the later one overwrite "auto" or "all", or composite "add"`
      ))
    }
  })
  return out
}

/** A spec compiled: each clip placed, its steps handed to the step engine with what compiling found. */
export const compile = (spec: Spec): Motion.Timeline => {
  const ctx: Ctx = {
    options: spec.options,
    out: [],
    shows: [],
    labels: new Map(),
    problems: [],
    writes: [],
    clips: [],
    scenes: [],
    override: {},
    dynamic: false,
    count: 0
  }
  let prev: Placed = { start: 0, end: 0, tail: 0, label: false }
  let end = 0
  Array.forEach(spec.entries, (e, i) => {
    const clip = implOf(e.clip)
    const at = `/clips/${i}`
    const anchor = clip.body._tag === "At" ? clip.body.anchor : e.position
    const start = resolve(anchor, prev, end, clip.durationMs, ctx, at)
    ctx.override = { composite: e.composite, overwrite: e.overwrite }
    const p = compileAt(clip, start, ctx, at)
    end = Math.max(end, p.end)
    if (!p.label) prev = p
  })
  const meta: Meta = {
    labels: ctx.labels,
    problems: [...ctx.problems, ...overlaps(ctx.writes)],
    clips: ctx.clips,
    dynamic: ctx.dynamic,
    scenes: ctx.scenes,
    spec
  }
  return timeline(ctx.out, spec.options, spec.fade, undefined, meta)
}

/** The spec a timeline was compiled from; one built from steps is its steps as one clip, at 0. */
export const specOf = (tl: Motion.Timeline): Spec => {
  const inside = insideOf(tl)
  const spec = inside.meta.spec as Spec | undefined
  return spec ?? {
    entries: tl.steps.length === 0 ? [] : [{ clip: stepsClip(tl), position: { _tag: "Absolute", atMs: 0 } }],
    options: inside.options
  }
}

/** The clips' ids and windows of a timeline, as compiled; for one built from steps, each top-level step's. */
export const clipsOf = (
  tl: Motion.Timeline
): ReadonlyArray<{ readonly id: string; readonly start: number; readonly end: number }> => {
  const placed = placedOf(tl)
  const inside = insideOf(placed)
  return inside.meta.clips ?? Array.map(placed.windows, (w, i) => ({ id: `${i}:${tl.steps[i]?._tag ?? "step"}`, ...w }))
}

/** Viewport and narration, as specs carry them. */
export const withOptions = (spec: Spec, options: Partial<Motion.TimelineOptions>): Spec => ({
  ...spec,
  options: { ...spec.options, ...options }
})

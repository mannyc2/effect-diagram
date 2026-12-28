/**
 * Timelines: steps placed on one time line (shows, reveals and hides, animations and emphasis, overlays, camera
 * moves, marks sent along a path, holds, and parallels and sequences of them), each after the one before it, with
 * it, at a time or on a narrated word; and the reduced form of every motion. A timeline is a pure function of time,
 * as a transition is.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Transitions from "@effect-diagram/morph/Transition"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import { framed, intoOf, mapped, shoot, type View, whole, zoomOf } from "./camera.ts"

import { curveOf, nonNeg } from "./curve.ts"
import { BUILTIN, delays, emphasis, entrance, keyframes, presetOf, type State } from "./presets.ts"
import { frameTime } from "./signal.ts"
import type * as Motion from "./step.ts"
import {
  answers,
  channelsOf,
  copyId,
  freshCopyId,
  isStep,
  KEYFRAME_CHANNELS,
  type KeyframeChannel,
  type Leaf,
  ms,
  picksIn,
  place,
  protoOf,
  type Source,
  type Spot,
  TimelineTypeId,
  type Window
} from "./step.ts"
import { countWhile, type Named, namedIn, picker, touched, type Vis, visible, type Wrap, wrapAll } from "./targets.ts"
import { durationOf, FADE } from "./tween.ts"

type Box = Scene.Box
type Along = Extract<Leaf, { readonly _tag: "Along" }>
type CameraStep = Extract<Leaf, { readonly _tag: "Camera" }>
type Fade = { readonly fade?: number | undefined }
/** What a live timeline does to the first transition after an interrupt (carry the marks' velocity). */
export type WrapFirst = (tr: Motion.Transition) => Motion.Transition

const PADDING = 24
const INSIDE: unique symbol = /*#__PURE__*/ Symbol.for("effect-diagram/Motion/inside")

/**
 * A step acting on targets after the reveals: its window, how its targets look over it, whether that holds, the
 * channels it writes, and those it cuts of earlier animations of its target from its start (`replace`, `overwrite`).
 */
interface Anim extends Window {
  readonly name: string
  readonly id: string
  readonly at: (x: number) => State
  readonly hold: boolean
  readonly cuts: ReadonlyArray<KeyframeChannel>
}

/** A state with `cuts` left as drawn: what a later animation that replaces those channels leaves of this one. */
const cut = (state: State, cuts: ReadonlyArray<KeyframeChannel>): State => ({
  ...state,
  pose: cuts.includes("pose") ? undefined : state.pose,
  opacity: cuts.includes("opacity") ? 1 : state.opacity,
  blur: cuts.includes("blur") ? 0 : state.blur,
  trim: cuts.includes("trim") ? undefined : state.trim
})

/** A highlight's dimming of every mark its step does not name. */
interface Dim extends Window {
  readonly names: ReadonlyArray<string>
  readonly at: (x: number) => number
}

/**
 * What a timeline built from clips adds to its steps: its labels, what building found, each clip's id and window, and
 * what its manifest can't see in its steps (a signal's scenes, whether one changes as it plays).
 */
export interface Meta {
  readonly labels?: ReadonlyMap<string, number> | undefined
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
  readonly clips?: ReadonlyArray<{ readonly id: string; readonly start: number; readonly end: number }> | undefined
  /** Whether its frames draw what its steps can't say (asked once its manifest is, when a function). */
  readonly dynamic?: boolean | (() => boolean) | undefined
  readonly scenes?: ReadonlyArray<() => Scene.Scene> | undefined
  /** What it was compiled from, for `add` to go on from. */
  readonly source?: Source
}

/** What a timeline keeps for its reduced form and `Motion.audit`: what it was built with and where each step sits. */
export interface Inside {
  readonly options: Motion.TimelineOptions
  readonly meta: Meta
  readonly fade?: number | undefined
  readonly spots: ReadonlyArray<Spot>
  /** The scene showing when a time comes, settled, and where its own box lands in the frame. */
  readonly settled: (time: number) => { readonly scene: Scene.Scene; readonly home: Box }
  /**
   * The names the camera at a time focuses on, zoomed in past home (spec 03 §5), from its start till the next camera,
   * or till a show that starts a fresh camera has eased it home: none for a camera that frames a box (a reset's), all,
   * or names at a zoom of 1 or less.
   */
  readonly focus: (time: number) => ReadonlyArray<string> | undefined
}

/** A timeline with each step's window, a seek that can leave the overlays out, and what it was built from. */
export interface Placed extends Motion.Timeline {
  readonly windows: ReadonlyArray<Window>
  readonly seek: (time: number, overlays?: boolean) => Scene.Scene
  readonly [INSIDE]: Inside
}

const json = (t: Placed) => ({
  _id: "Timeline",
  durationMs: t.durationMs,
  steps: t.steps.length,
  labels: Record.fromEntries(t.labels),
  problems: t.problems.length
})

const TimelineProto = /*#__PURE__*/ protoOf(json, { [TimelineTypeId]: TimelineTypeId })

/** Whether a value is a timeline: it carries the brand. Total: any value may be asked. */
export const isTimeline = (u: unknown): u is Motion.Timeline =>
  Predicate.hasProperty(u, TimelineTypeId) && u[TimelineTypeId] === TimelineTypeId

const pathOf = (scene: Scene.Scene, step: Along) => {
  let o: Scene.Outline
  if ("contours" in step.through) {
    if (Array.every(step.through.contours, (c) => c.points.length < 2)) return undefined
    o = step.through
  } else {
    const stops = Array.flatMap(step.through, (name) => {
      const marks = Array.filter(scene.marks, (m) => answers(m, name))
      const p = scene.points[name] ?? (marks.length === 0 ? undefined : Geometry.center(Scene.bounds(marks)))
      return p === undefined ? [] : [p]
    })
    if (stops.length === 0) return undefined
    o = Scene.polyline(stops)
  }
  if (step.from === undefined && step.to === undefined) return { outline: o, reverse: false }
  const from = step.from ?? 0
  const to = step.to ?? 1
  return from > to
    ? { outline: Scene.trim(o, to, from), reverse: true }
    : { outline: Scene.trim(o, from, to), reverse: false }
}

const isShowStep = /*#__PURE__*/ isStep("Show")
const isReveal = /*#__PURE__*/ isStep("Reveal")
const isHide = /*#__PURE__*/ isStep("Hide")
const isAnimate = /*#__PURE__*/ isStep("Animate")
const isEmphasis = /*#__PURE__*/ isStep("Emphasis")
const isCameraStep = /*#__PURE__*/ isStep("Camera")
const isAlongStep = /*#__PURE__*/ isStep("Along")
const isOverlay = /*#__PURE__*/ isStep("Overlay")

type Acting = Extract<Leaf, { readonly _tag: "Reveal" | "Hide" | "Animate" | "Emphasis" }>
const acting = (step: Leaf): step is Acting => isReveal(step) || isHide(step) || isAnimate(step) || isEmphasis(step)

/** How long a leaf lasts from its start: a staggered one until its last target is done. */
export const lengthOf = (step: Exclude<Leaf, { readonly _tag: "Show" }>): number => {
  const own = nonNeg(step.duration, 0)
  return acting(step) ? own + Math.max(0, Number.ReducerMax.combineAll(delays(step.targets.length, step.stagger))) : own
}

const isBox = (f: CameraStep["frame"]): f is Box => typeof f === "object" && "width" in f

type ShowStep = Extract<Leaf, { readonly _tag: "Show" }>
const isShow = (s: Spot): s is Spot & { readonly step: ShowStep } => isShowStep(s.step)
const isCamera = (s: Spot): s is Spot & { readonly step: CameraStep } => isCameraStep(s.step)
const isAlong = (s: Spot): s is Spot & { readonly step: Along } => isAlongStep(s.step)

/** Whether some ids name a mark, a part or a group of the scene. */
const names = (scene: Scene.Scene, ids: ReadonlyArray<string>): boolean => Array.some(ids, (id) => picksIn(scene, id))

/** What a camera frames in the scene showing as it starts: `home` when it names nothing there. */
const viewOf = (step: CameraStep, scene: Scene.Scene, home: Box): View => {
  const pad = nonNeg(step.padding, PADDING)
  const f = step.frame
  const box = f === "all"
    ? Scene.boundsOf(scene, undefined, pad)
    : isBox(f)
    ? mapped({ x: f.x - pad, y: f.y - pad, width: f.width + 2 * pad, height: f.height + 2 * pad }, scene.camera)
    : names(scene, f)
    ? Scene.boundsOf(scene, f, pad)
    : home
  const max = step.maxZoom !== undefined && step.maxZoom > 0 ? step.maxZoom : Infinity
  return {
    box: box.width > 0 && box.height > 0 ? box : home,
    rotate: step.rotate !== undefined && globalThis.Number.isFinite(step.rotate) ? step.rotate : 0,
    minZoom: Math.min(max, nonNeg(step.minZoom, 0)),
    maxZoom: max
  }
}

const isPlaced = (m: Motion.Timeline): m is Placed => INSIDE in m

/** A placed timeline: one built here as it is, any other placed again from its steps. */
export const placedOf = (m: Motion.Timeline): Placed => (isPlaced(m) ? m : timeline(m.steps))

/** What a placed timeline keeps; for any other, what placing its steps again gives. */
export const insideOf = (m: Motion.Timeline): Inside => (isPlaced(m) ? m : timeline(m.steps))[INSIDE]

/**
 * The clips' ids and windows of a timeline, as compiled; for one built from steps, each top-level step's. One for each
 * top-level step either way, in their order, so a step's place (`Spot.top`) is its clip's.
 */
export const clipsOf = (
  tl: Motion.Timeline
): ReadonlyArray<{ readonly id: string; readonly start: number; readonly end: number }> => {
  const placed = placedOf(tl)
  return placed[INSIDE].meta.clips ??
    Array.map(placed.windows, (w, i) => ({ id: `${i}:${tl.steps[i]?._tag ?? "step"}`, ...w }))
}

/** Each top-level step's window: a leaf's own (a show's as its transition made it), a group's from its leaves. */
const windowsOf = (
  steps: ReadonlyArray<Motion.Step>,
  placed: ReadonlyArray<Window>,
  spots: ReadonlyArray<Spot>
): ReadonlyArray<Window> => {
  const ends = Array.map(placed, (w) => w.start)
  const own: Array<Window | undefined> = Array.map(placed, () => undefined)
  for (const s of spots) {
    ends[s.top] = Math.max(ends[s.top] ?? s.end, s.end)
    if (steps[s.top] === s.step) own[s.top] = s
  }
  return Array.map(placed, (w, t) => own[t] ?? { start: w.start, end: ends[t] ?? w.end })
}

/** A preset made ready: a name the timeline's or the built-in presets know, else the default, else `draw`. */
const ready = (preset: Motion.Preset | undefined, options: Motion.TimelineOptions): Look.PosePreset => {
  const find = (p: Motion.Preset | undefined) =>
    p === undefined ? undefined : typeof p === "string" ? presetOf(p, options.presets) : p
  return find(preset) ?? find(options.reveal) ?? BUILTIN.draw
}

/** A state that leaves a target as drawn but for its pose. */
const REST: State = { pose: undefined, opacity: 1, blur: 0, wipe: undefined, trim: undefined }

/** The share of a window a time has reached, 1 for a window with no length. */
const share = (w: Window, time: number) => (w.end > w.start ? Math.min(1, (time - w.start) / (w.end - w.start)) : 1)

/** The last to have started by a time, of windows in order of start. */
const startedBy = <W extends Window>(windows: ReadonlyArray<W>, time: number): W | undefined =>
  windows[countWhile(windows, (w) => w.start <= time) - 1]

/** What an overlay draws at a time: marks, or a scene. */
type Drawn = Scene.Scene | ReadonlyArray<Scene.Mark>

/**
 * An overlay's scene with each group the host has a group of the same name renamed `id~o1` (`~o2` and on where that
 * is taken), its marks and its groups' parents following: a host's group is never one an overlay draws into.
 */
const apart = (host: Scene.Scene, over: Scene.Scene): Scene.Scene => {
  const hosts = new Set(Array.map(host.groups ?? [], (g) => g.id))
  const own = over.groups ?? []
  if (!Array.some(own, (g) => hosts.has(g.id))) return over
  const taken = new Set([...hosts, ...Array.map(own, (g) => g.id)])
  const names = new Map<string, string>()
  for (const g of own) {
    if (!hosts.has(g.id)) continue
    const fresh = freshCopyId(g.id, "o", taken)
    taken.add(fresh)
    names.set(g.id, fresh)
  }
  const to = (id: string): string => names.get(id) ?? id
  return {
    ...over,
    groups: Array.map(own, (g) => ({ ...g, id: to(g.id), ...(g.parent !== undefined && { parent: to(g.parent) }) })),
    marks: Array.map(over.marks, (m) => (m.group === undefined ? m : { ...m, group: to(m.group) }))
  }
}

/** A scene with what an overlay draws over it: marks, or a scene's marks with its groups, palette and defs. */
const drawnOver = (host: Scene.Scene, drawn: Drawn): Scene.Scene => {
  if (!Scene.isScene(drawn)) return Scene.overlay(host, drawn)
  const over = apart(host, drawn)
  const groups = over.groups === undefined || over.groups.length === 0
    ? host.groups
    : [...(host.groups ?? []), ...over.groups]
  const defs = over.defs === undefined ? host.defs : {
    fills: { ...over.defs.fills, ...host.defs?.fills },
    effects: { ...over.defs.effects, ...host.defs?.effects }
  }
  return {
    ...Scene.overlay(host, over.marks),
    ...(groups === undefined ? {} : { groups }),
    palette: { ...over.palette, ...host.palette },
    ...(defs === undefined ? {} : { defs })
  }
}

/** An overlay where it plays: what it draws at a time into it. */
type Overlaid = Window & { readonly at: (t: number) => Drawn }

/** What acts on a timeline's scenes, gathered from its steps: reveals and hides by target, animations, dimming. */
interface Acts {
  readonly vis: ReadonlyMap<string, ReadonlyArray<Vis>>
  readonly anims: ReadonlyArray<Anim>
  readonly dims: ReadonlyArray<Dim>
  readonly overlays: ReadonlyArray<Overlaid>
}

/**
 * Ids for a timeline's animations, from `<target>~a<start>`: two of one target from one time get ids of their own,
 * the second `~2`, the third `~3`.
 */
const animIds = () => {
  const seen = new Map<string, number>()
  return (name: string, start: number): string => {
    const base = copyId(name, `a${start}`)
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : copyId(base, n)
  }
}

/** The acts a timeline's placed steps make: each target's reveals and hides, its animations, dimming and overlays. */
const gather = (spots: ReadonlyArray<Spot>, options: Motion.TimelineOptions, moving: boolean, fade: number): Acts => {
  const vis = new Map<string, Array<Vis>>()
  const anims: Array<Anim> = []
  const dims: Array<Dim> = []
  const overlays: Array<Overlaid> = []
  const idOf = animIds()
  let order = 0
  const visOf = (step: Extract<Acting, { readonly _tag: "Reveal" | "Hide" }>, name: string, i: number, w: Window) => {
    const dur = w.end - w.start
    const e = entrance(ready(step.preset, options), dur, i, step.easing)
    // Less motion: what moves becomes a short fade from its start; lines fade instead of drawing.
    const lowered = moving
      ? { ...w, entrance: e }
      : e.kinetic
      ? { start: w.start, end: w.start + Math.min(fade, dur), entrance: entrance(BUILTIN.fade, dur, i, undefined) }
      : { ...w, entrance: { ...e, draw: false } }
    const list = vis.get(name) ?? []
    list.push({ ...lowered, kind: isReveal(step) ? "reveal" : "hide", name, order: order++ })
    vis.set(name, list)
  }
  for (const spot of spots) {
    const step = spot.step
    if (isOverlay(step)) {
      const at = step.scene ?? step.at
      overlays.push({ ...spot, at: moving ? at : step.reduced ?? at })
    }
    if (!acting(step)) continue
    const dur = nonNeg(step.duration, 0)
    const ds = delays(step.targets.length, step.stagger)
    Array.forEach(step.targets, (name, i) => {
      const start = spot.start + (ds[i] ?? 0)
      const w = { start, end: start + dur }
      if (isReveal(step) || isHide(step)) visOf(step, name, i, w)
      else if (isAnimate(step)) {
        const frames = keyframes(step.keyframes, dur, step.easing)
        // Less motion keeps the fades and cuts to the end of the rest.
        const at = moving ? frames : (x: number) => ({ ...frames(1), opacity: frames(x).opacity })
        const cuts = step.overwrite === "all"
          ? KEYFRAME_CHANNELS
          : step.composite === "replace" || step.overwrite === "auto"
          ? channelsOf(step.keyframes)
          : []
        anims.push({ ...w, name, id: idOf(name, w.start), at, hold: true, cuts })
      } else if (moving) {
        const f = emphasis(step.preset, dur, nonNeg(step.amount, 1))
        anims.push({
          ...w,
          name,
          id: idOf(name, w.start),
          hold: false,
          at: (x) => ({ ...REST, pose: f(x).pose }),
          cuts: []
        })
      }
    })
    if (isEmphasis(step) && step.preset === "highlight") {
      const f = emphasis("highlight", dur, nonNeg(step.amount, 1))
      dims.push({ start: spot.start, end: spot.end, names: step.targets, at: (x) => f(x).dim })
    }
  }
  for (const list of vis.values()) list.sort((a, b) => a.start - b.start || a.order - b.order)
  return { vis, anims, dims, overlays }
}

/** When reveals and hides are done: after the last reveal, unless something hides (what is hidden stays hidden). */
const settledAfter = (vis: Acts["vis"]): number => {
  const lists = [...vis.values()]
  return Array.some(lists, (l) => Array.some(l, (v) => v.kind === "hide"))
    ? Infinity
    : Math.max(-Infinity, Number.ReducerMax.combineAll(Array.flatMap(lists, (l) => Array.map(l, (v) => v.end))))
}

/** What the acts do to a scene at a time: reveals and hides, then what moves held in groups made for it, then dimming. */
const actOn = ({ anims, dims, vis }: Acts) => {
  const until = settledAfter(vis)
  // A scene is named once while it shows: its marks' events and the groups they name stay what they are.
  const kept = new WeakMap<Scene.Scene, Named>()
  const namedOf = (scene: Scene.Scene): Named => {
    const known = kept.get(scene)
    if (known !== undefined) return known
    const made = namedIn(scene, vis)
    kept.set(scene, made)
    return made
  }
  return (scene: Scene.Scene, time: number): Scene.Scene => {
    if (time >= until && anims.length === 0 && dims.length === 0) return scene
    const shown = time < until ? visible(scene, namedOf(scene), time) : { scene, wraps: [] }
    if (anims.length === 0 && dims.length === 0) return wrapAll(shown.scene, shown.wraps)
    let out = shown.scene
    const moved: Array<Wrap> = []
    const on = Array.filter(anims, (a) => !(a.start > time || (!a.hold && time >= a.end)))
    Array.forEach(on, (a, i) => {
      let state = a.at(share(a, time))
      for (const b of on.slice(i + 1)) if (b.name === a.name && b.cuts.length > 0) state = cut(state, b.cuts)
      moved.push({ name: a.name, id: a.id, state })
      if (state.trim !== undefined) out = touched(out, picker(out, a.name), state.trim, 0)
    })
    for (const d of dims) {
      if (d.start > time || time >= d.end) continue
      const picks = Array.map(d.names, (n) => picker(out, n))
      out = touched(out, (m) => Array.some(picks, (p) => p(m)), undefined, d.at(share(d, time)))
    }
    return wrapAll(out, [...moved, ...shown.wraps])
  }
}

/**
 * What the reveals, hides, animations and emphasis do to a scene at a time (none, when nothing acts: every frame is
 * left as it is), and the overlays.
 */
const actsOf = (spots: ReadonlyArray<Spot>, options: Motion.TimelineOptions, moving: boolean, fade: number) => {
  const acts = gather(spots, options, moving, fade)
  const idle = acts.vis.size === 0 && acts.anims.length === 0 && acts.dims.length === 0
  return { act: idle ? undefined : actOn(acts), overlays: acts.overlays }
}

export const timeline = (
  steps: ReadonlyArray<Motion.Step>,
  options: Motion.TimelineOptions = {},
  fade?: number,
  wrapFirst?: WrapFirst,
  meta: Meta = {}
): Placed => {
  const moving = fade === undefined
  const frame = options.viewport
  const starts: Array<number> = []
  const placed = place(steps, options.narration ?? [], (step, start) => {
    if (!isShowStep(step)) return lengthOf(step)
    const later = Array.some(starts, Number.isLessThanOrEqualTo(start))
    starts.push(start)
    return later ? durationOf(step.transition) : 0
  })
  const spots = Array.copy(placed.spots)
  const rawShows = Array.map(
    Array.filter(
      Array.map(spots, (s, i) => ({ i, s })),
      (e): e is { readonly i: number; readonly s: Spot & { readonly step: ShowStep } } => isShow(e.s)
    ),
    ({ i, s }) => ({
      i,
      start: s.start,
      step: s.step
    })
  )
  rawShows.sort((a, b) => a.start - b.start || a.i - b.i)
  type Shown = Window & { readonly scene: Scene.Scene; readonly home: Box; readonly transition?: Motion.Transition }
  const shows: Array<Shown> = []
  // Each show after the first starts a fresh camera, unless it keeps the one before (`preserveCamera`).
  const resets: Array<Window> = []
  let last: Scene.Scene | undefined
  Array.forEach(rawShows, ({ i, start, step }, k) => {
    const held = frame === undefined ? { scene: step.scene, home: whole(step.scene) } : framed(step.scene, frame)
    const raw = last === undefined
      ? undefined
      : moving
      ? Transitions.between(last, held.scene, step.transition)
      : Transitions.reduced(Transitions.between(last, held.scene, step.transition), { fade: nonNeg(fade, FADE) })
    const tr = raw !== undefined && k === 1 && wrapFirst !== undefined ? wrapFirst(raw) : raw
    const w = { start, end: start + (tr?.durationMs ?? 0) }
    const spot = spots[i]
    if (spot !== undefined) spots[i] = { ...spot, ...w }
    last = held.scene
    if (k > 0 && step.preserveCamera !== true) resets.push(w)
    shows.push(tr === undefined ? { ...w, ...held } : { ...w, ...held, transition: tr })
  })
  const windows = windowsOf(steps, placed.windows, spots)
  const end = Math.max(0, Number.ReducerMax.combineAll(Array.map(windows, (w) => w.end)))
  const empty = Scene.empty(frame?.width ?? 0, frame?.height ?? 0)
  const settled = (time: number): { readonly scene: Scene.Scene; readonly home: Box } =>
    startedBy(shows, time) ?? shows[0] ?? { scene: empty, home: whole(empty) }
  const { act, overlays } = actsOf(spots, options, moving, nonNeg(fade, FADE))
  const into = intoOf(frame)
  const byStart = (a: Window, b: Window) => a.start - b.start
  const cameras = Array.map(Array.filter(spots, isCamera), (s) => ({ start: s.start, end: s.end, step: s.step }))
  const targets = Array.map(cameras.sort(byStart), (c) => {
    const { home, scene } = settled(c.start)
    return { ...c, scene, home, to: viewOf(c.step, scene, home), ease: curveOf(c.step.easing, c.end - c.start) }
  })
  const still = (scene: Scene.Scene): View => ({ box: into ?? whole(scene), rotate: 0, minZoom: 0, maxZoom: Infinity })
  /** The first show after `from`, up to `to`, that starts a fresh camera: any later one finds it home already. */
  const resetIn = (from: number, to: number): Window | undefined => {
    const reset = resets[countWhile(resets, (r) => r.start <= from)]
    return reset !== undefined && reset.start <= to ? reset : undefined
  }
  const views = Array.map(targets, (c, i) => {
    const before = targets[i - 1]
    return {
      ...c,
      from: before !== undefined && resetIn(before.start, c.start) === undefined ? before.to : still(c.scene)
    }
  })
  const focus = (time: number): ReadonlyArray<string> | undefined => {
    const view = startedBy(views, time)
    if (view === undefined) return undefined
    // A show since the camera started eases it back home over its transition: on the subject till it is home.
    const reset = resetIn(view.start, time)
    if (reset !== undefined && (!moving || time >= reset.end || reset.end <= reset.start)) return undefined
    const f = view.step.frame
    if (typeof f === "string" || isBox(f) || !names(view.scene, f)) return undefined
    return zoomOf(view.to, into, view.scene) > 1 ? f : undefined
  }
  const alongs = Array.map(Array.filter(spots, isAlong), (s) => ({ start: s.start, end: s.end, step: s.step }))
  const paths = Array.map(alongs.sort(byStart), (a) => ({ ...a, path: pathOf(settled(a.start).scene, a.step) }))
  const along = (scene: Scene.Scene, a: (typeof paths)[number], time: number): Scene.Scene => {
    if (a.path === undefined) return scene
    const raw = !moving || time >= a.end || a.end <= a.start ? 1 : (time - a.start) / (a.end - a.start)
    const { point } = Scene.pointAt(a.path.outline, { share: a.path.reverse ? 1 - raw : raw })
    return {
      ...scene,
      marks: Array.map(scene.marks, (m) => {
        if (m.id !== a.step.mark) return m
        const c = Geometry.center(Scene.bounds([m]))
        return Scene.move(m, { x: point.x - c.x, y: point.y - c.y })
      })
    }
  }
  const camera = (scene: Scene.Scene, c: (typeof views)[number], time: number): Scene.Scene => {
    const p = !moving || time >= c.end || c.end <= c.start ? 1 : c.ease((time - c.start) / (c.end - c.start))
    // A camera that follows frames its targets where they are now; any other, where they were as it started.
    const to = c.step.follow === true ? viewOf(c.step, scene, c.home) : c.to
    const { mode, rho } = c.step
    return shoot(scene, c.from, to, p, into, mode === undefined ? undefined : { mode, rho })
  }
  const seek = (time: number, withOverlays = true): Scene.Scene => {
    const first = shows[0]
    const show = shows[countWhile(shows, (s) => !(s.start > time)) - 1]
    // Before the first show: what it shows if it starts with the timeline (a time below 0), nothing if it comes later.
    let scene = show === undefined
      ? first !== undefined && first.start <= 0 ? first.scene : empty
      : show.transition !== undefined && time < show.end
      ? show.transition.sample(time - show.start)
      : show.scene
    if (act !== undefined) scene = act(scene, time)
    const over = withOverlays
      ? Array.filter(overlays, (o) => Number.between(time, { minimum: o.start, maximum: o.end }))
      : []
    for (const o of over) scene = drawnOver(scene, o.at(time - o.start))
    for (const a of paths) {
      if (!(a.start <= time)) break
      scene = along(scene, a, time)
    }
    const view = startedBy(views, time)
    if (view === undefined) return scene
    // A show since the camera started: the camera eases back to the whole scene over its transition, then is gone.
    const reset = resetIn(view.start, time)
    if (reset === undefined) return camera(scene, view, time)
    return !moving || time >= reset.end || reset.end <= reset.start
      ? scene
      : shoot(scene, view.to, still(scene), (time - reset.start) / (reset.end - reset.start), into)
  }
  // What its frames need: each shown scene, each camera's framing where it starts and where it rests (its zoom's
  // ends, so a picture is kept at the most pixels a camera shows it), and the scenes its signals say they draw.
  const manifest = (): Scene.Manifest =>
    Scene.manifestOf(
      [
        ...Array.map(shows, (s) => s.scene),
        ...Array.flatMap(views, (v) => [seek(v.start, false), seek(v.end, false)]),
        ...Array.map(meta.scenes ?? [], (f) => f())
      ],
      typeof meta.dynamic === "function"
        ? meta.dynamic()
        : meta.dynamic ?? Array.some(spots, (s) => isOverlay(s.step))
    )
  const fields = {
    durationMs: end,
    duration: Duration.millis(end),
    steps,
    viewport: frame,
    labels: meta.labels ?? new Map<string, number>(),
    problems: meta.problems ?? [],
    manifest,
    seek,
    sample: (ms: number) => seek(ms),
    at: (time: Duration.Input) => seek(ms(time, "offset")),
    atFrame: (i: number, fps: Units.Fps) => seek(frameTime(i, fps)),
    windows,
    [INSIDE]: { options, meta, ...(fade === undefined ? {} : { fade }), spots, settled, focus }
  }
  return Object.assign(Object.create(TimelineProto), fields)
}

/** Every field a placed timeline has: what a timeline compiled when first read reads through. */
const FIELDS = [
  "durationMs",
  "duration",
  "steps",
  "viewport",
  "labels",
  "problems",
  "manifest",
  "seek",
  "sample",
  "at",
  "atFrame",
  "windows",
  INSIDE
] as const

/**
 * A timeline placed when one of its fields is first read (`build`, once), with `own` fields of its own from the start:
 * what building on a timeline makes, so a chain of changes is compiled once, at its end.
 */
export const lazily = (build: () => Placed, own: object): Placed => {
  let built: Placed | undefined
  const force = (): Placed => (built ??= build())
  const self = Object.create(TimelineProto)
  for (const key of FIELDS) Object.defineProperty(self, key, { enumerable: true, get: () => force()[key] })
  return Object.assign(self, own)
}

export function reduced(motion: Motion.Transition, options?: Fade): Motion.Transition
export function reduced(motion: Motion.Timeline, options?: Fade): Motion.Timeline
export function reduced(m: Motion.Transition | Motion.Timeline, o?: Fade): Motion.Transition | Motion.Timeline {
  if (!isTimeline(m)) return Transitions.reduced(m, o)
  const fade = nonNeg(o?.fade, FADE)
  const meta = isPlaced(m) ? m[INSIDE].meta : {}
  return timeline(
    m.steps,
    isPlaced(m) ? m[INSIDE].options : {},
    fade,
    undefined,
    meta.source === undefined ? meta : { ...meta, source: { ...meta.source, fade } }
  )
}

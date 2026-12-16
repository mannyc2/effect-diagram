/**
 * Timelines: steps placed on one time line (shows, reveals and hides, animations and emphasis, overlays, camera
 * moves, marks sent along a path, holds, and parallels and sequences of them), each after the one before it, with
 * it, at a time or on a narrated word; and the reduced form of every motion. A timeline is a pure function of time,
 * as a transition is.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import { framed, intoOf, mapped, shoot, type View, whole } from "./camera.ts"
import type { Spec } from "./clipCore.ts"
import { curveOf, nonNeg } from "./curve.ts"
import type * as Motion from "./motionTypes.ts"
import { TimelineTypeId } from "./motionTypes.ts"
import { centre, middle } from "./pair.ts"
import { type Leaf, place, type Spot, type Window } from "./place.ts"
import { BUILTIN, delays, emphasis, entrance, keyframes, presetOf, type State } from "./presets.ts"
import { frameTime } from "./signal.ts"
import { type Named, namedIn, picker, touched, type Vis, visible, type Wrap, wrapAll } from "./targets.ts"
import { between, durationOf, FADE, reducedTransition, softly } from "./tween.ts"

type Box = Scene.Box
type Along = Extract<Leaf, { readonly _tag: "Along" }>
type CameraStep = Extract<Leaf, { readonly _tag: "Camera" }>
type Fade = { readonly fade?: number | undefined }
/** What a live timeline does to the first transition after an interrupt (carry the marks' velocity). */
export type WrapFirst = (tr: Motion.Transition) => Motion.Transition

const PADDING = 24
const INSIDE: unique symbol = /*#__PURE__*/ Symbol.for("effect-diagram/Motion/inside")

/** What an animation writes of a target: its pose, its opacity, its blur, how much of its lines is drawn. */
type Channel = "pose" | "opacity" | "blur" | "trim"
const CHANNELS: ReadonlyArray<Channel> = ["pose", "opacity", "blur", "trim"]

/**
 * A step acting on targets after the reveals: its window, how its targets look over it, whether that holds, the
 * channels it writes, and those it cuts of earlier animations of its target from its start (`replace`, `overwrite`).
 */
interface Anim extends Window {
  readonly name: string
  readonly id: string
  readonly at: (x: number) => State
  readonly hold: boolean
  readonly cuts: ReadonlyArray<Channel>
}

/** The channels an animation's keyframes write. */
const channelsOf = (keyframes: ReadonlyArray<Motion.Keyframe>): ReadonlyArray<Channel> =>
  Array.filter(CHANNELS, (c) => Array.some(keyframes, (k) => k[c] !== undefined))

/** A state with `cuts` left as drawn: what a later animation that replaces those channels leaves of this one. */
const cut = (state: State, cuts: ReadonlyArray<Channel>): State => ({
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
  readonly spec?: Spec
}

/** What a timeline keeps for its reduced form and `Motion.audit`: what it was built with and where each step sits. */
export interface Inside {
  readonly options: Motion.TimelineOptions
  readonly meta: Meta
  readonly spots: ReadonlyArray<Spot>
  /** The scene showing when a time comes, settled, and where its own box lands in the frame. */
  readonly settled: (time: number) => { readonly scene: Scene.Scene; readonly home: Box }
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

const TimelineProto = {
  [TimelineTypeId]: TimelineTypeId,
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  },
  toJSON(this: Placed) {
    return json(this)
  },
  toString(this: Placed) {
    return Inspectable.toStringUnknown(json(this))
  },
  [Inspectable.NodeInspectSymbol](this: Placed) {
    return json(this)
  }
}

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
      const marks = Array.filter(
        scene.marks,
        (m) => m.id === name || m.part === name || m.parts?.includes(name) === true
      )
      const p = scene.points[name] ?? (marks.length === 0 ? undefined : middle(Scene.bounds(marks)))
      return p === undefined ? [] : [p]
    })
    if (stops.length === 0) return undefined
    o = Scene.polyline(stops)
  }
  if (step.from === undefined && step.to === undefined) return { outline: o, reverse: false }
  const [from, to] = [step.from ?? 0, step.to ?? 1]
  return from > to
    ? { outline: Scene.trim(o, to, from), reverse: true }
    : { outline: Scene.trim(o, from, to), reverse: false }
}

type Acting = Extract<Leaf, { readonly _tag: "Reveal" | "Hide" | "Animate" | "Emphasis" }>
const acting = (step: Leaf): step is Acting =>
  step._tag === "Reveal" || step._tag === "Hide" || step._tag === "Animate" || step._tag === "Emphasis"

/** How long a leaf lasts from its start: a staggered one until its last target is done. */
export const lengthOf = (step: Exclude<Leaf, { readonly _tag: "Show" }>): number => {
  const own = nonNeg(step.duration, 0)
  return acting(step) ? own + Math.max(0, Number.ReducerMax.combineAll(delays(step.targets.length, step.stagger))) : own
}

const isBox = (f: CameraStep["frame"]): f is Box => typeof f === "object" && "width" in f

type ShowStep = Extract<Leaf, { readonly _tag: "Show" }>
const isShow = (s: Spot): s is Spot & { readonly step: ShowStep } => s.step._tag === "Show"
const isCamera = (s: Spot): s is Spot & { readonly step: CameraStep } => s.step._tag === "Camera"
const isAlong = (s: Spot): s is Spot & { readonly step: Along } => s.step._tag === "Along"

/** Whether some ids name a mark, a part or a group of the scene. */
const names = (scene: Scene.Scene, ids: ReadonlyArray<string>): boolean =>
  ids.length > 0 &&
  (Array.some(scene.marks, (m) =>
    ids.includes(m.id) || (m.part !== undefined && ids.includes(m.part)) ||
    (m.parts !== undefined && Array.some(m.parts, (p) => ids.includes(p)))) ||
    (scene.groups !== undefined && Array.some(scene.groups, (g) => ids.includes(g.id))))

/** What a camera frames in the scene showing as it starts: `home` when it names nothing there. */
const viewOf = (step: CameraStep, scene: Scene.Scene, home: Box): View => {
  const pad = nonNeg(step.padding, PADDING)
  const f = step.frame
  const box = f === "all"
    ? Scene.boundsOf(scene, Array.map(scene.marks, (m) => m.id), pad)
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
    let n = 1
    while (taken.has(`${g.id}~o${n}`)) n++
    taken.add(`${g.id}~o${n}`)
    names.set(g.id, `${g.id}~o${n}`)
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

/**
 * What the reveals, hides, animations and emphasis do to a scene at a time, and the overlays: reveals and hides one
 * mark at a time, then what moves held in groups made for it (animations inside, reveals outside), then dimming.
 */
const actsOf = (spots: ReadonlyArray<Spot>, options: Motion.TimelineOptions, moving: boolean, fade: number) => {
  const vis = new Map<string, Array<Vis>>()
  const anims: Array<Anim> = []
  const dims: Array<Dim> = []
  const overlays: Array<Window & { readonly at: (t: number) => Drawn }> = []
  let order = 0
  const seen = new Map<string, number>()
  // Two animations of one target from one time get ids of their own: the second `~2`, the third `~3`.
  const idOf = (base: string): string => {
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base}~${n}`
  }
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
    list.push({ ...lowered, kind: step._tag === "Reveal" ? "reveal" : "hide", name, order: order++ })
    vis.set(name, list)
  }
  for (const spot of spots) {
    const step = spot.step
    if (step._tag === "Overlay") {
      const at = step.scene ?? step.at
      overlays.push({ ...spot, at: moving ? at : step.reduced ?? at })
    }
    if (!acting(step)) continue
    const dur = nonNeg(step.duration, 0)
    const ds = delays(step.targets.length, step.stagger)
    Array.forEach(step.targets, (name, i) => {
      const start = spot.start + (ds[i] ?? 0)
      const w = { start, end: start + dur }
      if (step._tag === "Reveal" || step._tag === "Hide") visOf(step, name, i, w)
      else if (step._tag === "Animate") {
        const frames = keyframes(step.keyframes, dur, step.easing)
        // Less motion keeps the fades and cuts to the end of the rest.
        const at = moving ? frames : (x: number) => ({ ...frames(1), opacity: frames(x).opacity })
        const cuts = step.overwrite === "all"
          ? CHANNELS
          : step.composite === "replace" || step.overwrite === "auto"
          ? channelsOf(step.keyframes)
          : []
        anims.push({ ...w, name, id: idOf(`${name}~a${w.start}`), at, hold: true, cuts })
      } else if (moving) {
        const f = emphasis(step.preset, dur, nonNeg(step.amount, 1))
        anims.push({
          ...w,
          name,
          id: idOf(`${name}~a${w.start}`),
          hold: false,
          at: (x) => ({ ...REST, pose: f(x).pose }),
          cuts: []
        })
      }
    })
    if (step._tag === "Emphasis" && step.preset === "highlight") {
      const f = emphasis("highlight", dur, nonNeg(step.amount, 1))
      dims.push({ start: spot.start, end: spot.end, names: step.targets, at: (x) => f(x).dim })
    }
  }
  const lists = [...vis.values()]
  for (const list of lists) list.sort((a, b) => a.start - b.start || a.order - b.order)
  // After the last reveal nothing is left to do, unless something hides: what is hidden stays hidden.
  const until = Array.some(lists, (l) => Array.some(l, (v) => v.kind === "hide"))
    ? Infinity
    : Math.max(-Infinity, Number.ReducerMax.combineAll(Array.flatMap(lists, (l) => Array.map(l, (v) => v.end))))
  // A scene is named once while it shows: its marks' events and the groups they name stay what they are.
  const kept = new WeakMap<Scene.Scene, Named>()
  const namedOf = (scene: Scene.Scene): Named => {
    const known = kept.get(scene)
    if (known !== undefined) return known
    const made = namedIn(scene, vis)
    kept.set(scene, made)
    return made
  }
  const act = (scene: Scene.Scene, time: number): Scene.Scene => {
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
  // A timeline nothing acts in leaves every frame as it is.
  return { act: vis.size === 0 && anims.length === 0 && dims.length === 0 ? undefined : act, overlays }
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
    if (step._tag !== "Show") return lengthOf(step)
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
      ? between(last, held.scene, step.transition)
      : softly(last, held.scene, step.transition ?? {}, nonNeg(fade, FADE))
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
    Option.getOrUndefined(Array.findLast(shows, (s) => s.start <= time)) ?? shows[0] ??
      { scene: empty, home: whole(empty) }
  const { act, overlays } = actsOf(spots, options, moving, nonNeg(fade, FADE))
  const into = intoOf(frame)
  const byStart = (a: Window, b: Window) => a.start - b.start
  const cameras = Array.map(Array.filter(spots, isCamera), (s) => ({ start: s.start, end: s.end, step: s.step }))
  const targets = Array.map(cameras.sort(byStart), (c) => {
    const { home, scene } = settled(c.start)
    return { ...c, scene, home, to: viewOf(c.step, scene, home), ease: curveOf(c.step.easing, c.end - c.start) }
  })
  const still = (scene: Scene.Scene): View => ({ box: into ?? whole(scene), rotate: 0, minZoom: 0, maxZoom: Infinity })
  /** The last show after `from`, up to `to`, that starts a fresh camera. */
  const resetIn = (from: number, to: number): Window | undefined =>
    Option.getOrUndefined(Array.findLast(resets, (r) => r.start > from && r.start <= to))
  const views = Array.map(targets, (c, i) => {
    const before = targets[i - 1]
    return {
      ...c,
      from: before !== undefined && resetIn(before.start, c.start) === undefined ? before.to : still(c.scene)
    }
  })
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
        const c = centre(m)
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
    let scene = first !== undefined && (first.start <= 0 || time >= first.start) ? first.scene : empty
    for (const show of shows) {
      if (show.start > time) break
      scene = show.transition !== undefined && time < show.end ? show.transition.sample(time - show.start) : show.scene
    }
    if (act !== undefined) scene = act(scene, time)
    const over = withOverlays
      ? Array.filter(overlays, (o) => Number.between(time, { minimum: o.start, maximum: o.end }))
      : []
    for (const o of over) scene = drawnOver(scene, o.at(time - o.start))
    for (const a of paths) if (a.start <= time) scene = along(scene, a, time)
    const view = Option.getOrUndefined(Array.findLast(views, (c) => c.start <= time))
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
        : meta.dynamic ?? Array.some(spots, (s) => s.step._tag === "Overlay")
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
    at: (time: Duration.Input) => seek(Units.millisUnsafe(time, "offset")),
    atFrame: (i: number, fps: Units.Fps) => seek(frameTime(i, fps)),
    windows,
    [INSIDE]: { options, meta, spots, settled }
  }
  return Object.assign(Object.create(TimelineProto), fields)
}

export function reduced(motion: Motion.Transition, options?: Fade): Motion.Transition
export function reduced(motion: Motion.Timeline, options?: Fade): Motion.Timeline
export function reduced(m: Motion.Transition | Motion.Timeline, o?: Fade): Motion.Transition | Motion.Timeline {
  return isTimeline(m)
    ? timeline(
      m.steps,
      isPlaced(m) ? m[INSIDE].options : {},
      nonNeg(o?.fade, FADE),
      undefined,
      isPlaced(m) ? m[INSIDE].meta : {}
    )
    : reducedTransition(m, o)
}

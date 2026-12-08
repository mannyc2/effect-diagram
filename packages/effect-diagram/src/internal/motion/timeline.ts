/**
 * Timelines: steps placed on one time line (shows, reveals, overlays, camera moves, marks sent along a path, holds),
 * each after the one before it, at a time or on a narrated word; and the reduced form of every motion. A timeline is
 * a pure function of time, as a transition is.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Scene from "../../Scene.ts"
import { easing, lerp, nonNeg } from "./curve.ts"
import type * as Motion from "./motionTypes.ts"
import { centre, middle } from "./pair.ts"
import { between, DURATION, FADE, faded, ID, reducedTransition, softly } from "./tween.ts"

type Mark = Scene.Mark
type Box = Scene.Box
type Window = { readonly start: number; readonly end: number }
type Narration = ReadonlyArray<{ readonly word: string; readonly time: number }>
type Along = Extract<Motion.Step, { readonly _tag: "Along" }>
type ShowStep = Extract<Motion.Step, { readonly _tag: "Show" }>
type Fade = { readonly fade?: number | undefined }
/** What a live timeline does to the first transition after an interrupt (carry the marks' velocity). */
export type WrapFirst = (tr: Motion.Transition) => Motion.Transition

const PADDING = 24
const EMPTY = /*#__PURE__*/ Scene.empty(0, 0)
const NARRATION: unique symbol = /*#__PURE__*/ Symbol.for("effect-diagram/Motion/narration")

/** A timeline with each step's window, its narration, and a seek that can leave the overlays out. */
export interface Placed extends Motion.Timeline {
  readonly windows: ReadonlyArray<Window>
  readonly at: (time: number, overlays?: boolean) => Scene.Scene
  readonly [NARRATION]: Narration
}

const whole = (scene: Scene.Scene): Box => ({ x: 0, y: 0, width: scene.width, height: scene.height })
const startOf = (s: Motion.Start | undefined, narration: Narration, cursor: number): number =>
  s?._tag === "At"
    ? (Number.isFinite(s.time) ? s.time : cursor)
    : s?._tag === "Cue"
    ? Option.getOrUndefined(Array.findFirst(narration, (w) => w.word === s.word))?.time ?? cursor
    : cursor

const pathOf = (scene: Scene.Scene, step: Along) => {
  let o: Scene.Outline
  if ("points" in step.through) {
    if (step.through.points.length < 2) return undefined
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

export const timeline = (
  steps: ReadonlyArray<Motion.Step>,
  narration: Narration = [],
  fade?: number,
  wrapFirst?: WrapFirst
): Placed => {
  const moving = fade === undefined
  const rawShows: Array<{ readonly index: number; readonly start: number; readonly step: ShowStep }> = []
  const reveals = new Map<string, Window>()
  const overlays: Array<Window & { readonly at: (t: number) => ReadonlyArray<Mark> }> = []
  const cameras: Array<Window & { readonly frame: ReadonlyArray<string> }> = []
  const alongs: Array<Window & { readonly step: Along }> = []
  const windows: Array<Window> = []
  let cursor = 0
  Array.forEach(steps, (step, i) => {
    const start = startOf(step.start, narration, cursor)
    const dur = step._tag === "Show"
      ? (Array.some(rawShows, (r) => r.start <= start) ? nonNeg(step.transition?.duration, DURATION) : 0)
      : nonNeg(step.duration, 0)
    const w = { start, end: start + dur }
    if (step._tag === "Show") rawShows.push({ index: i, start, step })
    else if (step._tag === "Reveal") {
      for (const p of step.parts) if ((reveals.get(p)?.start ?? Infinity) > start) reveals.set(p, w)
    } else if (step._tag === "Overlay") overlays.push({ ...w, at: moving ? step.at : step.reduced ?? step.at })
    else if (step._tag === "Camera") cameras.push({ ...w, frame: step.frame })
    else if (step._tag === "Along") alongs.push({ ...w, step })
    windows.push(w)
    cursor = w.end
  })
  rawShows.sort((a, b) => a.start - b.start || a.index - b.index)
  const shows: Array<Window & { readonly scene: Scene.Scene; readonly transition: Motion.Transition | undefined }> = []
  let last: Scene.Scene | undefined
  Array.forEach(rawShows, ({ index, start, step }, k) => {
    const raw = last === undefined
      ? undefined
      : moving
      ? between(last, step.scene, step.transition)
      : softly(last, step.scene, step.transition ?? {}, fade)
    const tr = raw !== undefined && k === 1 && wrapFirst !== undefined ? wrapFirst(raw) : raw
    const w = { start, end: start + (tr?.duration ?? 0) }
    windows[index] = w
    shows.push({ ...w, scene: (last = step.scene), transition: tr })
  })
  const end = Array.reduce(windows, 0, (max, w) => Math.max(max, w.end))
  const byStart = (a: Window, b: Window) => a.start - b.start
  const settled = (time: number) =>
    Option.getOrUndefined(Array.findLast(shows, (s) => s.start <= time))?.scene ?? shows[0]?.scene ?? EMPTY
  const framed = Array.map(cameras.sort(byStart), (c) => {
    const scene = settled(c.start)
    const has = c.frame.length > 0 &&
      Array.some(scene.marks, (m) =>
        c.frame.includes(m.id) || (m.part !== undefined && c.frame.includes(m.part)) ||
        (m.parts !== undefined && Array.some(m.parts, (p) => c.frame.includes(p))))
    const box = has ? Scene.frame(scene, c.frame, PADDING) : whole(scene)
    return { ...c, scene, to: box.width > 0 && box.height > 0 ? box : whole(scene) }
  })
  const views = Array.map(framed, (c, i) => ({ ...c, from: framed[i - 1]?.to ?? whole(c.scene) }))
  const paths = Array.map(alongs.sort(byStart), (a) => ({ ...a, path: pathOf(settled(a.start), a.step) }))
  const revealed = Math.max(-Infinity, ...Array.map([...reveals.values()], (w) => w.end))
  const ease = easing("ease-in-out")
  const reveal = (m: Mark, time: number): ReadonlyArray<Mark> => {
    const keys = [m.id, ...(m.part === undefined ? [] : [m.part]), ...(m.parts ?? [])]
    let w: Window | undefined
    for (const k of keys) {
      const r = reveals.get(k)
      if (r !== undefined && (w === undefined || r.start < w.start)) w = r
    }
    if (w === undefined || time >= w.end) return [m]
    if (time < w.start) return []
    const p = (time - w.start) / (w.end - w.start)
    return [
      m._tag === "Path" && !m.outline.closed && moving ? { ...m, outline: Scene.trim(m.outline, 0, p) } : faded(m, p)
    ]
  }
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
    const p = !moving || time >= c.end || c.end <= c.start ? 1 : ease((time - c.start) / (c.end - c.start))
    const [x, y, w, h] = [
      lerp(c.from.x, c.to.x, p),
      lerp(c.from.y, c.to.y, p),
      lerp(c.from.width, c.to.width, p),
      lerp(c.from.height, c.to.height, p)
    ]
    const k = w > 0 && h > 0 ? Math.min(scene.width / w, scene.height / h) : 0
    const [e, f] = [scene.width / 2 - k * (x + w / 2), scene.height / 2 - k * (y + h / 2)]
    if (!Number.isFinite(k) || k <= 0 || (k === 1 && e === 0 && f === 0)) return scene
    const t = scene.camera ?? ID
    // One map for the scene, not one per mark: a group pinned to the viewport stays where it is.
    return { ...scene, camera: [k * t[0], k * t[1], k * t[2], k * t[3], k * t[4] + e, k * t[5] + f] }
  }
  const at = (time: number, withOverlays = true): Scene.Scene => {
    const first = shows[0]
    let scene = first !== undefined && (first.start <= 0 || time >= first.start) ? first.scene : EMPTY
    for (const show of shows) {
      if (show.start > time) break
      scene = show.transition !== undefined && time < show.end ? show.transition.at(time - show.start) : show.scene
    }
    if (time < revealed) scene = { ...scene, marks: Array.flatMap(scene.marks, (m) => reveal(m, time)) }
    const over = withOverlays ? Array.filter(overlays, (o) => o.start <= time && time <= o.end) : []
    if (over.length > 0) scene = Scene.overlay(scene, Array.flatMap(over, (o) => o.at(time - o.start)))
    for (const a of paths) if (a.start <= time) scene = along(scene, a, time)
    const view = Option.getOrUndefined(Array.findLast(views, (c) => c.start <= time))
    return view === undefined ? scene : camera(scene, view, time)
  }
  return { duration: end, steps, at, windows, [NARRATION]: narration }
}

const isPlaced = (m: Motion.Timeline): m is Placed => NARRATION in m

export function reduced(motion: Motion.Transition, options?: Fade): Motion.Transition
export function reduced(motion: Motion.Timeline, options?: Fade): Motion.Timeline
export function reduced(m: Motion.Transition | Motion.Timeline, o?: Fade): Motion.Transition | Motion.Timeline {
  return "steps" in m
    ? timeline(m.steps, isPlaced(m) ? m[NARRATION] : undefined, nonNeg(o?.fade, FADE))
    : reducedTransition(m, o)
}

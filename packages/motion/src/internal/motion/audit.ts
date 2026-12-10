/**
 * A timeline checked as it plays: frames taken at `fps` and at every step's start and end, each checked for text too
 * small to read where the camera leaves it and for text outside the frame's safe area, each problem with the time it
 * shows from and to; and the steps that name a preset, a target or a word nothing has. Pure.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Frame from "@effect-diagram/scene/Frame"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as String from "effect/String"
import type * as Motion from "./motionTypes.ts"
import type { Spot } from "./place.ts"
import { presetOf } from "./presets.ts"
import { insideOf } from "./timeline.ts"

/** What `audit` checks against: how often it looks, the least text size, and the box text keeps to. */
export interface AuditOptions {
  /** Frames a second it looks at, besides every step's start and end; 10 unless given. */
  readonly fps?: number | undefined
  /** The least text size in px, as drawn; `Scene.lint`'s 11 unless given. */
  readonly minText?: number | undefined
  /** The box text stays inside; the timeline's frame's safe box unless given. */
  readonly safeArea?: Scene.Box | undefined
}

const SAMPLED: ReadonlyArray<string> = ["small-text", "outside-safe-area"]

/** Earliest first. */
const byStart: Order.Order<Motion.Finding> = /*#__PURE__*/ Order.mapInput(Order.Number, (f) => f.start)

/** What follows a mark's id in `small-text`'s message: its size, which changes as a camera moves. */
const SIZE = / is \S+ px, under \S+$/

/** One problem as it shows over the frames: the same check of the same mark, by its whole id (spaces and all). */
const keyOf = (p: Problem.Problem) => `${p.code}\u0000${p.at}\u0000${String.replace(p.message, SIZE, "")}`

/** The times to look at: every frame at `fps`, and each step's start and end, in order, each once. */
const timesOf = (duration: number, fps: number, spots: ReadonlyArray<Spot>): ReadonlyArray<number> => {
  const end = globalThis.Number.isFinite(duration) && duration > 0 ? duration : 0
  const frames = Array.makeBy(Math.floor((end * fps) / 1000) + 1, (i) => (i * 1000) / fps)
  const edges = Array.flatMap(spots, (s) => [s.start, s.end])
  return Array.dedupe(
    Array.sort(
      Array.filter([...frames, ...edges, end], (t) => Number.between(t, { minimum: 0, maximum: end })),
      Order.Number
    )
  )
}

/** Problems the frames show, each over the times it shows: from the first frame it shows in to the last. */
const sampled = (
  timeline: Motion.Timeline,
  times: ReadonlyArray<number>,
  lint: Scene.LintOptions
): ReadonlyArray<Motion.Finding> => {
  const open = new Map<string, { start: number; end: number; readonly problem: Problem.Problem }>()
  const out: Array<Motion.Finding> = []
  for (const t of times) {
    const now = new Set<string>()
    for (const p of Scene.lint(timeline.at(t), lint)) {
      if (!SAMPLED.includes(p.code)) continue
      const key = keyOf(p)
      now.add(key)
      const o = open.get(key)
      if (o === undefined) open.set(key, { start: t, end: t, problem: p })
      else o.end = t
    }
    for (const [key, o] of open) {
      if (now.has(key)) continue
      out.push(o)
      open.delete(key)
    }
  }
  return [...out, ...open.values()]
}

/** Whether a name picks something in a scene: a mark by id, a part by key, or a group by id. */
const picks = (scene: Scene.Scene, name: string) =>
  Array.some(scene.marks, (m) => m.id === name || m.part === name || m.parts?.includes(name) === true) ||
  (scene.groups !== undefined && Array.some(scene.groups, (g) => g.id === name))

/** The names a step gives, each with where it is in the step. */
const namesOf = (step: Spot["step"]): ReadonlyArray<readonly [string, string]> => {
  switch (step._tag) {
    case "Reveal":
    case "Hide":
    case "Animate":
    case "Emphasis":
      return Array.map(step.targets, (t, j) => [t, `/targets/${j}`] as const)
    case "Camera":
      return typeof step.frame === "string" || "width" in step.frame
        ? []
        : Array.map(step.frame, (t, j) => [t, `/frame/${j}`] as const)
    case "Along":
      return [[step.mark, "/mark"]]
    default:
      return []
  }
}

/** What a step names that nothing has: a preset no timeline knows, a target or a cue word that is not there. */
const named = (
  spot: Spot,
  scene: Scene.Scene,
  options: Motion.TimelineOptions
): ReadonlyArray<Motion.Finding> => {
  const { path, step } = spot
  const found = (problem: Problem.Problem) => ({ start: spot.start, end: spot.end, problem })
  const out: Array<Motion.Finding> = []
  if ((step._tag === "Reveal" || step._tag === "Hide") && typeof step.preset === "string") {
    if (presetOf(step.preset, options.presets) === undefined) {
      out.push(found(Problem.make("unknown-preset", `${path}/preset`, `no preset is named ${step.preset}`)))
    }
  }
  for (const [name, at] of namesOf(step)) {
    if (!picks(scene, name)) out.push(found(Problem.make("dangling-ref", `${path}${at}`, `nothing is named ${name}`)))
  }
  const cue = step.start
  if (cue?._tag === "Cue" && !Array.some(options.narration ?? [], (w) => w.word === cue.word)) {
    out.push(found(Problem.make("dangling-ref", `${path}/start/word`, `the narration never says ${cue.word}`)))
  }
  return out
}

/**
 * A timeline's problems with the times they show: text the camera shrinks under `minText`, text outside the safe
 * area, presets, targets and cue words that name nothing; in order of when they start.
 */
export const audit = (timeline: Motion.Timeline, options: AuditOptions = {}): ReadonlyArray<Motion.Finding> => {
  const inside = insideOf(timeline)
  const fps = options.fps !== undefined && globalThis.Number.isFinite(options.fps) && options.fps > 0 ? options.fps : 10
  const frame = timeline.frame ?? inside.options.frame
  const safeArea = options.safeArea ?? (frame === undefined ? undefined : Frame.safeBox(frame))
  const lint: Scene.LintOptions = { minText: options.minText, safeArea }
  const reveal = inside.options.reveal
  const fallback = typeof reveal === "string" && presetOf(reveal, inside.options.presets) === undefined
    ? [{
      start: 0,
      end: timeline.duration,
      problem: Problem.make("unknown-preset", "/reveal", `no preset is named ${reveal}`)
    }]
    : []
  const static_ = Array.flatMap(inside.spots, (s) => named(s, inside.settled(s.start).scene, inside.options))
  const moving = sampled(timeline, timesOf(timeline.duration, fps, inside.spots), lint)
  return Array.sort([...fallback, ...static_, ...moving], byStart)
}

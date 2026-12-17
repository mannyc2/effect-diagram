/**
 * A timeline checked as it plays: frames taken at `fps` and at every step's start and end, each checked for text too
 * small to read where the camera leaves it and for text outside the frame's safe area, each problem with the time it
 * shows from and to; and the steps that name a preset, a target or a word nothing has. Pure.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { presetOf } from "./presets.ts"
import type * as Motion from "./step.ts"
import { answers, picksIn, type Spot } from "./step.ts"
import { insideOf } from "./timeline.ts"

/** What `audit` checks against: how often it looks, the least text size, and the box text keeps to. */
export interface AuditOptions {
  /**
   * Frames a second it looks at, besides every step's start and end (a film's: every line's moments, contacts and the
   * ends of its moves); 10 unless given.
   */
  readonly fps?: number | undefined
  /** The least text size in px, as drawn; `Scene.lint`'s 11 unless given. */
  readonly minText?: number | undefined
  /** The box text stays inside; the timeline's frame's safe box (a film's whole frame) unless given. */
  readonly safeArea?: Scene.Box | undefined
}

const SAMPLED: ReadonlyArray<string> = ["small-text", "outside-safe-area"]

/** Earliest first. */
const byStart: Order.Order<Motion.Finding> = /*#__PURE__*/ Order.mapInput(Order.Number, (f) => f.start)

/** How often an audit looks, in frames a second: `fps` when it is a rate, else 10. */
export const fpsOf = (fps: number | undefined): number =>
  fps !== undefined && globalThis.Number.isFinite(fps) && fps > 0 ? fps : 10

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

/** What a look at a timeline or a film found: where it looked (a time, a frame), and what `Scene.lint` said there. */
export interface Sample<A> {
  readonly at: A
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** A problem over the looks in a row that show it: from the first to the last. */
export interface Run<A> {
  readonly first: A
  readonly last: A
  readonly problem: Problem.Problem
}

/**
 * The problems a moving picture can show for a while (text too small, text outside the safe area), each over every
 * run of looks in a row that show it, in the order the runs end.
 */
export const runsOf = <A>(samples: ReadonlyArray<Sample<A>>): ReadonlyArray<Run<A>> => {
  const open = new Map<string, { readonly first: A; last: A; readonly problem: Problem.Problem }>()
  const out: Array<Run<A>> = []
  for (const sample of samples) {
    const now = new Set<string>()
    for (const p of sample.problems) {
      if (!SAMPLED.includes(p.code)) continue
      const key = keyOf(p)
      now.add(key)
      const o = open.get(key)
      if (o === undefined) open.set(key, { first: sample.at, last: sample.at, problem: p })
      else o.last = sample.at
    }
    for (const [key, o] of open) {
      if (now.has(key)) continue
      out.push(o)
      open.delete(key)
    }
  }
  return [...out, ...open.values()]
}

/** Where a mark is drawn in its scene's frame: its box through every map (its own, its groups', the camera's). */
const drawnBox = (scene: Scene.Scene, m: Scene.Mark): Scene.Box =>
  Scene.bounds([{ ...m, transform: Scene.worldTransform(scene, m), pose: undefined }])

/**
 * The scene without its text that lies wholly outside its frame: what a camera crops away (or a scene's edge) leaves
 * nothing to read, so nothing to check. Text partly in the frame stays, and is checked.
 */
const onFrame = (scene: Scene.Scene): Scene.Scene => {
  const w = scene.width
  const h = scene.height
  const seen = (b: Scene.Box) => b.x < w && b.y < h && b.x + b.width > 0 && b.y + b.height > 0
  const marks = Array.filter(scene.marks, (m) => m._tag !== "Text" || seen(drawnBox(scene, m)))
  return marks.length === scene.marks.length ? scene : { ...scene, marks }
}

/** Whether a mark is the subject's: it answers to one of the names, or sits in a group of one, at any depth. */
const ofSubject = (scene: Scene.Scene, m: Scene.Mark, names: ReadonlyArray<string>): boolean => {
  if (Array.some(names, (n) => answers(m, n))) return true
  const seen = new Set<string>()
  let group = m.group
  while (group !== undefined && !seen.has(group)) {
    if (names.includes(group)) return true
    seen.add(group)
    const id = group
    group = Option.getOrUndefined(Array.findFirst(scene.groups ?? [], (g) => g.id === id))?.parent
  }
  return false
}

/**
 * What `Scene.lint` finds in a frame: every text the frame shows checked for its size; and for the safe area, every
 * one, or while the camera zooms in on a subject (`focus`), the subject's alone. A zoom onto a subject crops what is
 * around it on purpose, so a text off it running past the safe area is the shot, not a fault (spec 03 §5).
 */
const lintAt = (
  scene: Scene.Scene,
  lint: Scene.LintOptions,
  subject: ReadonlyArray<string> | undefined
): ReadonlyArray<Problem.Problem> => {
  const shown = onFrame(scene)
  if (subject === undefined || lint.safeArea === undefined) return Scene.lint(shown, lint)
  const own = Array.filter(shown.marks, (m) => m._tag !== "Text" || ofSubject(shown, m, subject))
  return [
    ...Scene.lint(shown, { ...lint, safeArea: undefined }),
    ...Array.filter(Scene.lint({ ...shown, marks: own }, lint), (p) => p.code === "outside-safe-area")
  ]
}

/** Problems the frames show, each over the times it shows: from the first frame it shows in to the last. */
const sampled = (
  timeline: Motion.Timeline,
  times: ReadonlyArray<number>,
  lint: Scene.LintOptions,
  focus: (time: number) => ReadonlyArray<string> | undefined
): ReadonlyArray<Motion.Finding> =>
  Array.map(
    runsOf(Array.map(times, (t) => ({ at: t, problems: lintAt(timeline.at(t), lint, focus(t)) }))),
    (run): Motion.Finding => ({ start: run.first, end: run.last, problem: run.problem })
  )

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
    if (!picksIn(scene, name)) out.push(found(Problem.make("dangling-ref", `${path}${at}`, `nothing is named ${name}`)))
  }
  const cue = step.start
  if (cue?._tag === "Cue" && !Array.some(options.narration ?? [], (w) => w.word === cue.word)) {
    out.push(found(Problem.make("dangling-ref", `${path}/start/word`, `the narration never says ${cue.word}`)))
  }
  return out
}

/**
 * A timeline's problems with the times they show: text the camera shrinks under `minText`, text outside the safe
 * area (text wholly outside the frame is not checked, nor, while the camera zooms in on a subject, text off it),
 * presets, targets and cue words that name nothing; in order of when they start.
 */
export const audit = (timeline: Motion.Timeline, options: AuditOptions = {}): ReadonlyArray<Motion.Finding> => {
  const inside = insideOf(timeline)
  const fps = fpsOf(options.fps)
  const frame = timeline.viewport ?? inside.options.viewport
  const safeArea = options.safeArea ?? (frame === undefined ? undefined : Viewport.safeBox(frame))
  const lint: Scene.LintOptions = { minText: options.minText, safeArea }
  const reveal = inside.options.reveal
  const fallback = typeof reveal === "string" && presetOf(reveal, inside.options.presets) === undefined
    ? [{
      start: 0,
      end: timeline.durationMs,
      problem: Problem.make("unknown-preset", "/reveal", `no preset is named ${reveal}`)
    }]
    : []
  const static_ = Array.flatMap(inside.spots, (s) => named(s, inside.settled(s.start).scene, inside.options))
  const moving = sampled(timeline, timesOf(timeline.durationMs, fps, inside.spots), lint, inside.focus)
  return Array.sort([...fallback, ...static_, ...moving], byStart)
}

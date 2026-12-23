/**
 * A timeline checked as it plays: frames taken at `fps` and at every step's start and end, each checked for text too
 * small to read where the camera leaves it and for text outside the frame's safe area, each problem with the time it
 * shows from and to; and the steps that name a preset, a target or a word nothing has. Pure.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { presetOf } from "./presets.ts"
import type * as Motion from "./step.ts"
import { isStart, isStep, picksIn, type Spot } from "./step.ts"
import { picker } from "./targets.ts"
import { clipsOf, insideOf } from "./timeline.ts"

const isText = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>().$is("Text")
const isShow = /*#__PURE__*/ isStep("Show")
const isReveal = /*#__PURE__*/ isStep("Reveal")
const isHide = /*#__PURE__*/ isStep("Hide")
const isAlong = /*#__PURE__*/ isStep("Along")
const isCamera = /*#__PURE__*/ isStep("Camera")
const isOverlay = /*#__PURE__*/ isStep("Overlay")
const isCue = /*#__PURE__*/ isStart("Cue")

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

/** Earliest first. */
export const byStart: Order.Order<Motion.Finding> = /*#__PURE__*/ Order.mapInput(Order.Number, (f) => f.start)

/** How often an audit looks, in frames a second: `fps` when it is a rate, else 10. */
export const fpsOf = (fps: number | undefined): number =>
  fps !== undefined && globalThis.Number.isFinite(fps) && fps > 0 ? fps : 10

/** What follows a mark's id in `small-text`'s message: its size, which changes as a camera moves. */
const SIZE = / is \S+ px, under \S+$/

/** One problem as it shows over the frames: the same check of the same mark, by its whole id (spaces and all). */
const keyOf = (p: Problem.Problem) => `${p.code}\u0000${p.at}\u0000${String.replace(p.message, SIZE, "")}`

/** The times to look at: every frame at `fps`, and the `edges` given, in order, each once. */
export const timesOf = (duration: number, fps: number, edges: ReadonlyArray<number>): ReadonlyArray<number> => {
  const end = globalThis.Number.isFinite(duration) && duration > 0 ? duration : 0
  const frames = Array.makeBy(Math.floor((end * fps) / 1000) + 1, (i) => (i * 1000) / fps)
  return Array.dedupe(
    Array.sort(
      Array.filter([...frames, ...edges, end], (t) => Number.between(t, { minimum: 0, maximum: end })),
      Order.Number
    )
  )
}

/** What a look at a timeline or a film found: the time it looked at, and what `Scene.lint` said there. */
interface Sample {
  readonly at: number
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** A problem over the looks in a row that show it: from the first to the last. */
export interface Run {
  readonly first: number
  readonly last: number
  readonly problem: Problem.Problem
}

/**
 * The problems a moving picture can show for a while (text too small, text outside the safe area), each over every
 * run of looks in a row that show it, in the order the runs end.
 */
export const runsOf = (samples: ReadonlyArray<Sample>): ReadonlyArray<Run> => {
  const open = new Map<string, { readonly first: number; last: number; readonly problem: Problem.Problem }>()
  const out: Array<Run> = []
  for (const sample of samples) {
    const now = new Set<string>()
    for (const p of sample.problems) {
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

/** What a frame is checked for: text too small to read, and text outside the safe area; text off the frame is skipped. */
export const AUDIT_CHECKS = ["small-text", "outside-safe-area"] as const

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
  const opts: Scene.LintOptions = { ...lint, checks: AUDIT_CHECKS, inFrame: true }
  if (subject === undefined || lint.safeArea === undefined) return Scene.lint(scene, opts)
  const picks = Array.map(subject, (name) => picker(scene, name))
  const own = Array.filter(scene.marks, (m) => !isText(m) || Array.some(picks, (picked) => picked(m)))
  return [
    ...Scene.lint(scene, { ...opts, safeArea: undefined }),
    ...Scene.lint({ ...scene, marks: own }, { ...opts, checks: ["outside-safe-area"] })
  ]
}

/**
 * Whether a step is changing what it acts on at a time: over its window but its start, where it has changed nothing
 * yet, unless it takes no time, or what it draws (a reveal's targets, an overlay's marks) shows from its start.
 */
const atWork = ({ end, start, step }: Spot, time: number): boolean =>
  time <= end &&
  (time > start || (time === start && (end === start || isReveal(step) || isOverlay(step))))

/** The text a problem is at: the one whose id its message opens with, the longest of those that fit. */
const textOf = (scene: Scene.Scene, { message }: Problem.Problem): Scene.Mark | undefined => {
  let found: Scene.Mark | undefined
  for (const m of scene.marks) {
    if (isText(m) && String.startsWith(`${m.id} `)(message) && m.id.length > (found?.id.length ?? -1)) found = m
  }
  return found
}

/**
 * The step behind a problem as it first shows at `time`, of `spots` in the order they start: of those at work then,
 * the last that acts on the mark or draws it; else the camera, which moves every mark; else the show whose scene shows.
 * None when nothing has been shown.
 */
const behind = (
  scene: Scene.Scene,
  spots: ReadonlyArray<Spot>,
  time: number,
  problem: Problem.Problem
): Option.Option<Spot> => {
  const mark = textOf(scene, problem)
  const acts = ({ start, step }: Spot): boolean => {
    if (mark === undefined || isCamera(step)) return false
    if (!isOverlay(step)) return Array.some(namesOf(step), ([name]) => picker(scene, name)(mark))
    const drawn = (step.scene ?? step.at)(time - start)
    return Array.some(Scene.isScene(drawn) ? drawn.marks : drawn, (m) => m.id === mark.id)
  }
  const working = Array.filter(spots, (s) => atWork(s, time))
  return Array.findLast(working, acts).pipe(
    Option.orElse(() => Array.findLast(working, (s) => isCamera(s.step))),
    Option.orElse(() => Array.findLast(spots, (s) => isShow(s.step) && s.start <= time))
  )
}

/** The names a step gives, each with where it is in the step. */
const namesOf = (step: Spot["step"]): ReadonlyArray<readonly [name: string, at: string]> => {
  const all = (names: ReadonlyArray<string>, at: string) => Array.map(names, (name, j) => [name, `${at}/${j}`] as const)
  if ("targets" in step) return all(step.targets, "/targets")
  if (isAlong(step)) return [[step.mark, "/mark"]]
  return isCamera(step) && typeof step.frame !== "string" && !("width" in step.frame) ? all(step.frame, "/frame") : []
}

/** What a step names that nothing has: a preset no timeline knows, a target or a cue word that is not there. */
const missing = (
  { path, step }: Spot,
  scene: Scene.Scene,
  { narration = [], presets }: Motion.TimelineOptions
): ReadonlyArray<Problem.Problem> => {
  const preset = isReveal(step) || isHide(step) ? step.preset : undefined
  const cue = step.start !== undefined && isCue(step.start) ? step.start.word : undefined
  return [
    ...(typeof preset === "string" && presetOf(preset, presets) === undefined
      ? [Problem.make("unknown-preset", `${path}/preset`, `no preset is named ${preset}`)]
      : []),
    ...Array.map(
      Array.filter(namesOf(step), ([name]) => !picksIn(scene, name)),
      ([name, at]) => Problem.make("dangling-ref", `${path}${at}`, `nothing is named ${name}`)
    ),
    ...(cue !== undefined && !Array.some(narration, (w) => w.word === cue)
      ? [Problem.make("dangling-ref", `${path}/start/word`, `the narration never says ${cue}`)]
      : [])
  ]
}

/**
 * A timeline's problems with the times they show: text the camera shrinks under `minText`, text outside the safe
 * area (text wholly outside the frame is not checked, nor, while the camera zooms in on a subject, text off it),
 * presets, targets and cue words that name nothing; each at the clip behind it (the timeline's own default preset is
 * no clip's); in order of when they start.
 */
export const audit = (timeline: Motion.Timeline, options: AuditOptions = {}): ReadonlyArray<Motion.Finding> => {
  const { focus, options: own, settled, spots } = insideOf(timeline)
  const frame = timeline.viewport ?? own.viewport
  const safeArea = options.safeArea ?? (frame === undefined ? undefined : Viewport.safeBox(frame))
  const lint: Scene.LintOptions = { minText: options.minText, safeArea }
  const clips = clipsOf(timeline)
  const finding = (start: number, end: number, problem: Problem.Problem, spot?: Spot): Motion.Finding => {
    const clipId = spot === undefined ? undefined : clips[spot.top]?.id
    return { start, end, problem, ...(clipId !== undefined && { clipId }) }
  }
  const { reveal } = own
  const fallback = typeof reveal === "string" && presetOf(reveal, own.presets) === undefined
    ? [finding(0, timeline.durationMs, Problem.make("unknown-preset", "/reveal", `no preset is named ${reveal}`))]
    : []
  const unnamed = Array.flatMap(
    spots,
    (s) => Array.map(missing(s, settled(s.start).scene, own), (problem) => finding(s.start, s.end, problem, s))
  )
  const edges = Array.flatMap(spots, (s) => [s.start, s.end])
  const looks = Array.map(
    timesOf(timeline.durationMs, fpsOf(options.fps), edges),
    (t) => ({ at: t, problems: lintAt(timeline.at(t), lint, focus(t)) })
  )
  const inOrder = Array.sort(spots, Order.mapInput(Order.Number, (s: Spot) => s.start))
  const shown = Array.map(
    runsOf(looks),
    ({ first, last, problem }) =>
      finding(first, last, problem, Option.getOrUndefined(behind(timeline.at(first), inOrder, first, problem)))
  )
  return Array.sort([...fallback, ...unnamed, ...shown], byStart)
}

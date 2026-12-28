/**
 * Placing steps: one walk gives each leaf its id, its window, the names its targets have on the scene showing as it
 * starts and when each takes its turn; each group with a name its id and where it starts; and what placing them found.
 * Ids are `<n>:<name>`, numbered in the order the steps give them, a group before its steps: two identical steps at one
 * time are two.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Equivalence from "effect/Equivalence"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import type { Position } from "../../Position.ts"
import * as Cues from "./cue.ts"
import { nonNeg } from "./curve.ts"
import { delays, type KeyframeChannel, keyframeChannels } from "./presets.ts"
import {
  type Given,
  isGiven,
  isGroup,
  isStep,
  type Leaf,
  type Of,
  type Step,
  type Targets,
  type TimelineOptions
} from "./step.ts"
import { durationOf } from "./tween.ts"

export interface Window {
  readonly start: number
  readonly end: number
}

/** Whether two windows share any time: one that starts as the other ends does not. */
export const overlapping = (a: Window, b: Window): boolean => Math.min(a.end, b.end) > Math.max(a.start, b.start)

/** A leaf or a named group where it is placed, what it names on the scene showing as it starts, where it is written. */
export interface Spot<out S = Step> extends Window {
  readonly id: string
  readonly step: S
  readonly names: ReadonlyArray<string>
  /** When each of its targets takes its turn, in the order of `names`. */
  readonly turns: ReadonlyArray<Window>
  /** Where it is in the steps (`/steps/2/steps/0`). */
  readonly path: string
  /** What the timeline it is written in was built with: the presets it names. */
  readonly options: TimelineOptions
}

/** A step that starts on a word nothing says, a label or a group too: where it is written, and when it starts instead. */
interface Unsaid {
  readonly path: string
  readonly start: number
  readonly message: string
}

/** Steps placed: each leaf and named group once, the labels, and what placing them found. */
export interface Plan {
  readonly spots: ReadonlyArray<Spot>
  readonly labels: ReadonlyMap<string, number>
  readonly unsaid: ReadonlyArray<Unsaid>
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** A step placed: its window, where what follows it starts (a sequence's last step's end), whether it is a label. */
interface Placed extends Window {
  readonly tail: number
  readonly label: boolean
}

/** Where a step stands in its group: after `prev`, with all of the group so far done at `end`, from its `origin`. */
interface Cursor {
  readonly prev: Placed
  readonly end: number
  readonly origin: number
}

/** What the timeline that steps are written in was built with, and when its narration starts. */
interface Written {
  readonly options: TimelineOptions
  readonly from: number
}

/** The same for a timeline given to that one: what it has of its own, and else what that one has. */
const writtenIn = ({ from, options: outer }: Written, { options: own }: Given, start: number): Written => ({
  options: {
    narration: own.narration ?? outer.narration,
    presets: { ...outer.presets, ...own.presets },
    reveal: own.reveal ?? outer.reveal
  },
  from: own.narration === undefined ? from : start
})

const isShow = /*#__PURE__*/ isStep("Show")
const isReveal = /*#__PURE__*/ isStep("Reveal")
const isHide = /*#__PURE__*/ isStep("Hide")
const isAnimate = /*#__PURE__*/ isStep("Animate")
const isAlong = /*#__PURE__*/ isStep("Along")
const isLabel = /*#__PURE__*/ isStep("Label")
const isParallel = /*#__PURE__*/ isStep("Parallel")
const isCamera = /*#__PURE__*/ isStep("Camera")
const isOverlay = /*#__PURE__*/ isStep("Overlay")
const { $match: matchStart } = /*#__PURE__*/ Data.taggedEnum<Position>()

const isMany = (t: Targets): t is ReadonlyArray<string> => Array.isArray(t)
const finite = (x: number | undefined): number => (x !== undefined && Number.isFinite(x) ? x : 0)

/** What a step acts on: its targets, or what a camera frames when that is not a box, all or the whole scene. */
const targetsOf = (step: Leaf): Targets | undefined => {
  if (!isCamera(step)) return "targets" in step ? step.targets : undefined
  return Predicate.isString(step.frame) || "width" in step.frame ? undefined : step.frame
}

/** A selection's marks on a scene: by id, role, class and collection. */
const selected = (select: Exclude<Targets, ReadonlyArray<string>>, scene: Scene.Scene): ReadonlyArray<string> =>
  Array.map(
    Array.filter(scene.marks, (m) =>
      (select.ids === undefined || select.ids.includes(m.id) ||
        (m.part !== undefined && select.ids.includes(m.part))) &&
      (select.role === undefined || m.role === select.role) &&
      (select.class === undefined || m.class === select.class) &&
      (select.collection === undefined || String.startsWith(`${select.collection}/`)(m.part ?? m.id))),
    (m) => m.id
  )

/** A step's name, as `Clip.id` says: its own, or what it is (`reveal`, `passingFlash`, `label:intro`...). */
export const nameOf = (step: Step): string => {
  if (isLabel(step)) return `label:${step.name}`
  return (isOverlay(step) || isGroup(step) ? step.name : undefined) ?? String.uncapitalize(step._tag)
}

/** How long each of a leaf's `count` targets waits for its turn. */
const waitsOf = (step: Leaf, count: number): ReadonlyArray<number> =>
  delays(count, "stagger" in step ? step.stagger : undefined)

/** How long a leaf's turn takes: a show's, its transition's time. */
const turnOf = (step: Leaf): number =>
  isLabel(step) ? 0 : isShow(step) ? durationOf(step.transition) : nonNeg(step.duration, 0)

/**
 * A step's length in ms, alone: a selection counts as one target, and a group's steps each start where they would. An
 * overlay with no end (a looped signal's) has no end here either; on a timeline, which has one, it takes no time.
 */
export const lengthOf = (step: Step): number => {
  if (isOverlay(step) && step.duration === Infinity) return Infinity
  if (isParallel(step)) {
    const waits = delays(step.steps.length, step.stagger)
    return Math.max(0, ...Array.map(step.steps, (s, i) => (waits[i] ?? 0) + lengthOf(s)))
  }
  if (isGroup(step)) return Array.reduce(step.steps, 0, (n, s) => n + lengthOf(s))
  const targets = targetsOf(step)
  return turnOf(step) + Math.max(0, ...waitsOf(step, targets !== undefined && isMany(targets) ? targets.length : 1))
}

/** What a step writes of its targets and how, for two steps replacing the same at once to be told. */
const writesOf = (step: Step) => {
  const writing = (
    { composite = "replace", overwrite = "none" }: Pick<Of<"Animate">, "composite" | "overwrite">,
    channels: ReadonlyArray<"visibility" | "position" | KeyframeChannel>
  ) => ({ replaces: composite === "replace", meant: overwrite !== "none", channels })
  return isAnimate(step)
    ? writing(step, keyframeChannels(step.keyframes))
    : isReveal(step) || isHide(step)
    ? writing(step, ["visibility"])
    : isAlong(step)
    ? writing(step, ["position"])
    : undefined
}

/**
 * The steps that replace what one that started before them replaces of the same target at the same time, and don't say
 * they mean to: the time of a target is its own turn, not all of its step's.
 */
const overlaps = (spots: ReadonlyArray<Spot>): ReadonlyArray<Problem.Problem> => {
  const replacing = Array.flatMap(spots, (spot) => {
    const writes = writesOf(spot.step)
    if (writes?.replaces !== true) return []
    return Array.map(spot.names, (name, i) => ({ ...spot, ...spot.turns[i], ...writes, name }))
  }).sort((a, b) => a.start - b.start)
  const before = new Map<string, typeof replacing>()
  return Array.flatMap(replacing, (b) => {
    const earlier = before.get(b.name) ?? []
    before.set(b.name, [...earlier, b])
    return Array.flatMap(b.meant ? [] : earlier, (a) => {
      const shared = a.id !== b.id && overlapping(a, b) ? Array.intersection(b.channels, a.channels) : []
      const from = Math.max(a.start, b.start)
      const to = Math.min(a.end, b.end)
      return shared.length === 0 ? [] : [Problem.make(
        "motion/overlap",
        b.path,
        `${b.id} and ${a.id} both replace the ${Array.join(shared, " and ")} of ${b.name} from ${from} to ${to} ms: ` +
          `give the later one overwrite "auto" or "all", or composite "add"`
      )]
    })
  })
}

/**
 * Every leaf where it starts and ends, in the order the steps give them, with what placing them found. A named group has
 * only its start: it ends with its steps, some of which are shows, as long as their transitions turn out (`score`).
 */
export const place = (steps: ReadonlyArray<Step>, options: TimelineOptions): Plan => {
  const spots: Array<Spot> = []
  /** The shows placed so far, in the order they start. */
  const shows: Array<{ readonly start: number; readonly scene: Scene.Scene }> = []
  const labels = new Map<string, number>()
  const problems: Array<Problem.Problem> = []
  const unsaid: Array<Unsaid> = []
  let written: Written = { options, from: 0 }
  /** The next spot's id. */
  const idOf = (step: Step): string => `${spots.length}:${nameOf(step)}`
  /** The scene showing at a time, as placed so far. */
  const showing = (time: number): Scene.Scene =>
    (Array.findLast(shows, (s) => s.start <= time).pipe(Option.getOrUndefined) ?? shows[0])?.scene ?? Scene.empty(0, 0)

  /** When a step with a place of its own starts; a word or a label nothing has is told, and where it would have. */
  const startOf = (step: Step, start: Position, { end, origin, prev }: Cursor, path: string): number => {
    const say = (code: `motion/${string}`, message: string, expected?: ReadonlyArray<string>) =>
      problems.push(Problem.make(code, `${path}/start`, message, expected && { expected }))
    return matchStart(start, {
      After: ({ offset }) => prev.tail + finite(offset),
      With: ({ offset }) => prev.start + finite(offset),
      AtEnd: ({ offset }) => end + finite(offset),
      At: ({ time }) => (Number.isFinite(time) ? origin + time : prev.tail),
      Percent: ({ of, percent }) =>
        of === "previous"
          ? prev.start + ((prev.end - prev.start) * finite(percent)) / 100
          : prev.tail + (finite(lengthOf(step)) * finite(percent)) / 100,
      AtLabel: ({ label, offset }) => {
        const time = labels.get(label)
        if (time === undefined) say("motion/unknown-label", `no label is named ${label}`)
        return time === undefined ? end : time + finite(offset)
      },
      Cue: ({ offset, ...cue }) => {
        const { time, wrong } = Cues.find(written.options.narration ?? [], cue, Equivalence.String)
        const code = time === undefined ? "motion/unknown-cue" : "motion/ambiguous-cue"
        if (wrong !== undefined) say(code, wrong.message, wrong.expected)
        if (time !== undefined) return written.from + time + finite(offset)
        if (wrong !== undefined) unsaid.push({ path, start: prev.tail, message: wrong.message })
        return prev.tail
      }
    })
  }

  const leaf = (step: Leaf, start: number, path: string): Placed => {
    if (isLabel(step)) {
      labels.set(step.name, start)
      return { start, end: start, tail: start, label: true }
    }
    const targets = targetsOf(step)
    const names = targets === undefined ? [] : isMany(targets) ? targets : selected(targets, showing(start))
    // A timeline's first show lasts no time: there is nothing to come from.
    const turn = isShow(step) && !Array.some(shows, (s) => s.start <= start) ? 0 : turnOf(step)
    if (isShow(step)) {
      shows.push({ start, scene: step.scene })
      shows.sort((a, b) => a.start - b.start)
    }
    const turns = Array.map(waitsOf(step, names.length), (wait) => ({ start: start + wait, end: start + wait + turn }))
    const end = Math.max(start + turn, ...Array.map(turns, (t) => t.end))
    spots.push({ id: idOf(step), step, names, turns, path, start, end, options: written.options })
    return { start, end, tail: end, label: false }
  }

  const group = (step: Of<"Parallel" | "Sequence">, start: number, path: string): Placed => {
    if (step.name !== undefined) {
      spots.push({ id: idOf(step), step, names: [], turns: [], path, start, end: start, options: written.options })
    }
    const waits = isParallel(step) ? delays(step.steps.length, step.stagger) : undefined
    const outer = written
    if (isGiven(step)) written = writtenIn(outer, step, start)
    const placed = walk(step.steps, start, waits, `${path}/steps`)
    written = outer
    return placed
  }

  /** Steps placed from `origin`: each after the one before, or, given `waits`, together, each `waits` ms on. */
  const walk = (list: ReadonlyArray<Step>, origin: number, waits: ReadonlyArray<number> | undefined, at: string) => {
    let prev: Placed = { start: origin, end: origin, tail: origin, label: false }
    let end = origin
    Array.forEach(list, (step, i) => {
      const path = `${at}/${i}`
      const own = waits === undefined ? prev.tail : origin + (waits[i] ?? 0)
      const start = step.start === undefined ? own : startOf(step, step.start, { prev, end, origin }, path)
      const p: Placed = isGroup(step) ? group(step, start, path) : leaf(step, start, path)
      end = Math.max(end, p.end)
      if (!p.label) prev = p
    })
    return { start: origin, end, tail: waits === undefined ? prev.tail : end, label: false }
  }
  walk(steps, 0, undefined, "/steps")
  return { spots, labels, unsaid, problems: [...problems, ...overlaps(spots)] }
}

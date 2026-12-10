/**
 * The performer (r10 §4): steps placed on one seekable `Motion.timeline`, each verb an `Overlay` with its reduced
 * form, so `Motion.reduced` gives the whole performance for less motion with the same windows and end states. Any
 * clock drives it: real time from the frame subscription, or scroll progress, by seeking (R-CHAR-21, 22).
 *
 * It grows and cuts like the library's live timeline (R-CHAR-23): `append` queues steps after the last, `interrupt`
 * cuts the step on screen and starts new steps from the pose drawn then, with the velocity it had, and `events`
 * reports each step's start, arrival and finish as data. `Motion.live` paces itself on the `Clock` and takes no
 * time from outside, so it cannot follow scroll or a frame subscription; this is the same contract over a timeline.
 *
 * An `edit` ends a chapter: the page changes when it lands, the stage is read again, and what follows is appended.
 */
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { Step } from "./Script.ts"
import { centreOf } from "./Shapes.ts"
import type { Stage } from "./Stage.ts"
import { APPLY, play, type Played, type State, type Touch } from "./Verbs.ts"

export interface Placed {
  readonly index: number
  readonly step: Step
  readonly start: number
  readonly played: Played
  /** Cut short by `interrupt` at this many ms into it. */
  readonly cut?: number | undefined
}

/** An edit waiting to land: when, which, how it is shown, and the steps after it. */
export interface Pending {
  readonly at: number
  readonly edit: string
  readonly show: "draw" | "swap"
  readonly rest: ReadonlyArray<Step>
}

export interface Performance {
  readonly steps: ReadonlyArray<Placed>
  /** When the last step ends, in ms. */
  readonly duration: number
  readonly timeline: Motion.Timeline
  readonly reduced: Motion.Timeline
  readonly end: State
  readonly pending?: Pending | undefined
}

const lengthOf = (p: Placed): number => p.cut ?? p.played.duration

const rest = (end: State, from: number): Motion.Step => {
  const still = play({ _tag: "wait", ms: 1 }, end, { target: () => undefined } as unknown as Stage)
  return {
    _tag: "Overlay",
    start: { _tag: "At", time: from },
    duration: 1,
    at: () => still.at(0),
    reduced: () => still.at(0)
  }
}

const assemble = (steps: ReadonlyArray<Placed>, end: State, pending?: Pending): Performance => {
  const duration = Array.reduce(steps, 0, (m, p) => Math.max(m, p.start + lengthOf(p)))
  const overlays = Array.map(steps, (p): Motion.Step => ({
    _tag: "Overlay",
    start: { _tag: "At", time: p.start },
    duration: lengthOf(p),
    at: p.played.at,
    reduced: p.played.reduced
  }))
  const timeline = Motion.timeline([...overlays, rest(end, duration)])
  return {
    steps,
    duration,
    timeline,
    reduced: Motion.reduced(timeline),
    end,
    ...(pending === undefined ? {} : { pending })
  }
}

/** Places steps one after another from a state, up to and including the first edit. */
const place = (
  steps: ReadonlyArray<Step>,
  from: State,
  stage: Stage,
  offset: number,
  first: number
): { readonly placed: Array<Placed>; readonly end: State; readonly pending?: Pending } => {
  const placed: Array<Placed> = []
  let [state, cursor] = [from, offset]
  for (const [i, step] of steps.entries()) {
    const played = play(step, state, stage)
    placed.push({ index: first + i, step, start: cursor, played })
    cursor += played.duration
    state = played.end
    if (step._tag === "edit") {
      const pending = {
        at: cursor - played.duration + APPLY,
        edit: step.edit,
        show: step.show ?? "draw",
        rest: steps.slice(i + 1)
      }
      return { placed, end: state, pending }
    }
  }
  return { placed, end: state }
}

/** A performance of steps from a state on a stage. */
export const compile = (steps: ReadonlyArray<Step>, from: State, stage: Stage): Performance => {
  const p = place(steps, from, stage, 0, 0)
  return assemble(p.placed, p.end, p.pending)
}

/** Queues steps after the last; they start from where it ends. */
export const append = (
  perf: Performance,
  steps: ReadonlyArray<Step>,
  stage: Stage,
  from: State = perf.end
): Performance => {
  const p = place(steps, from, stage, perf.duration, perf.steps.length)
  return assemble([...perf.steps, ...p.placed], p.end, p.pending)
}

/** Queues steps already played elsewhere (the draws an edit shows) after the last. */
export const appendPlayed = (
  perf: Performance,
  played: ReadonlyArray<{ readonly step: Step; readonly played: Played }>
): Performance => {
  let cursor = perf.duration
  const placed = Array.map(played, (x, i) => {
    const p = { index: perf.steps.length + i, step: x.step, start: cursor, played: x.played }
    cursor += x.played.duration
    return p
  })
  return assemble([...perf.steps, ...placed], placed.at(-1)?.played.end ?? perf.end)
}

/** The marks drawn at a time, in the full or the reduced form. */
export const marksAt = (perf: Performance, time: number, reduced = false): ReadonlyArray<Scene.Mark> =>
  (reduced ? perf.reduced : perf.timeline).at(Number.clamp(time, { minimum: 0, maximum: perf.duration + 0.5 })).marks

const bodyAt = (perf: Performance, time: number, reduced: boolean): Option.Option<Scene.Point> =>
  Option.map(Array.findFirst(marksAt(perf, time, reduced), (m) => m.id === "ch-body"), centreOf)

/** Where the character is drawn at a time, and how fast it is moving there (px/s): what an interruption keeps. */
export const stateAt = (perf: Performance, time: number, reduced = false): State => {
  const p = bodyAt(perf, time, reduced)
  const q = bodyAt(perf, time - 16, reduced)
  const mood = Option.match(Array.findLast(perf.steps, (s) => s.start <= time), {
    onNone: () => perf.end.mood,
    onSome: (s) => s.played.end.mood
  })
  if (Option.isNone(p)) return { ...perf.end, vx: 0, vy: 0 }
  const { x, y } = p.value
  const [vx, vy] = Option.isNone(q) || reduced ? [0, 0] : [((x - q.value.x) / 16) * 1000, ((y - q.value.y) / 16) * 1000]
  return { x, y, vx, vy, mood, pieces: [] }
}

/** Cuts the step on screen at `time` and plays these from the pose drawn then, keeping its velocity. */
export const interrupt = (
  perf: Performance,
  time: number,
  steps: ReadonlyArray<Step>,
  stage: Stage,
  reduced = false
): Performance => {
  const from = stateAt(perf, time, reduced)
  const kept = Array.map(
    Array.filter(perf.steps, (p) => p.start < time),
    (p) => (p.start + lengthOf(p) > time ? { ...p, cut: time - p.start } : p)
  )
  const p = place(steps, from, stage, time, perf.steps.length)
  return assemble([...kept, ...p.placed], p.end, p.pending)
}

export interface Event {
  readonly _tag: "Started" | "Arrived" | "Finished"
  readonly step: number
  readonly time: number
  readonly interrupted?: boolean | undefined
}

/** What happened between two times (after `from`, up to and including `to`), in order. */
export const events = (perf: Performance, from: number, to: number): ReadonlyArray<Event> => {
  const out: Array<Event> = []
  for (const p of perf.steps) {
    const all: Array<Event> = [
      { _tag: "Started", step: p.index, time: p.start },
      ...(p.cut !== undefined && p.cut < p.played.arrive
        ? []
        : [{ _tag: "Arrived" as const, step: p.index, time: p.start + p.played.arrive }]),
      {
        _tag: "Finished",
        step: p.index,
        time: p.start + lengthOf(p),
        ...(p.cut === undefined ? {} : { interrupted: true })
      }
    ]
    for (const e of all) if (e.time > from && e.time <= to) out.push(e)
  }
  return out.sort((a, b) => a.time - b.time)
}

/**
 * The page's state at a time: every touch due by then, each a class on an anchor's elements. A step cut short
 * shows the rest of its parts at the cut, so an interrupted build leaves nothing hidden.
 */
export const touchesAt = (perf: Performance, time: number, reduced = false): ReadonlyArray<Touch> =>
  Array.flatMap(perf.steps, (p) =>
    Array.flatMap(reduced ? p.played.reducedTouches : p.played.touches, (t) => {
      const due = p.cut !== undefined && t.at > p.cut ? p.start + p.cut : p.start + t.at
      return due <= time ? [{ ...t, at: due }] : []
    }))

/** The boxes of the steps that start after `from`, up to and including `to`: what the page scrolls to show. */
export const focusesBetween = (perf: Performance, from: number, to: number): ReadonlyArray<Scene.Box> =>
  Array.flatMap(
    perf.steps,
    (p) => (p.start > from && p.start <= to && p.played.focus !== undefined ? [p.played.focus] : [])
  )

/** The line said at a time, if any. */
export const sayingAt = (perf: Performance, time: number): string | undefined =>
  Option.match(
    Array.findFirst(perf.steps, (p) => p.played.says !== undefined && p.start <= time && time < p.start + lengthOf(p)),
    { onNone: () => undefined, onSome: (p) => p.played.says }
  )

// THE STATES -------------------------------------------------------------------------------------------------------

export type Mode = "off" | "resting" | "offering" | "listening" | "thinking" | "performing" | "speaking" | "reacting"

export type Signal =
  | { readonly _tag: "TurnedOff" }
  | { readonly _tag: "TurnedOn" }
  | { readonly _tag: "Offered" }
  | { readonly _tag: "Dismissed" }
  | { readonly _tag: "Typed" }
  | { readonly _tag: "Sent" }
  | { readonly _tag: "RunStarted" }
  | { readonly _tag: "StepStarted"; readonly kind: Step["_tag"] }
  | { readonly _tag: "Failed" }
  | { readonly _tag: "Finished" }

/**
 * The state machine of r10 §4's table. `listening` and `thinking` are for live mode (a question sent to a model),
 * which this step does not build: in tour mode the ask box offers the tours that answer it.
 */
export const next = (mode: Mode, s: Signal): Mode => {
  if (s._tag === "TurnedOff") return "off"
  if (mode === "off") return s._tag === "TurnedOn" ? "resting" : "off"
  switch (s._tag) {
    case "TurnedOn":
      return mode
    case "Offered":
      return mode === "resting" ? "offering" : mode
    case "Dismissed":
      return mode === "offering" ? "resting" : mode
    case "Typed":
      return mode === "resting" || mode === "offering" ? "listening" : mode
    case "Sent":
      return mode === "listening" ? "resting" : mode
    case "RunStarted":
      return "thinking"
    case "StepStarted":
      return s.kind === "say" ? "speaking" : s.kind === "react" ? "reacting" : "performing"
    case "Failed":
      return "reacting"
    case "Finished":
      return "resting"
  }
}

/** The mode a performance shows at a time. */
export const modeAt = (perf: Performance, time: number): Mode => {
  const p = Array.findFirst(perf.steps, (x) => x.start <= time && time < x.start + lengthOf(x))
  return Option.match(p, {
    onNone: () => "resting",
    onSome: (at) => next("resting", { _tag: "StepStarted", kind: at.step._tag })
  })
}

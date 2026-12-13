/**
 * Where each step sits on the time line: after the step before it (or with it, at a time, on a narrated word, an
 * offset from there); a parallel's steps together, a sequence's one after another, each ending with its last. Pure.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type * as Motion from "./motionTypes.ts"

export type Window = { readonly start: number; readonly end: number }
export type Narration = ReadonlyArray<{ readonly word: string; readonly time: number }>
/** A step that is not a parallel or a sequence. */
export type Leaf = Exclude<Motion.Step, { readonly _tag: "Parallel" | "Sequence" }>

/** A leaf where it sits, the top-level step it belongs to, and where it is in the steps (`/steps/2/steps/0`). */
export interface Spot extends Window {
  readonly step: Leaf
  readonly top: number
  readonly path: string
}

/** Where the steps before one put it: the end of the one before, its start, and the start of the group they are in. */
interface Cursor {
  readonly cursor: number
  readonly previous: number
  readonly origin: number
  readonly parallel: boolean
}

const offsetOf = (s: { readonly offset?: number | undefined }) =>
  s.offset !== undefined && Number.isFinite(s.offset) ? s.offset : 0

/** When a step starts: a time that is not finite, or a word nobody says, leaves it where it would have started. */
export const startOf = (s: Motion.Start | undefined, narration: Narration, at: Cursor): number => {
  if (s === undefined) return at.parallel ? at.origin : at.cursor
  switch (s._tag) {
    case "After":
      return at.cursor + offsetOf(s)
    case "With":
      return at.previous + offsetOf(s)
    case "At":
      return Number.isFinite(s.time) ? s.time : at.cursor
    case "Cue": {
      const said = Option.getOrUndefined(Array.findFirst(narration, (w) => w.word === s.word))
      return said === undefined ? at.cursor : said.time + offsetOf(s)
    }
  }
}

/**
 * Every leaf where it starts and ends, in the order the steps give them, and each top-level step's window. `length`
 * says how long a leaf placed at `start` lasts (a show's depends on the shows before it).
 */
export const place = (
  steps: ReadonlyArray<Motion.Step>,
  narration: Narration,
  length: (step: Leaf, start: number) => number
): { readonly spots: ReadonlyArray<Spot>; readonly windows: Array<Window> } => {
  const [spots, windows]: [Array<Spot>, Array<Window>] = [[], []]
  // A group's window, and where what follows it starts: a parallel's end, a sequence's last step's end (so
  // `after` sequencing is associative, negative offsets included).
  const walk = (
    list: ReadonlyArray<Motion.Step>,
    at: Cursor,
    top: number | undefined,
    path: string
  ): Window & { readonly tail: number } => {
    let [cursor, previous, end] = [at.cursor, at.previous, at.origin]
    Array.forEach(list, (step, i) => {
      const start = startOf(step.start, narration, { ...at, cursor, previous })
      const [here, t] = [`${path}/${i}`, top ?? i]
      let w: Window
      let tail: number
      if (step._tag === "Parallel" || step._tag === "Sequence") {
        const inner = { cursor: start, previous: start, origin: start, parallel: step._tag === "Parallel" }
        const g = walk(step.steps, inner, t, `${here}/steps`)
        w = { start: g.start, end: g.end }
        tail = step._tag === "Sequence" ? g.tail : g.end
      } else {
        w = { start, end: start + length(step, start) }
        tail = w.end
        spots.push({ ...w, step, top: t, path: here })
      }
      if (top === undefined) windows.push(w)
      ;[previous, cursor, end] = [w.start, tail, Math.max(end, w.end)]
    })
    return { start: at.origin, end, tail: list.length === 0 ? at.origin : cursor }
  }
  walk(steps, { cursor: 0, previous: 0, origin: 0, parallel: false }, undefined, "/steps")
  return { spots, windows }
}

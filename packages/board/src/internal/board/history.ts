/**
 * The board's history as values (contract C4's `History`): the undo and redo stacks, each entry named by an id that
 * only grows, and the marks, each the id the next entry would take when it was set. Every function here is pure: a
 * commit computes the history it writes inside its transaction, from the history it reads there.
 *
 * Why ids, not indices: `v2/p4-board` kept a mark as `done.length`, which trimming the oldest entries (and squashing
 * the ones before it) moved, so "since the mark" named other entries. An id names the same entries whatever was
 * trimmed or squashed before them.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { Author, History, HistoryEntry } from "./boardTypes.ts"

/** No steps, no marks: the history of a new board. */
export const empty: History = { done: [], undone: [], marks: /*#__PURE__*/ new Map(), next: 0 }

/** The undo steps a board keeps (`Options.history`, 100): a whole number, none below 0; anything else keeps 100. */
export const capOf = (history: number | undefined): number => {
  const raw = history ?? 100
  return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 100
}

/** A change to keep as an undo step, before it has an id. */
export interface Step {
  readonly target: "model" | "look"
  readonly patch: Patch
  readonly inverse: Patch
  readonly by: Author
}
type Patch = HistoryEntry["patch"]

/** The newest `cap` entries. */
const trim = (entries: ReadonlyArray<HistoryEntry>, cap: number): ReadonlyArray<HistoryEntry> =>
  entries.length > cap ? Array.takeRight(entries, cap) : entries

/** Two steps as one: `a` then `b`, put back `b`'s way first; the first one's id and author. */
const merge = (a: HistoryEntry, b: Step): HistoryEntry => ({
  id: a.id,
  target: a.target,
  patch: [...a.patch, ...b.patch],
  inverse: [...b.inverse, ...a.inverse],
  by: a.by
})

/** A new step, the newest: it takes the next id, the redo history is cleared, the oldest are trimmed to `cap`. */
export const record = (h: History, step: Step, cap: number): History => ({
  done: trim([...h.done, { id: h.next, ...step }], cap),
  undone: [],
  marks: h.marks,
  next: h.next + 1
})

/**
 * A step of a squash batch: merged into the batch's own entry `into` while that is the newest step and changes the
 * same target, else a new step (`record`). An edit of another fiber's between two of the batch's stays its own step.
 */
export const squash = (h: History, into: number | undefined, step: Step, cap: number): History =>
  Option.match(Array.last(h.done), {
    onNone: () => record(h, step, cap),
    onSome: (top) =>
      into === undefined || top.id !== into || top.target !== step.target
        ? record(h, step, cap)
        : { ...h, done: [...Array.dropRight(h.done, 1), merge(top, step)], undone: [] }
  })

/** The id of the newest step: what a squash batch merges into next. */
export const newest = (h: History): number | undefined => Option.getOrUndefined(Array.last(h.done))?.id

/**
 * After the newest step, `entry`, was undone: it moves to the redo history with the patches the undo found (`redo`
 * applies its `patch`). None when `entry` is no longer the newest step: the history moved since the undo was made.
 */
export const undone = (h: History, entry: HistoryEntry, redo: Step, cap: number): Option.Option<History> =>
  Array.last(h.done).pipe(
    Option.filter((top) => top === entry),
    Option.map(() => ({
      ...h,
      done: Array.dropRight(h.done, 1),
      undone: trim([...h.undone, { ...redo, id: entry.id }], cap)
    }))
  )

/** After the newest redo step, `entry`, was redone: it moves back to the undo history. None as `undone`'s. */
export const redone = (h: History, entry: HistoryEntry, again: Step, cap: number): Option.Option<History> =>
  Array.last(h.undone).pipe(
    Option.filter((top) => top === entry),
    Option.map(() => ({
      ...h,
      undone: Array.dropRight(h.undone, 1),
      done: trim([...h.done, { ...again, id: entry.id }], cap)
    }))
  )

/** After the newest step, `entry`, was undone for a bail: it is forgotten, with no redo. None as `undone`'s. */
export const dropped = (h: History, entry: HistoryEntry): Option.Option<History> =>
  Array.last(h.done).pipe(
    Option.filter((top) => top === entry),
    Option.map(() => ({ ...h, done: Array.dropRight(h.done, 1) }))
  )

/**
 * How a history names a place in itself (`mark`) and finds the steps since one (`since`): by id. Planted mutants put
 * an index in its place (`test/board/`).
 */
export interface Marks {
  /** Names the history as it stands. */
  readonly mark: (h: History, name: string) => History
  /** The kept steps since the mark `name`, oldest first; none when there is no such mark. */
  readonly since: (h: History, name: string) => Option.Option<ReadonlyArray<HistoryEntry>>
}

/** Marks by id: a mark is the id the next entry takes, and "since" is every kept step with an id at or past it. */
export const byId: Marks = {
  mark: (h, name) => ({ ...h, marks: new Map(h.marks).set(name, h.next) }),
  since: (h, name) =>
    Option.map(Option.fromUndefinedOr(h.marks.get(name)), (at) => Array.filter(h.done, (e) => e.id >= at))
}

/** The history without the mark `name`, and without the redo steps made since it: what a bail leaves. */
export const forget = (h: History, name: string): History =>
  Option.match(Option.fromUndefinedOr(h.marks.get(name)), {
    onNone: () => h,
    onSome: (at) => {
      const marks = new Map(h.marks)
      marks.delete(name)
      return { ...h, marks, undone: Array.filter(h.undone, (e) => e.id < at) }
    }
  })

/**
 * Every kept step since the mark `name` as one undo step for each run of one target (a look change between two model
 * changes keeps them apart); the history as it stands when there is no such mark.
 */
export const squashToMark = (h: History, name: string, marks: Marks): History =>
  Option.match(marks.since(h, name), {
    onNone: () => h,
    onSome: (since) => {
      const runs = Array.reduce(since, Array.empty<HistoryEntry>(), (out, e) =>
        Option.match(Array.last(out), {
          onNone: () => [...out, e],
          onSome: (last) => last.target === e.target ? [...Array.dropRight(out, 1), merge(last, e)] : [...out, e]
        }))
      const ids = new Set(Array.map(since, (e) => e.id))
      return { ...h, done: [...Array.filter(h.done, (e) => !ids.has(e.id)), ...runs] }
    }
  })

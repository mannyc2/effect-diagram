/**
 * Pairing two scenes' marks for a transition: first the pieces a split names with their whole, then by id, part, key
 * (text by its words) and data row in the order `match` gives, and by nearness within a role when it asks. A mark
 * pairs only with one it can turn into: a shape with any shape, any other mark with one of its own kind; and, when a
 * transition asks, only with one of its `Kind` (the reduced form's: where a mark stands, and what it draws there).
 * Every match but nearness looks pairs up by key, the kind's key in it, so pairing takes time in proportion to the
 * marks.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import type { Match } from "./blend.ts"
import { isShape, isText } from "./marks.ts"

type Mark = Scene.Mark

const centre = (m: Mark): Scene.Point => {
  const b = Scene.bounds([m])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const compatible = (a: Mark, b: Mark) => (isShape(a) ? isShape(b) : Predicate.isTagged(b, a._tag))
const keyOf = (kind: Exclude<Match, "near">) => (m: Mark): string | undefined => {
  const k = kind === "part" ? m.part : kind === "key" ? m.key : m.row
  return kind === "id" ? m.id : k === undefined ? undefined : `${m.role}\u0000${k}`
}
/** The order marks pair in unless `match` gives one. */
const DEFAULT: ReadonlyArray<Match> = ["id", "part", "key", "row"]
const sameWords = (m: Mark) => (isText(m) && m.key ? `${m.key}\u0000${Array.join(m.lines, "\n")}` : undefined)

/**
 * Which marks may pair, beyond what they can turn into: those whose key `of` gives is the same (none pairs with
 * nothing) and that are `alike`. The key is worked out once a mark; `alike` runs only on marks whose keys are equal.
 */
export interface Kind {
  readonly of: (m: Mark) => string | undefined
  readonly alike: (a: Mark, b: Mark) => boolean
}

/** One match's say in a pairing: the pairs it made, the source marks still unpaired after it, and its ms. */
export interface RuleTally {
  readonly rule: string
  readonly matched: number
  readonly missed: number
  readonly ms: number
}

/** What a pairing tells of itself when asked: each match it ran, in order, timed by `now` (ms). */
export interface PairTally {
  readonly now: () => number
  readonly rules: Array<RuleTally>
}

/** Each match's name as a tally gives it. */
const RULE: { readonly [K in Match]: string } = {
  id: "by-id",
  part: "by-part",
  key: "by-key",
  row: "by-row",
  near: "by-nearness"
}

/** When a match begins by the tally's clock: 0 with no tally, which reads no clock. */
const begin = (tally: PairTally | undefined): number => (tally === undefined ? 0 : tally.now())

/**
 * A match that ran told to `tally`: the pairs it added since `paired`, and the sources still unpaired. With no tally,
 * nothing: one comparison.
 */
const told = (
  tally: PairTally | undefined,
  rule: string,
  start: number,
  paired: number,
  pairs: ReadonlyArray<unknown>,
  usedFrom: Uint8Array
): void => {
  if (tally === undefined) return
  let missed = 0
  for (const used of usedFrom) if (used === 0) missed++
  tally.rules.push({ rule, matched: pairs.length - paired, missed, ms: tally.now() - start })
}

/**
 * The pairs (with each target's index), the targets left unpaired (entering) and the sources (leaving). Given a
 * `tally`, each match that runs is told to it (`RuleTally`): the given splits (`by-split`), a key function
 * (`by-function`), then each of `match`'s in order (`by-id`, `by-part`, `by-key`, `by-row`, `by-nearness`).
 */
export const pair = (
  from: ReadonlyArray<Mark>,
  to: ReadonlyArray<Mark>,
  options: {
    readonly match?: Match | ReadonlyArray<Match> | ((mark: Mark) => string | undefined) | undefined
    readonly splits?: ReadonlyArray<{ readonly whole: string; readonly pieces: ReadonlyArray<string> }> | undefined
  },
  kind?: Kind,
  tally?: PairTally
) => {
  const pairs: Array<readonly [Mark, Mark, number]> = []
  const usedFrom = new Uint8Array(from.length)
  const usedTo = new Uint8Array(to.length)
  const link = (i: number, j: number) => {
    const a = from[i]
    const b = to[j]
    if (a !== undefined && b !== undefined) pairs.push([a, b, j])
    usedFrom[i] = usedTo[j] = 1
  }
  // Each mark's kind, worked out once: a kind is the part of every key a mark is looked up by.
  const [kf, kt] = kind === undefined ? [undefined, undefined] : [Array.map(from, kind.of), Array.map(to, kind.of)]
  const allows = (i: number, j: number) => {
    const a = from[i]
    const b = to[j]
    return a !== undefined && b !== undefined && compatible(a, b) &&
      (kind === undefined || (kf?.[i] !== undefined && kf[i] === kt?.[j] && kind.alike(a, b)))
  }
  const kinded = (k: string | undefined, kinds: ReadonlyArray<string | undefined> | undefined, i: number) =>
    k === undefined || kinds === undefined ? k : kinds[i] === undefined ? undefined : `${k}\u0001${kinds[i]}`
  const fits = (i: number, j: number) => !usedTo[j] && allows(i, j)
  const named = (marks: ReadonlyArray<Mark>, names: ReadonlyArray<string>) =>
    Array.flatMap(
      marks,
      (m, i) => (names.includes(m.id) || (m.part !== undefined && names.includes(m.part)) ? [i] : [])
    )
  const splits = options.splits ?? []
  // No splits, no `by-split` match told: its clock not read.
  const splitAt = splits.length === 0 ? 0 : begin(tally)
  for (const { pieces, whole } of splits) {
    const wf = named(from, [whole])[0]
    const wt = named(to, [whole])[0]
    if (wf !== undefined) { for (const j of named(to, pieces)) if (fits(wf, j)) link(wf, j) }
    if (wt !== undefined) { for (const i of named(from, pieces)) if (!usedFrom[i] && allows(i, wt)) link(i, wt) }
  }
  if (splits.length > 0) told(tally, "by-split", splitAt, 0, pairs, usedFrom)
  const byKey = (key: (m: Mark) => string | undefined) => {
    // The targets waiting under each key, in order, with how many at the front are taken.
    const waiting = new Map<string, { readonly js: Array<number>; taken: number }>()
    Array.forEach(to, (m, j) => {
      const k = usedTo[j] ? undefined : kinded(key(m), kt, j)
      if (k === undefined) return
      const w = waiting.get(k)
      if (w === undefined) waiting.set(k, { js: [j], taken: 0 })
      else w.js.push(j)
    })
    Array.forEach(from, (m, i) => {
      const k = usedFrom[i] ? undefined : kinded(key(m), kf, i)
      const w = k === undefined ? undefined : waiting.get(k)
      if (w === undefined) return
      while (w.taken < w.js.length && usedTo[w.js[w.taken] ?? 0]) w.taken++
      for (let c = w.taken; c < w.js.length; c++) {
        const j = w.js[c] ?? 0
        if (fits(i, j)) return link(i, j)
      }
    })
  }
  const nearest = () =>
    Array.forEach(from, (m, i) => {
      const c = centre(m)
      const best = { j: -1, d: Infinity }
      Array.forEach(to, (n, j) => {
        const q = centre(n)
        const d = n.role === m.role && fits(i, j) ? (q.x - c.x) ** 2 + (q.y - c.y) ** 2 : Infinity
        if (d < best.d) {
          best.j = j
          best.d = d
        }
      })
      if (!usedFrom[i] && best.j >= 0) link(i, best.j)
    })
  const match = options.match
  if (typeof match === "function") {
    const at = begin(tally)
    const paired = pairs.length
    byKey(match)
    told(tally, "by-function", at, paired, pairs, usedFrom)
  }
  for (const kind of typeof match === "function" ? [] : match === undefined ? DEFAULT : Array.ensure(match)) {
    const at = begin(tally)
    const paired = pairs.length
    if (kind === "key") byKey(sameWords)
    if (kind === "near") nearest()
    else byKey(keyOf(kind))
    told(tally, RULE[kind], at, paired, pairs, usedFrom)
  }
  return {
    pairs,
    entering: Array.flatMap(to, (_, j) => (usedTo[j] ? [] : [j])),
    leaving: Array.filter(from, (_, i) => !usedFrom[i])
  }
}

/**
 * Pairing two scenes' marks for a transition: first the pieces a split names with their whole, then by id, part, key
 * (text by its words) and data row in the order `match` gives, and by nearness within a role when it asks. Each way
 * pairs what the ways before it left. A mark pairs only with one it can turn into: a shape with any shape, any other
 * mark with one of its own kind; in the reduced form, only with one that stands where it did and draws the same there.
 * A line turned round between parts that stay pairs with none, nor do the marks at its ends (`turnedRound`).
 * Every way but nearness looks marks up by key, the reduced form's with their place in it, so pairing takes time in
 * proportion to the marks.
 *
 * A sink that takes `MATCH` is told each match as it runs, one `MatchStat` each (`by-split`, `by-function`, `by-id`,
 * `by-part`, `by-key`, `by-row`, `by-nearness`), and the marks left to enter and to leave (`unpaired-enter`,
 * `unpaired-exit`). A pair an earlier match made stands, so none is overridden.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { tidy } from "./marks.ts"

type Mark = Scene.Mark

/**
 * How marks correspond across states: by `id`, by `part`, by data `key` (a text by its words) or data `row`, or by
 * nearness within a role (`near`, two-way transitions only). A list is tried in order; a function gives a mark's key.
 */
export type Match = "id" | "part" | "key" | "row" | "near"

/** How marks match: by one way, by several tried in order, or by a key a function gives. */
export type Matching = Match | ReadonlyArray<Match> | ((mark: Mark) => string | undefined)

/** Given one-to-many correspondences, by mark id or part: a `whole` that splits into `pieces`, or they into it. */
export type Splits = ReadonlyArray<{ readonly whole: string; readonly pieces: ReadonlyArray<string> }>

// ── keys ─────────────────────────────────────────────────────────────────────────────────────────────

/** What a mark is looked up by; none matches nothing. */
type Key = (m: Mark) => string | undefined

const inRole = (m: Mark, k: string | number | undefined) => (k === undefined ? undefined : `${m.role}\u0000${k}`)
const words: Key = (m) => (Scene.isText(m) && m.key ? `${m.key}\u0000${Array.join(m.lines, "\n")}` : undefined)

/** Each match as the keys it looks marks up by, tried in order (a text's key with its words before its key alone). */
const KEYS: { readonly [K in Exclude<Match, "near">]: Array.NonEmptyReadonlyArray<Key> } = {
  id: [(m) => m.id],
  part: [(m) => inRole(m, m.part)],
  key: [words, (m) => inRole(m, m.key)],
  row: [(m) => inRole(m, m.row)]
}
/** The order a transition's marks pair in unless `match` gives one. */
const DEFAULT: ReadonlyArray<Match> = ["id", "part", "key", "row"]

/** A mark's key across a blend's states: the first way of matching that gives one, else its id. */
export const keyOf = (match: Matching = "id") => (m: Mark): string => {
  if (typeof match === "function") return match(m) ?? `#${m.id}`
  for (const kind of Array.ensure(match)) {
    if (kind === "id") break
    const k = kind === "near" ? undefined : Array.lastNonEmpty(KEYS[kind])(m)
    if (k !== undefined) return `${kind}\u0000${k}`
  }
  return `#${m.id}`
}

// ── which marks may pair ─────────────────────────────────────────────────────────────────────────────

/** Whether one mark may pair with another. */
type Fits = (a: Mark, b: Mark) => boolean

/** Whether one mark can turn into another: a shape into any shape, any other mark into one of its own kind. */
export const turnsInto: Fits = (a, b) => (Scene.isShape(a) ? Scene.isShape(b) : Predicate.isTagged(b, a._tag))

/** Whether a split's names, each a mark's id or its part, name a mark. */
export const isNamed = (m: Mark, names: ReadonlyArray<string>): boolean =>
  names.includes(m.id) || (m.part !== undefined && names.includes(m.part))

/** What places a mark beside its own numbers and its groups: its maps and its clip. */
const PLACES = ["clip", "pose", "transform"] as const

/**
 * Whether two marks stand in one place and draw alike there, whatever their names and their paint: only where the
 * groups they are in place and draw them alike (`grouped`), for a mark both scenes share stands elsewhere once its
 * group moved, and is drawn at once as its group is.
 */
const staysPut = (grouped: Fits): Fits => (a, b) =>
  grouped(a, b) &&
  (a === b ||
    (Scene.alike(a, b) && standing(a) === standing(b) && Patch.same(Scene.numbersOf(a), Scene.numbersOf(b)) &&
      Patch.same(Struct.pick(tidy(a), PLACES), Struct.pick(tidy(b), PLACES))))

/** A mark's box, written out: worked out once a mark, however many keys it is looked up by. */
const standing = /*#__PURE__*/ memoize((m: Mark): string => {
  const { height, width, x, y } = Scene.bounds([m])
  return `${x} ${y} ${width} ${height}`
})

/** A key with the mark's box in it, so a mark is looked up only among those that stand where it does. */
const placed = (key: Key): Key => (m) => {
  const k = key(m)
  return k === undefined ? undefined : `${k}\u0001${standing(m)}`
}

// ── a line turned round ──────────────────────────────────────────────────────────────────────────────

/** What a mark drawn at a line's end adds to the line's id: `e1.head0`, `edges/a->b#head`, `edges/a->b#tail1`. */
const AT_END = /^[.#](?:head|tail)\d*$/

/** Whether a mark is drawn at a line's end, by its name. */
export const isAtEndOf = (line: Mark) => ({ id }: Mark): boolean =>
  String.startsWith(id, line.id) && AT_END.test(String.slice(id, line.id.length))

/** How far (px) from a part a line that goes to it may end: the room its head takes. */
const REACH = 16

/** The points a line starts and ends at. */
const endsOf = ({ outline }: Scene.Path): readonly [Scene.Point, Scene.Point] => {
  const points = outline.contours[0]?.points ?? []
  const at = (i: number): Scene.Point => ({ x: points.at(i) ?? 0, y: points.at(i + 1) ?? 0 })
  return [at(0), at(-2)]
}

/** The end of a line, 0 or 1, that each part of its scene stands at; none for one that holds both, as a group does. */
const endOfEach = (line: Scene.Path, marks: ReadonlyArray<Mark>): ReadonlyMap<string, number> => {
  const others = Array.filter(marks, (m) => m.role !== line.role && m.role !== "label")
  const at = Array.map(
    endsOf(line),
    (end) =>
      new Set(
        Array.flatMap(others, (m) =>
          m.part !== undefined && Geometry.contains(Scene.bounds([m]), end, REACH) ? [m.part] : [])
      )
  )
  return new Map(
    Array.flatMap(
      at,
      (parts, i) => Array.flatMap([...parts], (part) => (at[1 - i]?.has(part) === true ? [] : [[part, i] as const]))
    )
  )
}

/**
 * The lines that two scenes both have, but turned round between parts that stay: each part that an end stands at in
 * both has the other end now. As one line it would shrink to a point on its way. Both copies of each, with the marks at
 * their ends. Parts that trade places take the line's ends along, so that line is still one.
 */
const turnedRound = (from: ReadonlyArray<Mark>, to: ReadonlyArray<Mark>): ReadonlySet<Mark> => {
  const lines = new Map(Array.map(Array.filter(from, Scene.isLine), (m) => [m.id, m] as const))
  const apart = (p: Scene.Point, q: Scene.Point) => Math.hypot(p.x - q.x, p.y - q.y)
  const later = Array.filter(to, Scene.isLine)
  return new Set(Array.flatMap(later, (now): ReadonlyArray<Mark> => {
    const was = lines.get(now.id)
    if (was === undefined) return []
    const [a, b] = endsOf(was)
    const [c, d] = endsOf(now)
    // Only a line whose ends are nearer the other way round is worth a look at every mark.
    if (apart(a, c) + apart(b, d) <= apart(a, d) + apart(b, c)) return []
    const had = endOfEach(was, from)
    const has = endOfEach(now, to)
    const both = Array.filter([...had.keys()], (part) => has.has(part))
    return both.length > 0 && Array.every(both, (part) => had.get(part) !== has.get(part))
      ? [was, now, ...Array.filter(from, isAtEndOf(was)), ...Array.filter(to, isAtEndOf(now))]
      : []
  }))
}

// ── ways to pair ─────────────────────────────────────────────────────────────────────────────────────

/** A mark and its place in its scene's order. */
type At = readonly [mark: Mark, at: number]

/** A way to pair: the pairs it makes of the marks two scenes have left. */
type Way = (from: ReadonlyArray<At>, to: ReadonlyArray<At>) => ReadonlyArray<readonly [source: At, target: At]>

/** Each source with the first target under its key that fits. */
const byKey = (key: Key, fits: Fits): Way => (from, to) => {
  const waiting = new Map<string, Array<At>>()
  for (const b of to) {
    const k = key(b[0])
    const under = k === undefined ? undefined : waiting.get(k)
    if (under !== undefined) under.push(b)
    else if (k !== undefined) waiting.set(k, [b])
  }
  return Array.flatMap(from, (a) => {
    const under = waiting.get(key(a[0]) ?? "") ?? []
    return Option.match(Array.findFirstIndex(under, (b) => fits(a[0], b[0])), {
      onNone: () => [],
      onSome: (at) => Array.map(under.splice(at, 1), (b) => [a, b] as const)
    })
  })
}

const centre = (m: Mark): Scene.Point => Geometry.center(Scene.bounds([m]))

/** Each source with the nearest target of its role left that fits. */
const nearest = (fits: Fits): Way => (from, to) => {
  const left = new Map(Array.map(to, (b) => [b, centre(b[0])] as const))
  return Array.flatMap(from, (a) => {
    const c = centre(a[0])
    const near = Array.filter(Array.fromIterable(left), ([[n]]) => n.role === a[0].role && fits(a[0], n))
    if (!Array.isArrayNonEmpty(near)) return []
    const apart = ([, q]: (typeof near)[number]) => (q.x - c.x) ** 2 + (q.y - c.y) ** 2
    const [b] = Array.min(near, Order.mapInput(Order.Number, apart))
    left.delete(b)
    return [[a, b] as const]
  })
}

/** A whole of either scene with each of its pieces in the other, a piece with one whole: `a` may be a piece of `a`. */
const bySplit = (splits: Splits, fits: Fits): Way => (from, to) => {
  const named = (marks: ReadonlyArray<At>, names: ReadonlyArray<string>) =>
    Array.filter(marks, ([m]) => isNamed(m, names))
  const used = new Set<At>()
  /** Whether a piece is still free, which a pair then takes, and its whole: that one is no other's piece. */
  const takes = (piece: At, whole: At) => {
    const free = !used.has(piece)
    if (free) used.add(piece).add(whole)
    return free
  }
  return Array.flatMap(splits, ({ pieces, whole }) => {
    const apart = Array.cartesian(Array.take(named(from, [whole]), 1), named(to, pieces))
    const together = Array.cartesian(named(from, pieces), Array.take(named(to, [whole]), 1))
    return [
      ...Array.filter(apart, ([a, b]) => fits(a[0], b[0]) && takes(b, a)),
      ...Array.filter(together, ([a, b]) => fits(a[0], b[0]) && takes(a, b))
    ]
  })
}

/**
 * Two scenes' marks paired: the sources each target pairs with, in order (none for one that enters, several for a whole
 * its pieces merge into), the sources left, and how many pairs each match made. Given `grouped`, whether the groups two
 * marks are in place and draw them alike, the pairing is the reduced form's.
 */
export const pair = (
  from: ReadonlyArray<Mark>,
  to: ReadonlyArray<Mark>,
  { match = DEFAULT, splits = [] }: { readonly match?: Matching | undefined; readonly splits?: Splits | undefined },
  grouped: Fits | undefined,
  sink?: Observe.Sink
) => {
  const turned = grouped === undefined ? turnedRound(from, to) : new Set<Mark>()
  const fits: Fits = grouped === undefined
    ? (a, b) => turnsInto(a, b) && !turned.has(a) && !turned.has(b)
    : staysPut(grouped)
  const keyed = (key: Key) => byKey(grouped === undefined ? key : placed(key), fits)
  const ways: ReadonlyArray<readonly [rule: string, ways: ReadonlyArray<Way>]> = [
    ...(splits.length > 0 ? [["by-split", [bySplit(splits, fits)]] as const] : []),
    ...(typeof match === "function"
      ? [["by-function", [keyed(match)]] as const]
      : Array.map(Array.ensure(match), (kind) =>
        kind === "near"
          ? ["by-nearness", [nearest(fits)]] as const
          : [`by-${kind}`, Array.map(KEYS[kind], keyed)] as const))
  ]
  const now = sink === undefined ? () => 0 : Observe.clockOf(sink)
  const tell = (rule: string, matched: number, missed: number, ns?: number) => {
    if (sink === undefined || (sink.mask & Observe.MATCH) === 0) return
    const stat = { _tag: "MatchStat", subsystem: "morph", rule, matched, missed, overridden: 0 } as const
    sink.emit(ns === undefined ? stat : { ...stat, ns })
  }
  const sources = Array.map(to, (): Array<Mark> => [])
  const matched: Record<string, number> = {}
  let leaving = Array.map(from, (m, i): At => [m, i])
  let entering = Array.map(to, (m, j): At => [m, j])
  for (const [rule, tried] of ways) {
    const start = now()
    const made = Array.flatMap(tried, (way) => {
      const pairs = way(leaving, entering)
      const used = new Set(Array.flatten(pairs))
      for (const [[a], [, j]] of pairs) sources[j]?.push(a)
      leaving = Array.filter(leaving, (a) => !used.has(a))
      entering = Array.filter(entering, (b) => !used.has(b))
      return pairs
    })
    matched[rule] = (matched[rule] ?? 0) + made.length
    tell(rule, made.length, leaving.length, (now() - start) * 1_000_000)
  }
  tell("unpaired-enter", entering.length, 0)
  tell("unpaired-exit", leaving.length, 0)
  return { sources, leaving: Array.map(leaving, ([m]) => m), matched }
}

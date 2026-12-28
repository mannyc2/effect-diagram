/**
 * How a line is made (DESIGN-3 §6): the page read once; the facts folded by `update`; a move between each two states
 * from the manner, told the room the scene leaves; each fact's time pinning one moment of its move, moved to the
 * first frame at or after it; the lengths fitted so every pinned moment lands there; layers on tracks of their own.
 * A seam's failure is a Problem at its fact, with the thesis's blend in its place. The line seeks by replay.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Match from "effect/Match"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import type * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Cues from "./cue.ts"
import { frameAt, frameLength, frameMillis, onNanos, snap } from "./frames.ts"
import { evaluate, layerAt, type Plan, rested, type Segment } from "./line.ts"
import * as Manners from "./manner.ts"
import * as Mixes from "./mix.ts"
import * as Moves from "./move.ts"
import { Page } from "./pageTypes.ts"
import { type Actor, type Entry, FrameRate, type Key, type Move, type ScriptError, UnknownFact } from "./scriptTypes.ts"
import { countWhile } from "./targets.ts"

/** What the plan may be told besides the script: the narration's words on their times, and a seed. */
export interface PlanOptions {
  readonly narration?: Cues.Narration | undefined
  readonly seed?: string | undefined
}

/** An entry as a plan takes it: a live fact may be due by a deadline, in ms on the plan's time. */
export interface Planned<F> extends Entry<F> {
  readonly deadline?: number | undefined
}

/** Where a fact's move is pinned: which key (−1 for its start), on what time or, when `due`, by what deadline. */
interface Pin<F> {
  readonly index: number
  readonly target: number | undefined
  readonly due: boolean
  readonly fact: number
  readonly id: string | undefined
  readonly own: F
}

/** A script's mistake as its problem's code and message. */
const codeAndMessage = /*#__PURE__*/ Match.typeTags<
  ScriptError,
  readonly [code: Problem.Problem["code"], message: string]
>()({
  UnknownPart: (error) => ["script/unknown-part", `The page has no part "${error.part}".`],
  UnknownPose: (error) => ["script/unknown-pose", `The actor has no pose "${error.pose}".`],
  UnknownWay: (error) => ["script/unknown-way", `The actor's manner has no way "${error.way}".`],
  UnknownFact: (error) => ["script/unknown-fact", `The actor doesn't understand "${error.fact}".`],
  Unreachable: (error) => ["script/unreachable", `The state can't be reached: ${error.reason}.`],
  InvalidState: (error) => ["script/invalid-state", `The fact makes a state that doesn't hold: ${error.reason}.`]
})

/** What a seam gives on the plan's reading of the page; none, with a Problem at the fact, when it fails. */
const tried = <S, F, R, A, R2>(st: Plan<S, F, R>, at: string, seam: Effect.Effect<A, ScriptError, R2>) =>
  seam.pipe(
    st.seam,
    Effect.asSome,
    Effect.catch((error) => {
      const [code, message] = codeAndMessage(error)
      st.problems.push(Problem.make(code, at, message))
      return Effect.succeedNone
    })
  )

/** A field of a fact, when it is text. */
const textOf = (fact: unknown, field: string): string | undefined => {
  const value: unknown = Predicate.hasProperty(fact, field) ? fact[field] : undefined
  return Predicate.isString(value) ? value : undefined
}

/**
 * The fields a fact names its part by, in the order they are read: where a drop goes before what it drops, and the
 * part an arrival is over or beside before the surface it stands on (a word of a long line, not the whole line).
 */
const PART_FIELDS = ["into", "over", "near", "on", "to", "part", "toward"] as const

/** Whether two words are one, whatever their case. */
const sameWord = (a: string, b: string): boolean => String.toLowerCase(a) === String.toLowerCase(b)

/**
 * When a fact is said: its time, or its word's; none, after the one before it, as is one on a word never said, or out
 * of order (each a Problem, as is a word said more than once with no word of which: it is on the first).
 */
const saidOf = <S, F, R>(st: Plan<S, F, R>, { at, word }: Entry<F>, i: number, options: PlanOptions | undefined) => {
  const cue = at !== undefined || word === undefined ? {} : Cues.find(options?.narration ?? [], word, sameWord)
  const said = at === undefined ? cue.time : Duration.toMillis(at)
  if (cue.wrong !== undefined) {
    const { expected, message } = cue.wrong
    const code = said === undefined ? "script/unknown-word" : "script/ambiguous-word"
    st.problems.push(Problem.make(code, `/${i}`, `${String.capitalize(message)}.`, expected && { expected }))
  }
  if (said === undefined || said >= st.lastPin) return said
  st.problems.push(
    Problem.make("script/pin-order", `/${i}`, `The fact is pinned at ${said} ms, before the one before it.`, {
      related: [`/${i - 1}`]
    })
  )
  return undefined
}

/** Which key a fact's time pins: the one named (−1 for `start`), else the last, `named` when that was asked for. */
const pinOf = <S, R>(move: Move<S, R>, name: string): { readonly index: number; readonly named: boolean } =>
  name === "start"
    ? { index: -1, named: true }
    : Option.match(Array.findFirstIndex(move.keys, (k) => Option.contains(k.name, name)), {
      onNone: () => ({ index: move.keys.length - 1, named: name === "end" }),
      onSome: (index) => ({ index, named: true })
    })

/** The last frame by a deadline. One already gone stays where it was, so how late a moment lands is told from it. */
const frameBy = (rate: Rational.Rational, deadline: number): number =>
  deadline > 0 && deadline < Infinity ? frameMillis(rate, frameAt(rate, deadline)) : deadline

/** The earliest a fact with no time of its own may follow the ones so far. */
export const nextAt = <S, F, R>(st: Plan<S, F, R>): number =>
  st.lastEnd + (st.actor.hold === undefined ? 0 : Duration.toMillis(st.actor.hold))

/** Tells a moment of a fact's move: `own` when it is the one its time names, and pinned when it lands on that time. */
const tell = <S, F, R>(st: Plan<S, F, R>, pin: Pin<F>, name: string, time: number, own: boolean, point?: string) => {
  const { fact, id, target } = pin
  st.marks.push({ name, fact, id, time, own: own ? pin.own : undefined, pinned: own && time === target, point })
}

/** The velocity at the end of a join, a second, in the state's shape: from its last millisecond. */
const endVelocity = <S, F, R>(st: Plan<S, F, R>, segment: Segment<S, R>) => {
  const dt = Math.min(1, (segment.end - segment.start) / 4)
  return Effect.zipWith(
    evaluate(segment, segment.end - dt, st.seed),
    evaluate(segment, segment.end, st.seed),
    (a, b) => Mixes.velocity(st.mixer, a, b, dt)
  )
}

/** When a key lands: on its pin's time exactly, not a float's width either side of it. */
const landing = (time: number, target: number | undefined): number =>
  target !== undefined && Math.abs(time - target) < 0.5 ? target : onNanos(time)

/**
 * Lays keys on a track from `start`, each joined from the one before, the last held; where they end. The body's, which
 * have a pin, carry their velocity on, stop for their hit-stops and tell their moments.
 */
const lay = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(
  st: Plan<S, F, R>,
  track: Array<Segment<S, R>>,
  keys: ReadonlyArray<Key<S, R>>,
  lengths: ReadonlyArray<number>,
  start: number,
  from: S,
  pin?: Pin<F>
) {
  let at = start
  let prev = from
  for (const [j, key] of keys.entries()) {
    const own = pin !== undefined && pin.index === j
    const end = landing(at + (lengths[j] ?? 0), own ? pin.target : undefined)
    const join = Option.getOrElse(key.join, () => st.join)
    if (end > at) {
      const velocity = pin !== undefined && join.carries ? st.velocity : Mixes.still(st.mixer, prev)
      const segment: Segment<S, R> = { start: at, end, to: key.state, via: { from: prev, join, velocity } }
      track.push(segment)
      if (pin !== undefined) {
        st.velocity = yield* endVelocity(st, segment)
        yield* layInner(st, segment, pin)
      }
    }
    at = end
    prev = key.state
    if (pin === undefined) continue
    st.keys.push({ time: Duration.millis(at), state: prev, name: key.name, fact: pin.fact })
    if (own || Option.isSome(key.name)) {
      tell(st, pin, Option.getOrElse(key.name, () => "end"), at, own, Option.getOrUndefined(key.point))
    }
    if (key.freeze > 0) {
      const thawed = onNanos(at + key.freeze * frameLength(st.rate))
      track.push({ start: at, end: thawed, to: prev })
      at = thawed
      st.velocity = Mixes.still(st.mixer, prev)
    }
  }
  track.push({ start: at, end: Infinity, to: prev, rest: pin === undefined ? undefined : at })
  return at
})

/** The moments a join names inside itself (a flight's top), where the fitted join puts them. */
const layInner = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(
  st: Plan<S, F, R>,
  segment: Segment<S, R>,
  pin: Pin<F>
) {
  const { end, start, to, via } = segment
  const inner = via?.join.moments?.(via.from, to, Duration.millis(end - start)) ?? []
  for (const { name, share } of Array.sortWith(inner, (m) => m.share, Order.Number)) {
    if (!(share > 0 && share < 1)) continue
    const time = onNanos(start + share * (end - start))
    const state = yield* evaluate(segment, time, st.seed)
    st.keys.push({ time: Duration.millis(time), state, name: Option.some(name), fact: pin.fact })
    tell(st, pin, name, time, false)
  }
})

/** Ends the hold the body is in at `time`: it leaves from the state held then, its idle and its ride included. */
const holdUntil = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(st: Plan<S, F, R>, time: number) {
  const last = st.body.pop()
  if (last === undefined) return
  st.body.push({ ...last, end: time })
  if (last.rest === undefined || time <= last.start || (st.actor.idle ?? st.actor.ride) === undefined) return
  st.at = yield* rested(st, last, st.at, time)
  st.velocity = Mixes.still(st.mixer, st.at)
})

/**
 * Fits a move free to start at `free` so its pinned moment lands on time: slack goes to a hold before it; a shortfall
 * comes out of the keys up to the pinned one, all by one scale, none below its `min` (as CSS flexbox shares it); and
 * what still can't fit is how late the moment lands.
 */
const fit = <S, F, R>(st: Plan<S, F, R>, move: Move<S, R>, { index, target }: Pin<F>, free: number) => {
  const lengths = Array.map(move.keys, (k) => Duration.toMillis(k.length.natural))
  if (target === undefined) return { start: free, lengths, late: 0 }
  const before = Moves.naturalUpTo(move, index, frameLength(st.rate))
  const need = free + before - target
  if (need <= 0) return { start: target - before, lengths, late: 0 }
  const least = Array.map(move.keys, (k, j) => (j > index ? Infinity : Duration.toMillis(k.length.min)))
  const scaled = (scale: number) =>
    Array.zipWith(lengths, least, (n, min) => Number.clamp(n * scale, { minimum: Math.min(n, min), maximum: n }))
  const given = (scale: number) => Number.sumAll(lengths) - Number.sumAll(scaled(scale))
  const scale = Geometry.farthest(0, 1, (s) => given(s) >= need, 40)
  return { start: free, lengths: scaled(scale), late: Math.max(0, need - given(0)) }
}

/** Fits a body's move to its pin and lays it; where it ends. */
const placeBody = /*#__PURE__*/ Effect.fnUntraced(
  function*<S, F, R>(st: Plan<S, F, R>, move: Move<S, R>, pin: Pin<F>, free: number) {
    const fitted = fit(st, move, pin, free)
    const late = Math.round(fitted.late)
    if (fitted.late > 0.5) {
      const expected = { late, keys: Array.getSomes(Array.map(move.keys, (k) => k.name)) }
      st.problems.push(
        pin.due
          ? Problem.make("script/late", `/${pin.fact}`, `The moment lands ${late} ms after its deadline.`, { expected })
          : Problem.make("script/no-room", `/${pin.fact}`, `The moment lands ${late} ms late: the move can't fit.`, {
            expected
          })
      )
    }
    const start = onNanos(fitted.start)
    yield* holdUntil(st, start)
    if (pin.index < 0) tell(st, pin, "start", start, true)
    st.free = yield* lay(st, st.body, move.keys, fitted.lengths, start, st.at, pin)
    st.at = Moves.bodyEnd(move)
    const part = Array.findFirst(PART_FIELDS, (field) => Option.fromUndefinedOr(textOf(pin.own, field)))
    st.spans.push({
      fact: pin.fact,
      ...(pin.id === undefined ? {} : { id: pin.id }),
      start: Duration.millis(start),
      end: Duration.millis(st.free),
      ...Option.match(part, { onNone: () => ({}), onSome: (named) => ({ part: named }) })
    })
    return st.free
  }
)

/**
 * Places a move that goes nowhere: the change at its time once the body is free, or, for a body that stays as it is,
 * its moment alone, on its time however busy the body is.
 */
const placeStill = /*#__PURE__*/ Effect.fnUntraced(
  function*<S, F, R>(st: Plan<S, F, R>, move: Move<S, R>, pin: Pin<F>, free: number) {
    const stays = st.same(Moves.bodyEnd(move), st.at)
    const when = stays ? pin.target ?? onNanos(free) : Math.max(free, pin.target ?? free)
    tell(st, pin, pin.index < 0 ? "start" : "end", when, true)
    if (stays) return when
    yield* holdUntil(st, when)
    st.at = Moves.end(move)
    st.body.push({ start: when, end: Infinity, to: st.at, rest: when })
    st.free = when
    return when
  }
)

/**
 * When a layer's keys land, its start first, when some are named like moments of the body's move: those when their
 * namesakes do, the ones between sharing the time between as their natural lengths share it, the rest at their natural
 * lengths, squeezed to start no earlier than 0. None when no key is named so.
 */
const alignLayer = (
  names: ReadonlyArray<number | undefined>,
  natural: ReadonlyArray<number>
): ReadonlyArray<number> | undefined => {
  const reached = Array.scan(natural, 0, (sum, n) => sum + n)
  const anchors: Array<{ readonly j: number; readonly time: number }> = []
  for (const [j, time] of names.entries()) {
    if (time !== undefined && time >= (anchors.at(-1)?.time ?? 0)) anchors.push({ j: j + 1, time })
  }
  const first = anchors[0]
  const last = anchors.at(-1)
  if (first === undefined || last === undefined) return undefined
  const at = (j: number) => reached[j] ?? 0
  const knots = [{ j: 0, time: Math.max(0, first.time - at(first.j)) }, ...anchors]
  return Array.map(reached, (x, j) => {
    const b = countWhile(knots, (k) => k.j < j)
    const to = knots[b]
    if (to === undefined) return last.time + (x - at(last.j))
    const from = knots[b - 1] ?? to
    const span = at(to.j) - at(from.j)
    return span > 0 ? from.time + ((x - at(from.j)) * (to.time - from.time)) / span : to.time
  })
}

/**
 * Lays each layer's move on its own track. A layer whose keys are named like the body's moments lands them on those
 * moments' times, however the body's lengths were fitted. Otherwise it runs from the fact's time when its start is
 * pinned, and else ends there.
 */
const placeLayers = /*#__PURE__*/ Effect.fnUntraced(
  function*<S, F, R>(st: Plan<S, F, R>, move: Move<S, R>, pin: Pin<F>, end: number) {
    let last = end
    const timeOf = (name: string) =>
      Option.map(
        Array.findLast(st.keys, (k) => k.fact === pin.fact && Option.contains(k.name, name)),
        (k) => Duration.toMillis(k.time)
      )
    for (const { focus, keys } of move.layers) {
      const natural = Array.map(keys, (k) => Duration.toMillis(k.length.natural))
      const named = Array.map(keys, (k) => Option.getOrUndefined(Option.flatMap(k.name, timeOf)))
      const times = Moves.isStill(move) ? undefined : alignLayer(named, natural)
      const from = pin.target === undefined ? nextAt(st) : pin.target - (pin.index < 0 ? 0 : Number.sumAll(natural))
      const start = onNanos(Math.max(0, times?.[0] ?? from))
      const lengths = times === undefined ? natural : Array.zipWith(times, times.slice(1), (a, b) => b - a)
      const before = yield* layerAt(st, focus, start, st.at)
      const track = Array.filter(st.layers.get(focus) ?? [], (s) => s.start < start)
      last = Math.max(last, yield* lay(st, track, keys, lengths, start, before))
      st.layers.set(focus, track)
    }
    return last
  }
)

/** Plans one fact onto a plan: its state, its move fitted to its pin, its layers. */
const planFact = /*#__PURE__*/ Effect.fnUntraced(
  function*<S, F, R>(st: Plan<S, F, R>, entry: Planned<F>, options: PlanOptions | undefined) {
    const { fact } = entry
    const i = st.states.length
    const at = `/${i}`
    const known = st.isFact(fact)
    const said = known ? saidOf(st, entry, i, options) : undefined
    if (said !== undefined) st.lastPin = said
    const unknown = Effect.fail(new UnknownFact({ fact: textOf(fact, "_tag") ?? "?" }))
    const updated = yield* tried(st, at, known ? st.actor.update(st.state, fact) : unknown)
    st.state = Option.getOrElse(updated, () => st.state)
    st.states.push(st.state)
    if (Option.isNone(updated)) return
    const pinned = said === undefined ? undefined : snap(st.rate, said)
    const by = pinned ?? frameBy(st.rate, entry.deadline ?? Infinity)
    const free = Math.max(st.free, said === undefined ? nextAt(st) : -Infinity)
    const room = {
      length: Duration.millis(Math.max(0, by - free)),
      by: Option.fromUndefinedOr(textOf(fact, "by"))
    }
    const made = yield* tried(st, at, st.actor.manner(st.at, st.state, room))
    const blended = Manners.blend<S, R>()(st.at, st.state, room).pipe(st.seam, Effect.orDie)
    const move = yield* Option.match(made, { onNone: () => blended, onSome: Effect.succeed })
    const asked = Option.getOrElse(st.actor.align?.(fact) ?? Option.none(), () => "end")
    const { index, named } = pinOf(move, asked)
    // A fallback blend has none of the moments the manner's move would have had: its end is pinned, said once.
    if (!named && Option.isSome(made)) {
      st.problems.push(
        Problem.make("script/unknown-moment", at, `The move has no moment "${asked}"; its end is pinned.`)
      )
    }
    const still = Moves.isStill(move)
    // A fact due by a deadline goes as soon as it can, and is pinned to it only when that is too late.
    const late = !still && free + Moves.naturalUpTo(move, index, frameLength(st.rate)) > by
    const target = pinned ?? (late ? by : undefined)
    const pin: Pin<F> = { index, target, due: pinned === undefined, fact: i, id: textOf(fact, "id"), own: fact }
    const end = yield* (still ? placeStill(st, move, pin, free) : placeBody(st, move, pin, free))
    st.lastEnd = yield* placeLayers(st, move, pin, end)
    // Where the actor stands once it is free, layers and all: the next move starts from it.
    st.at = Moves.end(move)
  }
)

/** Where a plan starts when the actor is already moving: the state drawn then, and its velocity (a live replan). */
export interface Start<S> {
  readonly at: S
  readonly velocity: S
}

/** A plan with no facts yet: the page read once, the actor in `first`, standing where `start` says when it moves. */
export const begin = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(
  actor: Actor<S, F, R>,
  first: S,
  seed: number,
  start?: Start<S>
) {
  const rate = yield* FrameRate
  const page = yield* Page
  const snapshot = yield* page.now
  const mixer = Mixes.fromSchema(actor.state)
  const at = start?.at ?? first
  const plan: Plan<S, F, R> = {
    actor,
    rate,
    seed,
    snapshot,
    seam: Effect.provideService(Page, Page.of({ now: Effect.succeed(snapshot), changes: Stream.make(snapshot) })),
    mixer,
    join: Mixes.join(mixer),
    same: Schema.toEquivalence(actor.state),
    isFact: Schema.is(actor.facts),
    body: [{ start: -Infinity, end: Infinity, to: at, rest: start === undefined ? 0 : undefined }],
    layers: new Map(),
    marks: [],
    spans: [],
    keys: [],
    problems: [],
    states: [],
    state: first,
    at,
    velocity: start?.velocity ?? Mixes.still(mixer, first),
    free: 0,
    lastEnd: 0,
    lastPin: -Infinity
  }
  return plan
})

/** Plans entries onto a plan, in order, after the facts it has. */
export const onto = <S, F, R>(st: Plan<S, F, R>, entries: ReadonlyArray<Planned<F>>, options?: PlanOptions) =>
  Effect.forEach(entries, (entry) => planFact(st, entry, options), { concurrency: 1, discard: true })

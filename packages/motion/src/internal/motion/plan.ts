/**
 * How a line is made (DESIGN-3 §6): the page read once; the facts folded by `update`; a move between each two states
 * from the manner, told the room the scene leaves; each fact's time pinning one moment of its move, moved to the
 * first frame at or after it; the lengths fitted so every pinned moment lands there; layers on tracks of their own.
 * A seam's failure is a Problem at its fact, with the thesis's blend in its place. The line seeks by replay.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Match from "effect/Match"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { frameAt, frameLength, frameMillis, onNanos, snap } from "./frames.ts"
import type { Rows, State } from "./line.ts"
import * as Tracks from "./line.ts"
import * as Manners from "./manner.ts"
import type { Inner, Mixer } from "./mix.ts"
import * as Mixes from "./mix.ts"
import * as Moves from "./move.ts"
import { Page } from "./pageTypes.ts"
import { type Actor, type Entry, type Focus, FrameRate, type Key, type Move, type ScriptError } from "./scriptTypes.ts"

/** What the plan may be told besides the script: the narration's words on their times, and a seed. */
export interface PlanOptions {
  readonly narration?: ReadonlyArray<{ readonly word: string; readonly time: number }> | undefined
  readonly seed?: string | undefined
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

const problemOf = (error: ScriptError, at: string): Problem.Problem => {
  const [code, message] = codeAndMessage(error)
  return Problem.make(code, at, message)
}

/** When an entry's fact is said: its time, its word's, or none (after the fact before it). */
const timeOf = <F>(entry: Entry<F>, options: PlanOptions | undefined): number | undefined => {
  if (entry.at !== undefined) return Duration.toMillis(entry.at)
  if (entry.word === undefined) return undefined
  const word = String.toLowerCase(entry.word)
  return Array.findFirst(options?.narration ?? [], (w) => String.toLowerCase(w.word) === word).pipe(
    Option.map((w) => w.time),
    Option.getOrUndefined
  )
}

/** Which key a fact's time pins: the one `align` names (−1 for the start), else the last. */
const pinOf = <S, R>(move: Move<S, R>, name: Option.Option<string>): { index: number; known: boolean } =>
  Option.match(name, {
    onNone: () => ({ index: move.keys.length - 1, known: true }),
    onSome: (n) => {
      if (n === "start") return { index: -1, known: true }
      return Option.match(Array.findFirstIndex(move.keys, (k) => Option.contains(k.name, n)), {
        onNone: () => ({ index: move.keys.length - 1, known: n === "end" }),
        onSome: (i) => ({ index: i, known: true })
      })
    }
  })

/** The velocity at the end of a join, a second, in the state's shape: from its last millisecond. */
const endVelocity = <S, R>(
  mixer: Mixer<S>,
  segment: Tracks.Joined<S, R>,
  line: number
): Effect.Effect<S, never, R> =>
  Effect.gen(function*() {
    const length = segment.end - segment.start
    if (length <= 0) return Mixes.still(mixer, segment.to)
    const dt = Math.min(1, length / 4)
    const [a, b] = yield* Effect.all([
      Tracks.evaluate(segment, segment.end - dt, undefined, line),
      Tracks.evaluate(segment, segment.end, undefined, line)
    ], { concurrency: 1 })
    return Mixes.velocity(mixer, a, b, dt)
  })

/** Places a move's keys from `start`, each joined from the one before, hit-stops held; returns where it ends. */
const placeKeys = /*#__PURE__*/ Effect.fnUntraced(function*<S, R>(
  st: State<S, R>,
  move: Move<S, R>,
  lengths: ReadonlyArray<number>,
  start: number,
  fact: number,
  id: string | undefined,
  moment: number,
  target: number | undefined
) {
  const { rows, mixer, frame, line } = st
  let at = start
  let from = st.at
  let velocity = st.velocity
  for (let j = 0; j < move.keys.length; j++) {
    const key = move.keys[j]
    if (key === undefined) continue
    const length = lengths[j] ?? 0
    // The pinned key lands on its frame's time exactly, not a float's width either side of it.
    const end = j === moment && target !== undefined && Math.abs(at + length - target) < 0.5
      ? target
      : onNanos(at + length)
    const join = Option.getOrElse(key.join, () => st.join)
    const segment: Tracks.Joined<S, R> = {
      _tag: "Join",
      start: at,
      end,
      from,
      to: key.state,
      join,
      velocity: join.carries ? velocity : Mixes.still(mixer, from)
    }
    if (end > at) {
      rows.body.push(segment)
      velocity = yield* endVelocity(mixer, segment, line)
      // The moments the join names inside itself (a flight's top), where the fitted join puts them.
      const inner = join.moments === undefined ? [] : join.moments(from, key.state, Duration.millis(end - at))
      for (const m of Array.sort(inner, Order.mapInput(Order.Number, (i: Inner) => i.share))) {
        if (!(m.share > 0 && m.share < 1)) continue
        const time = onNanos(at + m.share * (end - at))
        const state = yield* Tracks.evaluate(segment, time, undefined, line)
        rows.keys.push({ time: Duration.millis(time), state, name: Option.some(m.name), fact })
        rows.raws.push({ name: m.name, fact, id, time, own: false, pinned: false, point: undefined })
      }
    }
    at = end
    rows.keys.push({ time: Duration.millis(at), state: key.state, name: key.name, fact })
    if (Option.isSome(key.name) || moment === j) {
      rows.raws.push({
        name: Option.getOrElse(key.name, () => "end"),
        fact,
        id,
        time: at,
        own: moment === j,
        pinned: moment === j && target !== undefined,
        point: Option.getOrUndefined(key.point)
      })
    }
    if (key.freeze > 0) {
      const thawed = onNanos(at + key.freeze * frame)
      rows.body.push({ _tag: "Hold", start: at, end: thawed, state: key.state, rest: undefined })
      at = thawed
      velocity = Mixes.still(mixer, key.state)
    }
    from = key.state
  }
  return { end: at, state: from, velocity }
})

/** Puts a layer's move on its track from `start`, each key `lengths` apart, starting from the layer as it is then. */
const placeLayer = /*#__PURE__*/ Effect.fnUntraced(function*<S, R>(
  st: State<S, R>,
  focus: Focus<S>,
  keys: ReadonlyArray<Key<S, R>>,
  lengths: ReadonlyArray<number>,
  start: number
) {
  const { rows, mixer, line } = st
  const track = rows.layers.get(focus) ?? []
  const from = yield* Tracks.at(track, start, undefined, line, st.at)
  let at = start
  let prev = from
  const kept = Array.filter(track, (s) => s.start < start)
  const placed: Array<Tracks.Segment<S, R>> = [...kept]
  for (const [j, key] of keys.entries()) {
    const length = lengths[j] ?? Duration.toMillis(key.length.natural)
    const join = Option.getOrElse(key.join, () => st.join)
    if (length > 0) {
      placed.push({
        _tag: "Join",
        start: at,
        end: onNanos(at + length),
        from: prev,
        to: key.state,
        join,
        velocity: Mixes.still(mixer, prev)
      })
    }
    at = onNanos(at + length)
    prev = key.state
  }
  placed.push({ _tag: "Hold", start: at, end: Infinity, state: prev, rest: undefined })
  rows.layers.set(focus, placed)
  return at
})

/** The move a fact asks for, or the thesis's blend with a Problem when its manner fails (`fell`). */
const moveFor = <S, F, R>(
  st: State<S, R>,
  actor: Actor<S, F, R>,
  next: S,
  room: { length: Duration.Duration; by: Option.Option<string> },
  at: string
): Effect.Effect<{ readonly move: Move<S, R>; readonly fell: boolean }, never, R> =>
  Effect.gen(function*() {
    const tried = yield* actor.manner(st.at, next, room).pipe(st.seam, Effect.result)
    if (Result.isSuccess(tried)) return { move: tried.success, fell: false }
    st.rows.problems.push(problemOf(tried.failure, at))
    return { move: yield* Manners.blend<S, R>()(st.at, next, room).pipe(st.seam, Effect.orDie), fell: true }
  })

/** What a fact makes true; none, with a Problem, when `update` fails: then the fact doesn't happen. */
const updateFor = <S, F, R>(st: State<S, R>, actor: Actor<S, F, R>, state: S, fact: F, at: string) =>
  Effect.gen(function*() {
    const tried = yield* actor.update(state, fact).pipe(st.seam, Effect.result)
    if (Result.isSuccess(tried)) return Option.some(tried.success)
    st.rows.problems.push(problemOf(tried.failure, at))
    return Option.none<S>()
  })

/** A field of a fact, when it is a string: its `id` or its `by`. */
const stringField = (fact: unknown, key: "id" | "by"): string | undefined => {
  if (typeof fact !== "object" || fact === null || !(key in fact)) return undefined
  const value: unknown = Reflect.get(fact, key)
  return typeof value === "string" ? value : undefined
}

/** When an entry's fact is said, or none (after the one before) with a Problem when it is pinned out of order. */
const saidOf = <S, R, F>(st: State<S, R>, entry: Entry<F>, i: number, options: PlanOptions | undefined) => {
  const said = timeOf(entry, options)
  if (said === undefined || said >= st.lastPin) return said
  st.rows.problems.push(
    Problem.make("script/pin-order", `/${i}`, `The fact is pinned at ${said} ms, before the one before it.`, {
      related: [`/${i - 1}`]
    })
  )
  return undefined
}

/**
 * Where a fact's moment is pinned, and its time snapped to the first frame at or after it; or, for a fact due by a
 * deadline its move can't make as soon as it can, the deadline, on the last frame by then (`due`).
 */
interface Pin {
  readonly index: number
  readonly target: number | undefined
  readonly due: boolean
  readonly fact: number
  readonly id: string | undefined
}

/** An entry as a plan takes it: a live fact may be due by a deadline, in ms on the plan's time. */
export interface Planned<F> extends Entry<F> {
  readonly deadline?: number | undefined
}

/** The keys of a body move as `fit` takes them. */
const spansOf = <S, R>(st: State<S, R>, move: Move<S, R>): Array<Span> =>
  Array.map(move.keys, (k) => ({
    natural: Duration.toMillis(k.length.natural),
    min: Duration.toMillis(k.length.min),
    freeze: k.freeze * st.frame
  }))

/**
 * Where a fact due by `deadline` is pinned: nowhere when its body's moment lands by then as soon as it can, and else on
 * the deadline, its keys to give. A move that leaves the body still lands as soon as it can.
 */
const dueBy = <S, R>(st: State<S, R>, move: Move<S, R>, index: number, free: number, deadline: number) =>
  Moves.isStill(move) || free + leadIn(spansOf(st, move), index) <= deadline ? undefined : deadline

/** Fits a body move to its pin and places it; where it ends. */
const placeBody = /*#__PURE__*/ Effect.fnUntraced(
  function*<S, R>(st: State<S, R>, move: Move<S, R>, pin: Pin, free: number) {
    const fitted = fit(spansOf(st, move), pin.index, free, pin.target)
    if (fitted.late > 0.5) {
      const late = Math.round(fitted.late)
      const keys = Array.getSomes(Array.map(move.keys, (k) => k.name))
      st.rows.problems.push(
        pin.due
          ? Problem.make("script/late", `/${pin.fact}`, `The moment lands ${late} ms after its deadline.`, {
            expected: { late, keys }
          })
          : Problem.make("script/no-room", `/${pin.fact}`, `The moment lands ${late} ms late: the move can't fit.`, {
            expected: { late, keys }
          })
      )
    }
    yield* holdUntil(st, onNanos(fitted.start))
    if (pin.index < 0) {
      st.rows.raws.push({
        name: "start",
        fact: pin.fact,
        id: pin.id,
        time: onNanos(fitted.start),
        own: true,
        pinned: pin.target !== undefined,
        point: undefined
      })
    }
    const target = fitted.late > 0 ? undefined : pin.target
    const placed = yield* placeKeys(
      st,
      move,
      fitted.lengths,
      onNanos(fitted.start),
      pin.fact,
      pin.id,
      pin.index,
      target
    )
    st.at = placed.state
    st.velocity = placed.velocity
    st.free = placed.end
    st.rows.spans.push({ fact: pin.fact, id: pin.id, start: onNanos(fitted.start), end: placed.end })
    st.rows.body.push({ _tag: "Hold", start: placed.end, end: Infinity, state: placed.state, rest: placed.end })
    return placed.end
  }
)

/** Places a move that goes nowhere: the change at its time, the body's track otherwise as it was; when it lands. */
const placeStill = /*#__PURE__*/ Effect.fnUntraced(
  function*<S, R>(st: State<S, R>, move: Move<S, R>, pin: Pin, free: number) {
    const when = Math.max(free, pin.target ?? free)
    st.rows.raws.push({
      name: pin.index < 0 ? "start" : "end",
      fact: pin.fact,
      id: pin.id,
      time: when,
      own: true,
      pinned: pin.target !== undefined && when === pin.target,
      point: undefined
    })
    yield* holdUntil(st, when)
    st.at = Moves.end(move)
    st.rows.body.push({ _tag: "Hold", start: when, end: Infinity, state: st.at, rest: when })
    st.free = when
    return when
  }
)

/** Places a move that leaves the body as it is: its moment on its time, the body's track untouched. */
const placeNothing = <S, R>(st: State<S, R>, pin: Pin, free: number): number => {
  const when = pin.target ?? onNanos(free)
  st.rows.raws.push({
    name: pin.index < 0 ? "start" : "end",
    fact: pin.fact,
    id: pin.id,
    time: when,
    own: true,
    pinned: pin.target !== undefined,
    point: undefined
  })
  return when
}

/**
 * Where a layer's keys land when some are named like keys of the body's move: each such key on the time its namesake
 * landed, the keys between spread over the time between as their natural lengths share it, and the keys before the
 * first and after the last at their natural lengths. None when no key is named like one of the body's.
 */
export const alignLayer = <S, R>(
  keys: ReadonlyArray<Key<S, R>>,
  timeOf: (name: string) => number | undefined,
  earliest: number
): { readonly start: number; readonly lengths: ReadonlyArray<number> } | undefined => {
  const anchors: Array<readonly [index: number, time: number]> = []
  for (const [j, key] of keys.entries()) {
    const time = Option.getOrUndefined(Option.map(key.name, timeOf))
    if (time !== undefined && time >= (anchors.at(-1)?.[1] ?? -Infinity)) anchors.push([j, time])
  }
  const first = anchors[0]
  const last = anchors.at(-1)
  if (first === undefined || last === undefined) return undefined
  // The keys up to the first named one squeezed, if need be, to start no earlier than `earliest`.
  const natural = Array.map(keys, (k) => Duration.toMillis(k.length.natural))
  const leadIn = Number.sumAll(natural.slice(0, first[0] + 1))
  const squeeze = leadIn > first[1] - earliest ? Math.max(0, first[1] - earliest) / leadIn : 1
  const lengths = Array.map(natural, (n, j) => (j <= first[0] ? n * squeeze : n))
  const reached = Array.scan(lengths, 0, (sum, n) => sum + n).slice(1)
  const times = Array.map(reached, (c, j) => {
    if (j <= first[0]) return first[1] - ((reached[first[0]] ?? 0) - c)
    if (j >= last[0]) return last[1] + (c - (reached[last[0]] ?? 0))
    // Between two named keys: their time shared as the natural lengths share it.
    const b = Array.findFirstIndex(anchors, ([index]) => index >= j).pipe(Option.getOrElse(() => anchors.length - 1))
    const [ia, ta] = anchors[b - 1] ?? first
    const [ib, tb] = anchors[b] ?? last
    const ca = reached[ia] ?? 0
    const cb = reached[ib] ?? 0
    return cb > ca ? ta + ((c - ca) * (tb - ta)) / (cb - ca) : tb
  })
  const start = (times[0] ?? first[1]) - (lengths[0] ?? 0)
  return { start, lengths: Array.map(times, (t, j) => Math.max(0, t - (j === 0 ? start : times[j - 1] ?? start))) }
}

/**
 * Puts each layer's move on its track. A layer whose keys are named like the body's moments lands them on those
 * moments' times (`alignLayer`), however the body's lengths were fitted. Otherwise it runs from the fact's time when
 * its start is pinned, and else ends there.
 */
const placeLayers = /*#__PURE__*/ Effect.fnUntraced(
  function*<S, R>(st: State<S, R>, move: Move<S, R>, pin: Pin, end: number) {
    let last = end
    const timeOf = (name: string): number | undefined =>
      Array.findLast(st.rows.keys, (k) => k.fact === pin.fact && Option.contains(k.name, name)).pipe(
        Option.map((k) => Duration.toMillis(k.time)),
        Option.getOrUndefined
      )
    for (const layer of move.layers) {
      const aligned = Moves.isStill(move) ? undefined : alignLayer(layer.keys, timeOf, 0)
      const start = aligned !== undefined
        ? aligned.start
        : pin.target === undefined
        ? Math.max(st.lastEnd + st.hold, 0)
        : pin.index < 0
        ? pin.target
        : pin.target - Array.reduce(layer.keys, 0, (sum, k) => sum + Duration.toMillis(k.length.natural))
      const lengths = aligned?.lengths ?? Array.map(layer.keys, (k) => Duration.toMillis(k.length.natural))
      last = Math.max(last, yield* placeLayer(st, layer.focus, layer.keys, lengths, onNanos(Math.max(0, start))))
    }
    return last
  }
)

/**
 * A fact due by a deadline, and no time of its own: its moment on the last frame by then, at the latest. A deadline
 * already gone stays where it was, so how late it lands is told from it.
 */
const deadlineOf = <S, R>(st: State<S, R>, deadline: number | undefined): number | undefined => {
  if (deadline === undefined) return undefined
  return deadline > 0 ? frameMillis(st.rate, frameAt(st.rate, deadline)) : deadline
}

/** Places a move's body: a moving body on its keys, a still one held, or nothing when it stays where it stands. */
const placeMove = <S, R>(st: State<S, R>, move: Move<S, R>, pin: Pin, free: number) => {
  if (!Moves.isStill(move)) return placeBody(st, move, pin, free)
  if (st.same(Moves.bodyEnd(move), st.at)) return Effect.succeed(placeNothing(st, pin, free))
  return placeStill(st, move, pin, free)
}

/** Plans one fact: its state, its move fitted to its pin, its layers. */
const planFact = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(
  st: State<S, R>,
  actor: Actor<S, F, R>,
  entry: Planned<F>,
  i: number,
  options: PlanOptions | undefined
) {
  const at = `/${i}`
  const said = saidOf(st, entry, i, options)
  if (said !== undefined) st.lastPin = said
  const updated = yield* updateFor(st, actor, st.state, entry.fact, at)
  if (Option.isNone(updated)) return st.rows.states.push(st.state)
  const next = updated.value
  st.rows.states.push(next)
  const pinned = said === undefined ? undefined : snap(st.rate, said)
  const deadline = said === undefined ? deadlineOf(st, entry.deadline) : undefined
  const free = Math.max(st.free, said === undefined ? st.lastEnd + st.hold : -Infinity)
  const by = pinned ?? deadline
  const room = {
    length: by === undefined ? Duration.infinity : Duration.millis(Math.max(0, by - free)),
    by: Option.fromNullishOr(stringField(entry.fact, "by"))
  }
  const { move, fell } = yield* moveFor(st, actor, next, room, at)
  const asked = actor.align === undefined ? Option.none() : actor.align(entry.fact)
  const found = pinOf(move, asked)
  // A fallback blend has none of the moments the manner's move would have had: its end is pinned, said once.
  if (!found.known && !fell) {
    const name = Option.getOrElse(asked, () => "")
    st.rows.problems.push(
      Problem.make("script/unknown-moment", at, `The move has no moment "${name}"; its end is pinned.`)
    )
  }
  const target = pinned ?? (deadline === undefined ? undefined : dueBy(st, move, found.index, free, deadline))
  const due = pinned === undefined && target !== undefined
  const pin: Pin = { index: found.index, target, due, fact: i, id: stringField(entry.fact, "id") }
  const end = yield* placeMove(st, move, pin, free)
  st.lastEnd = yield* placeLayers(st, move, pin, end)
  // Where the actor stands once it is free, layers and all: the next move starts from it.
  st.at = Moves.end(move)
  st.state = next
})

/** Ends the hold running on the body track at `time`, the state held there until then (its idle and ride included). */
const holdUntil = /*#__PURE__*/ Effect.fnUntraced(function*<S, R>(st: State<S, R>, time: number) {
  const last = st.rows.body.at(-1)
  if (last === undefined || !Tracks.isHold(last)) return
  st.rows.body[st.rows.body.length - 1] = { ...last, end: time }
  if (time > last.start && last.rest !== undefined && (st.idle !== undefined || st.ride !== undefined)) {
    const idled = yield* Tracks.evaluate(last, time, st.idle, st.line)
    st.at = st.ride === undefined ? idled : yield* st.ride(idled, time)
    st.velocity = Mixes.still(st.mixer, st.at)
  }
})

/** An actor's ride on its ground at a time in ms: none unless it has both a way to ride and a ground. */
const ridden = <S, F, R>(actor: Actor<S, F, R>): State<S, R>["ride"] => {
  const { ride, ground } = actor
  return ride === undefined || ground === undefined
    ? undefined
    : (state, time) => ride(state, ground, Duration.millis(time))
}

/** The rows a plan fills, empty: the actor holding `first`, idle on it unless it is already moving (`moving`). */
export const rows = <S, R>(first: S, moving = false): Rows<S, R> => ({
  body: [{ _tag: "Hold", start: -Infinity, end: Infinity, state: first, rest: moving ? undefined : 0 }],
  layers: new Map(),
  raws: [],
  spans: [],
  keys: [],
  problems: [],
  states: []
})

/** Where a plan starts when the actor is already moving: the state drawn then, and its velocity (a live replan). */
export interface Start<S> {
  readonly at: S
  readonly velocity: S
}

/** A plan with no facts yet: the page read once, the actor in `first`, standing where `start` says when it moves. */
export const begin = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(
  actor: Actor<S, F, R>,
  first: S,
  line: number,
  start?: Start<S>
) {
  const rate = yield* FrameRate
  const page = yield* Page
  const snapshot = yield* page.now
  const fixed = Page.of({ now: Effect.succeed(snapshot), changes: Stream.make(snapshot) })
  const mixer = Mixes.fromSchema(actor.state)
  const at = start?.at ?? first
  const st: State<S, R> = {
    name: actor.name,
    idle: actor.idle,
    ride: ridden(actor),
    rows: rows<S, R>(at, start !== undefined),
    mixer,
    same: Schema.toEquivalence(actor.state),
    join: Mixes.join(mixer),
    rate,
    frame: frameLength(rate),
    line,
    hold: actor.hold === undefined ? 0 : Duration.toMillis(actor.hold),
    seam: Effect.provideService(Page, fixed),
    snapshot,
    state: first,
    at,
    velocity: start?.velocity ?? Mixes.still(mixer, first),
    free: 0,
    lastEnd: 0,
    lastPin: -Infinity
  }
  return st
})

/** Plans entries onto a plan, in order: each fact numbered `offset` on from the ones planned before it. */
export const foldEntries = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(
  st: State<S, R>,
  actor: Actor<S, F, R>,
  entries: ReadonlyArray<Planned<F>>,
  offset: number,
  options: PlanOptions | undefined
) {
  const isFact = Schema.is(actor.facts)
  for (let k = 0; k < entries.length; k++) {
    const entry = entries[k]
    const i = k + offset
    if (entry === undefined) continue
    const raw: unknown = entry.fact
    if (!isFact(raw)) {
      const tag = Predicate.hasProperty(raw, "_tag") && Predicate.isString(raw._tag) ? raw._tag : "?"
      st.rows.problems.push(Problem.make("script/unknown-fact", `/${i}`, `The actor doesn't understand "${tag}".`))
      st.rows.states.push(st.state)
      continue
    }
    yield* planFact(st, actor, entry, i, options)
  }
  return st
})

/** A plan's copy, its rows copied: what folding more onto it changes, the plan copied stays as it was. */
export const copyOf = <S, R>(st: State<S, R>): State<S, R> => ({
  ...st,
  rows: {
    body: [...st.rows.body],
    layers: new Map(Array.map([...st.rows.layers], ([focus, segments]) => [focus, [...segments]] as const)),
    raws: [...st.rows.raws],
    spans: [...st.rows.spans],
    keys: [...st.rows.keys],
    problems: [...st.rows.problems],
    states: [...st.rows.states]
  }
})

/**
 * Entries planned onto a copy of a plan, numbered `offset` on: a live line appends told facts so, and the plan its
 * playing line was made from (held in a `Ref`) is never written.
 */
export const appended = <S, F, R>(
  st: State<S, R>,
  actor: Actor<S, F, R>,
  entries: ReadonlyArray<Planned<F>>,
  offset: number
) => foldEntries(copyOf(st), actor, entries, offset, undefined)

/** Folds the script into rows: every fact planned in order against one reading of the page. */
export const fold = <S, F, R>(
  actor: Actor<S, F, R>,
  entries: ReadonlyArray<Entry<F>>,
  first: S,
  line: number,
  options: PlanOptions | undefined
) => Effect.flatMap(begin(actor, first, line), (st) => foldEntries(st, actor, entries, 0, options))

// ── fit ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Fitting a move to its pin, as DESIGN.md §2.6's planner does: slack goes to a hold before the move, a shortfall
 * comes out of the keys up to the pinned one that may shrink, shared as CSS flexbox shares it (by each key's natural
 * length, none below its `min`), and what still can't fit is how late the moment lands.
 */
/** One key's join: its natural and least lengths and the hit-stop after it, in ms. */
export interface Span {
  readonly natural: number
  readonly min: number
  readonly freeze: number
}

/** Where a move starts, each key's fitted length, and how late its pinned moment lands (0 on time). */
export interface Fitted {
  readonly start: number
  readonly lengths: ReadonlyArray<number>
  readonly late: number
}

/** The keys' lengths with `need` ms taken out of those up to `upTo`, shared by natural length; what is left over. */
const shrink = (spans: ReadonlyArray<Span>, upTo: number, need: number): { lengths: Array<number>; left: number } => {
  const lengths = Array.map(spans, (s) => s.natural)
  const open = new Set<number>()
  for (let j = 0; j <= upTo && j < spans.length; j++) {
    const s = spans[j]
    if (s !== undefined && s.natural > s.min) open.add(j)
  }
  let left = need
  while (left > 1e-9 && open.size > 0) {
    let weight = 0
    for (const j of open) weight += spans[j]?.natural ?? 0
    let clamped = false
    for (const j of open) {
      const s = spans[j]
      if (s === undefined) continue
      if (left * (s.natural / weight) >= (lengths[j] ?? 0) - s.min) {
        left -= (lengths[j] ?? 0) - s.min
        lengths[j] = s.min
        open.delete(j)
        clamped = true
        break
      }
    }
    if (clamped) continue
    for (const j of open) lengths[j] = (lengths[j] ?? 0) - left * ((spans[j]?.natural ?? 0) / weight)
    left = 0
  }
  return { lengths, left: Math.max(0, left) }
}

/** How long a move takes, at its natural lengths, from its start to the moment at key `upTo` (0 for its start). */
export const leadIn = (spans: ReadonlyArray<Span>, upTo: number): number => {
  let before = 0
  for (let j = 0; j <= upTo && j < spans.length; j++) {
    before += (spans[j]?.natural ?? 0) + (j < upTo ? (spans[j]?.freeze ?? 0) : 0)
  }
  return before
}

/**
 * Fits a move whose free time is `free` so the moment at key `upTo` (−1 for its start) lands on `target`; with no
 * target it starts at `free`.
 */
export const fit = (spans: ReadonlyArray<Span>, upTo: number, free: number, target: number | undefined): Fitted => {
  const naturals = Array.map(spans, (s) => s.natural)
  if (target === undefined) return { start: free, lengths: naturals, late: 0 }
  if (upTo < 0) return { start: Math.max(free, target), lengths: naturals, late: Math.max(0, free - target) }
  const before = leadIn(spans, upTo)
  if (free + before <= target) return { start: target - before, lengths: naturals, late: 0 }
  const { lengths, left } = shrink(spans, upTo, free + before - target)
  return { start: free, lengths, late: left }
}

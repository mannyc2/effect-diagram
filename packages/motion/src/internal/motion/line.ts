/**
 * A planned track: holds and joins on their times, found by a binary search and evaluated under a seed made from the
 * line's and the segment's start, so any time gives the same state however it is reached. Nothing steps.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Hash from "effect/Hash"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Random from "effect/Random"
import type * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import { frameAtOrAfter } from "./frames.ts"
import type { Join, Mixer } from "./mix.ts"
import type { Page, Point, Snapshot } from "./pageTypes.ts"
import {
  type Actor,
  type Contact,
  ContactFact,
  type Drawn,
  type Entry,
  type Focus,
  Frame,
  isFact,
  type Line,
  type Moment,
  type Placed,
  type Span
} from "./scriptTypes.ts"

/** A state held from `start` to `end`; `rest` is when the hold began, for idle, and none in a hit-stop. */
export interface Hold<S> {
  readonly _tag: "Hold"
  readonly start: number
  readonly end: number
  readonly state: S
  readonly rest: number | undefined
}

/** A join from one key to the next, with the velocity carried into it. */
export interface Joined<S, R> {
  readonly _tag: "Join"
  readonly start: number
  readonly end: number
  readonly from: S
  readonly to: S
  readonly join: Join<S, R>
  readonly velocity: S
}

export type Segment<S, R> = Hold<S> | Joined<S, R>

/** `Segment` over any state and requirements, for its guards. */
interface SegmentOf extends Data.TaggedEnum.WithGenerics<2> {
  readonly taggedEnum: Segment<this["A"], this["B"]>
}

/** A segment, told apart by tag: hoisted guards, as a line's seek reads one each frame. */
const { $is: isSegment } = /*#__PURE__*/ Data.taggedEnum<SegmentOf>()
/** Whether a segment is a join from one key to the next. */
export const isJoined = /*#__PURE__*/ isSegment("Join")
/** Whether a segment holds a state. */
export const isHold = /*#__PURE__*/ isSegment("Hold")

/** The index of the segment `t` falls in: the last that starts at or before it (the first before any); -1 if none. */
export const findIndex = <S, R>(segments: ReadonlyArray<Segment<S, R>>, t: number): number => {
  let lo = 0
  let hi = segments.length - 1
  if (hi < 0) return -1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((segments[mid]?.start ?? Infinity) <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The segment `t` falls in: the last that starts at or before it (the first before any). */
export const find = <S, R>(segments: ReadonlyArray<Segment<S, R>>, t: number): Segment<S, R> | undefined =>
  segments[findIndex(segments, t)]

/** The seed a segment draws its randomness from: the line's, with the segment's start. */
export const seedOf = (line: number, start: number): number => Hash.combine(line, Hash.number(Math.round(start * 1000)))

/** What moves while a state holds, as an actor gives it. */
export type Idle<S, R> = ((state: S, time: Duration.Duration) => Effect.Effect<S, never, R>) | undefined

/** A segment's state at `t`. */
export const evaluate = <S, R>(
  segment: Segment<S, R>,
  t: number,
  idle: Idle<S, R>,
  line: number
): Effect.Effect<S, never, R> => {
  if (isJoined(segment)) {
    const length = segment.end - segment.start
    const share = length <= 0 ? 1 : Number.clamp((t - segment.start) / length, { minimum: 0, maximum: 1 })
    return segment.join.at(segment.from, segment.to, {
      share,
      length: Duration.millis(Math.max(0, length)),
      velocity: segment.velocity
    }).pipe(Random.withSeed(seedOf(line, segment.start)))
  }
  if (idle === undefined || segment.rest === undefined) return Effect.succeed(segment.state)
  return idle(segment.state, Duration.millis(Math.max(0, t - segment.rest))).pipe(
    Random.withSeed(seedOf(line, segment.rest))
  )
}

/** A track's state at `t`, or `fallback` on a track with nothing on it. */
export const at = <S, R>(
  segments: ReadonlyArray<Segment<S, R>>,
  t: number,
  idle: Idle<S, R>,
  line: number,
  fallback: S
): Effect.Effect<S, never, R> => {
  const segment = find(segments, t)
  return segment === undefined ? Effect.succeed(fallback) : evaluate(segment, t, idle, line)
}

// ── The rows a plan fills ──────────────────────────────────────────────────────────────────────────

/**
 * What the planner keeps while it folds a script: the body's track, each layer's, the moments as they are placed, and
 * the Problems. One working record per plan, filled in order and handed to the line when the fold is done.
 */

/** A named moment as placed, before its point and speed are read. */
export interface Raw {
  readonly name: string
  readonly fact: number
  readonly id: string | undefined
  readonly time: number
  /** Whether it is the moment its fact's time names (or would name, with no time). */
  readonly own: boolean
  /** Whether a time pinned it. */
  readonly pinned: boolean
  readonly point: string | undefined
}

/** The rows a plan fills. */
export interface Rows<S, R> {
  readonly body: Array<Segment<S, R>>
  readonly layers: Map<Focus<S>, Array<Segment<S, R>>>
  readonly raws: Array<Raw>
  /** Each body move as placed: its fact, when it leaves and when it lands. */
  readonly spans: Array<
    { readonly fact: number; readonly id: string | undefined; readonly start: number; readonly end: number }
  >
  readonly keys: Array<Placed<S>>
  readonly problems: Array<Problem.Problem>
  readonly states: Array<S>
}

/** The planner's working record. */
export interface State<S, R> {
  /** The actor's name, for Problems. */
  readonly name: string
  /** What moves while a state holds. */
  readonly idle: Idle<S, R>
  /** How the actor rides its ground while a state holds, at a time of the line in ms; none when nothing moves it. */
  readonly ride: ((state: S, time: number) => Effect.Effect<S, never, R>) | undefined
  readonly rows: Rows<S, R>
  readonly mixer: Mixer<S>
  /** Whether two states are the same, by the actor's Schema. */
  readonly same: (a: S, b: S) => boolean
  /** The actor's own blend: the Schema's mix. */
  readonly join: Join<S, R>
  readonly rate: Rational.Rational
  /** One frame's length, in ms. */
  readonly frame: number
  /** The line's seed. */
  readonly line: number
  /** The least hold before a fact with no time, in ms. */
  readonly hold: number
  /** Gives a seam the one reading of the page the plan took. */
  readonly seam: <A, E, R2>(self: Effect.Effect<A, E, R2>) => Effect.Effect<A, E, Exclude<R2, Page>>
  readonly snapshot: Snapshot
  /** The state after the facts so far. */
  state: S
  /** The body's state where it stands free. */
  at: S
  /** The body's velocity there, a second. */
  velocity: S
  /** When the body stands free. */
  free: number
  /** When the last fact's change ended, layers included. */
  lastEnd: number
  /** The last time a fact pinned. */
  lastPin: number
}

// ── line ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A planned line: the state at any time by replay of the plan (the body's track, each layer's over it, then idle and
 * the ride on a hold), and its moments and contacts, each on the first frame at or after it, with the point the key names and how
 * fast that point arrived.
 */
class LineImpl<S, R> extends Pipeable.Class implements Line<S, R> {
  readonly name: string
  readonly rate: Rational.Rational
  readonly duration: Duration.Duration
  readonly at: (time: Duration.Input) => Effect.Effect<S, never, R>
  readonly draw: (state: S) => Effect.Effect<Scene.Scene, never, R>
  readonly scene: (time: Duration.Input) => Effect.Effect<Scene.Scene, never, R>
  readonly point: (time: Duration.Input, name: string) => Effect.Effect<Option.Option<Point>, never, R>
  readonly moments: ReadonlyArray<Moment>
  readonly contacts: ReadonlyArray<Contact>
  readonly spans: ReadonlyArray<Span>
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly states: ReadonlyArray<S>
  readonly keys: ReadonlyArray<Placed<S>>
  constructor(fields: Omit<Line<S, R>, "pipe">) {
    super()
    this.name = fields.name
    this.rate = fields.rate
    this.duration = fields.duration
    this.at = fields.at
    this.draw = fields.draw
    this.scene = fields.scene
    this.point = fields.point
    this.moments = fields.moments
    this.contacts = fields.contacts
    this.spans = fields.spans
    this.problems = fields.problems
    this.states = fields.states
    this.keys = fields.keys
  }
}

/** A line from its fields: one made by another (a camera's, its shake laid over) as a plan's are. */
export const of = <S, R>(fields: Omit<Line<S, R>, "pipe">): Line<S, R> => new LineImpl(fields)

const isContact = /*#__PURE__*/ Schema.is(ContactFact)

/** The state a plan's rows give at `t`: the body, each layer's part over it, then idle and the ride on a hold. */
export const seek = <S, R>(st: State<S, R>, first: S) => {
  const layers = Array.fromIterable(st.rows.layers)
  return Effect.fnUntraced(function*(t: number) {
    const segment = find(st.rows.body, t)
    let state = segment === undefined ? first : yield* evaluate(segment, t, undefined, st.line)
    for (const [focus, track] of layers) {
      state = focus.take(yield* at(track, t, undefined, st.line, state), state)
    }
    if (segment !== undefined && isHold(segment) && segment.rest !== undefined) {
      const rest = segment.rest
      if (st.idle !== undefined) {
        state = yield* st.idle(state, Duration.millis(t - rest)).pipe(Random.withSeed(seedOf(st.line, rest)))
      }
      if (st.ride !== undefined) state = yield* st.ride(state, t)
    }
    return state
  })
}

/** A body's state at `t` with each layer's part laid over it: what a key on the body's track is drawn as. */
const layered = <S, R>(st: State<S, R>) => {
  const layers = Array.fromIterable(st.rows.layers)
  return (state: S, t: number): Effect.Effect<S, never, R> =>
    Effect.reduce(
      layers,
      () => state,
      (s, [focus, track]) => Effect.map(at(track, t, undefined, st.line, s), (part) => focus.take(part, s))
    )
}

/**
 * A drawn actor's scene at a time: each segment of the body's track drawn once, after the one before it (the state a
 * segment ends on; a hold of the same state keeps the drawing before it), and a change blended between the drawings
 * on either side of it. Its layers and idle move its state, not its drawing.
 */
const drawnScene = /*#__PURE__*/ Effect.fnUntraced(function*<S, R>(st: State<S, R>, drawn: Drawn<S, R>) {
  const body = st.rows.body
  const capacity = Math.max(16, body.length)
  const endOf = (segment: Segment<S, R>): S => (isJoined(segment) ? segment.to : segment.state)
  const keys: Cache.Cache<number, Scene.Scene, never, R> = yield* Cache.make({
    capacity,
    requireServicesAt: "lookup",
    lookup: (i: number): Effect.Effect<Scene.Scene, never, R> => {
      const segment = body[i]
      const before = body[i - 1]
      if (segment === undefined) return Effect.die(new Error(`no segment ${i}`))
      if (before !== undefined && st.same(endOf(before), endOf(segment))) return Cache.get(keys, i - 1)
      const previous = i > 0 ? Effect.asSome(Cache.get(keys, i - 1)) : Effect.succeedNone
      return Effect.flatMap(previous, (p) => drawn.after(endOf(segment), p))
    }
  })
  const blends: Cache.Cache<number, (elapsed: Duration.Duration) => Scene.Scene, never, R> = yield* Cache.make({
    capacity,
    requireServicesAt: "lookup",
    lookup: (i: number) => {
      const segment = body[i]
      return Effect.map(
        Effect.all([Cache.get(keys, i - 1), Cache.get(keys, i)], { concurrency: 1 }),
        ([from, to]) =>
          drawn.between(from, to, Duration.millis(segment === undefined ? 0 : segment.end - segment.start))
      )
    }
  })
  return (t: number): Effect.Effect<Scene.Scene, never, R> => {
    const i = Math.max(0, findIndex(body, t))
    const segment = body[i]
    return segment !== undefined && isJoined(segment) && i > 0
      ? Effect.map(Cache.get(blends, i), (at) => at(Duration.millis(Math.max(0, t - segment.start))))
      : Cache.get(keys, i)
  }
})

/** A part's centre, as the page was read. */
const centreOf = (snapshot: Snapshot, part: string): Option.Option<Point> =>
  Option.map(
    HashMap.get(snapshot.parts, part),
    (s) => ({ x: s.box.x + s.box.width / 2, y: s.box.y + s.box.height / 2 })
  )

/** The part a contact fact touches. */
const isScrolled = /*#__PURE__*/ isFact("Scrolled")
const partOf = (fact: ContactFact): string => (isScrolled(fact) ? fact.to : fact.part)

/**
 * The fields a fact names its part by, in the order they are read: where a drop goes before what it drops, and the
 * part an arrival is over or beside before the surface it stands on (a word of a long line, not the whole line).
 */
const PART_FIELDS = ["into", "over", "near", "on", "to", "part", "toward"] as const

/** The part any fact names, by its fields: the shared facts', and an actor's own that name theirs alike. */
const namedPart = (fact: unknown): string | undefined => {
  if (typeof fact !== "object" || fact === null) return undefined
  for (const field of PART_FIELDS) {
    const value: unknown = field in fact ? Reflect.get(fact, field) : undefined
    if (typeof value === "string") return value
  }
  return undefined
}

/** Builds the line from a finished fold. */
export const make = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(
  st: State<S, R>,
  actor: Actor<S, F, R>,
  entries: ReadonlyArray<Entry<F>>,
  first: S
) {
  const { rows, rate, frame } = st
  const at = seek(st, first)
  const points = actor.points
  const pointAt = (t: number, name: string | undefined): Effect.Effect<Option.Option<Point>, never, R> =>
    points === undefined || name === undefined
      ? Effect.succeedNone
      : Effect.map(Effect.flatMap(at(t), points), HashMap.get(name))
  const dt = Math.min(4, frame / 4)
  const momentOf = (raw: Raw) =>
    Effect.gen(function*() {
      const p = yield* pointAt(raw.time, raw.point)
      const q = yield* pointAt(raw.time - dt, raw.point)
      const speed = Option.getOrElse(
        Option.zipWith(p, q, (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / (dt / 1000)),
        () => 0
      )
      const moment: Moment = {
        name: raw.name,
        fact: raw.fact,
        ...(raw.id === undefined ? {} : { id: raw.id }),
        time: Duration.millis(raw.time),
        frame: Frame.make(frameAtOrAfter(rate, raw.time)),
        pinned: raw.pinned,
        ...Option.match(p, { onNone: () => ({}), onSome: (point) => ({ point }) }),
        speed
      }
      return moment
    })
  const moments = yield* Effect.forEach(rows.raws, momentOf, { concurrency: 4 })
  const over = layered(st)
  const keys = yield* Effect.forEach(
    rows.keys,
    (k) => Effect.map(over(k.state, Duration.toMillis(k.time)), (state): Placed<S> => ({ ...k, state })),
    { concurrency: 4 }
  )
  const contacts: Array<Contact> = []
  for (let i = 0; i < rows.raws.length; i++) {
    const raw = rows.raws[i]
    const fact = raw === undefined ? undefined : entries[raw.fact]?.fact
    const moment = moments[i]
    if (raw === undefined || !raw.own || moment === undefined || !isContact(fact)) continue
    const point = moment.point === undefined ? centreOf(st.snapshot, partOf(fact)) : Option.some(moment.point)
    contacts.push({
      fact,
      index: raw.fact,
      time: moment.time,
      frame: moment.frame,
      ...Option.match(point, { onNone: () => ({}), onSome: (at) => ({ point: at }) }),
      ...(raw.point === undefined ? {} : { with: raw.point }),
      force: moment.speed
    })
  }
  const drawn = actor.drawn
  const sceneAt = drawn === undefined
    ? (t: number) => Effect.flatMap(at(t), actor.draw)
    : yield* drawnScene(st, drawn)
  const finite = (track: ReadonlyArray<Segment<S, R>>) =>
    Array.filter(Array.map(track, (s) => s.end), (end) => globalThis.Number.isFinite(end))
  const ends = [...finite(rows.body), ...Array.flatMap(Array.fromIterable(rows.layers.values()), finite)]
  return new LineImpl<S, R>({
    name: actor.name,
    rate,
    duration: Duration.millis(Math.max(0, ...ends)),
    at: (time) => at(Duration.toMillis(Duration.fromInputUnsafe(time))),
    draw: actor.draw,
    scene: (time) => sceneAt(Duration.toMillis(Duration.fromInputUnsafe(time))),
    point: (time, name) => pointAt(Duration.toMillis(Duration.fromInputUnsafe(time)), name),
    moments,
    contacts,
    spans: Array.map(rows.spans, (s): Span => {
      const part = namedPart(entries[s.fact]?.fact)
      return {
        fact: s.fact,
        ...(s.id === undefined ? {} : { id: s.id }),
        start: Duration.millis(s.start),
        end: Duration.millis(s.end),
        ...(part === undefined ? {} : { part })
      }
    }),
    problems: rows.problems,
    states: rows.states,
    keys
  })
})

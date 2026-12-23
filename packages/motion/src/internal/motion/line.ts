/**
 * A planned line: tracks of states held and joined on their times, found by a binary search and evaluated under a seed
 * made from the line's and the segment's start, so any time gives the same state however it is reached. Nothing steps.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Hash from "effect/Hash"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Random from "effect/Random"
import type * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import { frameAtOrAfter, frameLength } from "./frames.ts"
import type { Join, Mixer } from "./mix.ts"
import type { Page, Point, Snapshot } from "./pageTypes.ts"
import {
  type Actor,
  type Contact,
  ContactFact,
  type Drawn,
  type Focus,
  Frame,
  isFact,
  type Line,
  type Moment,
  type Placed,
  type Span
} from "./scriptTypes.ts"
import { countWhile } from "./targets.ts"

/** A stretch of a track: `to` held, or (with `via`) reached by its end from the state before. */
export interface Segment<S, R> {
  readonly start: number
  readonly end: number
  readonly to: S
  /** The state it leaves, the join it goes by, and the velocity carried into it. */
  readonly via?: { readonly from: S; readonly join: Join<S, R>; readonly velocity: S } | undefined
  /** When a hold began, for what moves while it holds: none in a join, or in a hit-stop. */
  readonly rest?: number | undefined
}

/** A named moment as placed, before its point and speed are read. */
export interface Mark<F> {
  readonly name: string
  readonly fact: number
  readonly id: string | undefined
  readonly time: number
  /** Its fact, when this is the moment the fact's time names (or would name, with no time). */
  readonly own: F | undefined
  /** Whether a time pinned it. */
  readonly pinned: boolean
  readonly point: string | undefined
}

/**
 * A plan as it is made: what it is made from, its tracks so far, and where the actor stands after the facts so far.
 * One working record per plan, filled in order.
 */
export interface Plan<S, F, R> {
  readonly actor: Actor<S, F, R>
  readonly rate: Rational.Rational
  /** What the line's randomness is seeded with. */
  readonly seed: number
  /** The one reading of the page the plan takes, and a seam given it. */
  readonly snapshot: Snapshot
  readonly seam: <A, E, R2>(self: Effect.Effect<A, E, R2>) => Effect.Effect<A, E, Exclude<R2, Page>>
  readonly mixer: Mixer<S>
  /** The actor's own blend: the Schema's mix. */
  readonly join: Join<S, R>
  /** Whether two states are the same, by the actor's Schema. */
  readonly same: (a: S, b: S) => boolean
  /** Whether the actor understands a fact, by its Schema. */
  readonly isFact: (fact: unknown) => fact is F
  readonly body: Array<Segment<S, R>>
  readonly layers: Map<Focus<S>, Array<Segment<S, R>>>
  readonly marks: Array<Mark<F>>
  readonly spans: Array<Span>
  readonly keys: Array<Placed<S>>
  readonly problems: Array<Problem.Problem>
  readonly states: Array<S>
  /** The state after the facts so far. */
  state: S
  /** The body's state where it stands free, its velocity there (a second), and when that is. */
  at: S
  velocity: S
  free: number
  /** When the last fact's change ended, layers included. */
  lastEnd: number
  /** The last time a fact pinned. */
  lastPin: number
}

/** Which segment `t` falls in: the last that starts at or before it, or the first before any. */
const indexAt = <S, R>(track: ReadonlyArray<Segment<S, R>>, t: number): number =>
  Math.max(0, countWhile(track, (s) => s.start <= t) - 1)

/** The seed a segment draws its randomness from: the line's, with the segment's start. */
const seedOf = (seed: number, start: number): number => Hash.combine(seed, Hash.number(Math.round(start * 1000)))

/** A segment's state at `t`, before what moves while it holds (`rested`). */
export const evaluate = <S, R>(segment: Segment<S, R>, t: number, seed: number): Effect.Effect<S, never, R> => {
  const { end, start, to, via } = segment
  if (via === undefined) return Effect.succeed(to)
  const share = Number.clamp((t - start) / (end - start), { minimum: 0, maximum: 1 })
  return Random.withSeed(
    via.join.at(via.from, to, { share, length: Duration.millis(end - start), velocity: via.velocity }),
    seedOf(seed, start)
  )
}

/** A hold's state at `t`: the actor's idle, seeded by when the hold began, then its ride on what moves under it. */
export const rested = <S, F, R>(
  st: Plan<S, F, R>,
  { rest }: Segment<S, R>,
  state: S,
  t: number
): Effect.Effect<S, never, R> => {
  if (rest === undefined) return Effect.succeed(state)
  const { ground, idle, ride } = st.actor
  const idled = idle === undefined
    ? Effect.succeed(state)
    : Random.withSeed(idle(state, Duration.millis(Math.max(0, t - rest))), seedOf(st.seed, rest))
  return ride === undefined || ground === undefined
    ? idled
    : Effect.flatMap(idled, (s) => ride(s, ground, Duration.millis(t)))
}

/** A layer's track at `t`, or `none` where nothing is on it yet. */
export const layerAt = <S, F, R>(st: Plan<S, F, R>, focus: Focus<S>, t: number, none: S) => {
  const track = st.layers.get(focus) ?? []
  const segment = track[indexAt(track, t)]
  return segment === undefined ? Effect.succeed(none) : evaluate(segment, t, st.seed)
}

/** A body's state at `t` with each layer's part laid over it. */
const layered = <S, F, R>(st: Plan<S, F, R>, state: S, t: number) =>
  Effect.reduce(
    st.layers,
    () => state,
    (s, [focus]) => Effect.map(layerAt(st, focus, t, s), (part) => focus.take(part, s))
  )

/** The state a plan gives at `t`: the body's, each layer's part over it, then what moves while it holds. */
const stateAt = <S, F, R>(st: Plan<S, F, R>, t: number): Effect.Effect<S, never, R> => {
  const segment = st.body[indexAt(st.body, t)]
  if (segment === undefined) return Effect.succeed(st.at)
  return evaluate(segment, t, st.seed).pipe(
    Effect.flatMap((state) => layered(st, state, t)),
    Effect.flatMap((state) => rested(st, segment, state, t))
  )
}

/**
 * A drawn actor's scene at a time: each segment of the body's track drawn once, after the one before it (the state a
 * segment ends on; one that ends on the same state keeps the drawing before it), and a change blended between the
 * drawings on either side of it. Its layers and idle move its state, not its drawing.
 */
const drawnScene = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(st: Plan<S, F, R>, drawn: Drawn<S, R>) {
  const scenes: Array<(t: number) => Effect.Effect<Scene.Scene, never, R>> = []
  let before: { readonly state: S; readonly key: Effect.Effect<Scene.Scene, never, R> } | undefined
  for (const s of st.body) {
    const last = before
    const previous = last === undefined ? Effect.succeedNone : Effect.asSome(last.key)
    const key = last !== undefined && st.same(last.state, s.to)
      ? last.key
      : yield* Effect.cached(Effect.flatMap(previous, (p) => drawn.after(s.to, p)))
    if (last === undefined || s.via === undefined) scenes.push(() => key)
    else {
      const length = Duration.millis(s.end - s.start)
      const blend = yield* Effect.cached(Effect.zipWith(last.key, key, (from, to) => drawn.between(from, to, length)))
      scenes.push((t) => Effect.map(blend, (at) => at(Duration.millis(Math.max(0, t - s.start)))))
    }
    before = { state: s.to, key }
  }
  return (t: number) => scenes[indexAt(st.body, t)]?.(t) ?? Effect.die(new Error("a plan's body holds from the start"))
})

const isContact = /*#__PURE__*/ Schema.is(ContactFact)
const isScrolled = /*#__PURE__*/ isFact("Scrolled")

/** The contact a fact's own moment makes, when the fact is an input: where its point was, else at the part's centre. */
const contactOf = <S, F, R>(st: Plan<S, F, R>, mark: Mark<F>, moment: Moment): Option.Option<Contact> => {
  const fact: unknown = mark.own
  if (!isContact(fact)) return Option.none()
  const part = HashMap.get(st.snapshot.parts, isScrolled(fact) ? fact.to : fact.part)
  const point = moment.point ?? Option.getOrUndefined(Option.map(part, (s) => Geometry.center(s.box)))
  return Option.some({
    fact,
    index: mark.fact,
    time: moment.time,
    frame: moment.frame,
    ...(point === undefined ? {} : { point }),
    ...(mark.point === undefined ? {} : { with: mark.point }),
    force: moment.speed
  })
}

/**
 * A planned line: the state at any time by replay of the plan, and its moments and contacts, each on the first frame at
 * or after it, with the point the key names and how fast that point arrived.
 */
class LineImpl<S, R> extends Data.Class<Omit<Line<S, R>, "pipe">> implements Line<S, R> {}

/** A line from its fields: one made by another (a camera's, its shake laid over) as a plan's are. */
export const of = <S, R>(fields: Omit<Line<S, R>, "pipe">): Line<S, R> => new LineImpl(fields)

/** The line a plan makes. */
export const make = /*#__PURE__*/ Effect.fnUntraced(function*<S, F, R>(st: Plan<S, F, R>) {
  const { actor, rate } = st
  const { draw, drawn, points } = actor
  const msOf = (time: Duration.Input) => Duration.toMillis(Duration.fromInputUnsafe(time))
  const pointAt = (t: number, name: string | undefined): Effect.Effect<Option.Option<Point>, never, R> =>
    points === undefined || name === undefined
      ? Effect.succeedNone
      : Effect.map(Effect.flatMap(stateAt(st, t), points), HashMap.get(name))
  const dt = Math.min(4, frameLength(rate) / 4)
  const momentOf = (mark: Mark<F>) =>
    Effect.gen(function*() {
      const p = yield* pointAt(mark.time, mark.point)
      const q = yield* pointAt(mark.time - dt, mark.point)
      const speed = Option.zipWith(p, q, (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / (dt / 1000))
      const moment: Moment = {
        name: mark.name,
        fact: mark.fact,
        ...(mark.id === undefined ? {} : { id: mark.id }),
        time: Duration.millis(mark.time),
        frame: Frame.make(frameAtOrAfter(rate, mark.time)),
        pinned: mark.pinned,
        ...Option.match(p, { onNone: () => ({}), onSome: (point) => ({ point }) }),
        speed: Option.getOrElse(speed, () => 0)
      }
      return moment
    })
  const moments = yield* Effect.forEach(st.marks, momentOf, { concurrency: 4 })
  const keys = yield* Effect.forEach(
    st.keys,
    (k) => Effect.map(layered(st, k.state, Duration.toMillis(k.time)), (state): Placed<S> => ({ ...k, state })),
    { concurrency: 4 }
  )
  const sceneAt = drawn === undefined
    ? (t: number) => Effect.flatMap(stateAt(st, t), draw)
    : yield* drawnScene(st, drawn)
  const ends = Array.map([...st.body, ...Array.flatten([...st.layers.values()])], (s) => s.end)
  return of<S, R>({
    name: actor.name,
    rate,
    duration: Duration.millis(Math.max(0, ...Array.filter(ends, (end) => end < Infinity))),
    at: (time) => stateAt(st, msOf(time)),
    draw,
    scene: (time) => sceneAt(msOf(time)),
    point: (time, name) => pointAt(msOf(time), name),
    moments,
    contacts: Array.getSomes(Array.zipWith(st.marks, moments, (mark, moment) => contactOf(st, mark, moment))),
    spans: st.spans,
    problems: st.problems,
    states: st.states,
    keys
  })
})

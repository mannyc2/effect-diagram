/**
 * A planned line: the state at any time by replay of the plan (the body's track, each layer's over it, then idle and
 * the ride on a hold), and its moments and contacts, each on the first frame at or after it, with the point the key names and how
 * fast that point arrived.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Random from "effect/Random"
import type * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import { frameAtOrAfter } from "./frames.ts"
import type { Raw, State } from "./planTypes.ts"
import {
  type Actor,
  type Contact,
  ContactFact,
  type Drawn,
  type Entry,
  Frame,
  type Line,
  type Moment,
  type Placed,
  type Span
} from "./scriptTypes.ts"
import type { Point, Snapshot } from "./stageTypes.ts"
import * as Tracks from "./track.ts"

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
    const segment = Tracks.find(st.rows.body, t)
    let state = segment === undefined ? first : yield* Tracks.evaluate(segment, t, undefined, st.line)
    for (const [focus, track] of layers) {
      state = focus.take(yield* Tracks.at(track, t, undefined, st.line, state), state)
    }
    if (segment?._tag === "Hold" && segment.rest !== undefined) {
      const rest = segment.rest
      if (st.idle !== undefined) {
        state = yield* st.idle(state, Duration.millis(t - rest)).pipe(Random.withSeed(Tracks.seedOf(st.line, rest)))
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
      (s, [focus, track]) => Effect.map(Tracks.at(track, t, undefined, st.line, s), (part) => focus.take(part, s))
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
  const endOf = (segment: Tracks.Segment<S, R>): S => (segment._tag === "Join" ? segment.to : segment.state)
  const keys: Cache.Cache<number, Scene.Scene, never, R> = yield* Cache.make({
    capacity,
    requireServicesAt: "lookup",
    lookup: (i: number): Effect.Effect<Scene.Scene, never, R> => {
      const [segment, before] = [body[i], body[i - 1]]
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
    const i = Math.max(0, Tracks.findIndex(body, t))
    const segment = body[i]
    return segment?._tag === "Join" && i > 0
      ? Effect.map(Cache.get(blends, i), (at) => at(Duration.millis(Math.max(0, t - segment.start))))
      : Cache.get(keys, i)
  }
})

/** A part's centre, as the stage was read. */
const centreOf = (snapshot: Snapshot, part: string): Option.Option<Point> =>
  Option.map(
    HashMap.get(snapshot.parts, part),
    (s) => ({ x: s.box.x + s.box.width / 2, y: s.box.y + s.box.height / 2 })
  )

/** The part a contact fact touches. */
const partOf = (fact: ContactFact): string => (fact._tag === "Scrolled" ? fact.to : fact.part)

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
      const [p, q] = [yield* pointAt(raw.time, raw.point), yield* pointAt(raw.time - dt, raw.point)]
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
  const finite = (track: ReadonlyArray<Tracks.Segment<S, R>>) =>
    Array.filter(Array.map(track, (s) => s.end), (end) => Number.isFinite(end))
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

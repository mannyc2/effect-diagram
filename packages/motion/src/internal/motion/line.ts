/**
 * A planned line: the state at any time by replay of the plan (the body's track, each layer's over it, then idle on a
 * hold), and its moments and contacts, each on the first frame at or after it, with the point the key names and how
 * fast that point arrived.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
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
  type Entry,
  Frame,
  type Line,
  type Moment,
  type Placed
} from "./scriptTypes.ts"
import type { Point, Snapshot } from "./stageTypes.ts"
import * as Tracks from "./track.ts"

class LineImpl<S, R> extends Pipeable.Class implements Line<S, R> {
  readonly name: string
  readonly rate: Rational.Rational
  readonly duration: Duration.Duration
  readonly at: (time: Duration.Input) => Effect.Effect<S, never, R>
  readonly draw: (state: S) => Effect.Effect<Scene.Scene, never, R>
  readonly point: (time: Duration.Input, name: string) => Effect.Effect<Option.Option<Point>, never, R>
  readonly moments: ReadonlyArray<Moment>
  readonly contacts: ReadonlyArray<Contact>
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
    this.point = fields.point
    this.moments = fields.moments
    this.contacts = fields.contacts
    this.problems = fields.problems
    this.states = fields.states
    this.keys = fields.keys
  }
}

const isContact = /*#__PURE__*/ Schema.is(ContactFact)

/** The state a plan's rows give at `t`: the body, each layer's part over it, then idle on a hold. */
export const seek = <S, R>(st: State<S, R>, first: S) => {
  const layers = Array.fromIterable(st.rows.layers)
  return Effect.fnUntraced(function*(t: number) {
    const segment = Tracks.find(st.rows.body, t)
    let state = segment === undefined ? first : yield* Tracks.evaluate(segment, t, undefined, st.line)
    for (const [focus, track] of layers) {
      state = focus.take(yield* Tracks.at(track, t, undefined, st.line, state), state)
    }
    if (segment?._tag === "Hold" && segment.rest !== undefined && st.idle !== undefined) {
      const rest = segment.rest
      state = yield* st.idle(state, Duration.millis(t - rest)).pipe(Random.withSeed(Tracks.seedOf(st.line, rest)))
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

/** A part's centre, as the stage was read. */
const centreOf = (snapshot: Snapshot, part: string): Option.Option<Point> =>
  Option.map(
    HashMap.get(snapshot.parts, part),
    (s) => ({ x: s.box.x + s.box.width / 2, y: s.box.y + s.box.height / 2 })
  )

/** The part a contact fact touches. */
const partOf = (fact: ContactFact): string => (fact._tag === "Scrolled" ? fact.to : fact.part)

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
  const finite = (track: ReadonlyArray<Tracks.Segment<S, R>>) =>
    Array.filter(Array.map(track, (s) => s.end), (end) => Number.isFinite(end))
  const ends = [...finite(rows.body), ...Array.flatMap(Array.fromIterable(rows.layers.values()), finite)]
  return new LineImpl<S, R>({
    name: actor.name,
    rate,
    duration: Duration.millis(Math.max(0, ...ends)),
    at: (time) => at(Duration.toMillis(Duration.fromInputUnsafe(time))),
    draw: actor.draw,
    point: (time, name) => pointAt(Duration.toMillis(Duration.fromInputUnsafe(time)), name),
    moments,
    contacts,
    problems: rows.problems,
    states: rows.states,
    keys
  })
})

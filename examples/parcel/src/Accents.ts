/**
 * Parcel's accents (DESIGN-3 §8, §9 item 6): what its line sets off, each born on a moment of the line and drawn by
 * its age until it dies. The table reads the line alone (its moments by name, its contacts and their force, its
 * spans, its states at a time) and the page it plays on; the scene names none of them.
 *
 * - Dust wherever its feet come down: on a `land`, and on a contact its feet make (a hop onto a part, a stomp, a
 *   pound), as big as they came down fast.
 * - A burst on every press, from the middle of the part pressed, as big as its force.
 * - Speed lines over a long flight, trailing the way it goes.
 * - Two afterimages over a flip or a long hop: the line's own drawing a moment and two moments back, faint.
 * - An emote word just after a pose comes in ("!" with `notice` and `delight`, "?" with `thinking`) or a press made
 *   while it holds a pose ("!" while `delighted`), and "THUMP" on a pound's contact: it pops out past its size,
 *   settles, holds and fades.
 * - A marching halo round a part while a mitten or a corner leans out over it, until just after it touches the part.
 * - A marker under the words it stands on while it holds `reading`, growing as it walks, and staying on the page after,
 *   where the reading left it.
 *
 * A film carries them as two casts: `under`, drawn under Parcel (the dust, its shadow on the page's surface under its
 * feet, and the afterimages), and `over`, drawn over it (everything else). Each is a picture at a time, as long as the
 * line, with no moments, contacts or spans of its own: a film makes its cues from every cast's contacts and performs
 * each on the page, so the line's stay its own cast's and are sent once. The looks are the spike's
 * (`benchmark/hero-v3/spike/scene.ts`), and `LOOKS` holds when each is set off, its life and its look.
 *
 * @since 0.1.0
 */
import type * as Film from "effect-diagram/Film"
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import type * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Rational from "effect/Rational"
import * as String from "effect/String"
import * as Looks from "./internal/accents.ts"
import type { State } from "./State.ts"

/**
 * When each accent is set off, how long it lives, and how it looks, each number written once: the spike's, with the
 * sizes of dust and bursts read off the line's speeds and forces. Lengths of space are page px at scale 1, times
 * Parcel's scale where it stands, and of time ms.
 *
 * @category constants
 * @since 0.1.0
 */
export const LOOKS = Looks.LOOKS

/**
 * What an accent is.
 *
 * @category models
 * @since 0.1.0
 */
export type Kind = "dust" | "burst" | "speed" | "afterimage" | "emote" | "halo" | "marker"

/**
 * The moment an accent hangs on: its name (`start` for the start of a move), its fact's index, its time in ms and its
 * frame, and whether its fact's time pinned it.
 *
 * @category models
 * @since 0.1.0
 */
export interface On {
  readonly name: string
  readonly fact: number
  readonly time: number
  readonly frame: number
  readonly pinned: boolean
}

/**
 * One accent of the table: what it is and its id, whether it is drawn under Parcel, the moment it hangs on, when it
 * is born and gone (ms on the line's clock; `Infinity` for one that stays), and the scene with it drawn over at a time of
 * its life.
 *
 * @category models
 * @since 0.1.0
 */
export interface Accent<R = never> {
  readonly kind: Kind
  readonly id: string
  readonly under: boolean
  readonly on: On
  readonly start: number
  readonly end: number
  readonly draw: (scene: Scene.Scene, time: number) => Effect.Effect<Scene.Scene, never, R>
}

type Line<R> = Script.Line<State, R>
type Painter<R> = Looks.Painter<R>

/** An accent before its place in the table gives it its id. */
interface Draft<R> {
  readonly kind: Kind
  readonly on: On
  readonly start: number
  readonly end: number
  readonly paint: Painter<R>
}

/** Where each kind is drawn: under Parcel, first to last, then over it. */
const RANK: Readonly<Record<Kind, number>> = {
  dust: 0,
  afterimage: 1,
  marker: 2,
  halo: 3,
  speed: 4,
  burst: 5,
  emote: 6
}
const UNDER: Readonly<Record<Kind, boolean>> = {
  dust: true,
  afterimage: true,
  marker: false,
  halo: false,
  speed: false,
  burst: false,
  emote: false
}

/** The line keeps time to the nanosecond: a birth on a frame's time is on that frame however the time was reached. */
const NANO = 1e-6

const ms = (d: Duration.Duration): number => Duration.toMillis(d)

/** The first frame at or after `time`, at `rate`. */
const frameOf = (rate: Rational.Rational, time: number): number =>
  Math.max(0, Math.ceil(((time - NANO) * Rational.toNumberUnsafe(rate)) / 1000))

// ---------------------------------------------------------------------------------------------------- the moments

const onMoment = (m: Script.Moment): On => ({
  name: m.name,
  fact: m.fact,
  time: ms(m.time),
  frame: m.frame,
  pinned: m.pinned
})

/** The moment a contact is made on: its fact's moment on its frame that names a point, else the contact itself. */
const onContact = <R>(line: Line<R>, c: Script.Contact): On =>
  Option.match(
    Array.findFirst(line.moments, (m) => m.fact === c.index && m.frame === c.frame && m.point !== undefined),
    {
      onNone: () => ({ name: "contact", fact: c.index, time: ms(c.time), frame: c.frame, pinned: false }),
      onSome: onMoment
    }
  )

/** A contact's facts, told apart by tag. */
const { $is: isContactFact } = /*#__PURE__*/ Data.taggedEnum<Script.ContactFact>()
/** Whether a contact is a press. */
const isPressed = /*#__PURE__*/ isContactFact("Pressed")
/** Whether a contact is a hover, leaning out over a part. */
const isHovered = /*#__PURE__*/ isContactFact("Hovered")

/** The part a contact touches; none for a scroll. */
const partOf = (fact: Script.ContactFact): string | undefined => ("part" in fact ? fact.part : undefined)

/** The pose a fact leaves Parcel in, and the one before it. */
const poses = <R>(line: Line<R>, fact: number): readonly [string, string] => [
  line.states[fact]?.held.name ?? "",
  fact > 0 ? (line.states[fact - 1]?.held.name ?? "") : ""
]

/** When the pose a fact leaves Parcel in goes: the first moment of the next fact that holds another, or the end. */
const poseGone = <R>(line: Line<R>, fact: number): number => {
  const [pose] = poses(line, fact)
  return Option.match(Array.findFirstIndex(line.states, (s, i) => i > fact && s.held.name !== pose), {
    onNone: () => ms(line.duration),
    onSome: (next) =>
      Array.reduce(
        Array.filter(line.moments, (m) => m.fact >= next),
        ms(line.duration),
        (first, m) => Math.min(first, ms(m.time))
      )
  })
}

// ---------------------------------------------------------------------------------------------------- the table

/** Dust wherever the feet come down: a `land` at a point (a walk's has none), and a contact the feet make. */
const dusts = <R>(line: Line<R>): Effect.Effect<ReadonlyArray<Draft<R>>, never, R> =>
  Effect.forEach(
    [
      ...Array.flatMap(line.moments, (m) =>
        m.name === "land" && m.point !== undefined ? [{ on: onMoment(m), at: m.point, speed: m.speed }] : []),
      ...Array.flatMap(line.contacts, (c) =>
        c.with === "feet" && c.point !== undefined ? [{ on: onContact(line, c), at: c.point, speed: c.force }] : [])
    ],
    ({ at, on, speed }) =>
      Effect.map(Looks.placeAt(line, on.time), (place): Draft<R> => ({
        kind: "dust",
        on,
        start: on.time,
        end: on.time + LOOKS.dust.life,
        paint: Looks.dust(at, place.scale * Number.clamp(speed / LOOKS.dust.per, LOOKS.dust.size))
      })),
    { concurrency: 1 }
  )

/** The middle of the part a contact touches on the page; none for a scroll or a part the page lacks. */
const middleOf = (snapshot: Page.Snapshot, fact: Script.ContactFact): Option.Option<Scene.Point> =>
  Option.flatMap(
    Option.fromNullishOr(partOf(fact)),
    (part) =>
      Option.map(HashMap.get(snapshot.parts, part), ({ box }) => ({
        x: box.x + box.width / 2,
        y: box.y + box.height / 2
      }))
  )

/**
 * A burst on every press, from the middle of the part pressed (on a tab's words, under the feet that land on it), as
 * the spike set them off; from the point that makes it when the press names no part the page has.
 */
const bursts = <R>(line: Line<R>, snapshot: Page.Snapshot): Effect.Effect<ReadonlyArray<Draft<R>>, never, R> =>
  Effect.forEach(
    Array.flatMap(line.contacts, (c) =>
      isPressed(c.fact)
        ? Option.toArray(Option.map(
          Option.orElse(middleOf(snapshot, c.fact), () => Option.fromNullishOr(c.point)),
          (at) => ({ on: onContact(line, c), at, c })
        ))
        : []),
    ({ at, c, on }) =>
      Effect.map(Looks.placeAt(line, on.time), (place): Draft<R> => ({
        kind: "burst",
        on,
        start: on.time,
        end: on.time + LOOKS.burst.life,
        paint: Looks.burst(at, place.scale * Number.clamp(c.force / LOOKS.burst.per, LOOKS.burst.size))
      })),
    { concurrency: 1 }
  )

/** A flight: from its takeoff (or where it appears, falling in) to its touchdown, how far, and whether it spins. */
interface Flight {
  readonly from: Script.Moment
  readonly to: Script.Moment
  readonly travel: number
  readonly flip: boolean
}

const flights = <R>(line: Line<R>): Effect.Effect<ReadonlyArray<Flight>, never, R> =>
  Effect.forEach(
    Array.flatMap(line.moments, (from) =>
      from.name === "takeoff" || from.name === "appear"
        ? Option.toArray(Option.map(
          Array.findFirst(
            line.moments,
            (m) => m.fact === from.fact && m.name === "touchdown" && ms(m.time) >= ms(from.time)
          ),
          (to) => ({ from, to })
        ))
        : []),
    ({ from, to }) =>
      Effect.map(
        Effect.all([Looks.placeAt(line, ms(from.time)), Looks.placeAt(line, ms(to.time))], { concurrency: 1 }),
        ([a, b]): Flight => ({
          from,
          to,
          travel: Math.hypot(b.x - a.x, b.y - a.y),
          flip: Array.some(line.moments, (m) => m.fact === from.fact && String.startsWith(m.name, "spin-"))
        })
      ),
    { concurrency: 1 }
  )

/** Speed lines over a long flight; afterimages over a flip, or a long hop. */
const flown = <R>(line: Line<R>, all: ReadonlyArray<Flight>): ReadonlyArray<Draft<R>> => {
  const over = (f: Flight, kind: Kind, paint: Painter<R>): Draft<R> => ({
    kind,
    on: onMoment(f.from),
    start: ms(f.from.time),
    end: ms(f.to.time),
    paint
  })
  return [
    ...Array.flatMap(all, (f) =>
      f.travel >= LOOKS.speed.travel
        ? [over(f, "speed", Looks.speedLines(line, ms(f.to.time) - ms(f.from.time)))]
        : []),
    ...Array.flatMap(all, (f) =>
      f.flip || (f.from.name === "takeoff" && f.travel >= LOOKS.afterimage.travel)
        ? [over(f, "afterimage", Looks.afterimages(line))]
        : [])
  ]
}

/**
 * An emote word as it is said: its word, how long it holds, how long after its moment (below 0, before it), its tilt,
 * size and place.
 */
interface Word {
  readonly word: string
  readonly hold: number
  readonly after: number
  readonly tilt: number
  readonly scale: number
  readonly at: { readonly x: number; readonly y: number }
}

/** A word said on a moment, where Parcel stands then: over its head, or beside it. */
const said = <R>(line: Line<R>, on: On, w: Word): Effect.Effect<Draft<R>, never, R> =>
  Effect.map(Looks.placeAt(line, on.time), (place): Draft<R> => {
    const s = place.scale
    const start = on.time + w.after
    return {
      kind: "emote",
      on,
      start,
      end: start + w.hold + LOOKS.emote.fade,
      paint: Looks.emote(w.word, { x: place.x + w.at.x * s, y: place.y + w.at.y * s }, s * w.scale, w.tilt, w.hold)
    }
  })

/**
 * The emote words: one over its head just after a pose that has one comes in, or a press made while it holds a pose
 * that has one; and "THUMP" beside it on a pound's contact.
 */
const emotes = <R>(line: Line<R>): Effect.Effect<ReadonlyArray<Draft<R>>, never, R> => {
  const { at, late, tilt } = LOOKS.emote
  const overHead = (p: { readonly word: string; readonly hold: number }): Word => ({
    ...p,
    after: late,
    tilt,
    scale: 1,
    at
  })
  const presses = Array.filter(line.contacts, (c) => isPressed(c.fact))
  const words: ReadonlyArray<readonly [On, Word]> = [
    ...Array.flatMap(line.moments, (m) => {
      const [pose, before] = poses(line, m.fact)
      const word = Array.findFirst(LOOKS.emote.poses, (p) => p.pose === pose)
      return m.name === "start" && pose !== before
        ? Option.toArray(Option.map(word, (p) => [onMoment(m), overHead(p)] as const))
        : []
    }),
    ...Array.flatMap(presses, (c) => {
      const [, holding] = poses(line, c.index)
      const word = Array.findFirst(LOOKS.emote.presses, (p) => p.pose === holding)
      return Option.toArray(Option.map(word, (p) => [onContact(line, c), overHead(p)] as const))
    }),
    ...Array.flatMap(
      presses,
      (c) => isPressed(c.fact) && c.fact.by === "pound" ? [[onContact(line, c), LOOKS.emote.pound] as const] : []
    )
  ]
  return Effect.forEach(words, ([on, w]) => said(line, on, w), { concurrency: 1 })
}

/** A halo round the part a hover leans over, from just after the lean begins to just after the part is touched. */
const halos = <R>(line: Line<R>, snapshot: Page.Snapshot): ReadonlyArray<Draft<R>> =>
  Array.flatMap(line.contacts, (c) => {
    if (!isHovered(c.fact)) return []
    const part = c.fact.part
    const begun = Option.match(Array.findFirst(line.spans, (s) => s.fact === c.index), {
      onNone: () => ms(c.time),
      onSome: (s) => ms(s.start)
    })
    const touched = Option.match(
      Array.findFirst(line.contacts, (d) => ms(d.time) > ms(c.time) && partOf(d.fact) === part),
      { onNone: () => ms(c.time), onSome: (d) => ms(d.time) }
    )
    const start = begun + LOOKS.halo.lead
    const end = touched + LOOKS.halo.after
    return Option.toArray(Option.map(HashMap.get(snapshot.parts, part), (shape): Draft<R> => ({
      kind: "halo",
      on: { name: "start", fact: c.index, time: begun, frame: frameOf(line.rate, begun), pinned: false },
      start,
      end,
      paint: Looks.halo(shape.box, end - start)
    })))
  })

/**
 * A marker under the words it stands on, from when it starts reading: grown with its walk until the pose goes, then
 * left on the page where the reading left it, never gone.
 */
const markers = <R>(line: Line<R>, snapshot: Page.Snapshot): ReadonlyArray<Draft<R>> =>
  Array.flatMap(line.moments, (m) => {
    const [pose, before] = poses(line, m.fact)
    if (m.name !== "start" || pose !== LOOKS.marker.pose || before === pose) return []
    return Option.toArray(Option.map(Looks.underline(snapshot, line.states[m.fact]?.on ?? ""), (from): Draft<R> => ({
      kind: "marker",
      on: onMoment(m),
      start: ms(m.time),
      end: Infinity,
      paint: Looks.marker(line, from, poseGone(line, m.fact))
    })))
  })

/** The accents on a page, in the order they are drawn (by kind, then by birth), each with its id: its kind and place. */
const tableOn = <R>(line: Line<R>, snapshot: Page.Snapshot): Effect.Effect<ReadonlyArray<Accent<R>>, never, R> =>
  Effect.map(
    Effect.all([dusts(line), bursts(line, snapshot), flights(line), emotes(line)], { concurrency: 1 }),
    ([dusted, burst, flew, words]) => {
      const drafts = [
        ...dusted,
        ...burst,
        ...flown(line, flew),
        ...words,
        ...halos(line, snapshot),
        ...markers(line, snapshot)
      ]
      const order = Order.combine(
        Order.mapInput(Order.Number, (d: Draft<R>) => RANK[d.kind]),
        Order.mapInput(Order.Number, (d: Draft<R>) => d.start)
      )
      const sorted = Array.sort(drafts, order)
      return Array.map(sorted, (d, i): Accent<R> => {
        // Its place among its kind: the drafts are sorted by kind first.
        const id = `${d.kind}-${i - Option.getOrElse(Array.findFirstIndex(sorted, (e) => e.kind === d.kind), () => i)}`
        return {
          kind: d.kind,
          id,
          under: UNDER[d.kind],
          on: d.on,
          start: d.start,
          end: d.end,
          draw: (scene, time) => d.paint(scene, id, time - d.start, time)
        }
      })
    }
  )

/**
 * The accents Parcel's line sets off on the page it plays on, in the order they are drawn: what each is, the moment
 * it hangs on, and its life.
 *
 * @category constructors
 * @since 0.1.0
 */
export const table = <R>(
  line: Script.Line<State, R>
): Effect.Effect<ReadonlyArray<Accent<R>>, never, R | Page.Page> =>
  Effect.gen(function*() {
    return yield* tableOn(line, yield* (yield* Page.Page).now)
  })

// ---------------------------------------------------------------------------------------------------- the casts

/** The accents alive at a time: born at or before it, not yet gone. */
const aliveAt = <R>(accents: ReadonlyArray<Accent<R>>, time: number): ReadonlyArray<Accent<R>> =>
  Array.filter(accents, (a) => a.start - NANO <= time && time < a.end - NANO)

/** A scene with accents drawn over it, in order. */
const drawn = <R>(scene: Scene.Scene, accents: ReadonlyArray<Accent<R>>, time: number) =>
  Effect.reduce(accents, () => scene, (s, a) => a.draw(s, time))

/**
 * One of a film's cast drawing accents: a picture at a time at the line's rate, as long as the line, with no moments,
 * contacts or spans (the line's are its own cast's) and no named points.
 */
const castOf = <R>(
  line: Line<R>,
  name: string,
  scene: (time: number) => Effect.Effect<Scene.Scene, never, R>
): Film.Cast<R> => ({
  name,
  rate: line.rate,
  duration: line.duration,
  moments: [],
  contacts: [],
  spans: [],
  scene,
  point: () => Effect.succeedNone
})

/**
 * Parcel's accents under it, as one of a film's cast (`<line>-under`, put before the line's own): the dust, its
 * shadow on the page's surface under its feet, and the afterimages. It has no moments, contacts or spans, so a film
 * of it sends only the line's inputs, once.
 *
 * @category constructors
 * @since 0.1.0
 */
export const under = <R>(line: Script.Line<State, R>): Effect.Effect<Film.Cast<R>, never, R | Page.Page> =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Page.Page).now
    const accents = Array.filter(yield* tableOn(line, snapshot), (a) => a.under)
    return castOf(line, `${line.name}-under`, (time) =>
      Effect.gen(function*() {
        const alive = aliveAt(accents, time)
        const dusted = yield* drawn(Scene.empty(0, 0), Array.filter(alive, (a) => a.kind === "dust"), time)
        const shaded = Scene.overlay(dusted, Looks.shadowOf(snapshot, yield* line.at(time)))
        return yield* drawn(shaded, Array.filter(alive, (a) => a.kind !== "dust"), time)
      }))
  })

/**
 * Parcel's accents over it, as one of a film's cast (`<line>-over`, put after the line's own): the markers, halos,
 * speed lines, bursts and emote words. Like `under`, it has no moments, contacts or spans.
 *
 * @category constructors
 * @since 0.1.0
 */
export const over = <R>(line: Script.Line<State, R>): Effect.Effect<Film.Cast<R>, never, R | Page.Page> =>
  Effect.map(table(line), (all) => {
    const accents = Array.filter(all, (a) => !a.under)
    return castOf(line, `${line.name}-over`, (time) => drawn(Scene.empty(0, 0), aliveAt(accents, time), time))
  })

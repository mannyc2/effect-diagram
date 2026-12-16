/**
 * Parcel's own laws (DESIGN-3 §8, criterion 5), as `ScriptTesting.laws` takes them: each, over two states drawn, runs
 * Parcel's manner on the pairs they give, by each way and in each room it takes, and checks every move's keys and
 * moments by name. A crouch of 0.10 s or more before every takeoff; stretched in the air; a squash of at least 25% on
 * every land, rocking back to rest; a hold after every contact; a freeze on every contact with force. And box-native:
 * a press with no mittens on is a nudge, a top corner of the box on the part at its contact; and flaps that trail a
 * jump unless they are taped. Parcel's manner makes no pops, so an overshoot on every pop has nothing to check yet.
 */
import * as Mix from "effect-diagram/Mix"
import type * as Move from "effect-diagram/Move"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { PARCEL } from "../src/Constants.ts"
import { FLAPS, taped } from "../src/Flaps.ts"
import { mixer, POSE, smooth } from "../src/Keys.ts"
import { manner } from "../src/Manner.ts"
import { pointOf } from "../src/Reach.ts"
import type { State } from "../src/State.ts"
import { update } from "../src/Update.ts"

type Key = Move.Key<State>

/** A move Parcel made, and the two states it made it between. */
interface Made {
  readonly from: State
  readonly to: State
  readonly move: Move.Move<State>
}

/** Parcel as the box-native films have it: no mittens on, its top untaped. */
export const native = (state: State): State => ({
  ...state,
  mittens: false,
  build: { ...state.build, postage: { ...state.build.postage, tape: 0 } }
})

// ---------------------------------------------------------------------------------------------------- a move's keys

const nameOf = (key: Key): string => Option.getOrElse(key.name, () => "")
const natural = (key: Key): number => Duration.toMillis(key.length.natural)

/** Each key's time from its move's start, every key at its natural length. */
const timesOf = (keys: ReadonlyArray<Key>): ReadonlyArray<number> =>
  Array.scan(keys, 0, (t, k) => t + natural(k)).slice(1)

/** The indices of the keys that `is`. */
const where = (keys: ReadonlyArray<Key>, is: (key: Key) => boolean): ReadonlyArray<number> =>
  Array.flatMap(keys, (k, i) => (is(k) ? [i] : []))

/** A join between two keys of a track: the key before, the key, and when it runs. */
interface Segment {
  readonly before: State
  readonly key: Key
  readonly start: number
  readonly end: number
}

const segmentsOf = (start: State, keys: ReadonlyArray<Key>): ReadonlyArray<Segment> =>
  Array.reduce(
    keys,
    { at: 0, before: start, all: Array.empty<Segment>() },
    ({ all, at, before }, key) => ({
      at: at + natural(key),
      before: key.state,
      all: [...all, { before, key, start: at, end: at + natural(key) }]
    })
  ).all

/** A segment's join a share of the way along, from rest. */
const along = ({ before, end, key, start }: Segment, share: number): Effect.Effect<State> =>
  Option.getOrElse(key.join, () => smooth).at(before, key.state, {
    share,
    length: Duration.millis(end - start),
    velocity: Mix.still(mixer, before)
  })

/**
 * A track's state `t` ms into its move, every key at its natural length as the planner lays them when nothing is
 * fitted: at a key's own time, the key its join arrives at.
 */
const trackAt = (start: State, keys: ReadonlyArray<Key>, t: number): Effect.Effect<State> => {
  const segments = segmentsOf(start, keys)
  return Option.match(Array.findFirst(segments, (s) => s.end > s.start && t <= s.end), {
    onNone: () =>
      Effect.succeed(Option.match(Array.last(segments), { onNone: () => start, onSome: (s) => s.key.state })),
    onSome: (s) => along(s, Math.max(0, (t - s.start) / (s.end - s.start)))
  })
}

/** The whole state a move gives `t` ms in: its body's track, and each layer's taken over it. */
const moveAt = (move: Move.Move<State>, t: number): Effect.Effect<State> =>
  Effect.flatMap(trackAt(move.from, move.keys, t), (body) =>
    Effect.reduce(
      move.layers,
      () => body,
      (state, layer) => Effect.map(trackAt(move.from, layer.keys, t), (on) => layer.focus.take(on, state))
    ))

/** The keys of a move's layer on a track, if it has one. */
const layerOn = (move: Move.Move<State>, focus: Move.Focus<State>): Option.Option<ReadonlyArray<Key>> =>
  Option.map(Array.findFirst(move.layers, (layer) => layer.focus === focus), (layer) => layer.keys)

// ---------------------------------------------------------------------------------------------------- the moves tried

const WAYS = [Option.none(), ...Array.map(["hop", "flip", "walk", "stomp", "pound"], Option.some)]
/** All the time it likes, and a room short enough to flatten a hop. */
const ROOMS = [Duration.infinity, Duration.millis(500)]

/** The page's parts near enough where a state stands that a press of one may be a mitten's or a corner's. */
const nearby = (snapshot: Page.Snapshot, state: State): ReadonlyArray<string> => {
  const far = 1.25 * PARCEL.reachFar * state.place.scale
  return state.on === "" ?
    [] :
    Array.flatMap(
      Array.fromIterable(snapshot.parts),
      ([part, { box }]) =>
        Math.abs(box.x + box.width / 2 - state.place.x) <= far &&
          Math.abs(box.y + box.height / 2 - state.place.y) <= far
          ? [part]
          : []
    )
}

/**
 * The pairs two drawn states give: as drawn, box-native, and a press of each part near where the first stands, from
 * it as it is and box-native: a mitten's poke and a corner's nudge, whichever the page has room for.
 */
const pairsOf = (a: State, b: State) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Page.Page).now
    const presses = yield* Effect.forEach(
      Array.cartesian([a, native(a)], nearby(snapshot, a)),
      ([from, part]) => Effect.option(Effect.map(update(from, Script.Pressed.make({ part })), (to) => ({ from, to }))),
      { concurrency: 1 }
    )
    return [{ from: a, to: b }, { from: native(a), to: native(b) }, ...Array.getSomes(presses)]
  })

/** Every move Parcel makes for the pairs two drawn states give, by each way and in each room it takes. */
const movesOf = (a: State, b: State): Effect.Effect<ReadonlyArray<Made>, never, Page.Page> =>
  Effect.flatMap(pairsOf(a, b), (pairs) =>
    Effect.map(
      Effect.forEach(
        Array.cartesian(pairs, Array.cartesian(WAYS, ROOMS)),
        ([{ from, to }, [by, length]]) =>
          Effect.option(Effect.map(manner(from, to, { length, by }), (move): Made => ({ from, to, move }))),
        { concurrency: 1 }
      ),
      Array.getSomes
    ))

/** A law of every move Parcel makes for two drawn states. */
const everyMove = (law: (made: Made) => Effect.Effect<boolean, never, Page.Page>) => (a: State, b: State) =>
  Effect.flatMap(
    movesOf(a, b),
    (made) => Effect.map(Effect.forEach(made, law, { concurrency: 1 }), Array.every((ok) => ok))
  )

// ---------------------------------------------------------------------------------------------------- the laws

/** A crouch of 0.10 s or more before every takeoff: the key before it a `crouch`, squashed, that gives no shorter. */
const crouches = ({ move }: Made) =>
  Effect.succeed(Array.every(move.keys, (key, i) =>
    nameOf(key) !== "takeoff" ||
    Option.exists(
      Array.get(move.keys, i - 1),
      (k) => nameOf(k) === "crouch" && Duration.toMillis(k.length.min) >= 100 && k.state.act.squash < 1
    )))

/** Shares a join is sampled at. */
const SHARES = [0.2, 0.4, 0.6, 0.8]

/**
 * Stretched in the air: from every takeoff (or the first moment of a fall in from over the frame) to the key the feet
 * land on, every key stretched, and every join between them at each share sampled.
 */
const stretched = ({ move }: Made) => {
  const segments = segmentsOf(move.from, move.keys)
  const flight = (i: number) =>
    Option.match(Array.findFirstIndex(move.keys, (k, j) => j > i && Option.contains(k.point, "feet")), {
      onNone: () => Effect.succeed(false),
      onSome: (land) => {
        const keys = move.keys.slice(i, land)
        const joins = Array.filter(segments.slice(i + 1, land), (s) => s.end > s.start)
        return Effect.map(
          Effect.forEach(Array.cartesian(joins, SHARES), ([s, share]) => along(s, share), { concurrency: 1 }),
          (between) => Array.every([...Array.map(keys, (k) => k.state), ...between], (s) => s.act.squash > 1)
        )
      }
    })
  return Effect.map(
    Effect.forEach(where(move.keys, (k) => nameOf(k) === "takeoff" || nameOf(k) === "appear"), flight, {
      concurrency: 1
    }),
    Array.every((ok) => ok)
  )
}

/**
 * A squash of at least 25% (0.75 or under) on every land, a key the feet land on; then rocking back to rest, squash 1
 * and no lift, by the move's end: its body sampled from the last landing on, it rocks past rest on the way.
 */
const lands = ({ move }: Made) => {
  const landings = where(move.keys, (k) => Option.contains(k.point, "feet"))
  const times = timesOf(move.keys)
  const end = Array.lastNonEmpty(move.keys).state.act
  return Option.match(Array.last(landings), {
    onNone: () => Effect.succeed(true),
    onSome: (last) => {
      const from = times[last] ?? 0
      const to = times[move.keys.length - 1] ?? 0
      const samples = Array.map(Array.range(1, 48), (i) => from + ((to - from) * i) / 48)
      return Effect.map(
        Effect.forEach(samples, (t) => trackAt(move.from, move.keys, t), { concurrency: 1 }),
        (rocking) =>
          Array.every(landings, (i) => Option.exists(Array.get(move.keys, i), (k) => k.state.act.squash <= 0.75)) &&
          end.squash === 1 && end.lift === 0 && Array.some(rocking, (s) => s.act.squash > 1)
      )
    }
  })
}

const sameBody = (a: State, b: State): boolean => Equal.equals(a.place, b.place) && Equal.equals(a.act, b.act)
const samePose = (a: State, b: State): boolean => Equal.equals(a.numbers, b.numbers) && Equal.equals(a.held, b.held)

/** A `held` key after the contact at `contact` on a track, of some length, that keeps the track where it was. */
const heldAfter = (keys: ReadonlyArray<Key>, contact: number, same: (a: State, b: State) => boolean): boolean =>
  Option.exists(
    Array.findFirstIndex(keys, (k, i) => i > contact && nameOf(k) === "held"),
    (i) =>
      Option.exists(
        Option.zipWith(Array.get(keys, i - 1), Array.get(keys, i), (before, held) =>
          natural(held) > 0 && same(before.state, held.state)),
        (ok) =>
          ok
      )
  )

/** A hold after every contact: on the body's track, or on the pose's, its face holding while the body rocks on. */
const holds = ({ move }: Made) =>
  Effect.succeed(
    Array.every(where(move.keys, (k) => nameOf(k) === "contact"), (contact) =>
      heldAfter(move.keys, contact, sameBody) ||
      Option.exists(layerOn(move, POSE), (pose) =>
        Option.exists(
          Array.findFirstIndex(pose, (k) => nameOf(k) === "contact"),
          (i) => heldAfter(pose, i, samePose)
        )))
  )

/** How long before a contact its point's speed is read over, in ms. */
const HAIR = 0.01

/**
 * A freeze on every contact with force: where the point that touches comes in at `PARCEL.force` (at its scale) or
 * faster, to within a px/s, read off the move's own keys and joins and the drawing's own point, the key freezes.
 */
const strikes = ({ from, move }: Made) => {
  const times = timesOf(move.keys)
  const contacts = where(move.keys, (k) => nameOf(k) === "contact" && Option.isSome(k.point))
  const speedAt = (i: number, name: string) =>
    Effect.map(
      Effect.all([moveAt(move, times[i] ?? 0), moveAt(move, (times[i] ?? 0) - HAIR)], { concurrency: 1 }),
      ([now, before]) =>
        Option.getOrElse(
          Option.zipWith(pointOf(now, name), pointOf(before, name), (p, q) => Math.hypot(p.x - q.x, p.y - q.y)),
          () => 0
        ) / (HAIR / 1000)
    )
  return Effect.map(
    Effect.forEach(
      contacts,
      (i) =>
        Option.match(Option.flatMap(Array.get(move.keys, i), (k) => Option.map(k.point, (name) => ({ k, name }))), {
          onNone: () => Effect.succeed(false),
          onSome: ({ k, name }) =>
            Effect.map(speedAt(i, name), (speed) => speed < PARCEL.force * from.place.scale + 1 || k.freeze >= 1)
        }),
      { concurrency: 1 }
    ),
    Array.every((ok) => ok)
  )
}

/** Whether a point is on a box, give or take a px. */
export const onBox = (box: Page.Box, p: Page.Point): boolean =>
  Number.between(p.x, { minimum: box.x - 1, maximum: box.x + box.width + 1 }) &&
  Number.between(p.y, { minimum: box.y - 1, maximum: box.y + box.height + 1 })

/**
 * Box-native, a press with no mittens on is a nudge: its contact is made with a top corner of the box, and at the
 * contact that corner is on the part.
 */
const nudges = ({ from, move, to }: Made) =>
  Effect.gen(function*() {
    if (to.touch.by !== "corner" || to.touch.kind !== "press" || to.touch.count === from.touch.count) return true
    const snapshot = yield* (yield* Page.Page).now
    const times = timesOf(move.keys)
    const contact = Array.findFirstIndex(move.keys, (k) => nameOf(k) === "contact")
    const corner = Option.flatMap(contact, (i) => Option.flatMap(Array.get(move.keys, i), (k) => k.point))
    const part = HashMap.get(snapshot.parts, to.touch.part)
    if (Option.isNone(contact) || Option.isNone(corner) || Option.isNone(part)) return false
    if (!String.startsWith("corners.top.")(corner.value)) return false
    const at = yield* moveAt(move, times[contact.value] ?? 0)
    return Option.exists(pointOf(at, corner.value), (p) => onBox(part.value.box, p))
  })

/** The flaps' track's numbers through a move: how far past the pose's they are, every few ms and at `also`. */
const flapsThrough = (keys: Array.NonEmptyReadonlyArray<Key>, end: number, also: ReadonlyArray<number>) =>
  Effect.forEach(
    Array.sort([...Array.map(Array.range(0, 240), (i) => (end * i) / 240), ...also], Order.Number),
    (t) =>
      Effect.map(trackAt(Array.headNonEmpty(keys).state, keys, t), (s) => ({ t, open: s.numbers.flaps.left.open })),
    { concurrency: 1 }
  )

/**
 * Flaps that trail a jump unless taped. Taped, no move has a flaps track. Untaped, only a move with a takeoff and a
 * landing has one, and every such move that comes down onto its landing does: past the pose's by nothing as it
 * leaves, widest after it lands (they lag the body), slammed past shut on their own spring after that, and past by
 * nothing again as the body ends, where their track ends too.
 */
const trails = ({ move, to }: Made) => {
  const flaps = layerOn(move, FLAPS)
  const times = timesOf(move.keys)
  const up = Array.findFirstIndex(move.keys, (k) => nameOf(k) === "takeoff")
  const down = Array.findFirstIndex(move.keys, (k) => Option.contains(k.point, "feet"))
  if (taped(to) || Option.isNone(up) || Option.isNone(down)) return Effect.succeed(Option.isNone(flaps))
  const keys = Option.flatMap(flaps, Array.match({ onEmpty: () => Option.none(), onNonEmpty: Option.some }))
  // A jump with no flaps track lands at the top of its flight: none of its keys in the air is a px above its landing.
  const landing = Option.getOrElse(Option.map(Array.get(move.keys, down.value), (k) => k.state.place.y), () => 0)
  const fall = Array.reduce(
    move.keys.slice(up.value, down.value),
    0,
    (most, k) => Math.max(most, landing - k.state.place.y)
  )
  if (Option.isNone(keys)) return Effect.succeed(fall < 1)
  const lifted = times[up.value] ?? 0
  const landed = times[down.value] ?? 0
  const end = times[move.keys.length - 1] ?? 0
  const ends = Option.getOrElse(Array.last(timesOf(keys.value)), () => 0)
  return Effect.map(flapsThrough(keys.value, end, [lifted]), (opens) => {
    const widest = Array.reduce(opens, { t: 0, open: -Infinity }, (best, o) => (o.open > best.open ? o : best))
    return Option.exists(Array.findFirst(opens, (o) => o.t === lifted), (o) => Math.abs(o.open) < 1e-6) &&
      widest.open > 0 && widest.t > landed &&
      Array.some(opens, (o) => o.t > widest.t && o.open < 0) &&
      Option.exists(Array.last(opens), (o) => Math.abs(o.open) < 1e-3) &&
      Math.abs(ends - end) < 1e-3
  })
}

/** Parcel's own laws, by name, for `ScriptTesting.laws`. */
export const own = {
  crouch: /*#__PURE__*/ everyMove(crouches),
  air: /*#__PURE__*/ everyMove(stretched),
  land: /*#__PURE__*/ everyMove(lands),
  hold: /*#__PURE__*/ everyMove(holds),
  force: /*#__PURE__*/ everyMove(strikes),
  nudge: /*#__PURE__*/ everyMove(nudges),
  flaps: /*#__PURE__*/ everyMove(trails)
}

/**
 * How Parcel goes from one state to another (DESIGN-3 §8), told from the two states alone, as its update left them.
 * A new touch is a mitten leant out over a part and its poke, a hop onto the part, or a stomp or a ground pound where
 * it stands; a new place is a fall in from offstage, a shuffle or a walk along the surface it stands on, or a hop;
 * anything else is a change of pose. Each move is moments: the body's track takes their place and act, the pose's own
 * track their pose, named alike so the two land together however the planner fits the body. A jump flies under
 * gravity on one parabola (`Mix.arc`), clears what it jumps by the fitted clearance, leaves stretched and lands
 * squashed, rocking back on the fitted spring. A fact's `by` asks for a way by name: `hop`, `flip`, `walk`, `stomp` or
 * `pound`. Every number is `Constants.PARCEL`'s.
 *
 * @since 0.1.0
 */
import type * as Manner from "effect-diagram/Manner"
import * as Mix from "effect-diagram/Mix"
import * as Motion from "effect-diagram/Motion"
import * as Move from "effect-diagram/Move"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { PARCEL } from "./Constants.ts"
import {
  at,
  eased,
  flight,
  give,
  hopping,
  IN,
  lidded,
  linear,
  type Moment,
  OUT,
  places,
  POSE,
  ROCK,
  settle,
  smooth,
  stepping,
  through,
  wearing
} from "./Keys.ts"
import * as Poses from "./Poses.ts"
import * as Reach from "./Reach.ts"
import { Place, State } from "./State.ts"

// ---------------------------------------------------------------------------------------------------- what happened

/** What happened between two states, as Parcel tells it. */
type Kind = Data.TaggedEnum<{
  Still: {}
  Pose: {}
  Enter: {}
  Shuffle: {}
  Walk: { readonly steps: number }
  Hop: { readonly flip: boolean; readonly contact: boolean }
  Lean: {}
  Poke: {}
  Stomp: {}
  Pound: {}
}>
const Kind = /*#__PURE__*/ Data.taggedEnum<Kind>()

/** A way asked for that this change can't be made by. */
const cannot = (way: string, change: string): Effect.Effect<never, Script.Unreachable> =>
  Effect.fail(new Script.Unreachable({ reason: `${change} can't be made by ${way}` }))

/** The ways a fact may ask for by name. */
const WAYS: ReadonlyArray<string> = ["hop", "flip", "walk", "stomp", "pound"]

/**
 * What happened between two states: a touch (a hover, a mitten's press, or the feet's, moving or in place), a move of
 * its feet (in from offstage, along the surface it stands on, or a hop), or a pose. A way asked for by name is taken
 * where it fits; one Parcel doesn't know is `UnknownWay`, and one that doesn't fit the change is `Unreachable`.
 */
const relate = (from: State, to: State, by: Option.Option<string>): Effect.Effect<Kind, Script.ScriptError> => {
  const way = Option.getOrUndefined(by)
  if (way !== undefined && !Array.contains(WAYS, way)) return Effect.fail(new Script.UnknownWay({ way }))
  const asked = (kind: Kind, ...fits: ReadonlyArray<string>) =>
    way === undefined || Array.contains(fits, way)
      ? Effect.succeed(kind)
      : cannot(way, `a ${String.toLowerCase(kind._tag)}`)
  if (Equal.equals(from, to)) return asked(Kind.Still())
  const moved = from.on !== to.on || from.place.x !== to.place.x || from.place.y !== to.place.y
  if (to.touch.count !== from.touch.count) {
    if (to.touch.kind === "hover") return asked(Kind.Lean())
    if (to.touch.by === "hand") return asked(Kind.Poke())
    if (moved) return asked(Kind.Hop({ flip: way === "flip", contact: true }), "hop", "flip")
    return way === "pound" ? Effect.succeed(Kind.Pound()) : asked(Kind.Stomp(), "stomp")
  }
  if (!moved) return asked(Kind.Pose())
  if (from.on === "") return asked(Kind.Enter())
  if (way === "hop" || way === "flip") return Effect.succeed(Kind.Hop({ flip: way === "flip", contact: false }))
  const level = from.on === to.on && Math.abs(to.place.y - from.place.y) < 4 * from.place.scale
  const across = Math.abs(to.place.x - from.place.x)
  const stride = PARCEL.walk.stride * from.place.scale
  if (!level) return asked(Kind.Hop({ flip: false, contact: false }))
  if (way === "walk" || across >= stride) {
    return asked(Kind.Walk({ steps: Math.max(1, Math.round(across / stride)) }), "walk")
  }
  return asked(Kind.Shuffle())
}

// ---------------------------------------------------------------------------------------------------- the moves

/**
 * A change of pose: the body stays where it is, so the move waits on nothing, and the pose blends in on its own track
 * over its attitude's length, then bounces where its attitude does.
 */
const posing = (from: State, to: State): Move.Move<State> => {
  const blend = PARCEL.pose.blend[to.held.name] ?? PARCEL.pose.natural
  const bounce = PARCEL.pose.bounce[to.held.name] ?? []
  const keys = Array.match(bounce, {
    onEmpty: () => Array.of(Move.key(to, { length: blend, join: smooth })),
    onNonEmpty: (bounces) =>
      Array.map(bounces, ([ms, hop], i) => {
        const before = i === 0 ? 0 : (bounces[i - 1]?.[0] ?? 0)
        const rising = hop > (i === 0 ? to.numbers.body.hop : (bounces[i - 1]?.[1] ?? 0))
        const last = i === bounces.length - 1
        return Move.key(last ? to : hopping(to, hop), {
          length: ms - before,
          join: i === 0 ? smooth : eased(rising ? OUT : IN)
        })
      })
  })
  return Move.make(from, [Move.key(POSE.take(from, to))]).pipe(Move.alongside(Move.layer(POSE, keys)))
}

/** The time in the air of a jump from `a` to `b` under `gravity` whose top clears the higher end by `clear`. */
const airtime = (a: Place, b: Place, gravity: number, clear: number): number => {
  const top = Math.min(a.y, b.y) - clear
  return (Math.sqrt(2 * (a.y - top)) + Math.sqrt(2 * (b.y - top))) / Math.sqrt(gravity)
}

/**
 * The arc of a jump from `a` to `b` under `gravity`: the time up to its top, the whole time in the air, and where it
 * is when. Its top clears the higher end by the fitted clearance for the distance, or lower, as low as it must to
 * land within `within` seconds when the room is short: a hop that comes too soon flies flatter. None without a
 * gravity.
 */
const arc = (a: Place, b: Place, gravity: number, within: number) => {
  const fitted = PARCEL.clear.base * a.scale + PARCEL.clear.perPx * Math.hypot(b.x - a.x, b.y - a.y)
  const fits = (clear: number) => airtime(a, b, gravity, clear) <= within
  // The time in the air grows with the clearance, so halving finds the highest that fits.
  const clear = fits(fitted)
    ? fitted
    : !fits(0)
    ? 0
    : Array.reduce(Array.range(1, 40), { lo: 0, hi: fitted }, ({ hi, lo }) => {
      const mid = (lo + hi) / 2
      return fits(mid) ? { lo: mid, hi } : { lo, hi: mid }
    }).lo
  const top = Math.min(a.y, b.y) - clear
  const up = Math.sqrt((2 * (a.y - top)) / gravity)
  const air = airtime(a, b, gravity, clear)
  return Number.isFinite(air) && air > 0
    ? Effect.succeed({
      up,
      air,
      at: (t: number) => ({ x: Motion.lerp(a.x, b.x, t / air), y: top + (gravity / 2) * (t - up) ** 2 })
    })
    : Effect.fail(new Script.InvalidState({ reason: `no flight at scale ${a.scale}` }))
}

/**
 * Landing at `to`: the instant the feet touch, squashed and sheared the way it came (and, from a fall, the lids
 * squeezed shut); then rocking back to rest on the fitted spring as the lids open. Named `land`, or `contact` when
 * it presses what it lands on, its feet the point that touches.
 */
const landing = (
  to: State,
  way: number,
  options: {
    readonly contact: boolean
    readonly freeze?: number | undefined
    readonly settle?: number | undefined
    readonly squeeze?: boolean | undefined
  }
): ReadonlyArray<Moment> => {
  const settle = options.settle ?? PARCEL.rock.natural
  const opening = settle * PARCEL.squeeze.share
  const squashed = at(to, {}, { squash: PARCEL.land.squash, rack: way * PARCEL.land.shear })
  return [
    {
      name: options.contact ? "contact" : "land",
      state: options.squeeze === true ? lidded(squashed, PARCEL.squeeze.lid) : squashed,
      length: 0,
      point: "feet",
      freeze: options.freeze ?? 0
    },
    // The lids open over the first part of the rock; the body rocks on through it, from rest, on one spring.
    { name: "opened", state: to, length: opening, only: "pose" },
    {
      name: "settled",
      state: to,
      length: give(settle, (settle * PARCEL.rock.min) / PARCEL.rock.natural),
      join: ROCK,
      only: "body"
    },
    { name: "settled", state: to, length: settle - opening, only: "pose" }
  ]
}

/**
 * A hop from where it stands to `to`'s place: a crouch, then off stretched, through the air on one parabola under
 * gravity, tipped the way it goes (or a whole turn over, for a flip, keyed at its thirds), its arms thrown up on a long
 * flight, and a landing. Its flight's length is the arc's and gives no further; the crouch and the rock may.
 */
const hop = /*#__PURE__*/ Effect.fnUntraced(function*(
  from: State,
  to: State,
  options: { readonly flip: boolean; readonly contact: boolean },
  room: Duration.Duration
) {
  const [a, b, s] = [from.place, to.place, from.place.scale]
  const gravity = PARCEL.gravity * s
  const flightOf = yield* arc(a, b, gravity, Duration.toSeconds(room) - PARCEL.crouch.min / 1000)
  const way = Math.sign(b.x - a.x)
  const spin = way === 0 ? 1 : way
  const tilt = (PARCEL.tilt * (b.x - a.x)) / flightOf.air / s
  const armsUp = options.flip || flightOf.air * 1000 >= PARCEL.flight.armsUp
  const airborne = wearing(
    to,
    Poses.wearing(to.numbers, {
      eyes: "eyes-wide",
      ...(armsUp ? { hands: "hooray" } : {}),
      ...(options.flip ? { mouth: "laugh" } : {})
    })
  )
  const ms = (seconds: number) => seconds * 1000
  const air: ReadonlyArray<Moment> = options.flip
    ? Array.map([1, 2, 3] as const, (third) => {
      const t = (flightOf.air * third) / 3
      const p = third / 3
      return {
        name: third === 3 ? "touchdown" : `spin-${third}`,
        state: at(
          airborne,
          third === 3
            ? { x: b.x, y: b.y, rotate: 0 }
            : { ...flightOf.at(t), rotate: spin * 360 * (3 * p * p - 2 * p * p * p) },
          {
            squash: third === 3
              ? PARCEL.stretch.fall
              : p < 0.5
              ? Motion.lerp(PARCEL.stretch.takeoff, PARCEL.stretch.apex, 2 * p)
              : Motion.lerp(PARCEL.stretch.apex, PARCEL.stretch.fall, 2 * p - 1)
          }
        ),
        length: ms(flightOf.air / 3),
        join: flight(gravity, third === 1 ? IN : third === 2 ? "linear" : OUT)
      }
    })
    : [
      {
        name: "apex",
        state: at(airborne, {
          ...flightOf.at(flightOf.up),
          rotate: tilt * Math.sin((Math.PI * flightOf.up) / flightOf.air)
        }, {
          squash: PARCEL.stretch.apex
        }),
        length: ms(flightOf.up),
        join: flight(gravity, OUT)
      },
      {
        name: "touchdown",
        state: at(airborne, { x: b.x, y: b.y, rotate: 0 }, {
          squash: PARCEL.stretch.fall,
          rack: (way * PARCEL.land.shear) / 2
        }),
        length: ms(flightOf.air - flightOf.up),
        join: flight(gravity, IN)
      }
    ]
  const crouch: Moment = {
    name: "crouch",
    state: at(to, { x: a.x, y: a.y, rotate: 0 }, { squash: PARCEL.crouch.squash, bulge: PARCEL.crouch.bulge }),
    length: give(PARCEL.crouch.natural, PARCEL.crouch.min)
  }
  const takeoff: Moment = {
    name: "takeoff",
    state: at(airborne, { x: a.x, y: a.y, rotate: 0 }, { squash: PARCEL.stretch.takeoff }),
    length: 0
  }
  // Only a flip lands with the force of a hit-stop; a hop onto a part touches it and rocks on.
  return through(from, [
    crouch,
    takeoff,
    ...air,
    ...landing(to, way, { contact: options.contact, freeze: options.flip ? PARCEL.freeze : 0 })
  ])
})

/** Falling in from over the frame onto `to`: in the air from the start, arms up and leaning back, then a landing. */
const enter = (from: State, to: State) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    const s = to.place.scale
    const gravity = PARCEL.gravity * s
    const top = snapshot.view.y - PARCEL.enter.above * s
    const falling = wearing(
      to,
      Poses.wearing(to.numbers, { body: "lean-back", eyes: "eyes-wide", mouth: "oh", hands: "hooray" })
    )
    return through(from, [
      { name: "appear", state: at(falling, { y: top }, { squash: PARCEL.stretch.fall }), length: 0 },
      {
        name: "touchdown",
        state: at(falling, {}, { squash: PARCEL.stretch.fall }),
        length: 1000 * Math.sqrt((2 * Math.max(0, to.place.y - top)) / gravity),
        join: flight(gravity, "linear")
      },
      ...landing(to, 0, { contact: false, settle: PARCEL.enter.settle, squeeze: true })
    ])
  })

/** Along the surface it stands on, under a stride: one rock onto an edge and over. */
const shuffle = (from: State, to: State) => {
  const way = Math.sign(to.place.x - from.place.x)
  const half = PARCEL.shuffle.natural / 2
  return through(from, [
    {
      name: "rock",
      state: at(to, { x: Motion.lerp(from.place.x, to.place.x, 0.5), y: Motion.lerp(from.place.y, to.place.y, 0.5) }, {
        rack: way * PARCEL.shuffle.rack
      }),
      length: half
    },
    { name: "land", state: to, length: half }
  ])
}

/** Along the surface it stands on, in steps: each across on a smoothstep, bobbing up and down again. */
const walk = (from: State, to: State, steps: number) => {
  const bob = PARCEL.walk.bob * from.place.scale
  const half = PARCEL.walk.step / 2
  const where = (share: number) => ({
    x: Motion.lerp(from.place.x, to.place.x, share),
    y: Motion.lerp(from.place.y, to.place.y, share)
  })
  const moments = Array.flatMap(Array.range(1, steps), (i): ReadonlyArray<Moment> => {
    const mid = where((i - 0.5) / steps)
    return [
      {
        name: `stride-${i}`,
        state: at(to, { x: mid.x, y: mid.y - bob }),
        length: Move.length(half, { min: half * 0.75, max: half * 1.5 }),
        join: stepping(IN, OUT)
      },
      {
        name: i === steps ? "land" : `step-${i}`,
        state: i === steps ? to : at(to, where(i / steps)),
        length: Move.length(half, { min: half * 0.75, max: half * 1.5 }),
        join: stepping(OUT, IN)
      }
    ]
  })
  return Array.match(moments, {
    onEmpty: () => Move.make(from, [Move.key(to, { name: "land" })]),
    onNonEmpty: (all) => through(from, all)
  })
}

/** Where a part is on the stage: its box's middle, and how far from it a touch is still on the part. */
const middleOf = (part: string) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    const { box } = yield* Effect.fromOption(HashMap.get(snapshot.parts, part)).pipe(
      Effect.mapError(() => new Script.UnknownPart({ part }))
    )
    return { at: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, within: Math.min(box.width, box.height) / 2 }
  })

/** Leant out over a part, its mitten over it: the hover. It turns to the part first; the mitten goes with the lean. */
const lean = (from: State, to: State) =>
  through(from, [
    {
      name: "aimed",
      state: wearing(to, { ...to.numbers, hands: from.numbers.hands }),
      length: PARCEL.poke.aim,
      only: "pose"
    },
    { name: "over", state: to, length: give(PARCEL.poke.lean.natural, PARCEL.poke.lean.min), only: "body" },
    // Named like the body's, so the pose lands with it: the turn leads the lean by its own length.
    { name: "over", state: to, length: PARCEL.poke.lean.natural - PARCEL.poke.aim, only: "pose" }
  ])

/**
 * A mitten's poke from leaning over the part: pulled back, then jabbed in so its tip lands on the part's middle (the
 * reach solved, as a drag's is), eyes shut and grinning on the hit, held, and upright again as the mitten comes home.
 */
const poke = (from: State, to: State) =>
  Effect.gen(function*() {
    const part = yield* middleOf(to.touch.part)
    const side = Reach.sideOf(from, part.at)
    const way = side === "right" ? 1 : -1
    const hit = yield* Reach.leaning(from, part.at, PARCEL.poke.jab.tip, 1, part.within)
    const home = to.numbers.hands[side]
    const reached = hit.numbers.hands[side]
    const pulled = wearing(hit, {
      ...hit.numbers,
      hands: {
        ...hit.numbers.hands,
        [side]: { ...reached, x: Motion.lerp(home.x, reached.x, 0.62), y: Motion.lerp(home.y, reached.y, 0.62) }
      }
    })
    const struck = wearing(hit, Poses.wearing(hit.numbers, { eyes: "eyes-shut", mouth: "grin" }))
    return through(from, [
      {
        name: "pull",
        state: at(pulled, { rotate: way * PARCEL.poke.pull.tip }),
        length: give(PARCEL.poke.pull.natural, PARCEL.poke.pull.min)
      },
      {
        name: "contact",
        state: at(hit, { rotate: way * PARCEL.poke.jab.tip }),
        length: give(PARCEL.poke.jab.natural, PARCEL.poke.jab.min),
        join: eased(IN),
        pose: eased(IN),
        point: `hands.${side}/tip`
      },
      { name: "struck", state: at(struck, { rotate: way * PARCEL.poke.jab.tip }), length: 0 },
      { name: "held", state: at(struck, { rotate: way * PARCEL.poke.jab.tip }), length: PARCEL.poke.hold },
      {
        name: "upright",
        state: to,
        length: give(PARCEL.poke.ring.natural, PARCEL.poke.upright),
        join: settle(PARCEL.poke.ring.frequency, PARCEL.poke.ring.damping)
      }
    ])
  })

/** A jump in place, up and driven down: what a stomp and a ground pound share, each with its own numbers and face. */
const inPlace = (
  from: State,
  to: State,
  numbers: {
    readonly crouch: { readonly squash: number; readonly natural: number; readonly min: number }
    readonly rise: {
      readonly height: number
      readonly stretch: number
      readonly end: number
      readonly natural: number
      readonly min: number
    }
    readonly hang: Option.Option<
      { readonly height: number; readonly squash: number; readonly natural: number; readonly min: number }
    >
    readonly fall: { readonly stretch: number; readonly natural: number; readonly min: number }
    readonly hit: number
    readonly settle: number
  },
  faces: {
    readonly up: Partial<Readonly<Record<Poses.Layer, string>>>
    readonly hit: Partial<Readonly<Record<Poses.Layer, string>>>
  }
) => {
  const s = from.place.scale
  const { y } = to.place
  const up = wearing(to, Poses.wearing(to.numbers, faces.up))
  const hit = wearing(to, Poses.wearing(to.numbers, faces.hit))
  const top = y - numbers.rise.height * s
  const hang: ReadonlyArray<Moment> = Option.match(numbers.hang, {
    onNone: () => [],
    onSome: (h) => [{
      name: "hang",
      state: at(up, { y: top - h.height * s }, { squash: h.squash }),
      length: give(h.natural, h.min)
    }]
  })
  return through(from, [
    {
      name: "crouch",
      state: at(up, { rotate: 0 }, { squash: numbers.crouch.squash }),
      length: give(numbers.crouch.natural, numbers.crouch.min)
    },
    { name: "takeoff", state: at(up, {}, { squash: numbers.rise.stretch }), length: 0 },
    {
      name: "top",
      state: at(up, { y: top }, { squash: numbers.rise.end }),
      length: give(numbers.rise.natural, numbers.rise.min),
      join: Mix.struct(linear, { place: Mix.join(places, OUT) })
    },
    ...hang,
    {
      name: "fall",
      state: at(up, { y }, { squash: numbers.fall.stretch }),
      length: give(numbers.fall.natural, numbers.fall.min),
      join: eased(IN)
    },
    {
      name: "contact",
      state: at(hit, {}, { squash: numbers.hit }),
      length: 0,
      point: "feet",
      freeze: PARCEL.freeze
    },
    { name: "settled", state: to, length: give(numbers.settle, numbers.settle * 0.8), join: ROCK, only: "body" },
    // The face of the hit holds through most of the rock, then goes back to the pose it holds.
    { name: "held", state: at(hit, {}), length: numbers.settle * 0.8, only: "pose" },
    { name: "settled", state: to, length: numbers.settle * 0.2, only: "pose" }
  ])
}

const stomp = (from: State, to: State) =>
  inPlace(from, to, {
    crouch: PARCEL.stomp.crouch,
    rise: { ...PARCEL.stomp.rise, end: PARCEL.stomp.rise.stretch },
    hang: Option.none(),
    fall: { ...PARCEL.stomp.fall, stretch: PARCEL.stomp.rise.stretch },
    hit: PARCEL.stomp.hit.squash,
    settle: PARCEL.stomp.settle
  }, { up: { eyes: "eyes-wide", mouth: "grin", hands: "hooray" }, hit: {} })

const pound = (from: State, to: State) =>
  inPlace(from, to, {
    crouch: PARCEL.pound.crouch,
    rise: PARCEL.pound.rise,
    hang: Option.some(PARCEL.pound.hang),
    fall: PARCEL.pound.slam,
    hit: PARCEL.pound.hit.squash,
    settle: PARCEL.pound.settle
  }, {
    up: { eyes: "eyes-cross", mouth: "grin", hands: "hooray" },
    hit: { eyes: "eyes-shut", mouth: "laugh", hands: "hands-rest" }
  })

/**
 * Parcel's manner: what happened between the two states, then that move. It reads the stage only to find where it
 * comes in from and the part a mitten pokes.
 */
export const manner: Manner.Manner<State> = (from, to, room) =>
  Effect.flatMap(
    relate(from, to, room.by),
    (kind): Effect.Effect<Move.Move<State>, Script.ScriptError, Stage.Stage> =>
      Kind.$match(kind, {
        Still: () => Effect.succeed(Move.still(to)),
        Pose: () => Effect.succeed(posing(from, to)),
        Enter: () => enter(from, to),
        Shuffle: () => Effect.succeed(shuffle(from, to)),
        Walk: ({ steps }) => Effect.succeed(walk(from, to, steps)),
        Hop: (options) => hop(from, to, options, room.length),
        Lean: () => Effect.succeed(lean(from, to)),
        Poke: () => poke(from, to),
        Stomp: () => Effect.succeed(stomp(from, to)),
        Pound: () => Effect.succeed(pound(from, to))
      })
  )

/** Which moment of its move each fact's time names: where it lands, the contact, leant over, and a pose's start. */
export const align = (fact: Script.Fact): Option.Option<string> =>
  Script.Fact.match(fact, {
    Arrived: () => Option.some("land"),
    Pressed: () => Option.some("contact"),
    Hovered: () => Option.some("over"),
    Posed: () => Option.some("start"),
    Patched: () => Option.none(),
    Restyled: () => Option.none(),
    Held: () => Option.none(),
    Dropped: () => Option.none(),
    Typed: () => Option.none(),
    Scrolled: () => Option.none()
  })

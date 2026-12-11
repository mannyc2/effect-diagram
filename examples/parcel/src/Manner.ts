/**
 * How Parcel goes from one state to another (DESIGN-3 §8), told from the two states alone, as its update left them.
 * A new touch is a mitten leant out over a part and its poke, or with no mittens on a corner tipped over it and its
 * nudge (`Touches`); a hop onto the part, or a stomp or a ground pound where it stands (`Jumps`). A new place is a fall
 * in from offstage, a shuffle or a walk along the surface it stands on, or a hop; anything else is a change of pose.
 * Each move is moments: the body's track takes their place and act, the pose's own track their pose, named alike so
 * the two land together however the planner fits the body. A fact's `by` asks for a way by name: `hop`, `flip`,
 * `walk`, `stomp` or `pound`. Every number is `Constants.PARCEL`'s.
 *
 * @since 0.1.0
 */
import type * as Manner from "effect-diagram/Manner"
import * as Motion from "effect-diagram/Motion"
import * as Move from "effect-diagram/Move"
import * as Script from "effect-diagram/Script"
import type * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { PARCEL } from "./Constants.ts"
import { enter, hop, pound, stomp } from "./Jumps.ts"
import { at, eased, hopping, IN, type Moment, OUT, POSE, smooth, stepping, through } from "./Keys.ts"
import type { State } from "./State.ts"
import { lean, nudge, poke } from "./Touches.ts"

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
  Nudge: {}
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
 * What happened between two states: a touch (a hover, a mitten's press or a corner's, or the feet's, moving or in
 * place), a move of its feet (in from offstage, along the surface it stands on, or a hop), or a pose. A way asked for
 * by name is taken where it fits; one Parcel doesn't know is `UnknownWay`, and one that doesn't fit the change is
 * `Unreachable`.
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
    if (to.touch.by === "corner") return asked(Kind.Nudge())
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

/**
 * Parcel's manner: what happened between the two states, then that move. It reads the stage only to find where it
 * comes in from and the part a mitten or a corner touches.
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
        Nudge: () => nudge(from, to),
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

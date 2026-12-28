/**
 * A small actor for the motion core's tests: a dot that hops between parts of the page, reaches down to press one,
 * and wears a face on a layer of its own. Nothing here is a character the library knows; it is written from the
 * public modules alone, as any actor is.
 */
import * as Manner from "@effect-diagram/motion/Manner"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Pose from "@effect-diagram/motion/Pose"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Match from "effect/Match"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Random from "effect/Random"
import * as Schema from "effect/Schema"

export const State = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  squash: Schema.Finite,
  lean: Schema.Finite.annotate(Pose.additive),
  turn: Schema.Finite.annotate(Mix.angle),
  face: Schema.Literals(["rest", "happy", "wince"]),
  blink: Schema.Finite,
  presses: Schema.Int
})
export type State = typeof State.Type

export const rest: State = { x: 0, y: 0, squash: 0, lean: 0, turn: 0, face: "rest", blink: 0, presses: 0 }

export const page = Page.snapshotOf(
  {
    headline: { x: 100, y: 200, width: 400, height: 60 },
    copy: { x: 600, y: 400, width: 40, height: 40 },
    command: { x: 500, y: 440, width: 300, height: 60 },
    play: { x: 900, y: 600, width: 50, height: 50 },
    deep: { x: 100, y: 1400, width: 200, height: 40 }
  },
  { x: 0, y: 0, width: 1280, height: 720 }
)

const partBox = (part: string) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Page.Page).now
    return yield* Option.match(HashMap.get(snapshot.parts, part), {
      onNone: () => Effect.fail(new Script.UnknownPart({ part })),
      onSome: (shape) => Effect.succeed(shape.box)
    })
  })

const isFace = Schema.is(State.fields.face)

const update = (state: State, fact: Script.Fact): Effect.Effect<State, Script.ScriptError, Page.Page> =>
  Script.Fact.match(fact, {
    Arrived: (f) => Effect.map(partBox(f.on), (box) => ({ ...state, x: box.x + box.width / 2, y: box.y, squash: 0 })),
    Posed: ({ name }) =>
      isFace(name) ? Effect.succeed({ ...state, face: name }) : Effect.fail(new Script.UnknownPose({ pose: name })),
    Pressed: (f) => Effect.map(partBox(f.part), () => ({ ...state, presses: state.presses + (f.clicks ?? 1) })),
    Hovered: (f) => Effect.as(partBox(f.part), state),
    Patched: () => Effect.succeed(state),
    Restyled: () => Effect.succeed(state),
    Held: (f) => Effect.as(partBox(f.part), state),
    Dropped: (f) => Effect.as(partBox(f.part), state),
    Typed: (f) => Effect.as(partBox(f.part), state),
    Scrolled: () => Effect.succeed(state)
  })

const mixer = Mix.fromSchema(State)
const spring = Mix.spring(mixer, { frequency: 4, damping: 0.4 })
const flight = Mix.struct(Mix.join(mixer, "linear"), {})

/** A hop: crouch, fly, land on `touchdown`, settle on a spring. */
const hop: Script.Manner<State> = (from, to, room) =>
  Effect.succeed(
    Move.make(from, [
      Move.key({ ...from, squash: 0.3 }, { name: "takeoff", length: Move.length(120, { min: 60 }) }),
      Move.key({ ...to, squash: -0.2 }, {
        name: "touchdown",
        length: Move.length(Duration.isFinite(room.length) ? 360 : 360, { min: 200 }),
        join: flight,
        point: "foot"
      }),
      Move.key(to, { length: 180, join: spring })
    ])
  )

/** A press: lean in, come down on `contact` with the foot, back up. */
const press: Script.Manner<State> = (from, to) =>
  Effect.succeed(
    Move.make(from, [
      Move.key({ ...from, lean: 10, y: from.y - 20 }, { name: "windup", length: Move.length(160, { min: 80 }) }),
      Move.key({ ...to, lean: 0, y: from.y, squash: -0.3 }, {
        name: "contact",
        length: Move.length(90, { min: 60 }),
        point: "foot",
        freeze: 2
      }),
      Move.key(to, { length: 200, join: spring })
    ])
  )

const body: Script.Manner<State> = (from, to, room) =>
  from.presses !== to.presses
    ? press(from, to, room)
    : from.x !== to.x || from.y !== to.y
    ? hop(from, to, room)
    : Manner.blend<State>()(from, to, room)

export const manner: Script.Manner<State> = Manner.alongside(
  Manner.by({ jump: hop }, body),
  Optic.id<State>().key("face"),
  { name: "face" }
)

const align: (fact: Script.Fact) => Option.Option<string> = /*#__PURE__*/ Match.type<Script.Fact>().pipe(
  Match.tag("Pressed", () => Option.some("contact")),
  Match.tag("Arrived", () => Option.some("touchdown")),
  Match.tag("Posed", () => Option.some("start")),
  Match.orElse(() => Option.none())
)

const draw = (state: State): Effect.Effect<Scene.Scene> =>
  Effect.succeed({
    ...Scene.empty(1280, 720),
    marks: [{
      _tag: "Ellipse",
      id: "dot",
      role: "node",
      cx: state.x,
      cy: state.y - 10,
      rx: 10 * (1 + state.squash),
      ry: 10 * (1 - state.squash)
    }]
  })

export const points = (state: State) => Effect.succeed(HashMap.make(["foot", { x: state.x, y: state.y }]))

/** The dot, with no idle. */
export const dot: Script.Actor<State> = {
  name: "dot",
  state: State,
  facts: Script.Fact,
  update,
  manner,
  draw,
  align,
  points
}

/** The dot, blinking at random while it holds: a seeded draw each hold. */
export const blinking: Script.Actor<State> = {
  ...dot,
  name: "blinking dot",
  idle: (state, time) => Effect.map(Random.next, (r) => ({ ...state, blink: r + Duration.toMillis(time) / 1e6 }))
}

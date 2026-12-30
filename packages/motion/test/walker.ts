/**
 * An actor for what a planned line promises whatever its actor: a point that walks to a part's corner and carries a
 * lamp. Its moves are the test's own stops along the way, straight and even between them unless a stop says otherwise,
 * and a second has ten frames: where it is at any time is worked out by hand.
 */
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"

export const State = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, lamp: Schema.Finite })
export type State = typeof State.Type

export const start: State = { x: 0, y: 0, lamp: 0 }

/** `near`'s corner is at (100, 20) and its middle at (120, 25); `far`'s corner at (400, 220), its middle at (430, 235). */
export const page = Page.snapshotOf(
  { near: { x: 100, y: 20, width: 40, height: 10 }, far: { x: 400, y: 220, width: 60, height: 30 } },
  { x: 0, y: 0, width: 800, height: 450 }
)

/** Ten frames a second: one each 100 ms. */
export const at10 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(10n, 1n))

export const mixer = Mix.fromSchema(State)

/** The same speed all the way. */
export const even = Mix.join(mixer, "linear")

/** A stop of a move: the share of the way it is at, how long it takes to it, and what a key says besides. */
export interface Stop {
  readonly share: number
  readonly length: Move.Length | Duration.Input
  readonly name?: string
  readonly point?: string
  readonly freeze?: number
  readonly join?: Mix.Join<State>
}

/** A manner that takes these stops from where the actor is to where it goes. */
export const through = (stops: Array.NonEmptyReadonlyArray<Stop>): Script.Manner<State> => (from, to) =>
  Effect.succeed(
    Move.make(
      from,
      Array.map(stops, ({ share, ...options }) => Move.key(mixer.mix(from, to, share), { join: even, ...options }))
    )
  )

/** To the part's corner, or the part it is not on the page. */
const cornerOf = (state: State, part: string) =>
  Effect.gen(function*() {
    const { parts } = yield* (yield* Page.Page).now
    return yield* Option.match(HashMap.get(parts, part), {
      onNone: () => Effect.fail(new Script.UnknownPart({ part })),
      onSome: ({ box }) => Effect.succeed({ ...state, x: box.x, y: box.y })
    })
  })

const stays = (state: State) => () => Effect.succeed(state)

/**
 * The walker with a manner: an arrival and a press both take it to the part's corner, a pose's name is how bright its
 * lamp is, and anything else leaves it as it is.
 */
export const walker = (
  manner: Script.Manner<State>,
  options?: Partial<Script.Actor<State>>
): Script.Actor<State> => ({
  name: "walker",
  state: State,
  facts: Script.Fact,
  update: (state, fact) =>
    Script.Fact.match(fact, {
      Arrived: ({ on }) => cornerOf(state, on),
      Pressed: ({ part }) => cornerOf(state, part),
      Posed: ({ name }) => Effect.succeed({ ...state, lamp: name === "lit" ? 1 : 0 }),
      Patched: stays(state),
      Restyled: stays(state),
      Hovered: stays(state),
      Held: stays(state),
      Dropped: stays(state),
      Typed: stays(state),
      Scrolled: stays(state)
    }),
  manner,
  draw: (state) =>
    Effect.succeed(
      Scene.overlay(Scene.empty(800, 450), [
        { _tag: "Ellipse", id: "walker", role: "node", cx: state.x, cy: state.y, rx: 4, ry: 6 }
      ])
    ),
  ...options
})

/** An arrival at a part. */
export const to = (on: string, by?: string): Script.Fact => Script.Arrived.make(by === undefined ? { on } : { on, by })

/** Where a time's fact pins its move: the moment of this name. */
export const pinning = (name: string) => ({ align: () => Option.some(name) })

/** What a line tells of its moments: each one's name, its fact, its time in ms and whether a time pinned it. */
export const told = <S, R>(line: Script.Line<S, R>) =>
  Array.map(line.moments, (m) => [m.name, m.fact, Duration.toMillis(m.time), m.pinned] as const)

/** When each move of a line leaves and lands, in ms. */
export const spansOf = <S, R>(line: Script.Line<S, R>) =>
  Array.map(line.spans, (s) => [Duration.toMillis(s.start), Duration.toMillis(s.end)] as const)

/** The codes of a line's Problems and where they are. */
export const wrong = <S, R>(line: Script.Line<S, R>) => Array.map(line.problems, (p) => [p.code, p.at] as const)

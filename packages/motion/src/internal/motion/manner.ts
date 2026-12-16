/**
 * Manners as values: the thesis's blend, a fallback on a `ScriptError`, a way asked for by name, a layer that blends
 * in alongside whatever runs, and a route through named states, the shortest by `Graph.dijkstra`. The public `Manner`
 * re-exports these.
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import { dual } from "effect/Function"
import * as Graph from "effect/Graph"
import type * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { Join } from "./mix.ts"
import * as Moves from "./move.ts"
import { type Manner, type Move, type Room, UnknownWay, Unreachable } from "./scriptTypes.ts"

/** How long the thesis's blend takes unless told: Motion's own default for a change. */
export const BLEND_LENGTH = 400

/** The length a manner's key is given: the one asked for, else none when its join says its own, else `otherwise`. */
const lengthOr = <S, R>(
  options: { readonly length?: Duration.Input | undefined; readonly join?: Join<S, R> | undefined } | undefined,
  otherwise: number
): Duration.Input | undefined =>
  options?.length !== undefined ? options.length : options?.join?.length === undefined ? otherwise : undefined

/**
 * The thesis's blend: one key, the state it goes to, joined by `join` (the Schema's own unless given), for `length`
 * (the join's own when it says how long it takes, else the library's blend length). Between two equal states it is
 * still: nothing to blend takes no time.
 */
export const blend = <S, R = never>(options?: {
  readonly length?: Duration.Input | undefined
  readonly join?: Join<S, R> | undefined
}): Manner<S, R> =>
(from, to) =>
  Effect.succeed(
    Equal.equals(from, to)
      ? Moves.make<S, R>(from, [Moves.key(to)])
      : Moves.make<S, R>(from, [Moves.key(to, { length: lengthOr(options, BLEND_LENGTH), join: options?.join })])
  )

/** The first manner that gives a move; the second is tried when the first fails with a `ScriptError`. */
export const orElse: {
  <S, R2>(that: Manner<S, R2>): <R>(self: Manner<S, R>) => Manner<S, R | R2>
  <S, R, R2>(self: Manner<S, R>, that: Manner<S, R2>): Manner<S, R | R2>
} = /*#__PURE__*/ dual(
  2,
  <S, R, R2>(self: Manner<S, R>, that: Manner<S, R2>): Manner<S, R | R2> => (from, to, room) =>
    Effect.catch(self(from, to, room), () => that(from, to, room))
)

/** Ways of moving by name: a fact's `by` picks one, an unknown one fails, and with none asked `otherwise` runs. */
export const by =
  <S, R>(ways: Readonly<Record<string, Manner<S, R>>>, otherwise: Manner<S, R>): Manner<S, R> => (from, to, room) =>
    Option.match(room.by, {
      onNone: () => otherwise(from, to, room),
      onSome: (way) =>
        Record.has(ways, way)
          ? (ways[way] ?? otherwise)(from, to, room)
          : Effect.fail(new UnknownWay({ way }))
    })

/** What a layer's move takes unless told: a quick blend. */
export const LAYER_LENGTH = 200

/** Whether a value is a manner: a manner is a function from two states and the room to a move; a lens is not one. */
const isManner = (u: unknown): u is Manner<unknown, unknown> => Predicate.isFunction(u)

/**
 * A layer of the state that blends in alongside whatever runs: the manner moves the body with the layer's part held
 * as it was, and the part blends on its own track, from its fact's time, by `join` (the Schema's own unless given), for
 * `length` (the join's own when it says how long it takes, else a quick blend's).
 */
export const alongside: {
  <S, A, R2 = never>(
    lens: Optic.Lens<S, A>,
    options?: {
      readonly name?: string | undefined
      readonly length?: Duration.Input | undefined
      readonly join?: Join<S, R2> | undefined
    }
  ): <R>(self: Manner<S, R>) => Manner<S, R | R2>
  <S, R, A, R2 = never>(
    self: Manner<S, R>,
    lens: Optic.Lens<S, A>,
    options?: {
      readonly name?: string | undefined
      readonly length?: Duration.Input | undefined
      readonly join?: Join<S, R2> | undefined
    }
  ): Manner<S, R | R2>
} = /*#__PURE__*/ dual(
  (args) => isManner(args[0]),
  <S, R, A, R2>(
    self: Manner<S, R>,
    lens: Optic.Lens<S, A>,
    options?: {
      readonly name?: string | undefined
      readonly length?: Duration.Input | undefined
      readonly join?: Join<S, R2> | undefined
    }
  ): Manner<S, R | R2> => {
    const focus = Moves.track(lens, options?.name ?? "layer")
    return Effect.fnUntraced(function*(from: S, to: S, room: Room) {
      const body = yield* self(from, focus.take(from, to), room)
      const a = lens.get(from)
      const b = lens.get(to)
      if (Equal.equals(a, b)) return body
      const key = Moves.key<S, R | R2>(to, { length: lengthOr(options, LAYER_LENGTH), join: options?.join })
      return Moves.alongside(body, Moves.layer(focus, [key]))
    })
  }
)

/** A named state of a route, and how to tell whether a state is at it. */
export interface Stop<S> {
  readonly name: string
  readonly state: S
}

/**
 * A route through a character's named states: from the stop nearest the state it is in to the stop nearest the one it
 * goes to, the shortest way by the edges' costs (`Graph.dijkstra`), each edge its own manner. With no route, or a stop
 * it can't name, it fails `Unreachable`.
 */
export const route = <S, R>(options: {
  readonly stops: ReadonlyArray<Stop<S>>
  readonly edges: ReadonlyArray<{
    readonly from: string
    readonly to: string
    readonly cost: number
    readonly manner: Manner<S, R>
  }>
  readonly nearest: (state: S) => string
}): Manner<S, R> => {
  const graph = Graph.directed<string, number>((g) => {
    const index = new Map(Array.map(options.stops, (s) => [s.name, Graph.addNode(g, s.name)] as const))
    for (const e of options.edges) {
      const a = index.get(e.from)
      const b = index.get(e.to)
      if (a !== undefined && b !== undefined) Graph.addEdge(g, a, b, e.cost)
    }
  })
  const nodes = new Map(Array.map(options.stops, (s, i) => [s.name, i] as const))
  return Effect.fnUntraced(function*(from: S, to: S, room: Room) {
    const a = nodes.get(options.nearest(from))
    const b = nodes.get(options.nearest(to))
    if (a === undefined || b === undefined) return yield* new Unreachable({ reason: "a state off the route" })
    const found = Graph.dijkstra(graph, { source: a, target: b, cost: (w) => w })
    if (Option.isNone(found)) {
      return yield* new Unreachable({ reason: `no way from ${options.nearest(from)} to ${options.nearest(to)}` })
    }
    let move: Move<S, R> = Moves.still(from)
    let at = from
    const path = found.value.path
    for (let i = 1; i < path.length; i++) {
      const x = path[i - 1]
      const y = path[i]
      const edge = Array.findFirst(
        options.edges,
        (e) => e.from === options.stops[x ?? 0]?.name && e.to === options.stops[y ?? 0]?.name
      )
      const stop = options.stops[y ?? 0]
      if (Option.isNone(edge) || stop === undefined) continue
      const next = i === path.length - 1 ? to : stop.state
      move = Moves.andThen(move, yield* edge.value.manner(at, next, room))
      at = next
    }
    return move
  })
}

/** `Manner`: a blend, a second manner where the first fails, ways by name, a layer alongside, and a route between stops. */
import * as Manner from "@effect-diagram/motion/Manner"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { page } from "./walker.ts"

const State = Schema.Struct({ x: Schema.Finite, face: Schema.String })
type State = typeof State.Type

const from: State = { x: 5, face: "calm" }
const to: State = { x: 105, face: "glad" }

/** Any room, or 700 ms asked for by a name. */
const room: Script.Room = { length: Duration.infinity, by: Option.none() }
const asked = (way: string): Script.Room => ({ length: Duration.millis(700), by: Option.some(way) })

/** A move as its keys: each one's name, state and length in ms. */
const keysOf = (keys: ReadonlyArray<Script.Key<State>>) =>
  Array.map(keys, (k) => [Option.getOrElse(k.name, () => "-"), k.state, Duration.toMillis(k.length.natural)] as const)

/** A manner of one key by this name, as long as it has room for, or `length` where that is no end. */
const named = (name: string, length = 10): Script.Manner<State> => (_from, to, { length: free }) =>
  Effect.succeed(Move.make(from, [Move.key(to, { name, length: Duration.isFinite(free) ? free : length })]))
const lost: Script.Manner<State> = () => Effect.fail(new Script.UnknownPart({ part: "attic" }))

/** A join that takes a ms for each px it goes. */
const walk = Mix.paced(Mix.join(Mix.fromSchema(State), "linear"), {
  distance: (a: State, b: State) => b.x - a.x,
  speed: 1000
})

layer(Page.layerOf(page))("a blend", (it) => {
  const blends: ReadonlyArray<readonly [string, Parameters<typeof Manner.blend<State>>[0], ms: number]> = [
    ["400 ms unless told", undefined, 400],
    ["as long as it is told", { length: "1 second" }, 1000],
    ["as long as its join says", { join: walk }, 100],
    ["as long as it is told, whatever its join says", { join: walk, length: 30 }, 30],
    ["400 ms by a join that says nothing", { join: { ...walk, length: undefined } }, 400]
  ]
  for (const [name, options, ms] of blends) {
    it.effect(`is one key, the state it goes to, ${name}`, () =>
      Effect.gen(function*() {
        const move = yield* Manner.blend<State>(options)(from, to, room)
        expect([move.from, keysOf(move.keys)]).toEqual([from, [["-", to, ms]]])
        expect(Option.getOrUndefined(move.keys[0].join)).toBe(options?.join)
      }))
  }

  it.effect("takes no time between two states that are the same", () =>
    Effect.gen(function*() {
      const move = yield* Manner.blend<State>({ length: 900 })(from, { ...from }, room)
      expect([Move.isStill(move), move.keys.length]).toEqual([true, 1])
    }))
})

layer(Page.layerOf(page))("manners put together", (it) => {
  it.effect("the second is taken where the first fails, told the same, and not where it doesn't", () =>
    Effect.gen(function*() {
      const first = yield* Manner.orElse(named("a"), named("b"))(from, to, asked("any"))
      const second = yield* Manner.orElse(lost, named("b"))(from, to, asked("any"))
      expect([keysOf(first.keys), keysOf(second.keys)]).toEqual([[["a", to, 700]], [["b", to, 700]]])
      expect(keysOf((yield* pipe(lost, Manner.orElse(named("b")))(from, to, room)).keys)).toEqual([["b", to, 10]])
      const neither = Manner.orElse(lost, () => Effect.fail(new Script.Unreachable({ reason: "too far" })))
      expect(yield* Effect.flip(neither(from, to, room))).toEqual(new Script.Unreachable({ reason: "too far" }))
    }))

  it.effect("a way is taken by its name, one there is none of fails, and the other goes where none is asked for", () =>
    Effect.gen(function*() {
      const manner = Manner.by({ hop: named("hopped"), roll: named("rolled") }, named("walked"))
      const went = (r: Script.Room) => Effect.map(manner(from, to, r), (m) => keysOf(m.keys)[0]?.[0])
      expect([yield* went(asked("hop")), yield* went(asked("roll")), yield* went(room)]).toEqual([
        "hopped",
        "rolled",
        "walked"
      ])
      // A name every object has is no way of its own.
      for (const way of ["fly", "toString"]) {
        expect(yield* Effect.flip(manner(from, to, asked(way)))).toEqual(new Script.UnknownWay({ way }))
      }
    }))
})

layer(Page.layerOf(page))("a layer that blends in alongside", (it) => {
  const face = Optic.id<State>().key("face")

  it.effect("leaves the body its own move, the layer's part as it was, and takes the part on a track of its own", () =>
    Effect.gen(function*() {
      const move = yield* Manner.alongside(named("walked", 50), face)(from, to, room)
      expect(keysOf(move.keys)).toEqual([["walked", { x: 105, face: "calm" }, 50]])
      expect(Array.map(move.layers, (l) => [l.focus.name, keysOf(l.keys)])).toEqual([["layer", [["-", to, 200]]]])
      expect(Move.end(move)).toEqual(to)
    }))

  it.effect("is called what it is told and takes as long as it is told, or as its join says", () =>
    Effect.gen(function*() {
      const layers = (options: { readonly length?: number; readonly join?: Mix.Join<State>; readonly name?: string }) =>
        Effect.map(
          pipe(named("walked"), Manner.alongside(face, options))(from, to, room),
          (m) =>
            Array.map(m.layers, (l) => [
              l.focus.name,
              Duration.toMillis(l.keys[0].length.natural),
              Option.getOrUndefined(l.keys[0].join)
            ])
        )
      expect(yield* layers({ name: "face", length: 70 })).toEqual([["face", 70, undefined]])
      expect(yield* layers({ join: walk })).toEqual([["layer", 100, walk]])
      expect(yield* layers({ join: walk, length: 70 })).toEqual([["layer", 70, walk]])
    }))

  it.effect("is not there where its part stays the same", () =>
    Effect.gen(function*() {
      const move = yield* Manner.alongside(named("walked"), face)(from, { ...to, face: "calm" }, room)
      expect([move.layers, keysOf(move.keys)]).toEqual([[], [["walked", { x: 105, face: "calm" }, 10]]])
    }))
})

/** What a stop of the route is called, by how far along its state is. */
const nearest = ({ x }: State) => x < 10 ? "sit" : x < 50 ? "kneel" : x < 100 ? "stand" : x < 200 ? "wave" : "moon"
const stop = (name: string, x: number) => ({ name, state: { x, face: name } })

layer(Page.layerOf(page))("a route", (it) => {
  const edge = (from: string, to: string, cost: number) => ({ from, to, cost, manner: named(`${from}-${to}`, cost) })
  const route = Manner.route<State, never>({
    // In no order of the way, so that a stop's place in the list says nothing of it.
    stops: [stop("wave", 110), stop("sit", 0), stop("stand", 60), stop("kneel", 20)],
    edges: [
      edge("sit", "wave", 90),
      edge("sit", "stand", 40),
      edge("sit", "kneel", 10),
      edge("kneel", "stand", 20),
      edge("stand", "wave", 30),
      edge("wave", "sit", 5),
      edge("wave", "nowhere", 1)
    ],
    nearest
  })

  it.effect("goes the cheapest way, through each stop's own state, and ends on the state it goes to", () =>
    Effect.gen(function*() {
      // 10 + 20 + 30 by every stop, against 40 + 30 by one and 90 by none.
      const move = yield* route(from, to, room)
      expect(move.from).toEqual(from)
      expect(Array.drop(keysOf(move.keys), 1)).toEqual([
        ["sit-kneel", { x: 20, face: "kneel" }, 10],
        ["kneel-stand", { x: 60, face: "stand" }, 20],
        ["stand-wave", to, 30]
      ])
      expect(Move.end(move)).toEqual(to)
    }))

  it.effect("goes by an edge the way it is written, not back along it", () =>
    Effect.gen(function*() {
      const back = yield* route({ x: 60, face: "stand" }, { x: 1, face: "sat" }, room)
      expect(Array.map(Array.drop(keysOf(back.keys), 1), ([name]) => name)).toEqual(["stand-wave", "wave-sit"])
    }))

  it.effect("fails where there is no way, or a state is at no stop of it", () =>
    Effect.gen(function*() {
      const cut = Manner.route<State, never>({
        stops: [stop("sit", 0), stop("wave", 110)],
        edges: [edge("wave", "sit", 5)],
        nearest
      })
      const why = (a: State, b: State) => Effect.flip(cut(a, b, room))
      expect(yield* why(from, to)).toEqual(new Script.Unreachable({ reason: "no way from sit to wave" }))
      for (const [a, b] of [[from, { ...to, x: 900 }], [{ ...from, x: 900 }, to]] as const) {
        expect(yield* why(a, b)).toEqual(new Script.Unreachable({ reason: "a state off the route" }))
      }
    }))
})

describe("a route's manners", () => {
  it.effect("are each told where the one before it ended, and the same room", () =>
    Effect.gen(function*() {
      const told: Array<readonly [string, number, number, Script.Room]> = []
      const edge = (from: string, to: string) => ({
        from,
        to,
        cost: 1,
        manner: (a: State, b: State, r: Script.Room) =>
          Effect.sync(() => {
            told.push([`${from}-${to}`, a.x, b.x, r])
            return Move.make(a, [Move.key(b, { length: 10 })])
          })
      })
      const route = Manner.route<State, never>({
        stops: [stop("sit", 0), stop("stand", 60), stop("wave", 110)],
        edges: [edge("stand", "wave"), edge("sit", "stand")],
        nearest
      })
      const r = asked("any")
      yield* route({ ...from, x: 7 }, to, r)
      expect(told).toEqual([["sit-stand", 7, 60, r], ["stand-wave", 60, 105, r]])
    }).pipe(Effect.provide(Page.layerOf(page))))
})

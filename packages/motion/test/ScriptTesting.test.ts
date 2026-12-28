/**
 * The laws every actor is held to: each finds the actor that breaks it, and that one alone, and lets a sound one be. The
 * actor is a slider from 0 to 90 that a fact takes to 10, 40 or 70.
 */
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as ScriptTesting from "@effect-diagram/motion/ScriptTesting"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, layer } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { page } from "./walker.ts"

const State = Schema.Struct({ x: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 90 })) })
type State = typeof State.Type
const To = Schema.TaggedStruct("To", { x: Schema.Literals([10, 40, 70]) })
type To = typeof To.Type

const whole = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 90 }))
const states = Arbitrary.map(Arbitrary.schema(whole), (x) => ({ x }))
const even = Mix.join(Mix.fromSchema(State), "linear")

/** A manner of these keys. */
const by = (keys: (to: State) => Array.NonEmptyReadonlyArray<Script.Key<State>>): Script.Manner<State> => (from, to) =>
  Effect.succeed(Move.make(from, keys(to)))

/** Half the way in 100 ms, the rest in 200. */
const slider: Script.Actor<State, To> = {
  name: "slider",
  state: State,
  facts: To,
  update: (_, { x }) => Effect.succeed({ x }),
  manner: (from, to) =>
    Effect.succeed(Move.make(from, [
      Move.key({ x: (from.x + to.x) / 2 }, { length: 100, join: even }),
      Move.key(to, { length: 200, join: even })
    ])),
  draw: () => Effect.succeed(Scene.empty(10, 10))
}

const check = (
  actor: Partial<Script.Actor<State, To>>,
  options?: ScriptTesting.LawsOptions<State, To, never>
) => ScriptTesting.laws({ ...slider, ...actor }, { runs: 20, seed: 3, states, ...options })

/** The laws an actor breaks. */
const broken = (...args: Parameters<typeof check>) =>
  Effect.map(check(...args), (laws) => Array.map(Array.filter(laws, ({ ok }) => !ok), ({ law }) => law))

/** To the end in this long, whatever it says of itself. */
const long = (length: Partial<Move.Length>, freeze = 0) =>
  by((to) => [{ ...Move.key(to, { join: even }), length: { ...Move.length(200), ...length }, freeze }])

layer(Page.layerOf(page))("an actor", (it) => {
  const sound: ReadonlyArray<readonly [string, Partial<Script.Actor<State, To>>]> = [
    ["moves to where it goes by way of another state", {}],
    ["has a manner that says it can't", { manner: () => Effect.fail(new Script.Unreachable({ reason: "no way" })) }],
    ["is at two states at one time, one cut to the other", {
      manner: by((to) => [Move.key({ x: 5 }, { length: 100, join: even }), Move.key(to)])
    }],
    ["may take no time or a little longer", { manner: long({ min: Duration.zero, max: Duration.millis(300) }, 2) }]
  ]
  for (const [name, actor] of sound) {
    it.effect(`breaks no law where it ${name}`, () =>
      Effect.gen(function*() {
        const laws = yield* check(actor)
        expect(Array.map(laws, ({ checked, law, ok }) => [law, ok, checked])).toEqual([
          ["mix", true, 20],
          ["move", true, 20],
          ["seek", true, 20],
          ["frames", true, 20],
          ["keys", true, 20]
        ])
      }))
  }

  let asked = 0
  const faults: ReadonlyArray<readonly [law: ScriptTesting.Law, string, ...Parameters<typeof check>]> = [
    ["move", "stays where it is", { manner: (from) => Effect.succeed(Move.still(from)) }],
    ["move", "goes by way of what is no state", {
      manner: by((to) => [Move.key({ x: 91 }, { length: 100, join: even }), Move.key(to, { length: 200, join: even })])
    }],
    ["move", "takes less than its least time", { manner: long({ min: Duration.millis(201) }) }],
    ["move", "takes more than its most time", { manner: long({ max: Duration.millis(199) }) }],
    ["move", "stops for less than no time", { manner: long({}, -1) }],
    ["seek", "is somewhere else on its way each time it is asked", {
      manner: by((to) => [Move.key(to, {
        length: 200,
        join: {
          carries: false,
          at: (a, b, { share }) => Effect.sync(() => share <= 0 ? a : share >= 1 ? b : { x: ++asked % 90 })
        }
      })])
    }],
    ["keys", "leaves a key before its time", {
      manner: by((to) => [
        Move.key({ x: 5 }, { length: 100, join: even }),
        Move.key(to, { length: 200, join: { carries: false, at: (_, end) => Effect.succeed(end) } })
      ])
    }]
  ]
  for (const [law, name, ...args] of faults) {
    it.effect(`breaks "${law}" alone where it ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* broken(...args)).toEqual([law])
      }))
  }

  it.effect("breaks the laws of its states over states its Schema refuses", () =>
    Effect.gen(function*() {
      const outside = Arbitrary.map(Arbitrary.schema(Schema.Literals([91, 92])), (x) => ({ x }))
      expect(yield* broken({}, { states: outside })).toEqual(["mix", "move"])
    }))

  it.effect("is not held to its keys while it idles, or rides what moves under it", () =>
    Effect.gen(function*() {
      const keysOf = (actor: Partial<Script.Actor<State, To>>) =>
        Effect.map(check(actor), (laws) => Array.findFirst(laws, ({ law }) => law === "keys"))
      const idle = (state: State) => Effect.succeed({ x: state.x / 2 })
      const ground = { at: () => Effect.succeed({ x: 0, y: 0 }) }
      const none = Option.some({ law: "keys", ok: true, checked: 0 })
      expect(yield* keysOf({ idle })).toEqual(none)
      expect(yield* keysOf({ ride: idle, ground })).toEqual(none)
      // With nothing that moves under it, a ride does nothing.
      expect(yield* keysOf({ ride: idle })).toEqual(Option.some({ law: "keys", ok: true, checked: 20 }))
      expect(yield* keysOf({ ground })).toEqual(Option.some({ law: "keys", ok: true, checked: 20 }))
    }))
})

layer(Page.layerOf(page))("a law of the actor's own", (it) => {
  it.effect("comes after the library's, with the simplest states that break it and how to see it again", () =>
    Effect.gen(function*() {
      const laws = yield* check({}, {
        runs: 40,
        own: {
          low: (from) => Effect.succeed(from.x < 30),
          "on the page": () =>
            Effect.gen(function*() {
              const { parts } = yield* (yield* Page.Page).now
              return HashMap.has(parts, "far")
            })
        }
      })
      expect(Array.map(Array.drop(laws, 5), ({ law, ok }) => [law, ok])).toEqual([["low", false], [
        "on the page",
        true
      ]])
      expect(laws[5]?.counterexample).toEqual([{ x: 30 }, { x: 0 }])
      expect(laws[5]?.message).toMatch(/replay/i)
      expect(laws[6]).toEqual({ law: "on the page", ok: true, checked: 40 })
    }))

  it.effect("is checked 50 times unless told, over the states given and no others", () =>
    Effect.gen(function*() {
      const seen: Array<number> = []
      const laws = yield* ScriptTesting.laws(slider, {
        states: Arbitrary.map(Arbitrary.schema(Schema.Literals([7, 8])), (x) => ({ x })),
        own: { sees: (from, to) => Effect.sync(() => seen.push(from.x, to.x) > 0) }
      })
      expect(Array.dedupe(Array.map(laws, ({ checked }) => checked))).toEqual([50])
      expect([seen.length, Array.sort(Array.dedupe(seen), Number.Order)]).toEqual([100, [7, 8]])
    }))

  it.effect("is checked over the same states for the same seed", () =>
    Effect.gen(function*() {
      const drawn = (seed: number) =>
        Effect.gen(function*() {
          const seen: Array<State> = []
          yield* ScriptTesting.laws(slider, {
            runs: 10,
            seed,
            own: { sees: (from, to) => Effect.sync(() => seen.push(from, to) > 0) }
          })
          return seen
        })
      const first = yield* drawn(11)
      expect(first.length).toBe(20)
      expect(yield* drawn(11)).toEqual(first)
      expect(yield* drawn(12)).not.toEqual(first)
    }))

  it.effect("goes with scripts of the facts given and no others", () =>
    Effect.gen(function*() {
      const told: Array<number> = []
      const update = (_: State, { x }: To) =>
        Effect.sync(() => {
          told.push(x)
          return { x }
        })
      yield* check({ update }, { facts: Arbitrary.Constant(To.make({ x: 40 })) })
      expect(Array.dedupe(told)).toEqual([40])
      yield* check({ update })
      expect(Array.sort(Array.dedupe(told), Number.Order)).toEqual([10, 40, 70])
    }))
})

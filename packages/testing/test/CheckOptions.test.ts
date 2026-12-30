/**
 * How a law is run: which models it checks and in which order, how many it draws from which seed, how a failure shrinks
 * and is checked again, and what a sink is told of each check. A spy counts what reaches the law.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Look from "@effect-diagram/scene/Look"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import { Boxes, boxesOf, eachMark, example, type Fault, faulty, measured, Model, options } from "./boxes.ts"

const Count = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000 }))
const count = Arbitrary.schema(Count)

/** Numbers that read back as they are written below `least`, and as 0 from it on. */
const upTo = (least: number): Schema.Codec<number, string> =>
  Schema.String.pipe(Schema.decodeTo(Schema.Finite, {
    decode: SchemaGetter.transform((s) => (Number(s) < least ? Number(s) : 0)),
    encode: SchemaGetter.transform((n) => `${n}`)
  }))

/** A generator, and what it has drawn so far. */
const watched = <A>(from: Arbitrary.Arbitrary<A>) => {
  const drawn: Array<A> = []
  return { drawn, from: Arbitrary.map(from, (a) => (drawn.push(a), a)) }
}
const drawnBy = (checked: Testing.CheckOptions) => {
  const { drawn, from } = watched(count)
  return Effect.as(Testing.roundTrip(upTo(Infinity), from, checked), drawn)
}

describe("what a law draws", () => {
  it.effect("is 50 models from seed 1, or as many as `runs` says", () =>
    Effect.gen(function*() {
      const usual = yield* drawnBy({})
      expect(usual).toHaveLength(50)
      expect(yield* drawnBy({ seed: 1 })).toEqual(usual)
      expect(yield* drawnBy({ runs: 7 })).toHaveLength(7)
    }))

  it.effect("is the same from the same seed, and other from another", () =>
    Effect.gen(function*() {
      const five = yield* drawnBy({ seed: 5, runs: 9 })
      expect(yield* drawnBy({ seed: 5, runs: 9 })).toEqual(five)
      expect(yield* drawnBy({ seed: 6, runs: 9 })).not.toEqual(five)
    }))

  it.effect("goes on past values that do not check, up to 40 for each run", () =>
    Effect.gen(function*() {
      const every = (nth: number) => {
        let n = 0
        return Arbitrary.filter(count, () => n++ % nth === 0)
      }
      yield* Testing.roundTrip(upTo(Infinity), every(40), { runs: 5 })
      const broke = yield* Effect.flip(Testing.roundTrip(upTo(Infinity), every(60), { runs: 5 }))
      expect(broke.law).toBe("roundTrip")
      expect(broke.counterexample).toBeUndefined()
    }))

  it.effect("must be something: a law that draws nothing and is given nothing fails", () =>
    Effect.gen(function*() {
      const broke = yield* Effect.flip(Testing.roundTrip(upTo(Infinity), count, { runs: 0 }))
      expect(broke.message).toBe("checked nothing: no model was given or decoded, and none was drawn")
      const none = yield* Effect.flip(Testing.patchInverse(Boxes, { models: [] }))
      expect(none.message).toBe("checked nothing: no model was given or decoded, and none was drawn")
    }))
})

describe("a law that fails on a model it drew", () => {
  it.effect("fails on the smallest that breaks it", () =>
    Effect.gen(function*() {
      const broke = yield* Effect.flip(Testing.roundTrip(upTo(10), count))
      expect(broke.counterexample).toBe("10")
      expect(broke.message).toBe("reads back to a model written as 0")
    }))

  it.effect("gives a token that brings that one back, and no other", () =>
    Effect.gen(function*() {
      const first = yield* Effect.flip(Testing.roundTrip(upTo(10), count, { seed: 3 }))
      expect(first.replay).toBeTypeOf("string")
      const { drawn, from } = watched(count)
      const again = yield* Effect.flip(Testing.roundTrip(upTo(10), from, { replay: first.replay, runs: 0 }))
      expect(again).toEqual(first)
      expect(drawn.length).toBeGreaterThan(0)
      // A token whose model breaks nothing names no failure, which is no pass.
      const holds = yield* Effect.flip(Testing.roundTrip(upTo(Infinity), count, { replay: first.replay }))
      expect(holds.message).toContain("PropertyPassed")
      expect(holds.counterexample).toBeUndefined()
    }))

  const throwing = (thrown: unknown): Schema.Codec<number, string> =>
    Schema.String.pipe(Schema.decodeTo(Schema.Finite, {
      decode: SchemaGetter.transform(Number),
      encode: SchemaGetter.transform((): string => {
        throw thrown
      })
    }))
  it.effect("says what was thrown, an error by its name", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Testing.roundTrip(throwing(new RangeError("too far")), count))
      expect(error.message).toBe("threw RangeError: too far")
      expect(error.counterexample).toBe(0)
      const word = yield* Effect.flip(Testing.roundTrip(throwing("a word"), count))
      expect(word.message).toBe("threw a word")
    }))
})

/** A drawing that notes the ids of each model it draws. */
const watching = (seen: Array<string>): Fault => (scene, model) => {
  seen.push(Array.join(Array.map(model.nodes, (n) => n.id), " "))
  return scene
}
/** What `nearStill` draws twice at the look's own width alone: a model a check. */
const still = { widths: [] }

describe("the models of a type's law", () => {
  it.effect("are the guide example, then those drawn", () =>
    measured(Effect.gen(function*() {
      const seen: Array<string> = []
      yield* Testing.nearStill(faulty(watching(seen)), { ...still, runs: 4 })
      expect(seen).toHaveLength(10)
      expect(Array.take(seen, 2)).toEqual(["a b", "a b"])
      const only: Array<string> = []
      yield* Testing.nearStill(faulty(watching(only)), { ...still, runs: 0 })
      expect(only).toEqual(["a b", "a b"])
    })))

  it.effect("leave out a guide example that is no model of the type", () =>
    measured(Effect.gen(function*() {
      const guide = { ...options.guide, example: { nodes: [{ id: "a", width: -1 }] } }
      const broke = yield* Effect.flip(Testing.nearStill(faulty((s) => s, { guide }), { ...still, runs: 0 }))
      expect(broke.message).toBe("checked nothing: no model was given or decoded, and none was drawn")
    })))

  it.effect("are those given in their place, in order, each salvaged first", () =>
    measured(Effect.gen(function*() {
      const seen: Array<string> = []
      const models = [{ nodes: [{ id: "z" }, { id: "y" }], junk: 1 }, { nodes: [{ id: "x" }, 42] }]
      yield* Testing.nearStill(faulty(watching(seen)), { ...still, models })
      expect(seen).toEqual(["z y", "z y", "x", "x"])
    })))

  it.effect("are the one a token names alone", () =>
    measured(Effect.gen(function*() {
      // The guide example has two boxes, so only a model drawn has more.
      const crowded: Fault = (scene, model, attempt) =>
        model.nodes.length > 2 && attempt.previous !== undefined ? { ...scene, height: scene.height + 1 } : scene
      const broke = yield* Effect.flip(Testing.nearStill(faulty(crowded), still))
      expect(broke.counterexample).toMatchObject({ model: { nodes: [{}, {}, {}] } })
      const seen: Array<string> = []
      const both: Fault = (scene, model, attempt) => crowded(watching(seen)(scene, model, attempt), model, attempt)
      const again = yield* Effect.flip(Testing.nearStill(faulty(both), { ...still, replay: broke.replay }))
      expect(again).toEqual(broke)
      expect(seen).not.toContain("a b")
    })))
})

const { $is: eventIs } = Data.taggedEnum<Observe.Event>()
const isWide = eventIs("WideEvent")
/** What a sink is told of the checks of a law. */
const told = <R>(law: Effect.Effect<void, Testing.LawError, R>) =>
  Effect.gen(function*() {
    const recorder = yield* Observe.make({ mask: Observe.WIDE, capacity: 10_000 })
    yield* Effect.exit(Observe.withSink(law, recorder))
    const wide = Array.filter(Array.map(recorder.snapshot(), ({ event }) => event), isWide)
    return Array.filter(wide, (event) => event.unit === "law/model")
  })

describe("what a sink is told of a law", () => {
  it.effect("is each check in turn: its law, type and seed, the draws it made, and whether it held", () =>
    measured(Effect.gen(function*() {
      const drifts: Fault = (scene, model, attempt) =>
        model.nodes.length > 1 && attempt.previous !== undefined ? { ...scene, width: 7 } : scene
      const events = yield* told(
        Testing.nearStill(faulty(drifts), { widths: [500], seed: 9, models: [{ nodes: [{ id: "a" }] }, example] })
      )
      const fields = { law: "nearStill", type: "boxes", seed: 9 }
      expect(events).toMatchObject([
        // Twice at the look's own width and twice at 500; the second fails in the first two.
        { unit: "law/model", ms: 0, ok: true, fields: { ...fields, run: 0, draws: 4 } },
        {
          unit: "law/model",
          ms: 0,
          ok: false,
          fields: { ...fields, run: 1, draws: 2, message: "drawn again from its own scene, the scene changed" }
        }
      ])
    })))

  it.effect("names no type where a law has none, and says what was thrown", () =>
    Effect.gen(function*() {
      const [held] = yield* told(Testing.roundTrip(upTo(Infinity), count, { runs: 1 }))
      expect(held).toMatchObject({ ok: true })
      expect(held?.fields).toEqual({ law: "roundTrip", seed: 1, run: 0, draws: 0 })
    }))
})

describe("laws", () => {
  const TWO: Model = { nodes: [{ id: "a" }, { id: "b", x: 70, height: 30 }] }
  /** The names of the laws that do not hold. */
  const broken = <M, E>(diagram: Diagram.Diagram<M, E>, given: Testing.LawOptions) =>
    Effect.map(Effect.exit(Testing.laws(diagram, given)), (exit) =>
      Exit.isFailure(exit)
        ? Array.map(Array.filter(exit.cause.reasons, Cause.isFailReason), (r) => r.error.law)
        : [])

  it.effect("checks a type by every law over its models, each told of the type", () =>
    measured(Effect.gen(function*() {
      const events = yield* told(Testing.laws(Boxes, { runs: 2 }))
      expect(Array.dedupe(Array.map(events, (e) => e.fields["law"]))).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "layoutHonest",
        "nearStill",
        "groupsCompose",
        "paintOnly",
        "cameraText",
        "reducedCuts"
      ])
      expect(Array.dedupe(Array.map(events, (e) => e.fields["type"]))).toEqual(["boxes"])
      expect(Array.every(events, (e) => e.ok)).toBe(true)
    })))

  it.effect("holds of a type that keeps them", () => measured(Testing.laws(Boxes, { models: [TWO, example] })))

  it.effect("fails with each law that does not hold, and goes on past the first", () =>
    measured(Effect.gen(function*() {
      const both = faulty((scene, _, attempt) => {
        const lost = eachMark(scene, (m) => (m.part === "nodes/b" ? undefined : m))
        return attempt.previous === undefined ? lost : boxesOf(lost, "nodes/a", () => ({ y: 9 }))
      })
      expect(yield* broken(both, { models: [TWO], runs: 1 })).toEqual(["fitSound", "nearStill"])
    })))

  it.effect("checks the look it is given", () =>
    measured(Effect.gen(function*() {
      const look = { ...Look.standard, light: { ...Look.standard.light, border: "#ffffff" } }
      expect(yield* broken(Boxes, { models: [TWO], look, runs: 1 })).toEqual(["contrast"])
    })))
})

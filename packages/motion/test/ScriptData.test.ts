/**
 * A script as data: its JSON and the Problems of one that is wrong, what its plans are counted by, the seed its draws
 * come from, and the ground an actor is stood on.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Metric from "effect/Metric"
import * as Random from "effect/Random"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { at10, page, pinning, start, through, to, walker } from "./walker.ts"

const decode = Script.decode(Script.Fact)
const encode = Schema.encodeUnknownEffect(Script.schema(Script.Fact))

describe("a script's JSON", () => {
  const json = {
    entries: [
      { at: 1500, fact: { _tag: "Arrived", on: "near" } },
      { word: { line: "intro", word: "ask", nth: 2 }, fact: { _tag: "Scrolled", to: "far" } },
      { fact: { _tag: "Pressed", part: "near", clicks: 2 } }
    ]
  }

  it.effect("says each fact and when it is: at a time in ms, on a word, or after the one before", () =>
    Effect.gen(function*() {
      const script = Script.make([
        Script.at("1.5 seconds", to("near")),
        Script.onWord({ line: "intro", word: "ask", nth: 2 }, Script.Scrolled.make({ to: "far" })),
        Script.after(Script.Pressed.make({ part: "near", clicks: 2 }))
      ])
      expect(yield* encode(script)).toEqual(json)
      expect(decode(json)).toEqual(Result.succeed(script))
    }))

  const near = { _tag: "Arrived", on: "near" }
  const mistakes: ReadonlyArray<readonly [string, unknown, at: ReadonlyArray<string>]> = [
    ["no entries", {}, ["/entries"]],
    ["a time that is no number", { entries: [{ fact: near }, { at: "soon", fact: near }] }, ["/entries/1/at"]],
    ["a fact without its part", { entries: [{ fact: { _tag: "Pressed" } }] }, ["/entries/0/fact/part"]],
    ["two mistakes", { entries: [{ at: true, fact: near }, { fact: near }, { fact: { ...near, on: 7 } }] }, [
      "/entries/0/at",
      "/entries/2/fact/on"
    ]]
  ]
  for (const [name, wrong, at] of mistakes) {
    it(`with ${name} is a Problem at each`, () => {
      const read = decode(wrong)
      expect(Result.isFailure(read) ? Array.map(read.failure, (p) => p.at) : read).toEqual(at)
    })
  }

  it("is read against the facts of the actor it is for", () => {
    const look = { entries: [{ at: 0, fact: { _tag: "LookedAt", at: "page" } }] }
    expect(Result.isSuccess(Script.decode(View.Fact)(look))).toBe(true)
    expect(Result.isFailure(decode(look))).toBe(true)
  })
})

describe("why a fact can't happen", () => {
  it("is told with the name of what it asked for, or the reason given", () => {
    const refused: ReadonlyArray<Script.ScriptError> = [
      new Script.UnknownPart({ part: "cellar" }),
      new Script.UnknownPose({ pose: "handstand" }),
      new Script.UnknownWay({ way: "moonwalk" }),
      new Script.UnknownFact({ fact: "Sang" }),
      new Script.Unreachable({ reason: "the door is shut" }),
      new Script.InvalidState({ reason: "it has two heads" })
    ]
    const named = ["cellar", "handstand", "moonwalk", "Sang", "the door is shut", "it has two heads"]
    for (const [error, name] of Array.zip(refused, named)) expect(error.message).toContain(name)
  })
})

layer(Page.layerOf(page))("a plan", (it) => {
  const steady = walker(through([{ share: 1, length: 300 }]))

  it.effect("is counted, its time told, and each of its Problems by code", () =>
    Effect.gen(function*() {
      const count = Effect.map(Metric.value(Script.problemCount), ({ occurrences }) => (code: string) =>
        occurrences.get(code) ?? 0)
      const before = yield* count
      const plans = yield* Metric.value(Script.planTime)
      yield* Script.plan(Script.make([Script.at(300, to("lost")), Script.at(200, to("near"))]), steady, start)
      yield* Script.plan(Script.make([Script.at(900, to("gone")), Script.at(400, to("far"))]), steady, start)
      yield* Script.plan(Script.make([Script.at(100, to("near"))]), steady, start)
      const after = yield* count
      const more = (code: string) =>
        after(code) - before(code)
      expect([more("script/unknown-part"), more("script/no-room"), more("script/late")]).toEqual([2, 1, 0])
      expect((yield* Metric.value(Script.planTime)).count - plans.count).toBe(3)
    }).pipe(at10))

  it.effect("makes a contact of each input just as it was told, and none of a state", () =>
    Effect.gen(function*() {
      const inputs = [
        Script.Hovered.make({ part: "near" }),
        Script.Pressed.make({ part: "near", clicks: 2 }),
        Script.Typed.make({ part: "far", text: "hi" }),
        Script.Held.make({ part: "near" }),
        Script.Dropped.make({ part: "near", into: "far" }),
        Script.Scrolled.make({ to: "far" })
      ]
      const facts = [to("far"), ...inputs, Script.Posed.make({ name: "lit" })]
      const line = yield* Script.plan(Script.make(Array.map(facts, (fact) => Script.after(fact))), steady, start)
      expect(Array.map(line.contacts, (c) => [c.index, c.fact])).toEqual(Array.map(inputs, (fact, i) => [i + 1, fact]))
    }).pipe(at10))

  it.effect("gives no Problem but those the table tells of, as severe as it says", () =>
    Effect.gen(function*() {
      const codes = Array.map(Script.codes, ({ code }) => code)
      expect(Array.dedupe(codes)).toEqual(codes)
      const line = yield* Script.plan(
        Script.make([
          Script.at(300, to("lost")),
          Script.at(1000, to("near")),
          Script.at(500, to("far")),
          Script.at(1100, to("near")),
          Script.onWord("never", to("far"))
        ]),
        walker(through([{ share: 1, length: 300 }]), pinning("nothing")),
        start
      )
      const severity = (p: Problem.Problem) =>
        Array.map(Array.filter(Script.codes, ({ code }) => code === p.code), (row) => row.severity)
      expect(Array.map(line.problems, severity)).toEqual(Array.map(line.problems, (p) => [p.severity]))
    }).pipe(at10))

  it.effect("draws the same each time from one seed, and otherwise from another or for another actor", () =>
    Effect.gen(function*() {
      const restless = (name: string) =>
        walker(through([{ share: 1, length: 300 }]), {
          name,
          idle: (state) => Effect.map(Random.next, (x) => ({ ...state, x }))
        })
      const drawn = (name: string, seed?: string) =>
        Effect.gen(function*() {
          const line = yield* Script.plan(Script.make([]), restless(name), start, seed === undefined ? {} : { seed })
          return (yield* line.at(700)).x
        })
      const first = yield* drawn("ann", "one")
      expect(yield* drawn("ann", "one")).toBe(first)
      expect(yield* drawn("ann")).toBe(yield* drawn("ann"))
      const others = [first, yield* drawn("ann", "two"), yield* drawn("ann"), yield* drawn("bob", "one")]
      expect(Array.dedupe(others).length).toBe(4)
    }).pipe(at10))
})

layer(Page.layerOf(page))("an actor on another's line", (it) => {
  const rider = walker(through([{ share: 1, length: 300 }]))
  const groundAt = <R>(actor: Script.Actor<typeof start, Script.Fact, R>, ms: number) =>
    actor.ground === undefined ? Effect.undefined : actor.ground.at(Duration.millis(ms))

  it.effect("stands on a page that goes up by as much as it is scrolled", () =>
    Effect.gen(function*() {
      const scroll = yield* Script.plan(Script.make([]), View.scroller(), 130)
      expect(yield* groundAt(Script.riding(rider, scroll), 0)).toEqual({ x: 0, y: -130 })
      expect(yield* groundAt(rider, 0)).toBeUndefined()
    }).pipe(at10))

  it.effect("stands where the other's state puts it at each time, given first or last", () =>
    Effect.gen(function*() {
      // Half way to `near`, at (100, 20), after 150 ms.
      const raft = yield* Script.plan(Script.make([Script.at(300, to("near"))]), rider, start)
      const deck = ({ x, y }: typeof start) => ({ x: x + 1, y: y * 3 })
      expect(yield* groundAt(Script.riding(rider, raft, deck), 150)).toEqual({ x: 51, y: 30 })
      const last = Script.riding(raft, deck)(rider)
      expect(yield* groundAt(last, 300)).toEqual({ x: 101, y: 60 })
      expect([last.name, last.manner]).toEqual([rider.name, rider.manner])
    }).pipe(at10))
})

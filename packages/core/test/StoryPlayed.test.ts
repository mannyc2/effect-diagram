/** How a story is played and kept: when each entry comes in and how long it rests, what it is drawn with, what is said of it,
 * and what its data form holds. A board here is a list of words, and every time is added up by hand. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Story from "@effect-diagram/core/Story"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Curve from "@effect-diagram/morph/Curve"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { sceneOf, word } from "./drawables.ts"
import { measured } from "./fixtures.ts"

const isSpec = Schema.is(Story.SpecSchema)

const Board = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  items: Schema.optionalKey(Part.collection(Schema.Struct({ id: Part.Id }), { role: "node" }))
})
type Board = typeof Board.Type

/** A type that lists its items, 20 px one under another; and each attempt at a drawing it was given. */
const boards = () => {
  const attempts: Array<Diagram.DrawAttempt> = []
  const type = Diagram.make(Board, {
    name: "board",
    drawing: ({ items = [] }, attempt) =>
      Effect.sync(() => {
        attempts.push(attempt)
        return sceneOf(...Array.map(items, ({ id }, i) => word(`items/${id}`, { y: 20 * i + 20 })))
      }),
    lint: [
      ({ items = [] }) => Array.map(items.slice(2), ({ id }) => Problem.make("too-large", `/items/${id}`, "a third"))
    ],
    guide: { use: "Lists.", avoid: "Trees.", example: {} }
  })
  return { attempts, type }
}
const { type } = boards()
const list = (...ids: ReadonlyArray<string>): Board => ({ items: Array.map(ids, (id) => ({ id })) })
const and = (id: string) => ({ items = [] }: Board): Board => ({ items: [...items, { id }] })
const idsOf = ({ items = [] }: Board) => Array.map(items, (i) => i.id)
const entriesOf = <M, E>(story: Story.Story<M, E>) => story.entries

describe("what an entry starts from", () => {
  it("is the base for a scenario, the last step for a step whatever stands between, and nothing for a layer", () => {
    const story = Story.make(type, list("a"), { id: "start" }).pipe(
      Story.scenario("early", and("b")),
      Story.step("one", and("c")),
      Story.scenario("late", and("d")),
      Story.layer("aside", list("z")),
      Story.step("two", and("e"))
    )
    expect(Array.map(entriesOf(story), (e) => [e.id, e.kind, e.from, idsOf(e.model)])).toEqual([
      ["start", "base", undefined, ["a"]],
      ["early", "scenario", "start", ["a", "b"]],
      ["one", "step", "start", ["a", "c"]],
      ["late", "scenario", "start", ["a", "d"]],
      ["aside", "layer", undefined, ["z"]],
      ["two", "step", "one", ["a", "c", "e"]]
    ])
    expect(Array.map(entriesOf(story), (e) => e.patch.length)).toEqual([0, 1, 1, 1, 0, 1])
  })

  it("is the model as it was after a step whose patch does not apply", () => {
    const refused = [{ op: "remove", path: "/items/nobody" }] as const
    const story = Story.make(type, list("a")).pipe(Story.step("bad", refused), Story.step("next", and("b")))
    const [, bad, next] = story.entries
    expect([bad?.model, bad?.patch, bad?.refused, bad?.problems.length]).toEqual([list("a"), [], refused, 1])
    expect([next?.from, next?.model, next?.refused]).toEqual(["bad", list("a", "b"), undefined])
  })

  it("is found by its id, and none where there is no such entry", () => {
    const story = Story.make(type, list("a")).pipe(Story.step("one", and("b")))
    expect(Option.map(Story.entry(story, "one"), (e) => e.model)).toEqual(Option.some(list("a", "b")))
    expect(Story.entry(story, "two")).toEqual(Option.none())
  })
})

describe("a story", () => {
  it("is told from any other value, a spread of it too", () => {
    const story = Story.make(type, list("a"))
    const others = [undefined, null, "story", { ...story, [Story.TypeId]: "other" }, type]
    expect(Array.map([story, { ...story }, ...others], Story.isStory)).toEqual([
      true,
      true,
      ...Array.map(others, () => false)
    ])
  })

  it("rests 600 ms at each entry unless told", () => {
    expect(Story.HOLD).toBe(600)
  })
})

describe("when each entry of a story comes in", () => {
  /** The time each entry's label is at and the end, in ms: the moves take 0, 200 (none given) and 300 ms. */
  const times = (own: { readonly base?: Duration.Input; readonly one?: Duration.Input }, hold?: Duration.Input) => {
    const { base, one } = own
    const story = Story.make(type, list("a"), { hold: base, transition: { duration: 5000 } }).pipe(
      Story.step("one", and("b"), { hold: one }),
      Story.step("two", and("c"), { hold: 7, transition: { duration: "300 millis" } })
    )
    return Effect.map(Story.compile(story, { hold }), ({ timeline }) => [
      ...timeline.labels.values(),
      Duration.toMillis(timeline.duration)
    ])
  }
  const cases: ReadonlyArray<readonly [string, Parameters<typeof times>, ReadonlyArray<number>]> = [
    ["600 ms after the one before is in, the first at once", [{}], [0, 600, 1400, 1707]],
    ["the story's rest later, where it has one", [{}, 50], [0, 50, 300, 607]],
    ["the entry's own rest later, where that has one", [{ base: 40, one: "1 second" }, 50], [0, 40, 1240, 1547]],
    ["at once, where the one before does not rest", [{ base: 0, one: 0 }, 50], [0, 0, 200, 507]],
    ["the story's rest later, where an entry's has no end", [{ base: Infinity }, 50], [0, 50, 300, 607]],
    ["600 ms later, where the story's has no end", [{}, Duration.infinity], [0, 600, 1400, 1707]]
  ]
  for (const [name, given, expected] of cases) {
    it.effect(`is ${name}`, () =>
      Effect.provide(Effect.map(times(...given), (at) => expect(at).toEqual(expected)), measured))
  }
})

describe("what an entry is drawn with", () => {
  const edge = (px: number) => ({ metrics: { stroke: { edge: px } } })

  it.effect("is the look around the story, or the one given, under the entry's own; and the draw's other options", () =>
    Effect.gen(function*() {
      const { attempts, type } = boards()
      const story = Story.make(type, list("a")).pipe(Story.layer("own", list("b"), { look: edge(7) }))
      yield* Effect.provideService(Story.drawAll(story), Look.Current, Look.merge(Look.standard, edge(5)))
      yield* Story.drawAll(story, { look: Look.merge(Look.standard, edge(6)), width: 333 })
      expect(Array.map(attempts, (a) => [a.look.metrics.stroke.edge, a.width])).toEqual([
        [5, Look.standard.metrics.readingWidth],
        [7, Look.standard.metrics.readingWidth],
        [6, 333],
        [7, 333]
      ])
    }).pipe(Effect.provide(measured)))

  it.effect("fails the story where it cannot be drawn, by the drawing's own error", () =>
    Effect.gen(function*() {
      const error = new Solver.LayoutError({ reason: "Unresolved", node: "a", dimensions: [], owners: [] })
      const broken = Diagram.make(Board, { name: "broken", drawing: () => Effect.fail(error), guide: type.guide })
      expect(yield* Effect.flip(Story.compile(Story.make(broken, {})))).toBe(error)
    }).pipe(Effect.provide(measured)))
})

describe("what is said of a story", () => {
  it.effect("is each problem once, of adding its entries first and then of drawing them", () =>
    Effect.gen(function*() {
      // The third item is said wherever it is drawn; the fourth is another's.
      const story = Story.make(type, list("a", "b", "c")).pipe(
        Story.step("more", and("d")),
        Story.step("more", [{ op: "remove", path: "/items/nobody" }])
      )
      const { problems } = yield* Story.compile(story)
      expect(Array.map(problems, (p) => p.at)).toEqual(["/items/nobody", "", "/items/c", "/items/d"])
      expect([problems[1]?.code, problems[2]?.message]).toEqual(["duplicate-id", "a third"])
    }).pipe(Effect.provide(measured)))

  it.effect("is what its timeline shows too small to read, by the floor given", () =>
    Effect.gen(function*() {
      // Its words are 12 px.
      const story = Story.make(type, list("a"))
      const found = (minText?: number) => Effect.map(Story.compile(story, { minText }), ({ audit }) => audit.length > 0)
      expect([yield* found(13), yield* found(12)]).toEqual([true, false])
    }).pipe(Effect.provide(measured)))
})

describe("a story as data", () => {
  const curved = { duration: "1 second", curve: "ease-out" } as const
  const kept: ReadonlyArray<readonly [string, Story.EntryOptions, object]> = [
    ["nothing where it was given nothing", {}, {}],
    ["its rest in ms", { hold: "2 seconds" }, { hold: 2000 }],
    ["that it does not rest", { hold: 0 }, { hold: 0 }],
    ["no rest that has no end", { hold: Infinity }, {}],
    ["its move's length in ms and its curve's name", { transition: curved }, {
      transition: { duration: 1000, curve: "ease-out" }
    }],
    ["no curve that is made of code", { transition: { duration: 5, curve: Curve.custom((t) => t * t) } }, {
      transition: { duration: 5 }
    }],
    ["its look", { look: { metrics: { minText: 14 } } }, { look: { metrics: { minText: 14 } } }]
  ]
  for (const [name, options, data] of kept) {
    it(`keeps of an entry ${name}`, () => {
      const story = Story.make(type, list("a"), { id: "start", ...options }).pipe(
        Story.layer("l", list("b"), options),
        Story.scenario("s", [], options),
        Story.step("t", [], options)
      )
      const spec = Story.toSpec(story)
      expect(spec).toEqual({
        type: "board",
        base: { id: "start", model: list("a"), ...data },
        entries: [
          { _tag: "Layer", id: "l", model: list("b"), ...data },
          { _tag: "Scenario", id: "s", patch: [], ...data },
          { _tag: "Step", id: "t", patch: [], ...data }
        ]
      })
      expect(isSpec(spec)).toBe(true)
      expect(Result.map(Story.fromSpec(type, spec), Story.toSpec)).toEqual(Result.succeed(spec))
    })
  }

  const Dated = Diagram.make(Schema.Struct({ on: Schema.DateFromString }), {
    name: "dated",
    drawing: () => Effect.succeed(sceneOf()),
    guide: { use: "Days.", avoid: "Years.", example: { on: new Date(0) } }
  })
  it("has each model as its type writes it, and reads it back", () => {
    const first = "2026-01-02T00:00:00.000Z"
    const second = "2027-03-04T00:00:00.000Z"
    const story = Story.make(Dated, { on: new Date(first) }).pipe(Story.layer("later", { on: new Date(second) }))
    const spec = Story.toSpec(story)
    expect([spec.base.model, spec.entries]).toEqual([{ on: first }, [{
      _tag: "Layer",
      id: "later",
      model: { on: second }
    }]])
    const back = Result.getOrThrow(Story.fromSpec(Dated, spec))
    expect(Array.map(entriesOf(back), (e) => e.model.on.getTime())).toEqual([Date.parse(first), Date.parse(second)])
  })

  it("has a model that its type cannot write as it is", () => {
    const story = Story.make(Dated, { on: new Date(NaN) })
    expect(Story.toSpec(story).base.model).toBe(story.entries[0].model)
  })

  const layer = (id: string, model: unknown) => ({ _tag: "Layer", id, model }) as const
  const refused: ReadonlyArray<readonly [string, unknown, ReadonlyArray<ReturnType<typeof layer>>, string]> = [
    ["the base's model is none of its type's", { items: 5 }, [layer("l", { title: 6 })], "/items"],
    ["a layer's model is none, the first of them", {}, [
      layer("k", {}),
      layer("l", { title: 6 }),
      layer("m", { items: 5 })
    ], "/title"]
  ]
  for (const [name, model, entries, at] of refused) {
    it(`is refused where ${name}`, () => {
      const read = Story.fromSpec(type, { type: "board", base: { id: "base", model }, entries })
      expect(Result.match(read, { onSuccess: () => "", onFailure: (e) => e.message })).toContain(at)
    })
  }

  it("keeps the ids and rests it is read with, a patch that does not apply said by its entry", () => {
    const read = Result.getOrThrow(Story.fromSpec(type, {
      type: "board",
      base: { id: "start", model: list("a"), hold: 9 },
      entries: [{ _tag: "Step", id: "bad", patch: [{ op: "remove", path: "/items/nobody" }], hold: 8 }]
    }))
    expect(Array.map(entriesOf(read), (e) => [e.id, e.holdMs, e.problems.length])).toEqual([["start", 9, 0], [
      "bad",
      8,
      1
    ]])
  })
})

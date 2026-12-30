/**
 * `Diagram`'s streaming forms. `scenes` draws each model of a stream, cancels a stale layout within one slice and shows
 * provisional scenes in between; `prefixes` draws the complete parts of JSON text as it streams in.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { sceneOf, word } from "./drawables.ts"
import { measured } from "./fixtures.ts"
import { example, type Model, Model as ToyModel, options, Toy } from "./toy.ts"

/** Units a slow drawing counts before its scene: several slices. */
const N = 2_000_000
/** The slices each title's drawing has stepped. */
const stepped = new Map<string, number>()

/** A toy whose drawing counts to N, its scene the model's title; from halfway it peeks a scene "so far". */
const Slow = Diagram.make(ToyModel, {
  ...options,
  name: "slowToy",
  forms: [],
  drawing: (model) => {
    const title = model.title ?? ""
    const scene = (said: string) => ({ ...Scene.empty(100, 40), title: `${title}${said}` })
    return Kernel.cooperative<{ i: number; half?: Scene.Scene }, Scene.Scene>({
      init: () => ({ i: 0 }),
      step: (state, budget) => {
        stepped.set(title, (stepped.get(title) ?? 0) + 1)
        const k = Math.min(budget, N - state.i)
        state.i += k
        return { units: k, done: state.i >= N ? scene("") : undefined }
      },
      peek: (state) => (state.i >= N / 2 ? (state.half ??= scene(" so far")) : undefined)
    })
  }
})

const titles = (drawn: ReadonlyArray<Diagram.Drawn>) => Array.map(drawn, (d) => [d.scene.title, d.scene.provisional])

describe("Diagram.scenes", () => {
  it.effect("draws a model as draw does, and a stream's last model last", () =>
    Effect.gen(function*() {
      const other: Model = { ...example, title: "Other", nodes: example.nodes.slice(0, 2), edges: [] }
      expect(yield* Stream.runCollect(Diagram.scenes(Toy)(Stream.make(example)))).toEqual([
        yield* Diagram.draw(Toy, example)
      ])
      const both = yield* Stream.runCollect(Diagram.scenes(Toy)(Stream.make(example, other)))
      expect(both.at(-1)).toEqual(yield* Diagram.draw(Toy, other))
    }).pipe(Effect.provide(measured)))

  it.effect("shows the scene so far of a drawing that peeks, provisional, before its drawing", () =>
    Effect.gen(function*() {
      const drawn = yield* Stream.runCollect(Diagram.scenes(Slow)(Stream.make({ ...example, title: "one" })))
      expect(titles(drawn)).toEqual([["one so far", true], ["one", false]])
      expect(drawn[1]).toEqual(yield* Diagram.draw(Slow, { ...example, title: "one" }))
    }).pipe(Effect.provide(measured)))

  it.effect("cancels a stale layout within one slice, and does not draw its model", () =>
    Effect.gen(function*() {
      stepped.clear()
      const models = yield* Queue.unbounded<Model, Cause.Done>()
      const drawing = yield* Effect.forkChild(Stream.runCollect(Diagram.scenes(Slow)(Stream.fromQueue(models))))
      yield* Queue.offer(models, { ...example, title: "first" })
      while ((stepped.get("first") ?? 0) < 2) yield* Effect.yieldNow
      const at = stepped.get("first") ?? 0
      yield* Queue.offer(models, { ...example, title: "second" })
      yield* Queue.end(models)
      const drawn = yield* Fiber.join(drawing)
      expect((stepped.get("first") ?? 0) - at).toBeLessThanOrEqual(1)
      expect(titles(drawn)).toEqual([["second so far", true], ["second", false]])
    }).pipe(Effect.provide(measured)))
})

const write = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

describe("Diagram.prefixes", () => {
  it.effect("draws the complete parts of the text so far, salvaged, and the whole text as drawUnknown does", () =>
    Effect.gen(function*() {
      const text = yield* write(example)
      const cut = (yield* Effect.fromOption(String.indexOf(text, "{\"id\":\"review\""))) + 6
      const [drawn] = yield* Stream.runCollect(Diagram.prefixes(Toy)(Stream.make(String.slice(text, 0, cut))))
      expect(drawn?.problems[0]).toMatchObject({ code: "omitted", severity: "warning" })
      expect(Array.map(Scene.parts(drawn?.scene ?? Scene.empty(0, 0)), (p) => p.part)).toEqual(["nodes/draft"])
      const chunks = globalThis.Array.from(
        { length: 12 },
        (_, i) => String.slice(text, (i * text.length) / 12, ((i + 1) * text.length) / 12)
      )
      const streamed = yield* Stream.runCollect(Diagram.prefixes(Toy)(Stream.fromIterable(chunks)))
      expect(streamed.at(-1)).toEqual(yield* Diagram.drawUnknown(Toy, example))
      expect(Result.isSuccess(Diagram.check(Toy, example))).toBe(true)
    }).pipe(Effect.provide(measured)))

  it.effect("draws a text still being written as far as its last whole line", () =>
    Effect.gen(function*() {
      const drawn = yield* Stream.runCollect(Diagram.prefixes(Toy)(Stream.make("{\"title\":\"One\\nTwo\\nThr")))
      expect(Array.map(drawn, ({ model }) => model.title)).toEqual(["One\nTwo\n"])
      expect(drawn[0]?.problems[0]).toMatchObject({ code: "omitted", severity: "warning" })
    }).pipe(Effect.provide(measured)))
})

/** A list of items, each a word, whose lint says how many there are, and which shows itself once before it is drawn. */
const List = Diagram.make(
  Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    items: Schema.optionalKey(Part.collection(
      Schema.Struct({ id: Part.Id, text: Schema.optionalKey(Schema.String) }),
      { role: "node", label: "text" }
    ))
  }),
  {
    name: "list",
    drawing: ({ items = [] }) =>
      Effect.succeed(sceneOf(...Array.map(items, ({ id }, i) => word(`items/${id}`, { y: 20 * i + 20 })))),
    lint: [({ items = [] }) => (items.length < 3 ? [] : [Problem.make("too-large", "/items", "three and more")])],
    guide: { use: "Lists.", avoid: "Trees.", example: {} }
  }
)
const said = (problems: ReadonlyArray<Problem.Problem>) => Array.map(problems, (p) => `${p.code} ${p.at}`)

describe("a text that comes piece by piece", () => {
  /** What each piece of a text has drawn, the next piece coming once that is done. */
  const afterEach = (pieces: ReadonlyArray<string>) =>
    Effect.gen(function*() {
      const text = yield* Queue.unbounded<string, Cause.Done>()
      let drawn: Array<readonly [object, string]> = []
      const reading = yield* Effect.forkChild(
        Stream.runForEach(Diagram.prefixes(List)(Stream.fromQueue(text)), ({ model, problems }) =>
          Effect.sync(() => drawn.push([model, Array.join(said(problems), ", ")])))
      )
      const each: Array<typeof drawn> = []
      for (const piece of pieces) {
        drawn = []
        each.push(drawn)
        yield* Queue.offer(text, piece)
        // Far more turns than a drawing that waits for nothing takes.
        for (let turn = 0; turn < 60; turn++) {
          yield* Effect.yieldNow
        }
      }
      yield* Queue.end(text)
      yield* Fiber.join(reading)
      return each
    }).pipe(Effect.provide(measured))
  const a = { id: "a" }
  const b = { id: "b", text: "Bee" }

  it.effect("is drawn once a part of it is whole, and not again while one is half written", () =>
    Effect.gen(function*() {
      const pieces = ["{\"title\":\"Li", "st\",\"items\":[{\"id\":\"a\"},{\"id\":\"b\",\"te", "xt\":\"B", "ee\"}]", "}"]
      const list = { title: "List", items: [a, b] }
      expect(yield* afterEach(pieces)).toEqual([
        [[{}, "omitted "]],
        [[{ title: "List", items: [a] }, "omitted "]],
        [],
        [[list, "omitted "]],
        // Whole, it is the same list with nothing left out.
        [[list, ""]]
      ])
    }))

  it.effect("is read from its first brace, and what stands round it is said to be left out", () =>
    Effect.gen(function*() {
      const pieces = ["Here it is:", " {\"items\":[{\"id\":\"a\"}]", "}", " Anything else?"]
      expect(yield* afterEach(pieces)).toEqual([[], [[{ items: [a] }, "omitted "]], [], []])
    }))

  it.effect("stays as it last read where it reads no further, however it goes on", () =>
    Effect.gen(function*() {
      const pieces = ["{\"items\":[{\"id\":\"a\"}]", ",\"title\":oops,", "\"items\":[]}"]
      expect(yield* afterEach(pieces)).toEqual([[[{ items: [a] }, "omitted "]], [[{ items: [a] }, "syntax "]], []])
    }))

  it.effect("is salvaged within the budget; what the text left out is said first, then what salvage did, then the drawing", () =>
    Effect.gen(function*() {
      const input = { items: [{ id: "a", hue: 1 }, { id: "b" }, { id: "c" }, { id: "d" }] }
      const budget = { ...Kernel.limits(), maxParts: 3 }
      const text = String.slice(yield* write(input), 0, -1)
      const [[read] = []] = yield* Effect.provideService(afterEach([text]), Kernel.Budget, budget)
      const { model, problems } = Diagram.salvage(List, input, { budget })
      expect([model.items?.length, problems.length]).toEqual([3, 2])
      expect(read).toEqual([model, Array.join(["omitted ", ...said(problems), "too-large /items"], ", ")])
    }))
})

describe("a drawing that shows itself on its way", () => {
  /** A type that shows what it is given to, in turn, and then its last scene. */
  const showing = (...shown: ReadonlyArray<unknown>) =>
    Diagram.make(List.schema, {
      name: "showing",
      drawing: () =>
        Effect.gen(function*() {
          const show = yield* Kernel.Provisional
          for (const it of shown) show?.(it)
          return Scene.empty(30, 9)
        }),
      describe: () => "Shown.",
      guide: List.guide
    })

  it.effect("is each scene it shows, named as the drawing is, and nothing else it shows", () =>
    Effect.gen(function*() {
      const type = showing({ width: 5 }, Scene.empty(10, 9), "text", Scene.empty(20, 9))
      const drawn = yield* Stream.runCollect(Diagram.scenes(type)(Stream.make({ title: "T" })))
      expect(Array.map(drawn, ({ model, scene: s }) => [s.width, s.provisional, s.type, s.title, s.description, model]))
        .toEqual(
          Array.map(
            [[10, true], [20, true], [30, false]] as const,
            ([width, on]) => [width, on, "showing", "T", "Shown.", { title: "T" }]
          )
        )
    }).pipe(Effect.provide(measured)))

  it.effect("says of each scene of a text half written what the text left out", () =>
    Effect.gen(function*() {
      const drawn = yield* Stream.runCollect(
        Diagram.prefixes(showing(Scene.empty(10, 9)))(Stream.make("{\"title\":\"T\""))
      )
      expect(Array.map(drawn, (d) => [d.scene.width, said(d.problems)])).toEqual([[10, ["omitted "]], [30, [
        "omitted "
      ]]])
    }).pipe(Effect.provide(measured)))
})

describe("a stream of models", () => {
  it.effect("is drawn with the draw's options, one that fails to draw as an empty scene that says so", () =>
    Effect.gen(function*() {
      const broken = Diagram.make(List.schema, { name: "list", drawing: () => Effect.die("no"), guide: List.guide })
      const options = { width: 333 }
      const [fitted] = yield* Stream.runCollect(Diagram.scenes(List)(Stream.make({}), options))
      const [failed] = yield* Stream.runCollect(Diagram.scenes(broken)(Stream.make({}), options))
      expect([fitted?.scene.fit.given, fitted?.problems]).toEqual([333, []])
      expect([failed?.scene.width, said(failed?.problems ?? [])]).toEqual([333, ["omitted "]])
    }).pipe(Effect.provide(measured)))

  it.effect("fails as the models do, and as the text does", () =>
    Effect.gen(function*() {
      const scenes = Diagram.scenes(List)(Stream.fail("no models"))
      expect(yield* Effect.flip(Stream.runCollect(scenes))).toBe("no models")
      expect(yield* Effect.flip(Stream.runCollect(Diagram.prefixes(List)(Stream.fail("no text"))))).toBe("no text")
    }).pipe(Effect.provide(measured)))
})

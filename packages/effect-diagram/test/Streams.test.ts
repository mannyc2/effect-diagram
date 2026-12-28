/**
 * Step 5: Diagram's streaming forms. `scenes` draws each model of a stream, cancels a stale layout within one slice
 * and shows provisional scenes in between; `prefixes` draws the complete parts of JSON text as it streams in
 * (`Data.partialJson` reads it; its own tests are in `doc`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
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
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("shows the scene so far of a drawing that peeks, provisional, before its drawing", () =>
    Effect.gen(function*() {
      const drawn = yield* Stream.runCollect(Diagram.scenes(Slow)(Stream.make({ ...example, title: "one" })))
      expect(titles(drawn)).toEqual([["one so far", true], ["one", false]])
      expect(drawn[1]).toEqual(yield* Diagram.draw(Slow, { ...example, title: "one" }))
    }).pipe(Effect.provide(Testing.fixedText())))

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
    }).pipe(Effect.provide(Testing.fixedText())))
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
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("draws a text still being written as far as its last whole line", () =>
    Effect.gen(function*() {
      const drawn = yield* Stream.runCollect(Diagram.prefixes(Toy)(Stream.make("{\"title\":\"One\\nTwo\\nThr")))
      expect(Array.map(drawn, ({ model }) => model.title)).toEqual(["One\nTwo\n"])
      expect(drawn[0]?.problems[0]).toMatchObject({ code: "omitted", severity: "warning" })
    }).pipe(Effect.provide(Testing.fixedText())))
})

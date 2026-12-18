/** `Text.layerTables` keeps what it prepared: a list of fonts loads once, however often and however many at once ask. */
import { describe, expect, it } from "@effect/vitest"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"

const brand: Text.Font = { family: "Brand", size: 14, weight: 500 }
const mono: Text.Font = { family: "Mono", size: 12 }

/** `layerTables` over fonts that answer with `table`, and every font they were asked for, in order. */
const over = (table: (font: Text.Font) => Effect.Effect<Text.Table, Text.FontError>) => {
  const asked: Array<Text.Font> = []
  const fonts = Text.Fonts.of({
    table: (font) => Effect.suspend(() => (asked.push(font), table(font))),
    inline: Effect.succeed
  })
  return { asked, layer: Text.layerTables.pipe(Layer.provide(Layer.succeed(Text.Fonts, fonts))) }
}
const builtin = () => Effect.succeed(Text.builtin)
const prepare = (list: ReadonlyArray<Text.Font>) => Effect.flatMap(Text.TextMetrics, (m) => m.prepare(list))

describe("Text.layerTables keeps what it prepared", () => {
  it.effect("the same fonts load once, whatever the families' order or the repeats", () => {
    const { asked, layer } = over(builtin)
    return Effect.gen(function*() {
      const first = yield* prepare([brand, mono])
      expect(yield* prepare([brand, mono])).toBe(first)
      expect(yield* prepare([mono, brand])).toBe(first)
      expect(yield* prepare([mono, brand, mono, { ...brand, size: 20 }])).toBe(first)
      expect(asked).toEqual([brand, mono])
    }).pipe(Effect.provide(layer))
  })

  it.effect("fonts that differ in any field, or whose names hold the key's own marks, load apart", () => {
    const { asked, layer } = over(builtin)
    const lists: ReadonlyArray<ReadonlyArray<Text.Font>> = [
      [],
      [brand],
      [{ ...brand, size: 15 }],
      [{ ...brand, weight: 600 }],
      [{ ...brand, style: "italic" }],
      [{ ...brand, lineHeight: 1.5 }],
      [{ ...brand, src: "" }],
      [{ ...brand, src: "brand.ttf" }],
      [{ family: "A", size: 1 }, { family: "B", size: 1 }],
      [{ family: "A:1::::|1:B", size: 1 }]
    ]
    return Effect.gen(function*() {
      const all = yield* Effect.forEach(lists, prepare, { concurrency: 1 })
      expect(new Set(all).size).toBe(lists.length)
      expect(asked).toEqual(Array.flatten(lists))
    }).pipe(Effect.provide(layer))
  })

  it.effect("draws that ask at once share one load", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const { asked, layer } = over(() => Effect.as(Deferred.await(gate), Text.builtin))
      yield* Effect.gen(function*() {
        const all = yield* Effect.forkChild(
          Effect.all(Array.makeBy(10, () => prepare([brand, mono])), { concurrency: 10 })
        )
        yield* Effect.yieldNow
        yield* Deferred.succeed(gate, undefined)
        const measures = yield* Fiber.join(all)
        expect(new Set(measures).size).toBe(1)
        expect(asked).toEqual([brand, mono])
      }).pipe(Effect.provide(layer))
    }))

  it.effect("one draw interrupted leaves the load to the others that wait for it", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const { asked, layer } = over(() => Effect.as(Deferred.await(gate), Text.builtin))
      yield* Effect.gen(function*() {
        const left = yield* Effect.forkChild(prepare([brand]), { startImmediately: true })
        const stays = yield* Effect.forkChild(prepare([brand]), { startImmediately: true })
        yield* Fiber.interrupt(left)
        yield* Deferred.succeed(gate, undefined)
        expect((yield* Fiber.join(stays))({ text: "a", font: brand }).width).toBeGreaterThan(0)
        expect(asked).toEqual([brand])
      }).pipe(Effect.provide(layer))
    }))

  it.effect("a load that fails is not kept: the next draw tries again, and keeps what it gets", () => {
    let fails = 2
    const failure = new Text.FontError({ family: "Brand", reason: "offline" })
    const { asked, layer } = over(() =>
      Effect.suspend(() => fails-- > 0 ? Effect.fail(failure) : Effect.succeed(Text.builtin))
    )
    return Effect.gen(function*() {
      expect(yield* Effect.flip(prepare([brand]))).toBe(failure)
      expect(yield* Effect.flip(prepare([brand]))).toBe(failure)
      const measure = yield* prepare([brand])
      expect(yield* prepare([brand])).toBe(measure)
      expect(asked).toHaveLength(3)
    }).pipe(Effect.provide(layer))
  })

  it.effect("keeps 64 lists, the least recently used the first to go", () => {
    const { asked, layer } = over(builtin)
    const sized = (size: number) => prepare([{ ...brand, size }])
    return Effect.gen(function*() {
      yield* Effect.forEach(Array.range(1, 64), sized, { concurrency: 1 })
      yield* sized(1)
      expect(asked).toHaveLength(64)
      // The 65th list takes the place of size 2, unused the longest; size 1 was used since.
      yield* sized(65)
      yield* sized(1)
      expect(asked).toHaveLength(65)
      yield* sized(2)
      expect(Array.map(asked, (f) => f.size)).toEqual([...Array.range(1, 65), 2])
    }).pipe(Effect.provide(layer))
  })

  it.effect("prepares without a pause from tables at hand, kept or not, so a draw can run synchronously", () => {
    const { layer } = over(builtin)
    return Effect.gen(function*() {
      const twice = yield* Effect.forkChild(Effect.andThen(prepare([brand, mono]), prepare([brand, mono])), {
        startImmediately: true
      })
      expect(twice.pollUnsafe()?._tag).toBe("Success")
    }).pipe(Effect.provide(layer))
  })
})

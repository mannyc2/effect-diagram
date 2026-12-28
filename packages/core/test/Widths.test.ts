/** Where a drawing's form changes with its width: `Fit.boundaries`, which finds the widths, `Diagram.responsive`, which draws
 * from each, and `Diagram.atWidths`, which draws at every one it is told. A drawing says how wide it is, so each change and
 * each width asked on the way is worked out by hand. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Fit from "@effect-diagram/core/Fit"
import * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { words } from "./attempts.ts"
import { measured } from "./fixtures.ts"

/** Two forms, neither drawn tighter: one as it is, and one that asks for the engine `x`. */
const forms = [{ name: "wide", tight: false }, { name: "narrow", settings: () => ({ engine: "x" }) }] as const
interface Span {
  readonly min: number
  readonly max: number
}

describe("Fit.boundaries", () => {
  /** The widths asked, in turn, and what is found, where a drawing `wide` px wide gives way to one of 100. */
  const found = (wide: number, range: Span & { readonly step?: number }) => {
    const asked: Array<number> = []
    const draw = (_: unknown, { engine }: Layout.Settings, width: number | undefined) =>
      Effect.sync(() => {
        if (engine === undefined && width !== undefined) asked.push(width)
        return words(engine === undefined ? wide : 100, 12)
      })
    return Effect.map(Fit.boundaries(draw, forms, {}, {}, range), (ranges) => ({ asked, ranges }))
  }
  const narrow = (from: number) => ({ from, form: "narrow" })
  const wide = (from: number) => ({ from, form: "wide" })

  type Case = readonly [string, number, Parameters<typeof found>[1], ReadonlyArray<number>, ReadonlyArray<object>]
  const cases: ReadonlyArray<Case> = [
    ["asks the ends, then each middle once, until a step holds the change", 870, { min: 800, max: 1000, step: 25 }, [
      800,
      1000,
      900,
      850,
      875
    ], [narrow(800), wide(875)]],
    ["steps by 8 px unless told", 805, { min: 800, max: 816 }, [800, 816, 808], [narrow(800), wide(808)]],
    ["steps by 8 px where it is told no number", 805, { min: 800, max: 816, step: Infinity }, [800, 816, 808], [
      narrow(800),
      wide(808)
    ]],
    ["steps by no less than 1 px, which finds the width itself", 805, { min: 800, max: 808, step: 0 }, [
      800,
      808,
      804,
      806,
      805
    ], [narrow(800), wide(805)]],
    ["asks the ends alone where the form is the same", 700, { min: 800, max: 1000 }, [800, 1000], [wide(800)]],
    ["asks once where the ends are one", 700, { min: 800, max: 800 }, [800], [wide(800)]],
    ["asks nothing where the ends are the wrong way round", 700, { min: 801, max: 800 }, [], []],
    ["asks nothing where an end is no number", 700, { min: 800, max: Infinity }, [], []]
  ]
  for (const [name, needed, range, asked, ranges] of cases) {
    it.effect(name, () => Effect.map(found(needed, range), (got) => expect(got).toEqual({ asked, ranges })))
  }

  it.effect("keeps a form over the widths where a drawing runs past its budget", () =>
    Effect.gen(function*() {
      const past = Kernel.cooperative<null, Scene.Scene>({ init: () => null, step: (_, units) => ({ units }) })
      const draw = (_: unknown, { engine }: Layout.Settings, width = 0) =>
        width > 860 && width < 890 ? past : Effect.succeed(words(engine === undefined ? 870 : 100, 12))
      const ranges = yield* Fit.boundaries(draw, forms, {}, {}, { min: 800, max: 1000, step: 25 })
      // Of 800, 1000, 900, 850 and 875 the last has no drawing: narrow from 800 until a drawing is wide.
      expect(ranges).toEqual([narrow(800), wide(900)])
    }).pipe(Effect.provideService(Kernel.Budget, { ...Kernel.limits(), maxUnits: 40 })))

  it.effect("fails as the drawing does where an engine cannot place it", () =>
    Effect.gen(function*() {
      const error = new Solver.LayoutError({ reason: "Cycle", node: "a", dimensions: [], owners: [] })
      const failed = Fit.boundaries(() => Effect.fail(error), forms, {}, {}, { min: 1, max: 2 })
      expect(yield* Effect.flip(failed)).toBe(error)
    }))
})

const Page = Schema.Struct({ title: Schema.optionalKey(Schema.String) })
type Page = typeof Page.Type

/** A type 870 wide in its first form and 100 in its second, which throws over `most`; and each width it was drawn at. */
const paged = (most = Infinity) => {
  const asked: Array<number | undefined> = []
  const type = Diagram.make(Page, {
    name: "page",
    forms,
    drawing: (_, { settings, width = 0 }) =>
      Effect.sync(() => {
        if (settings.engine === undefined) asked.push(width)
        if (width > most) throw new Error("too wide")
        return words(settings.engine === undefined ? 870 : 100, 12)
      }),
    guide: { use: "Pages.", avoid: "Books.", example: {} }
  })
  return { asked, type }
}
const heard = (drawn: ReadonlyArray<Diagram.Ranged<Page>>) =>
  Array.map(drawn, (d) => [d.from, d.form, d.scene.width, Array.map(d.problems, (p) => p.code)])

describe("Diagram.responsive", () => {
  const changed = ["form-changed"]

  it.effect("draws from each width where the form changes, each width fitted once and none drawn again", () =>
    Effect.gen(function*() {
      const { asked, type } = paged()
      const drawn = yield* Diagram.responsive(type, { title: "T" }, { min: 800, max: 1000 })
      expect(asked).toEqual([800, 1000, 900, 850, 875, 863, 869])
      expect(heard(drawn)).toEqual([[800, "narrow", 100, changed], [875, "wide", 870, []]])
      expect(Array.map(drawn, (d) => [d.model, d.scene.title, d.scene.fit.given]))
        .toEqual([[{ title: "T" }, "T", 800], [{ title: "T" }, "T", 875]])
    }).pipe(Effect.provide(measured)))

  it.effect("draws from a width that cannot be fitted as drawTotal does, saying why", () =>
    Effect.gen(function*() {
      const { type } = paged(900)
      const drawn = yield* type.pipe(Diagram.responsive({}, { min: 800, max: 1000 }))
      expect(heard(drawn)).toEqual([
        [800, "narrow", 100, changed],
        [875, "wide", 870, []],
        // Of 900, 1000, 950, 925, 913 and 907 the first alone is drawn.
        [907, "as-is", 907, ["omitted"]]
      ])
      expect(drawn[2]?.problems[0]?.message).toBe("the page drawing threw: too wide")
    }).pipe(Effect.provide(measured)))

  it.effect("fits by the draw's own settings and floor, the ones of the model under them", () =>
    Effect.gen(function*() {
      const { type } = paged()
      const all = yield* Diagram.responsive(type, {}, { min: 800, max: 1000, layout: { engine: "x" } })
      expect(heard(all)).toEqual([[800, "wide", 100, []]])
      // Words of 12 px may be drawn at 11, so what is 870 wide fits from 797.5.
      const small = yield* Diagram.responsive(type, {}, { min: 780, max: 800, minText: 11 })
      expect(heard(small)).toEqual([[780, "narrow", 100, changed], [800, "wide", 870, []]])
      expect(small[1]?.scene.fit.scale).toBeCloseTo(800 / 870, 9)
    }).pipe(Effect.provide(measured)))
})

describe("Diagram.atWidths", () => {
  it.effect("draws at each width in turn, the same one twice too, and never fails", () =>
    Effect.gen(function*() {
      const { type } = paged(900)
      const widths = Stream.make(880, 300, 901, 300)
      const drawn = yield* Stream.runCollect(Diagram.atWidths(type, {}, widths, { layout: { direction: "TB" } }))
      expect(Array.map(drawn, (d) => [d.scene.fit.given, d.form, d.problems[0]?.code])).toEqual([
        [880, "wide", undefined],
        [300, "narrow", "form-changed"],
        [undefined, "as-is", "omitted"],
        [300, "narrow", "form-changed"]
      ])
      const piped = yield* Stream.runCollect(type.pipe(Diagram.atWidths({}, Stream.make(880))))
      expect(Array.map(piped, (d) => d.scene.fit.given)).toEqual([880])
    }).pipe(Effect.provide(measured)))

  it.effect("draws no more where the widths fail, and fails as they do", () =>
    Effect.gen(function*() {
      const { asked, type } = paged()
      const widths = Stream.concat(Stream.make(880), Stream.fail("no more"))
      expect(yield* Effect.flip(Stream.runCollect(Diagram.atWidths(type, {}, widths)))).toBe("no more")
      expect(asked).toEqual([880])
    }).pipe(Effect.provide(measured)))
})

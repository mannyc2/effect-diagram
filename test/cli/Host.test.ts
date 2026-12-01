// A host's choices reach a drawing through Effect's Context (REWRITE.md at f57f40e5a, step 5, call 2), as Effect's own clock does: a
// font provided as `Font.Current` is the one `Drawer.make` measures with, read once, and with none provided a drawer
// measures by Geist's table. Icons, formulas and pictures are the host's the same way (`Drawer.Icons`, `Drawer.Math`,
// `Drawer.Images`), drawn as a type's own draw draws them given. A drawer is kept per context, so one context gives one
// drawer, and the default drawer is the empty context's. A drawer kept as a Reference's default would be made once and
// never see a font provided after it, which is why a drawer is never a Reference: the last test shows the trap.
import { describe, expect, it } from "@effect/vitest"
import { Context, Effect, Result } from "effect"
import { RpcTest } from "effect/rpc"
import { Drawer, Figure, Font, Format, Limits, type Mark } from "effect-diagram"
import { Diagrams, Handlers, Served } from "effect-diagram/cli/mcp"
import { TestFont } from "effect-diagram/testing"
import { Flowchart, Pie } from "effect-diagram/types"
import * as Layered from "effect-diagram/layered"
import { digest } from "../digest.ts"

const pets = Pie.make({ title: "Pets", slices: [{ label: "Dogs", value: 1 }, { label: "Cats", value: 2 }] })
const pie = Figure.make(Pie.type)
const TEN = TestFont.fixed(10)

/** How wide the legend writes each slice's label: 40 for "Dogs" at 10 a letter. */
const legend = (picture: Mark.Picture): ReadonlyArray<number | undefined> =>
  picture.marks.filter((mark) => mark.role === "legend").map((mark) => mark.words?.width)

const GEIST = legend(Pie.type.draw(pets))

describe("a host's font", () => {
  it("is Geist's where none is given, by the type's own fallback", () => {
    expect(GEIST).not.toEqual([40, 40])
    expect(legend(Drawer.DEFAULT.draw(pie, pets))).toEqual(GEIST)
    expect(legend(Figure.draw(pie, pets))).toEqual(GEIST)
  })

  it.effect("is the one a drawer made where it's provided measures with, in its picture, its stages and its check", () =>
    Effect.gen(function*() {
      const drawer = yield* Drawer.make
      expect(legend(drawer.draw(pie, pets))).toEqual([40, 40])
      const staged = Result.getOrThrow(drawer.stages(pie, pets))
      expect(legend(staged.paint)).toEqual([40, 40])
      expect(drawer.check(pie, pets)).toEqual([])
      // The default drawer reads no context, so a font provided around it changes nothing.
      expect(legend(Drawer.DEFAULT.draw(pie, pets))).toEqual(GEIST)
    }).pipe(Effect.provideService(Font.Current, TEN)))

  it("is the one a drawer of options measures with", () => {
    expect(legend(Drawer.fromOptions({ font: TEN }).draw(pie, pets))).toEqual([40, 40])
    expect(legend(Drawer.fromOptions({}).draw(pie, pets))).toEqual(GEIST)
  })

  it.effect("is the one a text rendered where it's provided measures with", () =>
    Effect.gen(function*() {
      const text = `pie title Pets\n  "Dogs" : 1\n  "Cats" : 2`
      const rendered = yield* Format.render({ text, format: "mermaid" })
      expect(legend(rendered.picture)).toEqual([40, 40])
      const plain = yield* Format.render({ text, format: "mermaid" }).pipe(Effect.provideService(Font.Current, Font.geist))
      expect(legend(plain.picture)).toEqual(GEIST)
    }).pipe(Effect.provide(Served), Effect.provideService(Font.Current, TEN)))

  it.effect("is the one the contract's handlers measure with, read when their layer is built", () =>
    Effect.gen(function*() {
      const ask = yield* RpcTest.makeClient(Diagrams, { flatten: true })
      const answer = yield* ask("marks", { text: `pie title Pets\n  "Dogs" : 1\n  "Cats" : 2`, format: "mermaid" })
      expect((answer.marks ?? []).filter((mark) => mark.role === "legend").map((mark) => mark.box.width)).toEqual([40, 40])
    }).pipe(Effect.scoped, Effect.provide(Handlers), Effect.provideService(Font.Current, TEN)))
})

/** A flowchart with an icon, a formula and a picture, each drawn only where a host gives what draws it. */
const ICONED = `flowchart LR\n  A["fa:fa-user Alice"] --> B["Costs $$x^2$$"]\n  B --> C@{ img: "https://example.com/a.png", label: "A picture" }`
const icons = (name: string) => (name === "fa:fa-user" ? { path: "M0 0h24v24H0z" } : undefined)
const math = (tex: string) => (tex === "x^2" ? { svg: "<g/>", width: 30, height: 12 } : undefined)

describe("a host's icons, formulas and pictures", () => {
  it.effect("are what `Drawer.Icons`, `Drawer.Math` and `Drawer.Images` provide, drawn as a type's own draw draws them given", () =>
    Effect.gen(function*() {
      const [entry] = (yield* Format.read({ text: ICONED, format: "mermaid" })).entries
      const model = entry?.model
      const flowchart = Figure.make(Flowchart.type)
      const given = Flowchart.type.draw(model as Flowchart.Model, { icons, math, images: false })
      expect(given.marks.some((mark) => mark.words?.lines.some((line) => line.runs.some((run) => run.inline !== undefined)))).toBe(true)
      expect(digest(given)).not.toBe(digest(Flowchart.type.draw(model as Flowchart.Model)))
      const drawn = (yield* Drawer.make).draw(flowchart, model as Flowchart.Model)
      expect(digest(drawn)).toBe(digest(given))
      expect(digest(Drawer.fromOptions({ icons, math, images: false }).draw(flowchart, model as Flowchart.Model))).toBe(digest(given))
      const rendered = yield* Format.render({ text: ICONED, format: "mermaid" })
      expect(digest(rendered.picture)).toBe(digest(given))
      // With none provided, the drawer draws as the type does with none given.
      expect(digest(Drawer.DEFAULT.draw(flowchart, model as Flowchart.Model))).toBe(digest(Flowchart.type.draw(model as Flowchart.Model)))
    }).pipe(
      Effect.provide(Served),
      Effect.provideService(Drawer.Icons, icons),
      Effect.provideService(Drawer.Math, math),
      Effect.provideService(Drawer.Images, false)
    ))

  it("are each left out where only that one isn't provided", () => {
    const model = Flowchart.make({ title: "Alice", nodes: { a: { label: "fa:fa-user Alice $$x^2$$" } }, edges: [] })
    const drawer = Drawer.fromContext(Context.make(Drawer.Math, math))
    expect(digest(drawer.draw(Figure.make(Flowchart.type), model))).toBe(digest(Flowchart.type.draw(model, { math })))
    expect(digest(drawer.draw(Figure.make(Flowchart.type), model))).not.toBe(digest(Flowchart.type.draw(model, { icons })))
  })
})

const CHAIN = Flowchart.make({
  title: "A chain",
  layout: { type: "flow", direction: "right" },
  nodes: { first: { label: "First" }, second: { label: "Second" }, third: { label: "Third" } },
  edges: [{ from: "first", to: "second" }, { from: "second", to: "third" }]
})
const DOWN = Layered.algorithm({ direction: "down" })

describe("a host's layouts", () => {
  it.effect("place each type they name by its own, drawn as the type's own draw draws an `algorithm` given", () =>
    Effect.gen(function*() {
      const given = Flowchart.type.draw(CHAIN, { algorithm: DOWN })
      expect(digest(given)).not.toBe(digest(Flowchart.type.draw(CHAIN)))
      const flowchart = Figure.make(Flowchart.type)
      expect(digest((yield* Drawer.make).draw(flowchart, CHAIN))).toBe(digest(given))
      expect(digest(Drawer.fromOptions({ layouts: { flowchart: DOWN } }).draw(flowchart, CHAIN))).toBe(digest(given))
      const text = `flowchart LR\n  first[First] --> second[Second]\n  second --> third[Third]`
      const [entry] = (yield* Format.read({ text, format: "mermaid" })).entries
      const rendered = yield* Format.render({ text, format: "mermaid" })
      expect(digest(rendered.picture)).toBe(digest(Flowchart.type.draw(entry?.model as Flowchart.Model, { algorithm: DOWN })))
      // A type the layouts don't name draws as it does with none.
      expect(digest((yield* Drawer.make).draw(pie, pets))).toBe(digest(Pie.type.draw(pets)))
    }).pipe(Effect.provide(Served), Effect.provideService(Drawer.Layouts, { flowchart: DOWN })))

  it("reach only the type they're named for", () => {
    const drawer = Drawer.fromContext(Context.make(Drawer.Layouts, { state: DOWN }))
    expect(digest(drawer.draw(Figure.make(Flowchart.type), CHAIN))).toBe(digest(Flowchart.type.draw(CHAIN)))
  })
})

/** 100 nodes in ten ranks of ten, each joined to two of the next rank's out of order, so its lines cross. */
const TANGLED = `flowchart LR\n${Array.from({ length: 90 }, (_, at) => {
  const [rank, slot] = [Math.floor(at / 10), at % 10]
  return `  n${at} --> n${(rank + 1) * 10 + (slot * 3 + rank) % 10}\n  n${at} --> n${(rank + 1) * 10 + (slot * 7 + 1) % 10}`
}).join("\n")}`
/** The same lines as a state diagram, which the flow places as it places a flowchart. */
const STATES = `stateDiagram-v2\n${TANGLED.split("\n").slice(1).join("\n")}`

describe("a host's limits on effort", () => {
  it.effect("leave a flow as it is drawn today by default, and with `effort: 1` still place every node", () =>
    Effect.gen(function*() {
      expect(Limits.DEFAULT.effort).toBe(40_000)
      for (const text of [TANGLED, STATES]) {
        const [entry] = (yield* Format.read({ text, format: "mermaid" })).entries
        const figure = Figure.make(entry!.type)
        const today = entry!.type.draw(entry!.model)
        expect(digest(Drawer.DEFAULT.draw(figure, entry!.model))).toBe(digest(today))
        expect(digest(Drawer.fromContext(Context.make(Limits.Current, { effort: Limits.DEFAULT.effort })).draw(figure, entry!.model))).toBe(digest(today))
        const hurried = Drawer.fromContext(Context.make(Limits.Current, { effort: 1 })).draw(figure, entry!.model)
        expect(digest(hurried)).not.toBe(digest(today))
        const nodes = (picture: Mark.Picture) => picture.marks.filter((mark) => mark.role === today.marks.find((each) => each.id.endsWith("n0"))?.role).length
        expect(nodes(hurried)).toBe(nodes(today))
        expect(nodes(today)).toBeGreaterThanOrEqual(100)
        const rendered = yield* Format.render({ text, format: "mermaid" }).pipe(Effect.provideService(Limits.Current, { effort: 1 }))
        expect(digest(rendered.picture)).toBe(digest(hurried))
      }
    }).pipe(Effect.provide(Served)))
})

describe("a drawer", () => {
  it("is kept per context: one context gives one drawer, and the empty context the default", () => {
    const context = Context.make(Font.Current, TEN)
    expect(Drawer.fromContext(context)).toBe(Drawer.fromContext(context))
    expect(Drawer.fromContext(Context.empty())).toBe(Drawer.DEFAULT)
    expect(Drawer.fromContext(Context.make(Font.Current, TestFont.fixed(10)))).not.toBe(Drawer.fromContext(context))
    expect(Drawer.fromContext(Context.make(Font.Current, Font.geist))).not.toBe(Drawer.fromContext(context))
  })

  it("is kept per options: one options value given twice gives one drawer", () => {
    const options = { font: TEN }
    expect(Drawer.fromOptions(options)).toBe(Drawer.fromOptions(options))
    expect(Drawer.fromOptions({ font: TEN })).not.toBe(Drawer.fromOptions(options))
  })

  it("makes a figure a type it draws with its host's choices, one type for one figure, so a board keeps its drawings", () => {
    const drawer = Drawer.fromOptions({ font: TEN })
    const type = drawer.toType(pie)
    expect(legend(type.draw(pets))).toEqual([40, 40])
    expect(drawer.toType(pie)).toBe(type)
    expect(Drawer.DEFAULT.toType(pie)).not.toBe(type)
    expect(legend(Drawer.DEFAULT.toType(pie).draw(pets))).toEqual(GEIST)
    expect(Figure.toType(pie)).toBe(Figure.toType(pie))
    expect(Figure.toType(pie).draw(pets)).toEqual(Drawer.DEFAULT.toType(pie).draw(pets))
    expect([type.name, type.title(pets), type.describe(pets), type.check(pets)]).toEqual([Pie.type.name, Pie.type.title(pets), Pie.type.describe(pets), Pie.type.check(pets)])
  })

  it.effect("made twice in one context is one drawer", () =>
    Effect.gen(function*() {
      expect(yield* Drawer.make).toBe(yield* Drawer.make)
    }).pipe(Effect.provideService(Font.Current, TEN)))

  it.effect("kept as a Reference's default is made once, and never sees a font provided after it", () =>
    Effect.gen(function*() {
      const Kept = Context.Reference<Drawer.Drawer>("test/Host/Kept", { defaultValue: () => Drawer.DEFAULT })
      const kept = yield* Kept
      expect(legend(kept.draw(pie, pets))).toEqual(GEIST)
      expect(legend((yield* Drawer.make).draw(pie, pets))).toEqual([40, 40])
    }).pipe(Effect.provideService(Font.Current, TEN)))
})

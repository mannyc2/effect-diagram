/** `Diagram` on the toy type: a Schema with members, checked into problems with id-pointers and fixes, salvaged, drawn. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import { hand, spend } from "./hand.ts"
import { mermaid } from "./toy-mermaid.ts"
import { example, Model, options, Toy } from "./toy.ts"

/** The example as a model arrives: encoded. */
const encoded = Schema.encodeEffect(Toy.schema)(example)

const decodeToy = Schema.decodeEffect(Toy.schema)
const encodeToyJson = Schema.encodeEffect(Schema.fromJsonString(Toy.schema))
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

describe("Diagram.make", () => {
  it.effect("makes the model Schema a diagram: it decodes as before and carries its members", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      expect(Diagram.isDiagram(Toy)).toBe(true)
      expect(Diagram.isDiagram(Schema.String)).toBe(false)
      expect(Toy.name).toBe("toy")
      expect(Toy.guide).toBe(options.guide)
      expect(Toy.lint).toHaveLength(1)
      expect(yield* decodeToy(input)).toEqual(example)
      expect(yield* encodeToyJson(example)).toBe(
        yield* encodeJson(input)
      )
    }))
})

describe("a key that holds undefined", () => {
  it("is a key that is there where its Schema takes undefined, whatever else the model has", () => {
    const Item = Schema.Struct({
      id: Schema.String,
      note: Schema.UndefinedOr(Schema.String),
      size: Schema.optionalKey(Schema.Finite)
    })
    const Own = Diagram.make(Schema.Struct({ items: Schema.Array(Item) }), {
      name: "own",
      drawing: () => Effect.succeed(Scene.empty(10, 10)),
      forms: [],
      engines: [],
      guide: { use: "", avoid: "", example: { items: [] } }
    })
    const told = (model: unknown) => Array.map(Diagram.problems(Own, model), ({ at, code }) => `${code} ${at}`)
    const kept = (model: unknown) => Diagram.salvage(Own, model).model
    const items = [{ id: "a", note: undefined }, { id: "b", note: "y" }]
    expect(told({ items })).toEqual([])
    expect(kept({ items })).toStrictEqual({ items })
    // Beside a strange key, and beside a key that may not hold undefined.
    expect(told({ items, extra: 1 })).toEqual(["unknown-field /extra"])
    expect(told({ items: [{ id: "a", note: undefined, size: undefined }] })).toEqual([])
    expect(kept({ items: [{ id: "a", note: undefined, size: undefined }], extra: 1 })).toStrictEqual({
      items: [{ id: "a", note: undefined }]
    })
    // Beside another fault, only that one is told.
    expect(told({ items: [{ id: "a", note: undefined, size: "big" }] })).toEqual(["wrong-value /items/0/size"])
  })
})

describe("Diagram.register", () => {
  const named = (name: string) => Diagram.make(Model, { ...options, name })
  const Other = named("other")

  it.effect("merges over the outer types: an outer type of the same name gives way to the inner one", () => {
    const again = Diagram.make(Model, options)
    const First = named("first")
    const Last = named("last")
    return Effect.gen(function*() {
      const served = yield* Diagram.Types
      expect(served).toHaveLength(3)
      expect(served[0]).toBe(First)
      expect(served[1]).toBe(again)
      expect(served[2]).toBe(Last)
    }).pipe(Effect.provide(Diagram.register([again, Last]).pipe(Layer.provide(Diagram.register([First, Toy, Last])))))
  })

  it.effect("serves a type or its codec: typeOf gives the type each entry is, isCodec finds the codecs", () =>
    Effect.gen(function*() {
      const served = yield* Diagram.Types
      const [first, second] = Array.map(served, Diagram.typeOf)
      expect(first).toBe(Toy)
      expect(second).toBe(Other)
      expect(Array.filter(served, Diagram.isCodec)).toEqual([mermaid])
      expect(Diagram.typeOf(Other)).toBe(Other)
      // byName finds a type by its name, served as itself or by its codec, either argument first.
      expect([Diagram.byName(served, "toy"), Diagram.byName("other")(served), Diagram.byName(served, "venn")])
        .toEqual([Option.some(Toy), Option.some(Other), Option.none()])
    }).pipe(Effect.provide(Diagram.register([mermaid, Other]))))

  it("defines a type from its Schema-free drawable and what only the type knows: make with both spread", () => {
    const { guide, codes } = options
    const drawable: Diagram.Drawable<Model> = {
      name: "toy",
      describe: (m) => `${m.nodes.length} nodes`,
      drawing: options.drawing,
      forms: [],
      engines: []
    }
    const Defined = Diagram.define(Model, drawable, { guide, codes })
    expect([Defined.name, Defined.drawing, Defined.guide, Defined.codes, Defined.lint]).toEqual([
      "toy",
      options.drawing,
      guide,
      codes,
      []
    ])
    expect(Diagram.describe(Defined, example)).toBe("3 nodes")
  })

  it("singularizes -sses collection names cleanly in Diagram.describe without stripping the second s", () => {
    const Item = Schema.Struct({ id: Part.Id })
    const S = Schema.Struct({
      classes: Part.collection(Item, { role: "node" }),
      processes: Part.collection(Item, { role: "item" })
    })
    const D = Diagram.make(S, {
      name: "pluralCheck",
      drawing: () => Effect.succeed(Scene.empty(10, 10)),
      forms: [],
      engines: [],
      guide: { use: "", avoid: "", example: { classes: [{ id: "Order" }], processes: [{ id: "Pay" }] } }
    })
    const desc = Diagram.describe(D, { classes: [{ id: "Order" }], processes: [{ id: "Pay" }] })
    expect(desc).toBe("A plural check diagram of 1 class and 1 process: Order.")
  })
})

describe("Diagram.check and Diagram.problems", () => {
  it.effect("passes the example, and problems adds the type's lint", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      expect(Result.getOrThrow(Diagram.check(Toy, input))).toEqual(example)
      expect(Array.map(Diagram.problems(Toy, input), (p) => [p.code, p.at])).toEqual([])
      const lonely = { ...input, nodes: [...input.nodes, { id: "alone" }] }
      expect(Array.map(Diagram.problems(Toy, lonely), (p) => [p.code, p.severity, p.at])).toEqual([
        ["toy/unconnected", "warning", "/nodes/alone"]
      ])
    }))

  it.effect("reports each problem at its id-pointer with a fix, and the fixes repair the input", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const broken = { ...input, nodes: [...input.nodes, { id: "draft" }], edges: [{ from: "draft", to: "reveiw" }] }
      const found = Diagram.problems(Toy, broken)
      expect(Array.map(found, (p) => [p.code, p.at])).toEqual([
        ["duplicate-id", "/nodes/3"],
        ["dangling-ref", "/edges/draft->reveiw/to"]
      ])
      expect(
        Array.map(found, (p) =>
          p.fix === undefined
            ? undefined
            : Array.map(p.fix, (op) => [op.op, op.path, "value" in op ? op.value : undefined]))
      ).toEqual(
        [
          [["replace", "/nodes/3/id", "draft-2"]],
          [["replace", "/edges/draft->reveiw/to", "review"]]
        ]
      )
      expect(Result.isFailure(Diagram.check(Toy, broken))).toBe(true)
      const fixed = Result.getOrThrow(Patch.applyUnknown(Toy)(broken, Problem.fixes(found)))
      expect(Array.map(fixed.nodes, (n) => n.id)).toEqual(["draft", "review", "done", "draft-2"])
      expect(fixed.edges).toEqual([{ from: "draft", to: "review" }])
    }))

  it.effect("retargets a dangling name only within a third of its length in edits; a far name's fix is salvage's removal", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const fixOf = (to: string) => {
        const broken = { ...input, nodes: [...input.nodes, { id: "check" }], edges: [{ from: "draft", to }] }
        return Option.getOrUndefined(Array.findFirst(Diagram.problems(Toy, broken), (p) => p.code === "dangling-ref"))
          ?.fix
      }
      // `chek` is one edit from `check`, its reach at four letters; `dnoe` one swap from `done` (a swap is one edit).
      expect(fixOf("chek")).toEqual([
        {
          op: "replace",
          path: "/edges/draft->chek/to",
          value: "check",
          description: "retargets chek to check, the nearest id"
        }
      ])
      expect(fixOf("dnoe")?.[0]).toMatchObject({ op: "replace", value: "done" })
      // Twelve letters, more edits from every id than its reach of four: a guess, so no retarget.
      expect(fixOf("qqqqqqqqqqqq")).toEqual([
        { op: "remove", path: "/edges/draft->qqqqqqqqqqqq", description: "removes what must name qqqqqqqqqqqq" }
      ])
    }))

  it.effect("names the choices of a misspelt literal and the nearest", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const misspelt = { ...input, notes: [{ type: "txt", id: "n1", text: "two steps" }] }
      const [problem] = Diagram.problems(Toy, misspelt)
      expect(problem).toMatchObject({ code: "wrong-value", at: "/notes/n1/type", expected: ["text", "link"] })
      expect(problem?.fix?.[0]).toMatchObject({ op: "replace", path: "/notes/n1/type", value: "text" })
    }))

  it.effect("fails too-large past maxParts and checks no further", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const r = Diagram.check(Toy, input, { budget: { maxParts: 3 } })
      expect(Result.isFailure(r) && r.failure.reason).toMatchObject({
        _tag: "TooLarge",
        limit: "parts",
        max: 3,
        actual: 7
      })
      expect(Array.map(Diagram.problems(Toy, input, { budget: { maxParts: 3 } }), (p) => p.code)).toEqual(["too-large"])
    }))
})

const isDrawError = /*#__PURE__*/ Schema.is(Diagram.DrawError)

describe("Diagram.draw and the budget", () => {
  // Lane fixes-e: draw ignored maxParts. It is the doors' cap on unknown input, as Kernel.Limits declares; draw's doc
  // now says so, and that a model handed to draw is bounded by maxUnits, the units of its layout.
  it.effect("draws a model past maxParts as given, fails past maxUnits; drawUnknown keeps the first maxParts parts", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const limits = { sliceMs: 4, maxParts: 3, maxSource: 200_000 }
      const parts = (d: Diagram.Drawn) =>
        new Set(Array.flatMap(d.scene.marks, (m) => (m.part === undefined ? [] : [m.part])))
      const drawn = yield* Effect.provideService(Diagram.draw(Toy, example), Kernel.Budget, limits)
      expect([Array.map(drawn.problems, (p) => p.code), parts(drawn).size > limits.maxParts]).toEqual([[], true])
      const salvaged = yield* Effect.provideService(Diagram.drawUnknown(Toy, input), Kernel.Budget, limits)
      expect(Array.map(salvaged.problems, (p) => p.code)).toContain("too-large")
      // Past maxUnits draw fails with a typed DrawError; drawTotal turns it into a too-large problem.
      const tight = { ...limits, maxUnits: 1 }
      const failed = yield* Effect.provideService(Effect.flip(Diagram.draw(Toy, example)), Kernel.Budget, tight)
      expect([failed._tag, isDrawError(failed) ? failed.reason : undefined]).toEqual([
        "DrawError",
        "BudgetExceeded"
      ])
      const capped = yield* Effect.provideService(Diagram.drawTotal(Toy, example), Kernel.Budget, tight)
      expect(Array.map(capped.problems, (p) => p.code)).toEqual(["too-large"])
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("paints in a slice of its own after a layout past half a slice by the fiber's Clock, else at once", () =>
    Effect.gen(function*() {
      const clock = hand(yield* TestClock.testClockWith(Effect.succeed))
      /** A type whose layout, one step, first does `took` once a draw. */
      const taking = (took: () => void) => {
        let done = false
        return Diagram.make(Model, {
          ...options,
          forms: undefined,
          drawing: () =>
            Kernel.cooperative({
              init: () => null,
              step: () => {
                if (!done) took()
                done = true
                return { units: 1, done: Scene.empty(10, 10) }
              }
            })
        })
      }
      /** Whether a draw, forked to start at once, is still running when the fork returns: it yielded to paint. */
      const yielded = (d: ReturnType<typeof taking>) =>
        Effect.gen(function*() {
          const fiber = yield* Effect.forkChild(Diagram.draw(d, example), { startImmediately: true })
          const running = fiber.pollUnsafe() === undefined
          yield* Fiber.join(fiber)
          return running
        }).pipe(Effect.provideService(Clock.Clock, clock.clock))
      // 3 ms of real time in a slice of 4 is past half, but the TestClock did not move: painting follows at once.
      expect(yield* yielded(taking(() => spend(3)))).toBe(false)
      // 3 ms on the clock: painting yields first. 1 ms: it follows at once.
      expect(yield* yielded(taking(() => clock.move(3)))).toBe(true)
      expect(yield* yielded(taking(() => clock.move(1)))).toBe(false)
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

describe("the faces a draw prepares", () => {
  /** A text service that keeps what it is asked for, and refuses to load `missing`. */
  const asking = (missing?: string) => {
    const asked: Array<ReadonlyArray<string>> = []
    const layer = Layer.succeed(
      Text.TextMetrics,
      Text.TextMetrics.of({
        prepare: (fonts) => {
          const families = Array.map(fonts, (f) => f.family)
          asked.push(families)
          return missing !== undefined && Array.contains(families, missing)
            ? Effect.fail(new Text.FontError({ family: missing, reason: "not found" }))
            : Effect.succeed(Text.measureBuiltin)
        }
      })
    )
    return { asked, layer }
  }
  const { font, mono } = Look.standard.metrics

  it.effect("are the look's two, its label face alone where the mono one cannot be loaded", () =>
    Effect.gen(function*() {
      const both = asking()
      yield* Effect.provide(Diagram.draw(Toy, example), both.layer)
      expect(both.asked).toEqual([[font.family, mono.family]])
      const one = asking(mono.family)
      yield* Effect.provide(Diagram.draw(Toy, example), one.layer)
      expect(one.asked).toEqual([[font.family, mono.family], [font.family]])
    }))

  it.effect("leave a mono one out once it could not be loaded; a label face that could not is asked for again", () =>
    Effect.gen(function*() {
      const both = [font.family, mono.family]
      const draw = Diagram.draw(Toy, example)
      const noMono = asking(mono.family)
      yield* Effect.provide(Effect.all([draw, draw, draw], { concurrency: 1 }), noMono.layer)
      expect(noMono.asked).toEqual([both, [font.family], [font.family], [font.family]])
      const noLabel = asking(font.family)
      yield* Effect.provide(Effect.all([draw, draw], { concurrency: 1 }), noLabel.layer)
      expect(noLabel.asked).toEqual([both, [font.family], both, [font.family]])
    }))
})

describe("a host's text service that dies", () => {
  const broken = new Error("the text service is down")
  const dying = Layer.succeed(Text.TextMetrics, Text.TextMetrics.of({ prepare: () => Effect.die(broken) }))
  const throwing: Diagram.Drawable<typeof example> = {
    ...Toy,
    drawing: () => {
      throw new Error("a drawing that throws")
    }
  }
  /** The defect a draw died with, if it died. */
  const died = <A, E>(exit: Exit.Exit<A, E>): unknown =>
    Exit.isFailure(exit) && Cause.hasDies(exit.cause) ? Cause.squash(exit.cause) : undefined

  // spec 08 G6, curation sheet 03: drawUnknown and drawTotal turn a drawing that throws into a scene that says so, and
  // leave a defect that is not the drawing's, the host's text service dying, a defect.
  it.effect("is a defect under drawTotal and drawUnknown, where a drawing that throws is a scene saying omitted", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      expect(died(yield* Effect.exit(Effect.provide(Diagram.drawTotal(Toy, example), dying)))).toBe(broken)
      expect(died(yield* Effect.exit(Effect.provide(Diagram.drawUnknown(Toy, input), dying)))).toBe(broken)
      const total = yield* Effect.provide(Diagram.drawTotal(throwing, example), Text.layerBuiltin)
      expect(Array.map(total.problems, (p) => p.code)).toEqual(["omitted"])
    }))
})

describe("Diagram.salvage", () => {
  it.effect("keeps the largest drawable model: a dangling edge removed, a duplicate id renamed, every problem kept", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const broken = {
        ...input,
        nodes: [...input.nodes, { id: "done" }],
        edges: [...input.edges, { from: "draft", to: "x" }]
      }
      const salvaged = Diagram.salvage(Toy, broken)
      expect(salvaged.model).toEqual({ ...example, nodes: [...example.nodes, { id: "done-2" }] })
      expect(Array.map(salvaged.applied, (op) => `${op.op} ${op.path}`)).toEqual([
        "replace /nodes/3/id",
        "remove /edges/draft->x"
      ])
      expect(Array.map(salvaged.problems, (p) => p.code)).toEqual(["duplicate-id", "dangling-ref"])
    }))

  it.effect("keeps the first maxParts parts in document order", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const salvaged = Diagram.salvage(Toy, input, { budget: { maxParts: 3 } })
      expect(salvaged.problems[0]).toMatchObject({ code: "too-large", expected: 3 })
      expect(Array.map(salvaged.model.nodes, (n) => n.id)).toEqual(["draft", "review", "done"])
      expect(Array.map(salvaged.model.nodes, (n) => n.group)).toEqual([undefined, undefined, undefined])
      expect([salvaged.model.edges, salvaged.model.groups, salvaged.model.notes]).toEqual([[], [], []])
    }))

  it("gives a required collection the input lacks the example's emptied, keeping every part", () => {
    const salvaged = Diagram.salvage(Toy, { title: "Review", nodes: [{ id: "draft" }] })
    expect(salvaged.model).toEqual({ title: "Review", nodes: [{ id: "draft" }], edges: [] })
    expect(Array.map(salvaged.applied, (op) => `${op.op} ${op.path}`)).toEqual(["add /edges"])
    expect(Array.map(salvaged.problems, (p) => p.code)).toEqual(["missing-field"])
  })

  it("starts from the guide's example, emptied, when the input is no model at all, and reports a problem", () => {
    const salvaged = Diagram.salvage(Toy, "not a diagram")
    expect(salvaged.model).toEqual({ title: "Review", nodes: [], edges: [], groups: [], notes: [] })
    expect(salvaged.applied[0]).toMatchObject({ op: "replace", path: "" })
    expect(Array.map(salvaged.problems, (p) => [p.code, p.at])).toEqual([["wrong-value", ""]])
    const fromNull = Diagram.salvage(Toy, null)
    expect(Array.map(fromNull.problems, (p) => [p.code, p.at])).toEqual([["wrong-value", ""]])
  })

  it("stops numeric part id '2' from hijacking duplicate-id index-fallback fixes", () => {
    const broken = { nodes: [{ id: "a" }, { id: "2" }, { id: "a" }], edges: [] }
    const found = Diagram.problems(Toy, broken)
    expect(Array.map(found, (p) => [p.code, p.at])).toEqual([["duplicate-id", "/nodes/#2"]])
    const fixed = Result.getOrThrow(Patch.applyUnknown(Toy)(broken, Problem.fixes(found)))
    expect(Array.map(fixed.nodes, (n) => n.id)).toEqual(["a", "2", "a-2"])
    expect(Array.map(Diagram.salvage(Toy, broken).model.nodes, (n) => n.id)).toEqual(["a", "2", "a-2"])
  })

  it.effect("preserves unknown-field warnings inside discriminated union members and flags cross-collection id collisions", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const extra = { ...input, notes: [{ type: "text", id: "n1", text: "hi", txet: "typo" }] }
      expect(Array.map(Diagram.problems(Toy, extra), (p) => [p.code, p.severity, p.at])).toEqual([
        ["unknown-field", "warning", "/notes/n1/txet"]
      ])
      const clash = { nodes: [{ id: "shared" }], edges: [], groups: [{ id: "shared" }] }
      const found = Diagram.problems(Toy, clash)
      expect(Array.map(found, (p) => [p.code, p.at])).toEqual([["duplicate-id", "/groups/shared"]])
      const fixed = Result.getOrThrow(Patch.applyUnknown(Toy)(clash, Problem.fixes(found)))
      expect([
        Array.map(fixed.nodes, (n) => n.id),
        fixed.groups === undefined ? undefined : Array.map(fixed.groups, (g) => g.id)
      ]).toEqual([["shared"], ["shared-2"]])
    }))
})

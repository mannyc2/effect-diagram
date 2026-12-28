/** Diagram on the toy type: a Schema with members, checked into problems with id-pointers and fixes, salvaged. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Kernel from "effect-diagram/Kernel"
import * as KitDraw from "effect-diagram/kit/Draw"
import * as Look from "effect-diagram/Look"
import * as Part from "effect-diagram/Part"
import * as Patch from "effect-diagram/Patch"
import * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import { C4Diagram } from "effect-diagram/types/c4"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Pie } from "effect-diagram/types/pie"
import { Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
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
  const nodes = [{ id: "a" }]
  it("is a key left out, wherever it is, as the model's type and JSON have it", () => {
    const given = { title: undefined, nodes: [{ id: "a", label: undefined }], edges: [], layout: { engine: undefined } }
    const checked = Diagram.check(Flowchart, given)
    expect(checked).toEqual(Result.succeed({ nodes, edges: [], layout: {} }))
    expect(Diagram.problems(Flowchart, given)).toEqual([])
  })

  it("is still a fault as an item of a list, and beside another fault only that one is told", () => {
    expect(Array.map(Diagram.problems(Flowchart, { nodes: [undefined], edges: [] }), (p) => p.code)).toEqual([
      "wrong-value"
    ])
    const given = { nodes: [{ id: "a", label: undefined }], edges: [{ from: "a", to: "b" }] }
    expect(Array.map(Diagram.problems(Flowchart, given), (p) => p.code)).toEqual(["dangling-ref"])
  })

  it("is no reason for salvage to remove the part that has it", () => {
    const edges = [{ from: "a", to: "b" }]
    const layout = { engine: undefined, direction: "LR" }
    const given = { nodes: [{ id: "a", label: undefined }, { id: "b" }], edges, layout }
    const { applied, model, problems } = Diagram.salvage(Flowchart, given)
    expect(model).toEqual({ nodes: [{ id: "a" }, { id: "b" }], edges, layout: { direction: "LR" } })
    expect([applied, problems]).toEqual([[], []])
  })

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

  it("is looked for only where the Schema finds fault, so a strange key may hold anything, however deep", () => {
    const junk = Array.reduce(Array.range(1, 100_000), [] as ReadonlyArray<unknown>, (inner) => [inner])
    const given = { nodes: [{ id: "a", label: undefined }], edges: [], junk }
    expect(Array.map(Diagram.problems(Flowchart, given), (p) => `${p.code} ${p.at}`)).toEqual(["unknown-field /junk"])
  })
})

describe("Diagram.register", () => {
  it.effect("merges over the outer types: an outer type of the same name gives way to the inner one", () => {
    const again = Diagram.make(Model, options)
    return Effect.gen(function*() {
      const served = yield* Diagram.Types
      expect(served).toHaveLength(3)
      expect(served[0]).toBe(Flowchart)
      expect(served[1]).toBe(again)
      expect(served[2]).toBe(Pie)
    }).pipe(Effect.provide(Diagram.register([again, Pie]).pipe(Layer.provide(Diagram.register([Flowchart, Toy, Pie])))))
  })

  it("is `types` by its first name", () => {
    expect(Diagram.types).toBe(Diagram.register)
  })

  it.effect("serves a type or its codec: typeOf gives the type each entry is, isCodec finds the codecs", () =>
    Effect.gen(function*() {
      const served = yield* Diagram.Types
      const [first, second] = Array.map(served, Diagram.typeOf)
      expect(first).toBe(Toy)
      expect(second).toBe(Pie)
      expect(Array.filter(served, Diagram.isCodec)).toEqual([mermaid])
      expect(Diagram.typeOf(Pie)).toBe(Pie)
      // byName finds a type by its name, served as itself or by its codec, either argument first.
      expect([Diagram.byName(served, "toy"), Diagram.byName("pie")(served), Diagram.byName(served, "venn")])
        .toEqual([Option.some(Toy), Option.some(Pie), Option.none()])
    }).pipe(Effect.provide(Diagram.register([mermaid, Pie]))))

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

  it("reads the end a choice moves via kit/Draw.endMoved, keeping colons in target ids intact", () => {
    expect("endMoved" in Diagram).toBe(false)
    expect("valueDrag" in Diagram).toBe(false)
    const choice = (key: string) => ({ key, gesture: "end" as const, label: "", patch: [], layout: [] })
    const edge = { collection: "edges", id: "a->b" }
    expect([
      KitDraw.endMoved(edge, choice("end:to:groups/g1"), "edges", "groups"),
      KitDraw.endMoved(edge, choice("end:to:groups/ns:g1:v2"), "edges", "groups"),
      KitDraw.endMoved(edge, choice("end:from:nodes/c"), "edges", "groups"),
      KitDraw.endMoved(edge, choice("end::groups/g1"), "edges", "groups"),
      KitDraw.endMoved(edge, choice("end:to"), "edges", "groups"),
      KitDraw.endMoved(edge, choice("move:0:0"), "edges", "groups"),
      KitDraw.endMoved({ collection: "nodes", id: "a" }, choice("end:to:groups/g1"), "edges", "groups")
    ]).toEqual([
      Option.some({ end: "to", id: "g1" }),
      Option.some({ end: "to", id: "ns:g1:v2" }),
      Option.none(),
      Option.none(),
      Option.none(),
      Option.none(),
      Option.none()
    ])
  })

  it("delegates to valueSpec on Some and falls back to generated.all on None via kit/Draw.valueDrag", () => {
    type M = { readonly n: number }
    const override = KitDraw.valueDrag<M>((m, p) =>
      p.collection === "items"
        ? Option.some([[{ path: "/n", value: m.n, min: 0, max: 10, step: 1 }], ([v = m.n]) => `Set ${v}`] as const)
        : Option.none()
    )
    const fallback: Drag.Spec<M, Diagram.Choice> = Drag.closest([])
    const gen: Diagram.Generated<M> = {
      stay: fallback,
      into: undefined,
      order: undefined,
      move: undefined,
      value: undefined,
      end: undefined,
      all: fallback,
      join: undefined,
      valueSpec: DragTarget.valueSpec
    }
    const press: Drag.Press = { at: { x: 0, y: 0 }, grab: { _tag: "Body", u: 0.5, v: 0.5 } }
    expect(override(gen, { n: 5 }, { collection: "other", id: "a" }, press)).toBe(fallback)
    expect(override(gen, { n: 5 }, { collection: "items", id: "a" }, press)).not.toBe(fallback)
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

  it("moves a field that other tools name otherwise to the one here, and a choice, where one says the same", () => {
    const input = (node: object, edge: object = { from: "a", to: "b" }) => ({
      nodes: [{ id: "a" }, { id: "b", ...node }],
      edges: [edge]
    })
    const mended = (given: object) =>
      Result.getOrThrow(Patch.applyUnknown(Flowchart)(given, Problem.fixes(Diagram.problems(Flowchart, given))))
    expect(mended(input({ text: "Pay" })).nodes[1]).toEqual({ id: "b", label: "Pay" })
    expect(mended(input({ shape: "rectangle" })).nodes[1]).toEqual({ id: "b", shape: "box" })
    expect(mended(input({ shape: "decision" })).nodes[1]).toEqual({ id: "b", shape: "diamond" })
    expect(mended(input({}, { source: "a", target: "b" })).edges).toEqual([{ from: "a", to: "b" }])
    // Not over a field that is set, nor for a word that names nothing here.
    const fixes = (node: object) => Array.map(Diagram.problems(Flowchart, input(node)), (p) => p.fix)
    expect(fixes({ label: "Pay", text: "Ship" })).toEqual([undefined])
    expect(fixes({ shape: "banana" })).toEqual([undefined])
  })

  it("lists the twenty ids nearest a name that is none, the nearest first; all in turn when there are no more", () => {
    const nodes = Array.map(["db", ...Array.makeBy(40, (i) => `worker-${i}`), "authentication"], (id) => ({ id }))
    const expectedOf = (nodes: ReadonlyArray<{ readonly id: string }>) =>
      Diagram.problems(Flowchart, { nodes, edges: [{ from: "db", to: "auth-service" }] })[0]?.expected
    // By hand: auth-service is 9 edits from authentication, 10 or more from a worker and all 12 of its letters from db.
    const listed = expectedOf(nodes)
    expect(Array.isArray(listed) ? [listed.length, listed[0], listed.includes("db")] : listed)
      .toEqual([20, "authentication", false])
    expect(expectedOf([{ id: "db" }, { id: "authentication" }])).toEqual(["db", "authentication"])
  })

  it("compares only so many letters for the nearest ids: a name that takes more is told with no ids and no fix", () => {
    // Ten thousand letters against as many are a hundred million pairs, some 0.3 s; the short name after them is found.
    const as = String.repeat("a", 10_000)
    const bs = String.repeat("b", 10_000)
    const [long, short] = Diagram.problems(Flowchart, {
      nodes: [{ id: "check" }, { id: as }],
      edges: [{ from: "check", to: bs }, { from: "check", to: "chekc" }]
    })
    expect([long?.code, long?.expected, long?.fix]).toEqual(["dangling-ref", undefined, undefined])
    expect(short).toMatchObject({
      code: "dangling-ref",
      expected: ["check", as],
      fix: [{ op: "replace", value: "check" }]
    })
  })

  it("offers a one-letter name no retarget: one edit is the whole of it, so its fix removes the edge (G6's input)", () => {
    // c is one edit from a and from b alike, and that edit is all of c: a misspelling of neither. Its fix was
    // "retargets c to a, the nearest id", and every fix applied left an edge b → a that nobody wrote.
    const input = { nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }] }
    const problems = Diagram.problems(Flowchart, input)
    expect(Array.map(problems, (p) => [p.code, p.at, p.fix])).toEqual([
      ["dangling-ref", "/edges/b->c/to", [{
        op: "remove",
        path: "/edges/b->c",
        description: "removes what must name c"
      }]]
    ])
    const fixed = Result.getOrThrow(Patch.applyUnknown(Flowchart)(input, Problem.fixes(problems)))
    expect(fixed.edges).toEqual([{ from: "a", to: "b" }])
    // The default reach by letters: none for one (or for none), then one edit up to five (a third, at least one).
    const near = (name: string, ids: ReadonlyArray<string>) => Option.getOrUndefined(Problem.suggest(name, ids))
    expect(near("c", ["a", "b"])).toBeUndefined()
    expect(near("c", ["ca"])).toBeUndefined()
    expect(near("", ["a"])).toBeUndefined()
    // bc loses its c to make b (one edit of two letters; a is two away), and chek gains one to make check.
    expect(near("bc", ["a", "b"])).toBe("b")
    expect(near("chek", ["check"])).toBe("check")
    // A caller's own `most` stands: within one edit c's nearest is a, the first of the tie.
    expect(Option.getOrUndefined(Problem.suggest("c", ["a", "b"], { most: 1 }))).toBe("a")
  })

  it.effect("names the choices of a misspelt literal and the nearest", () =>
    Effect.gen(function*() {
      const input = yield* encoded
      const misspelt = { ...input, notes: [{ type: "txt", id: "n1", text: "two steps" }] }
      const [problem] = Diagram.problems(Toy, misspelt)
      expect(problem).toMatchObject({ code: "wrong-value", at: "/notes/n1/type", expected: ["text", "link"] })
      expect(problem?.fix?.[0]).toMatchObject({ op: "replace", path: "/notes/n1/type", value: "text" })
    }))

  it("fixes a misspelt Literals value to its nearest choice within reach; past it, names the choices and fixes nothing", () => {
    const fixOf = (p: Problem.Problem | undefined) =>
      p?.fix === undefined ? undefined : Array.map(p.fix, (op) => [op.path, "value" in op ? op.value : "-"])
    const flow = {
      nodes: [{ id: "a", shape: "diamnd" }, { id: "b" }],
      edges: [{ from: "a", to: "b", line: "dashd" }],
      layout: { direction: "LRR" }
    }
    const [direction, shape, line] = Diagram.problems(Flowchart, flow)
    expect(fixOf(direction)).toEqual([["/layout/direction", "LR"]])
    expect(direction?.message).toBe("\"LRR\" is not one of TB, BT, LR, RL; the nearest is LR")
    expect(fixOf(shape)).toEqual([["/nodes/a/shape", "diamond"]])
    expect(shape).toMatchObject({
      code: "wrong-value",
      severity: "error",
      expected: expect.arrayContaining(["diamond"])
    })
    // `dashd` is two edits from every line, past its reach of one: the choices, and no guess.
    expect(line).toMatchObject({ at: "/edges/a->b/line", expected: ["solid", "dotted", "thick", "invisible"] })
    expect(line?.message).toBe("\"dashd\" is not one of solid, dotted, thick, invisible")
    expect(line?.fix).toBeUndefined()
    const [legend] = Diagram.problems(Pie, { slices: [{ label: "a", value: 1 }], legend: "lft" })
    expect(fixOf(legend)).toEqual([["/legend", "left"]])
    // Of many choices the message names eight, as `expected` holds them all, and of a long value its first letters.
    const shapes = [{ id: "a", shape: "banana" }, { id: "b", shape: String.repeat("x", 500) }]
    const [far, long] = Diagram.problems(Flowchart, { nodes: shapes, edges: [] })
    const eight = "box, round, stadium, diamond, hexagon, circle, cylinder, parallelogram and 46 more"
    expect(far?.message).toBe(`"banana" is not one of ${eight}`)
    expect(long?.message).toBe(`"${String.repeat("x", 78)}… is not one of ${eight}`)
    expect(far?.expected).toHaveLength(54)
  })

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

  it.effect("are the model's own where its look names them, its type's over them", () =>
    Effect.gen(function*() {
      const own = asking()
      const look = {
        metrics: { font: { ...font, family: "Own" }, mono: { ...mono, family: "Other" } },
        types: { flowchart: { metrics: { mono: { ...mono, family: "Own Mono" } } } }
      }
      yield* Effect.provide(Diagram.draw(Flowchart, { nodes: [{ id: "a" }], edges: [], look }), own.layer)
      expect(own.asked).toEqual([["Own", "Own Mono"]])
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

const isScene = Schema.is(Scene.Schema)

/** An encoded model with each field of each of its parts in turn left out, and of the wrong kind. */
const fieldByField = (diagram: Diagram.Any, model: unknown) =>
  Array.flatMap(diagram.catalog.collections, ({ key }) => {
    const held = Predicate.isObject(model) ? model[key] : undefined
    const parts: ReadonlyArray<unknown> = Array.isArray(held) ? held : []
    return Array.flatMap(parts, (part, index) => {
      if (!Predicate.isObject(model) || !Predicate.isObject(part)) return []
      const put = (next: object) => ({ ...model, [key]: Array.map(parts, (p, i) => (i === index ? next : p)) })
      return Array.map(Record.toEntries(part), ([field, value]) => ({
        at: `${key}/${index}/${field}`,
        without: put(Struct.omit(part, [field])),
        wrong: put({ ...part, [field]: typeof value === "string" ? 5 : "x" })
      }))
    })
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
    const fromNull = Diagram.salvage(Flowchart, null)
    expect(Array.map(fromNull.problems, (p) => [p.code, p.at])).toEqual([["wrong-value", ""]])
  })

  it("leaves a wrong value out and keeps its part; what must be there takes what holds it", () => {
    // By hand: a shape and a head no list has and a label that is no text may be left out, an edge's end may not.
    const salvaged = Diagram.salvage(Flowchart, {
      nodes: [{ id: "a", label: 5, shape: "rectangle" }, { id: "b", label: "End" }],
      edges: [{ from: "a", to: "b", label: "yes", head: "sharp" }, { from: "a", to: 5 }],
      layout: { direction: "sideways" }
    })
    expect(salvaged.model).toEqual({
      nodes: [{ id: "a" }, { id: "b", label: "End" }],
      edges: [{ from: "a", to: "b", label: "yes" }],
      layout: {}
    })
    // All in two rounds: the wrong values, then the edge whose end was one of them.
    expect(Array.map(salvaged.applied, (op) => `${op.op} ${op.path}`)).toEqual([
      "remove /nodes/a/shape",
      "remove /nodes/a/label",
      "remove /layout/direction",
      "remove /edges/#1/to",
      "remove /edges/a->b/head",
      "remove /edges/#1"
    ])
    expect(Array.map(salvaged.problems, (p) => `${p.code} ${p.at}`).sort()).toEqual([
      "wrong-value /edges/#1/to",
      "wrong-value /edges/a->b/head",
      "wrong-value /layout/direction",
      "wrong-value /nodes/a/label",
      "wrong-value /nodes/a/shape"
    ])
  })

  it.effect("keeps every part that is right without the one field gone wrong, in every type", () =>
    Effect.gen(function*() {
      const isWrong = (diagram: Diagram.Any, input: unknown) =>
        Array.some(Diagram.problems(diagram, input), Problem.isError)
      let spoilt = 0
      for (const { diagram } of Types.all) {
        const encodeModel = Schema.encodeUnknownEffect(diagram.schema)
        for (const { at, without, wrong } of fieldByField(diagram, yield* encodeModel(diagram.guide.example))) {
          if (isWrong(diagram, without) || !isWrong(diagram, wrong)) continue
          spoilt++
          const kept = yield* encodeModel(Diagram.salvage(diagram, wrong).model)
          expect(kept, `${diagram.name} ${at}`).toEqual(without)
        }
      }
      expect(spoilt).toBeGreaterThan(150)
    }))

  it("takes a type's own fix where a check on the whole model fails: the part stays", () => {
    // Bob is ended with no activation begun, and is made though he took part: both messages were left out whole.
    const steps = [
      { type: "message", from: "ann", to: "bob", text: "one" },
      { type: "message", from: "bob", to: "ann", text: "two", deactivate: true },
      { type: "message", from: "ann", to: "bob", text: "three", create: true }
    ]
    const talk = Diagram.salvage(Sequence, { participants: [{ id: "ann" }, { id: "bob" }], steps })
    expect(Array.map(talk.problems, (p) => p.code)).toEqual(["sequence/inactive", "sequence/created-twice"])
    expect(talk.model.steps).toEqual(Array.map(steps, ({ from, text, to, type }) => ({ type, from, to, text })))
    // Every loop at once: each group in itself, and each then in none.
    const groups = Array.makeBy(300, (i) => ({ id: `g${i}`, parent: `g${i}` }))
    const flat = Diagram.salvage(Flowchart, { nodes: [], edges: [], groups })
    expect(flat.model.groups).toEqual(Array.map(groups, ({ id }) => ({ id })))
  })

  it("takes no fix that puts a value in another's place: a step of a block that has ended goes", () => {
    // Three says loop1, which ended where alt1 began. The check's fix puts it in alt1, under a condition not its own.
    const message = (text: string, within: string) => ({ type: "message", from: "ann", to: "bob", text, in: within })
    const steps = [
      { type: "loop", id: "loop1" },
      message("one", "loop1"),
      { type: "alt", id: "alt1" },
      message("two", "alt1"),
      message("three", "loop1"),
      message("four", "alt1")
    ]
    const talk = Diagram.salvage(Sequence, { participants: [{ id: "ann" }, { id: "bob" }], steps })
    expect(Array.map(talk.problems, (p) => [p.code, p.at, p.fix?.[0]?.op])).toEqual([
      ["sequence/split-block", "/steps/ann->bob#3/in", "replace"]
    ])
    expect(talk.model.steps).toEqual(Array.remove(steps, 4))
  })

  it("removes newly dangling edges after repair drops an invalid node", () => {
    // A C4 element must say its kind, so one with a wrong kind goes, and the relation that names it after it.
    const broken = {
      elements: [{ id: "bad", kind: 5 }, { id: "ok", kind: "person" }],
      relations: [{ from: "bad", to: "ok" }]
    }
    const salvaged = Diagram.salvage(C4Diagram, broken)
    expect(Array.map(salvaged.model.elements, (n) => n.id)).toEqual(["ok"])
    expect(salvaged.model.relations).toEqual([])
    expect(Array.filter(Diagram.problems(C4Diagram, salvaged.model), Problem.isError)).toEqual([])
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

  it("enforces matching lines and widths lengths in Scene.Schema Text marks", () => {
    const base = Scene.empty(100, 40)
    const badText: Scene.Text = {
      _tag: "Text",
      id: "t",
      role: "label",
      x: 0,
      y: 0,
      lines: ["a", "b"],
      widths: [10],
      font: { family: "sans-serif", size: 12 },
      anchor: "start"
    }
    expect(isScene({ ...base, marks: [badText] })).toBe(false)
    expect(isScene({ ...base, marks: [{ ...badText, widths: [10, 10] }] })).toBe(true)
  })
})

// effect-diagram/testing: what the package's own tests check a diagram with, as a page or an agent that tests its own
// diagrams would import it (REWRITE.md at f57f40e5a, step 1). Each helper is held here to a fact a reader can work out by hand.
import { describe, expect, it } from "@effect/vitest"
import { Arbitrary, Effect, Option, Predicate, Schema } from "effect"
import { Picture, Problem } from "effect-diagram"
import { TestBench, TestDrag, TestFont, TestPicture, TestStates } from "effect-diagram/testing"
import { Flowchart, Packet } from "effect-diagram/types"
import { EXAMPLES } from "effect-diagram/examples"

const box = (x: number, y: number, width: number, height: number): TestPicture.Box => ({ x, y, width, height })

/** Three nodes in a row, each a step, the first two joined. */
const three: Flowchart.Model = {
  title: "Three",
  nodes: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C" }
  ],
  edges: [{ from: "a", to: "b" }]
}

describe("TestFont", () => {
  it("measures each letter at the width given, and a bold one at its own", () => {
    const { measure } = TestFont.fixed(7, 9)
    expect(measure("seven", { size: 14 })).toBe(35)
    expect(measure("seven", { size: 14, weight: 600 })).toBe(45)
    expect(TestFont.fixed(3).measure("seven", { size: 14, weight: 600 })).toBe(15)
    expect(Picture.words("seven words", { measure: TestFont.fixed(10).measure }).width).toBe(110)
  })
})

describe("TestPicture", () => {
  it("tells two boxes that share room from two that only touch", () => {
    expect(TestPicture.overlaps(box(0, 0, 10, 10), box(5, 5, 10, 10))).toBe(true)
    expect(TestPicture.overlaps(box(0, 0, 10, 10), box(10, 0, 10, 10))).toBe(false)
    expect(TestPicture.within(box(0, 0, 10, 10), box(0, 0, 10, 10))).toBe(true)
    expect(TestPicture.within(box(0, 0, 10, 10), box(1, 1, 10, 2))).toBe(false)
    expect(TestPicture.inside(box(0, 0, 10, 10), { x: 0, y: 5 })).toBe(false)
  })

  it("puts the box around several, and none at the origin around none", () => {
    expect(TestPicture.union([box(0, 0, 10, 10), box(20, 5, 10, 10)])).toEqual(box(0, 0, 30, 15))
    expect(TestPicture.union([])).toEqual(TestPicture.NONE)
    expect(TestPicture.shrink(box(0, 0, 10, 4), 3)).toEqual(box(3, 3, 4, 0))
  })

  it("samples a straight curve at even steps, and a curve across through its middle", () => {
    expect(TestPicture.sample(TestPicture.straight({ x: 0, y: 0 }, { x: 30, y: 0 }), 3).map((point) => point.x)).toEqual([0, 10, 20, 30])
    expect(TestPicture.pointAt(TestPicture.across({ x: 0, y: 0 }, { x: 20, y: 20 }), 0.5)).toEqual({ x: 10, y: 10 })
  })
})

describe("TestStates", () => {
  it("gives the same numbers for the same seed, each from 0 up to 1", () => {
    const a = TestStates.random(7)
    const b = TestStates.random(7)
    const numbers = Array.from({ length: 5 }, () => a())
    expect(numbers).toEqual(Array.from({ length: 5 }, () => b()))
    expect(numbers.every((number) => number >= 0 && number < 1)).toBe(true)
    expect(Array.from({ length: 5 }, TestStates.random(8))).not.toEqual(numbers)
  })

  it("edits a state into another its type's check accepts, the same for the same seed", () => {
    const state: TestStates.State = { type: Flowchart.type, model: three }
    const once = TestStates.edited(state, TestStates.random(3), 4)
    expect(once.model).not.toEqual(three)
    expect(Problem.errors(once.type.check(once.model))).toEqual([])
    expect(TestStates.edited(state, TestStates.random(3), 4)).toEqual(once)
    expect(TestStates.edited(state, TestStates.random(3), 0)).toBe(state)
  })

  it("edits a state by an edit's own choices, read in order: the list, the kind, the part and where it goes", () => {
    const state: TestStates.State = { type: Flowchart.type, model: three }
    const ids = (edited: TestStates.State) => Predicate.hasProperty(edited.model, "nodes") && Array.isArray(edited.model.nodes) ? edited.model.nodes.map((node: Flowchart.Node) => node.id) : []
    // The first list, a part added beside its first under names of its own, at the start.
    expect(ids(TestStates.edit(state, { list: 0, kind: 2, at: 0, to: 0 }))).toEqual(["a_2", "a", "b", "c"])
    // Taking out node a leaves its edge naming no node, so the edit goes on to the next list: the edge goes.
    expect(TestStates.edit(state, { list: 0, kind: 1, at: 0, to: 0 }).model).toEqual({ ...three, edges: [] })
    // A move of a part to where it is changes nothing in any list, so the state is as it was.
    expect(TestStates.edit(state, { list: 0, kind: 0, at: 0, to: 0 })).toBe(state)
    const edits: ReadonlyArray<TestStates.Edit> = [{ list: 0, kind: 2, at: 0, to: 0 }, { list: 4, kind: 5, at: 9, to: 0 }]
    expect(TestStates.edits(state, edits)).toEqual(TestStates.edit(TestStates.edit(state, edits[0]!), edits[1]!))
    expect([0.5, -1, 256].map((list) => Schema.decodeUnknownResult(TestStates.Edit)({ list, kind: 0, at: 0, to: 0 })._tag)).toEqual(["Failure", "Failure", "Failure"])
  })

  it.effect("shrinks a law that a list of edits breaks to the fewest edits that break it, and replays it", () =>
    Effect.gen(function* () {
      const state: TestStates.State = { type: Flowchart.type, model: three }
      const Edits = Schema.Array(TestStates.Edit).check(Schema.isMaxLength(8))
      // Broken by any list of edits that leaves five nodes or more: two adds, at the least.
      const law = (edits: ReadonlyArray<TestStates.Edit>) => {
        const model = TestStates.edits(state, edits).model
        return !(Predicate.hasProperty(model, "nodes") && Array.isArray(model.nodes) && model.nodes.length >= 5)
      }
      const found = yield* Arbitrary.checkEffect(Arbitrary.schema(Edits), law, { seed: "five nodes", runs: 200 })
      if (found._tag !== "Falsified") throw new Error(`the law held: ${found._tag}`)
      expect(found.shrunkInput).toHaveLength(2)
      expect(found.shrunkInput.length).toBeLessThanOrEqual(found.initialInput.length)
      const again = yield* Arbitrary.checkEffect(Arbitrary.schema(Edits), law, { replay: found.replay })
      expect(again._tag === "Falsified" ? again.shrunkInput : again).toEqual(found.shrunkInput)
    }))

  it("gives random models of a type from its Schema, each field that names a part naming one the model holds", () =>
    Effect.gen(function* () {
      const models = yield* TestStates.models(Flowchart, { count: 30, seed: "joined" })
      expect(models.length).toBeGreaterThan(0)
      for (const model of models) {
        expect(Problem.errors(Flowchart.type.check(model))).toEqual([])
        const ids = new Set(model.nodes.map((node) => node.id))
        for (const edge of model.edges) expect([ids.has(edge.from), ids.has(edge.to)]).toEqual([true, true])
      }
      expect(yield* TestStates.models(Flowchart, { count: 30, seed: "joined" })).toEqual(models)
      // Without the joins, the Schema's own random models: fewer pass the type's check.
      const raw = yield* Arbitrary.sampleEffect(Arbitrary.schema(Flowchart.Model), { count: 30, seed: "joined", size: 8 })
      expect(raw.filter((model) => Problem.errors(Flowchart.type.check(model)).length === 0).length).toBeLessThan(models.length)
    }).pipe(Effect.runSync))

  it("keeps no random model its type draws with a number that isn't finite, or past a billion pixels", () =>
    Effect.gen(function* () {
      const held = (value: unknown): boolean =>
        typeof value === "number" ? Number.isFinite(value) && Math.abs(value) <= 1e9 : Array.isArray(value) ? value.every(held) : Predicate.isObject(value) ? Object.values(value).every(held) : true
      // A packet's Schema holds a bit as wide as a number can be, which a row of five bits draws as no width at all,
      // and a bit 2.3e306 wide draws a row 1.6e307 across, where a double's rounding is wider than the room's pixel.
      expect(held(Packet.type.draw(Packet.make({ bitsPerRow: 5, bitWidth: Number.MAX_VALUE, fields: [{ label: "a", bits: 5 }] })))).toBe(false)
      expect(held(Packet.type.draw(Packet.make({ bitsPerRow: 7, bitWidth: 2.2858810135173982e306, fields: [{ label: " ", bits: 38 }] })))).toBe(false)
      const models = yield* TestStates.models(Packet, { count: 40, seed: "finite" })
      expect(models.length).toBeGreaterThan(0)
      for (const model of models) expect(held(Packet.type.draw(model))).toBe(true)
    }).pipe(Effect.runSync))

  it("keeps the first state and each state a walk of the drags drops that the check passes", () => {
    const example = EXAMPLES.find((each) => each.id === "chain-of-links")
    if (example === undefined) throw new Error("dragology's chain of links isn't among the examples")
    const states = TestStates.dragged(example, { actions: 20 })
    expect(states[0]).toBe(example.initial)
    expect(states.length).toBeGreaterThan(1)
    expect(states.every((state) => example.check?.(state) ?? true)).toBe(true)
  })
})

describe("TestDrag", () => {
  it("counts a press in the drawings the drag made, the states it placed to probe with and the placements it can drop", () => {
    // The node can stay or go to two other places: three placements, each a state the drag placed without paint, the
    // one on screen among them, and none drawn.
    expect(TestDrag.press(Flowchart, three, "node:b")).toEqual(Option.some({ draws: 0, placed: 3, placements: 3 }))
    expect(TestDrag.press(Flowchart, three, "node:z")).toEqual(Option.none())
  })

  it("counts a full drag session including candidates, checks, steps, and previews", () => {
    const out = TestDrag.session(Flowchart, three, "node:b")
    expect(Option.isSome(out)).toBe(true)
    if (Option.isSome(out)) {
      expect(out.value.candidates).toBe(3)
      expect(out.value.placed).toBe(3)
      expect(out.value.placements).toBe(3)
      expect(out.value.steps).toBe(4)
      expect(out.value.previews).toBe(4)
      expect(out.value.checks).toBeGreaterThanOrEqual(1)
    }
    expect(TestDrag.session(Flowchart, three, "node:z")).toEqual(Option.none())
  })
})

describe("TestBench", () => {
  it("measures a function, compares before vs after interleaved, breaks down phases, and estimates scaling", () => {
    let sink = 0
    const stats = TestBench.measure(() => {
      for (let i = 0; i < 200; i++) sink += i
    }, { runs: 7, warmup: 2 })
    expect(stats.runs).toBe(7)
    expect(stats.minMs).toBeLessThanOrEqual(stats.medianMs)
    expect(stats.medianMs).toBeLessThanOrEqual(stats.maxMs)
    expect(stats.opsPerSec).toBeGreaterThan(0)

    const cmp = TestBench.compare(
      () => { for (let i = 0; i < 2000; i++) sink += i },
      () => { for (let i = 0; i < 20; i++) sink += i },
      { runs: 7, warmup: 2 }
    )
    expect(cmp.before.runs).toBe(7)
    expect(cmp.after.runs).toBe(7)
    expect(cmp.speedup).toBeGreaterThan(1)
    expect(cmp.deltaMs).toBeLessThan(0)

    const breakdown = TestBench.phases([
      { name: "a", run: () => { for (let i = 0; i < 100; i++) sink += i } },
      { name: "b", run: () => { for (let i = 0; i < 100; i++) sink += i } }
    ], { runs: 5, warmup: 1 })
    expect(breakdown.phases).toHaveLength(2)
    expect(breakdown.phases.reduce((sum, phase) => sum + phase.share, 0)).toBeCloseTo(1, 5)

    const scaled = TestBench.scaling(
      [100, 1000],
      (n) => n,
      (n) => { for (let i = 0; i < n; i++) sink += i },
      { runs: 7, warmup: 2 }
    )
    expect(scaled.sizes).toHaveLength(2)
    expect(Number.isFinite(scaled.exponent)).toBe(true)
    expect(sink).toBeGreaterThan(0)
  })

  it("produces deterministic random and stress graphs matching the benchmark suite", () => {
    const a = TestBench.randomGraph(20, 2)
    const b = TestBench.randomGraph(20, 2)
    expect(a).toEqual(b)
    expect(a.nodes).toHaveLength(20)
    expect(a.groups).toHaveLength(2)
    const stress = TestBench.stressGraphs()
    expect(stress.map((each) => each.name)).toEqual(["dense", "deep", "wide", "nested", "labelled"])
  })
})

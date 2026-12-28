/**
 * What is said of unknown input to a finished type, and what is made of it: a key that holds undefined is one left out,
 * a name, a field or a choice that is nearly one is mended, and `salvage` keeps every part that is right.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Patch from "effect-diagram/Patch"
import * as Problem from "effect-diagram/Problem"
import * as Types from "effect-diagram/Types"
import { C4Diagram } from "effect-diagram/types/c4"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Pie } from "effect-diagram/types/pie"
import { Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Struct from "effect/Struct"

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

  it("is looked for only where the Schema finds fault, so a strange key may hold anything, however deep", () => {
    const junk = Array.reduce(Array.range(1, 100_000), [] as ReadonlyArray<unknown>, (inner) => [inner])
    const given = { nodes: [{ id: "a", label: undefined }], edges: [], junk }
    expect(Array.map(Diagram.problems(Flowchart, given), (p) => `${p.code} ${p.at}`)).toEqual(["unknown-field /junk"])
  })
})
describe("Diagram.problems of a finished type", () => {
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
})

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

describe("Diagram.salvage of a finished type", () => {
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
})

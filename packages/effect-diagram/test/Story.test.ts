import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Motion from "effect-diagram/Motion"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Story from "effect-diagram/Story"
import * as Testing from "effect-diagram/testing/text"
import type * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { drawing, example, Model, options, Toy } from "./toy.ts"

/** A failure past a size limit, the one reason that holds no problems. */
const isTooLarge = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>().$is("TooLarge")

const withNode = (id: string) => (m: Model): Model => ({ ...m, nodes: [...m.nodes, { id, label: id }] })
const parts = (s: Scene.Scene) => Array.map(Scene.parts(s), (p) => p.part)

const legend: Model = { nodes: [{ id: "key" }], edges: [] }

describe("Story", () => {
  const story = Story.make(Toy, example).pipe(
    Story.step("one", withNode("one")),
    Story.scenario("other", [{ op: "add", path: "/nodes/-", value: { id: "other" } }], { hold: 0 }),
    Story.step("two", withNode("two"), { transition: { duration: 300 } }),
    Story.layer("legend", legend)
  )

  it("is a story, pipes and inspects as its entries", () => {
    expect(Story.isStory(story)).toBe(true)
    expect(Story.isStory({ entries: [] })).toBe(false)
    expect(Array.map(story.entries, (e) => [e.id, e.kind, e.from])).toEqual([
      ["base", "base", undefined],
      ["one", "step", "base"],
      ["other", "scenario", "base"],
      ["two", "step", "one"],
      ["legend", "layer", undefined]
    ])
    expect(story.toString()).toContain("step:two")
  })

  it("keeps the patch each entry was given, or the one its function's change diffs to", () => {
    const two = Option.getOrThrow(Story.entry(story, "two"))
    expect(two.patch.length).toBeGreaterThan(0)
    expect(Array.map(two.model.nodes, (n) => n.id)).toEqual(["draft", "review", "done", "one", "two"])
    const other = Option.getOrThrow(story.pipe(Story.entry("other")))
    expect(Array.map(other.model.nodes, (n) => n.id)).toEqual(["draft", "review", "done", "other"])
  })

  it("a patch that does not apply leaves the model it started from, and says why", () => {
    const bad = Story.make(Toy, example).pipe(Story.step("bad", [{ op: "remove", path: "/nodes/9" }]))
    const e = Option.getOrThrow(Story.entry(bad, "bad"))
    expect(e.model).toBe(example)
    expect(e.problems.length).toBeGreaterThan(0)
    expect(e.patch).toEqual([])
  })

  it.effect("a patch that does not apply is written back as given, and read back fails the same way", () =>
    Effect.gen(function*() {
      const missing = [{ op: "remove" as const, path: "/nodes/9" }]
      const unfit = [{ op: "add" as const, path: "/nodes/-", value: { id: 7 } }]
      const s = Story.make(Toy, example).pipe(
        Story.step("missing", missing, { hold: 50 }),
        Story.scenario("unfit", unfit),
        // A later step starts from the failed one's model, the base's, and still applies.
        Story.step("after", withNode("after"))
      )
      const spec = Story.toSpec(s)
      expect(spec.entries[0]).toEqual({ _tag: "Step", id: "missing", patch: missing, hold: 50 })
      expect(spec.entries[1]).toEqual({ _tag: "Scenario", id: "unfit", patch: unfit })
      // Through its file: the failed patches are in the JSON, and it decodes.
      const json = Schema.fromJsonString(Story.SpecSchema)
      const read = yield* Schema.decodeEffect(json)(yield* Schema.encodeEffect(json)(spec))
      expect(read).toEqual(spec)
      const back = Result.getOrThrow(Story.fromSpec(Toy, read))
      expect(Story.toSpec(back)).toEqual(spec)
      expect(Array.map(back.entries, (e) => [e.model, e.patch, e.refused, e.problems]))
        .toEqual(Array.map(s.entries, (e) => [e.model, e.patch, e.refused, e.problems]))
      expect(Array.map(back.entries, (e) => e.problems.length > 0)).toEqual([false, true, true, false])
      expect(Array.map(back.entries, (e) => e.refused)).toEqual([undefined, missing, unfit, undefined])
    }))

  it.effect("compiling a story read back with a failed patch says what adding it said", () =>
    Effect.gen(function*() {
      const s = Story.make(Toy, example).pipe(Story.step("bad", [{ op: "remove", path: "/nodes/9" }]))
      const back = Result.getOrThrow(Story.fromSpec(Toy, Story.toSpec(s)))
      const said = s.entries[1]?.problems ?? []
      expect(said.length).toBeGreaterThan(0)
      expect((yield* Story.compile(back)).problems).toEqual(expect.arrayContaining([...said]))
    }).pipe(Effect.provide(Testing.fixedText())))

  it("step changes one part of the step before by its optic", () => {
    const s = Story.make(Toy, example).pipe(
      Story.step("relabel", Toy.at("nodes", "draft").modify((n) => ({ ...n, label: "Sketch" })))
    )
    const e = Option.getOrThrow(Story.entry(s, "relabel"))
    expect(e.model.nodes[0]?.label).toBe("Sketch")
    expect(e.from).toBe("base")
  })

  it("the data form and the story are one: dual parity on every builder", () => {
    const a = Story.step(Story.make(Toy, example), "x", withNode("x"))
    const b = Story.make(Toy, example).pipe(Story.step("x", withNode("x")))
    expect(Story.toSpec(a)).toEqual(Story.toSpec(b))
    const spec = Story.toSpec(story)
    expect(Array.map(spec.entries, (e) => e._tag)).toEqual(["Step", "Scenario", "Step", "Layer"])
    expect(spec.entries[2]?.transition).toEqual({ duration: 300 })
    const back = Result.getOrThrow(Story.fromSpec(Toy, spec))
    expect(Story.toSpec(back)).toEqual(spec)
    expect(Result.isFailure(Story.fromSpec(Toy, { ...spec, base: { id: "base", model: { nodes: "no" } } }))).toBe(true)
  })

  it("an id used twice is a duplicate-id problem on the later entry, and the id still finds the first", () => {
    const s = Story.make(Toy, example).pipe(Story.step("one", withNode("a")), Story.step("one", withNode("b")))
    const later = s.entries[2]
    expect(Array.map(later?.problems ?? [], (p) => p.code)).toEqual(["duplicate-id"])
    expect(later?.problems[0]?.message).toContain("\"one\"")
    expect(s.entries[1]?.problems).toEqual([])
    const found = Option.getOrThrow(Story.entry(s, "one"))
    expect(Array.map(found.model.nodes, (n) => n.id)).toContain("a")
    expect(Array.map(found.model.nodes, (n) => n.id)).not.toContain("b")
  })

  it("a spec of another type is refused, saying so at /type", () => {
    const spec = Story.toSpec(story)
    expect(spec.type).toBe(Toy.name)
    const other = Story.fromSpec(Toy, { ...spec, type: "sequence" })
    expect(Result.isFailure(other)).toBe(true)
    const problems = Result.isFailure(other) && !isTooLarge(other.failure.reason)
      ? other.failure.reason.problems
      : []
    expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["wrong-value", "/type"]])
  })

  it.effect("compiles to one timeline with a label at every entry, each drawn from the one it inherits", () =>
    Effect.gen(function*() {
      const compiled = yield* Story.compile(story)
      expect(compiled.ids).toEqual(["base", "one", "other", "two", "legend"])
      expect(compiled.scenes.length).toBe(5)
      expect(compiled.prepared.length).toBe(5)
      expect(Motion.isTimeline(compiled.timeline)).toBe(true)
      expect([...compiled.timeline.labels.keys()]).toEqual(compiled.ids)
      const at = (id: string) => compiled.timeline.labels.get(id) ?? -1
      // base rests 600 ms; "one" moves in by the default 200 ms and rests 600 ms; "other" rests 0 ms.
      expect(at("one")).toBe(Story.HOLD)
      expect(at("other")).toBe(at("one") + 200 + Story.HOLD)
      expect(at("two")).toBe(at("other") + 200)
      expect(at("legend")).toBe(at("two") + 300 + Story.HOLD)
      expect(parts(compiled.timeline.sample(at("two") + 300 + 1))).toContain("nodes/two")
      expect(parts(compiled.scenes[4] ?? Scene.empty(0, 0))).not.toContain("nodes/draft")
      expect(compiled.audit).toEqual(Motion.audit(compiled.timeline))
      const piped = yield* story.pipe(Story.compile({ hold: 100 }))
      expect(piped.timeline.labels.get("one")).toBe(100)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a step's drawing starts from the step before's, a scenario's from the base's, a layer's from none", () =>
    Effect.gen(function*() {
      // A toy whose drawing notes the prepared visual each model was drawn over (`DrawAttempt.previous`).
      const over: Array<readonly [Model, Visual.PreparedVisual]> = []
      const Spy = Diagram.make(Model, {
        ...options,
        drawing: (model, env) => {
          if (env.previous !== undefined) over.push([model, env.previous])
          return drawing(model, env)
        }
      })
      const spied = Story.make(Spy, example).pipe(
        Story.step("one", withNode("one")),
        Story.scenario("other", withNode("other")),
        Story.step("two", withNode("two")),
        Story.layer("legend", legend)
      )
      const compiled = yield* Story.compile(spied)
      const startedFrom = (id: string): ReadonlyArray<string> => {
        const model = Option.getOrThrow(Story.entry(spied, id)).model
        const seen = Array.filter(over, ([m]) => m === model)
        return Array.dedupe(Array.map(seen, ([, p]) => compiled.ids[compiled.prepared.indexOf(p)] ?? "another"))
      }
      // D2's rules, by hand: the base and a layer inherit nothing; "one" steps from the base, "other" is a scenario
      // of the base, and "two" steps from "one", the step before it, not from the scenario between them.
      expect(Array.map(compiled.ids, (id) => [id, startedFrom(id)])).toEqual([
        ["base", []],
        ["one", ["base"]],
        ["other", ["base"]],
        ["two", ["one"]],
        ["legend", []]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("drawAll draws each entry once, in order", () =>
    Effect.gen(function*() {
      const drawn = yield* Story.drawAll(story)
      expect(Array.map(drawn, (d) => d.model)).toEqual(Array.map(story.entries, (e) => e.model))
    }).pipe(Effect.provide(Testing.fixedText())))
})

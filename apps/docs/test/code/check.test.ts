/**
 * The checker's examples and the testing examples: what the checker answers for a model, and the tests a project
 * writes on the library, each run here and giving what its story says.
 */
import { expect } from "@effect/vitest"
import * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as contrastDark from "../../examples/code/check-contrast-dark.ts"
import * as everyCode from "../../examples/code/check-every-problem-code.ts"
import * as ganttCheck from "../../examples/code/check-gantt-missing-dependency.ts"
import * as limits from "../../examples/code/check-limits.ts"
import * as overlapping from "../../examples/code/check-overlapping-words.ts"
import * as dragStates from "../../examples/code/testing-drag-states.ts"
import * as asTest from "../../examples/code/testing-every-example.ts"
import * as transcript from "../../examples/code/testing-mcp-transcript.ts"
import * as bounds from "../../examples/code/testing-picture-bounds.ts"
import * as propertyModels from "../../examples/code/testing-property-models.ts"
import * as testFont from "../../examples/code/testing-testfont.ts"
import { alsoOf, at, prepareExample } from "../../src/draw.ts"
import { read } from "../../src/files.ts"
import { codecs, keys } from "../../src/types.ts"
import { exampleOf, examplesNamed, register } from "./checks.ts"

/** Each declared code raised at its severity, with a fix exactly where the table says its problems carry one. */
const raisedAsDeclared = (
  found: ReturnType<typeof everyCode.raise>,
  declared: ReadonlyArray<Problem.CodeInfo | Problem.TypeCodeInfo>
): void => {
  for (const c of declared) {
    const problem = Array.findFirst(found, (f) => f.code === c.code).pipe(
      Option.map((f) => f.problem),
      Option.getOrUndefined
    )
    expect(problem?.severity, c.code).toBe(c.severity)
    expect(problem?.fix !== undefined, c.code).toBe(c.fix !== undefined)
  }
}

register("check", {
  "check-limits": Effect.sync(() => {
    // Each limit is a typed answer: two reads fail TooLarge, a capped drawing fails BudgetExceeded, and the total
    // drawing makes that a too-large problem and no marks.
    const parts = limits.model.nodes.length + limits.model.edges.length
    const reason = (r: ReturnType<typeof limits.read>) => (Result.isFailure(r) ? r.failure.reason : undefined)
    expect(reason(limits.read({ maxParts: 100 }))).toMatchObject({ _tag: "TooLarge", limit: "parts", actual: parts })
    expect(reason(limits.read({ maxSource: 2000 }))).toMatchObject({ _tag: "TooLarge", limit: "source", max: 2000 })
    const failed = limits.drawn(20_000)
    expect(Result.isFailure(failed) ? failed.failure : undefined).toMatchObject({
      _tag: "DrawError",
      reason: "BudgetExceeded"
    })
    const capped = limits.drawnTotal(20_000)
    expect([Array.map(capped.problems, (p) => p.code), capped.scene.marks.length]).toEqual([["too-large"], 0])
    const whole = Result.getOrThrow(limits.drawn())
    expect([Array.some(whole.problems, (p) => p.code === "too-large"), whole.scene.marks.length > 0]).toEqual([
      false,
      true
    ])
  }),
  "check-overlapping-words": Effect.gen(function*() {
    // At 390 px the ClientHello wraps and the drawing says where; at 1440 nothing does; pinned, it scrolls.
    const narrow = yield* overlapping.check(390)
    expect(narrow.width).toBe(390)
    expect(Array.map(narrow.problems, (p) => [p.code, p.at])).toEqual([
      ["wrapped", "/steps/c->s/text"],
      ["form-changed", "/layout"]
    ])
    expect((yield* overlapping.check(1440)).problems).toEqual([])
    const pinned = yield* overlapping.check(390, ["as-written"])
    expect(pinned.width).toBeGreaterThan(390)
    expect(Array.map(pinned.problems, (p) => p.code)).toEqual(["scrolls", "text-floor", "too-narrow"])
    expect((yield* exampleOf("check-overlapping-words")).story).toContain(`it needs ${pinned.width} px`)
  }),
  "check-gantt-missing-dependency": Effect.sync(() => {
    // The read goes on with one problem, at the model's path and the text's span. v24curent is five edits from v24c,
    // past its reach of three, so the problem offers no fix rather than guess.
    const [problem] = ganttCheck.problems
    expect(ganttCheck.read._tag).toBe("Success")
    expect(ganttCheck.problems).toHaveLength(1)
    expect(problem).toMatchObject({ code: "gantt/dropped-ref", severity: "warning", at: "/tasks/v24a/after/0" })
    expect(ganttCheck.underlined(problem?.span)).toBe("Active LTS :v24a, after v24curent, 2026-10-20")
    expect(problem?.fix).toBeUndefined()
  }),
  "check-contrast-dark": Effect.sync(() => {
    // The swapped token is the one problem, in dark only; its fix passes the audit.
    expect(Array.map(contrastDark.problems, (p) => [p.code, p.at])).toEqual([["low-contrast", "/dark/text"]])
    expect(contrastDark.again).toEqual([])
  }),
  "check-every-problem-code": Effect.gen(function*() {
    // A case for every built-in code and every type's own code (`Diagram.codes`), in declared order; each model
    // raises its code at the table's severity, with a fix exactly where the table says its problems carry one.
    const found = everyCode.raise()
    expect(Array.map(found, (c) => c.code)).toEqual(Array.map(Problem.codes, (c) => c.code))
    raisedAsDeclared(found, Problem.codes)
    const typeDeclared = Array.flatMap(keys, (k) => codecs[k].diagram.codes)
    const foundTypes = everyCode.raiseTypeCodes()
    expect(Array.sort(Array.map(foundTypes, (c) => c.code), String.Order)).toEqual(
      Array.sort(Array.map(typeDeclared, (c) => c.code), String.Order)
    )
    raisedAsDeclared(foundTypes, typeDeclared)
    // Both boards draw them all, a column for each severity.
    const e = yield* exampleOf("check-every-problem-code")
    const p = prepareExample(e)
    expect(at(p, 390).scene.description).toBe(
      "A kanban board of 36 cards in 3 columns (Errors 7, Warnings 22, Notes 7)."
    )
    const typesBoard = alsoOf(e, p, e.also![0]!)
    expect(Array.filter(typesBoard.found, (q) => q.severity !== "info")).toEqual([])
    expect(at(typesBoard, 390).scene.description).toBe(
      "A kanban board of 50 cards in 3 columns (Errors 7, Warnings 42, Notes 1)."
    )
  }),
  "testing-picture-bounds": Effect.sync(() => {
    // Clean at both widths: lint finds nothing, every label is inside the room and clear of the others.
    for (const scene of bounds.scenes) {
      expect(Scene.lint(scene), `${scene.width}`).toEqual([])
      expect(Array.filter(bounds.placed(scene), (r) => !r.ok)).toEqual([])
    }
    // The client's label pushed onto the server's: lint names the overlap.
    expect(Array.map(bounds.pushed(bounds.scenes[0]!), (p) => p.code)).toContain("overlap")
  }),
  "testing-mcp-transcript": Effect.map(transcript.replay, (now) => {
    // Replayed, nothing drifts; a server that summarised differently fails at that one field.
    expect(transcript.drift(transcript.recorded, now)).toEqual([])
    const changed = Array.map(
      now,
      (t, i) => (i === 2 ? { ...t, answer: { ...(t.answer as object), summary: "?" } } : t)
    )
    expect(transcript.drift(transcript.recorded, changed)).toEqual(["/2/answer/summary"])
  }),
  "testing-property-models": Effect.gen(function*() {
    // Three models of every type for the seed, each drawn with no error; the seed gives the same models again.
    const all = yield* propertyModels.every
    expect(Array.map(all, (r) => r.models)).toEqual(Array.map(keys, () => 3))
    expect(Array.flatMap(all, (r) => r.errors)).toEqual([])
    const again = yield* propertyModels.sample(Flowchart)
    expect(again).toEqual(yield* propertyModels.sample(Flowchart))
  }),
  "testing-drag-states": Effect.map(dragStates.walked, (states) => {
    // Every card's every state applies and checks clean.
    expect(states.length).toBeGreaterThan(dragStates.model.cards.length)
    expect(Array.filter(states, (s) => s.errors.length > 0)).toEqual([])
  }),
  "testing-every-example": Effect.map(
    examplesNamed(["testing-every-example", "flowchart-ready-gate", "check-limits"]),
    (examples) => {
      // The test for one example, run on this one and two others, gives what the docs' test checks: the declared
      // problems, the committed snapshots, safe SVGs.
      for (const e of examples) {
        const run = asTest.asTest(e)
        expect(run.raised, e.id).toEqual(run.declared)
        for (const s of run.snapshots) expect(s.text, e.id).toBe(read(`test/snapshots/${e.id}.${s.width}.txt`))
        expect(Array.every(run.svgs, Boolean), e.id).toBe(true)
      }
    }
  ),
  "testing-testfont": Effect.sync(() => {
    // Every label is 7 px a character at 14 px, and every node is its label and 14 px each side.
    for (const n of testFont.nodes) {
      expect(n.measured, n.part).toBe(n.label.length * 7)
      expect(n.width, n.part).toBe(n.label.length * 7 + 28)
    }
  })
})

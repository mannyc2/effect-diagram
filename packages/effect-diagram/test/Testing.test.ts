/** The test kits on real types (a flowchart, a chart, an order type): `geometry`, random edits, scene snapshots. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import type { Flowchart as FlowchartModel } from "effect-diagram/types/flowchart/model"
import { Pie } from "effect-diagram/types/pie"
import type { Model_ as PieModel } from "effect-diagram/types/pie"
import { Sequence } from "effect-diagram/types/sequence"
import type { Model_ as SequenceModel } from "effect-diagram/types/sequence"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const read = <M>(codec: Mermaid.Codec<M>, text: string): M => {
  const r = Mermaid.read([codec])(text)
  if (Result.isFailure(r)) throw new Error("does not read")
  return r.success.model as M
}
const draw = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, width = 600): Scene.Scene =>
  Effect.runSync(Diagram.draw(diagram)(model, { width }).pipe(Effect.provide(Testing.fixedText()))).scene

const flow = read(
  flowchart as Mermaid.Codec<FlowchartModel>,
  "flowchart TD\n  a[Start] --> b{Ok?}\n  b -->|yes| c[Done]\n  b -->|no| a"
)
const pie: PieModel = { slices: [{ label: "a", value: 1 }, { label: "b", value: 2 }, { label: "c", value: 3 }] }
const talk = read(
  sequence as Mermaid.Codec<SequenceModel>,
  "sequenceDiagram\n  Alice->>Bob: Hi\n  Bob-->>Alice: Hello\n  Note over Alice: thinks\n  Alice->>Bob: Bye"
)

describe("geometry", () => {
  const scene = draw(Flowchart, flow)

  it("checks a flowchart where it is drawn: arrows reach their nodes, labels sit in them, nodes stay apart", () => {
    expect(Testing.geometry(scene, "edges/a->b", { near: "nodes/a" })).toEqual({ law: "geometry", ok: true })
    expect(Testing.geometry(scene, "edges/a->b#head0", { near: "nodes/b" }).ok).toBe(true)
    expect(Testing.geometry(scene, "nodes/a#label", { inside: "nodes/a" }).ok).toBe(true)
    expect(Testing.geometry(scene, "edges/b->c#label", { inside: "edges/b->c#back" }).ok).toBe(true)
    // A part key picks all its marks; an arrow that only touches a node is apart from it.
    expect(Testing.geometry(scene, "nodes/a", { apart: ["nodes/b", "nodes/c", "edges/b->a"] }).ok).toBe(true)
    expect(Testing.geometry(scene, "nodes/a", { near: { x: 48, y: 36 } }).ok).toBe(true)
  })

  it("reports a miss with its distance, and a name nothing draws", () => {
    expect(Testing.geometry(scene, "nodes/a", { near: "nodes/c" }).message).toBe("nodes/a is 184 px from nodes/c")
    expect(Testing.geometry(scene, "nodes/a", { inside: { x: 0, y: 0, width: 50, height: 50 } }).message)
      .toBe("nodes/a reaches 30.2 px outside 0, 0, 50 x 50")
    expect(Testing.geometry(scene, "nodes/a#label", { apart: ["nodes/a"] }).message)
      .toBe("nodes/a#label overlaps nodes/a by 14 px")
    expect(Testing.geometry(scene, "nodes/a#label", { apart: ["nodes/a"] }, 15).ok).toBe(true)
    expect(Testing.geometry(scene, "nodes/a", { near: "nodes/x" })).toMatchObject({
      ok: false,
      counterexample: { part: "nodes/a", near: "nodes/x" },
      message: "nodes/x is not drawn"
    })
  })

  it("checks a chart's wedges and an order type's messages", () => {
    const wedges = draw(Pie, pie)
    expect(Testing.geometry(wedges, "slices/a", { apart: ["slices/b", "slices/c"] }).ok).toBe(true)
    expect(Testing.geometry(wedges, "slices/a", { near: "slices/b" }).ok).toBe(true)
    expect(Testing.geometry(wedges, "slices/c.share", { inside: "slices/c" }).ok).toBe(true)
    const lines = draw(Sequence, talk)
    // A part key that is also its main mark's id picks that mark (the head), so a lifeline goes by its own id;
    // the line stops short of Bob's lifeline, where its arrowhead takes over.
    expect(Testing.geometry(lines, "steps/Alice->Bob", { near: "participants/Alice.line" }).ok).toBe(true)
    expect(Testing.geometry(lines, "steps/Alice->Bob", { near: "participants/Bob.line" }).message)
      .toBe("steps/Alice->Bob is 8.1 px from participants/Bob.line")
    expect(Testing.geometry(lines, "steps/Alice->Bob.head", { near: "participants/Bob.line" }).ok).toBe(true)
    expect(Testing.geometry(lines, "steps/Alice->Bob.label", { apart: ["participants/Alice", "participants/Bob"] }).ok)
      .toBe(true)
    expect(Testing.geometry(lines, "steps/Alice->Bob#2", { inside: "steps/Alice->Bob" }).ok).toBe(false)
  })
})

describe("edits", () => {
  const types = [
    ["a flowchart", Flowchart, flow],
    ["a chart", Pie, pie],
    ["an order type", Sequence, talk]
  ] as const

  for (const [name, diagram, model] of types) {
    it.effect(`every edit of ${name} applies and checks, leaving the model it gives`, () =>
      Effect.gen(function*() {
        const d = diagram as Diagram.Diagram<unknown, unknown>
        const runs = yield* Arbitrary.sampleEffect(Testing.edits(d, model), { count: 40, seed: 1 })
        const ops = new Set<string>()
        let count = 0
        for (const run of runs) {
          let at: unknown = model
          for (const edit of run) {
            const applied = Patch.apply(d)(at, edit.patch)
            expect(Result.isSuccess(applied) && applied.success).toEqual(edit.model)
            expect(edit.patch.length).toBeGreaterThan(0)
            for (const op of edit.patch) ops.add(op.op)
            ;[at, count] = [edit.model, count + 1]
          }
        }
        expect(count).toBeGreaterThan(60)
        expect([...ops].sort()).toEqual(["add", "remove", "replace"])
        // The same seed gives the same edits.
        expect(yield* Arbitrary.sampleEffect(Testing.edits(d, model), { count: 40, seed: 1 })).toEqual(runs)
      }))
  }

  it.effect("serve an app's own edit handling as a property: its undo gives back the model before each edit", () =>
    Effect.gen(function*() {
      // A toy app that keeps a model and an undo stack of inverse patches.
      const app = (start: FlowchartModel) => {
        let [model, undo] = [start, [] as Array<Patch.Patch>]
        return {
          apply: (patch: Patch.Patch) => {
            const next = Patch.apply(Flowchart)(model, patch)
            if (Result.isSuccess(next)) [undo, model] = [[...undo, Patch.invert(Flowchart)(model, patch)], next.success]
          },
          undo: () => {
            const next = Patch.apply(Flowchart)(model, undo.pop() ?? [])
            if (Result.isSuccess(next)) model = next.success
          },
          model: () => model
        }
      }
      const same = Schema.toEquivalence(Flowchart)
      const result = yield* Arbitrary.checkEffect(Testing.edits(Flowchart, flow), (run) => {
        const it = app(flow)
        for (const edit of run) it.apply(edit.patch)
        for (const edit of [...run].reverse()) {
          if (!same(it.model(), edit.model)) return false
          it.undo()
        }
        return same(it.model(), flow)
      }, { seed: 2, runs: 30 })
      expect(result._tag).toBe("Passed")
    }))

  it.effect("a failing property shrinks to one edit", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(
        Testing.edits(Flowchart, flow),
        (run) => run.every((edit) => edit.model.nodes.some((n) => n.id === "a")),
        { seed: 3, runs: 200 }
      )
      expect(result._tag).toBe("Falsified")
      if (result._tag === "Falsified") expect(result.shrunkInput).toHaveLength(1)
    }))
})

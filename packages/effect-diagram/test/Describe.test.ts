/**
 * `Diagram.describe`: the model's own description, else the type's hook, else words from the catalog and the labels.
 * Every built-in type's scene says what `describe` says of its guide example, and a board's snapshot says what its
 * scene says.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Testing from "effect-diagram/testing"
import { AgentFlow } from "effect-diagram/types/agentflow"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import { BlockDiagram } from "effect-diagram/types/block"
import { C4Diagram } from "effect-diagram/types/c4"
import { ClassDiagram } from "effect-diagram/types/class"
import { Cynefin } from "effect-diagram/types/cynefin"
import { ErDiagram } from "effect-diagram/types/er"
import { EventModeling } from "effect-diagram/types/eventmodeling"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Gantt } from "effect-diagram/types/gantt"
import { GitGraph } from "effect-diagram/types/gitgraph"
import { Info } from "effect-diagram/types/info"
import { Ishikawa } from "effect-diagram/types/ishikawa"
import { Journey } from "effect-diagram/types/journey"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Packet } from "effect-diagram/types/packet"
import { Pie } from "effect-diagram/types/pie"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { Radar } from "effect-diagram/types/radar"
import { Railroad } from "effect-diagram/types/railroad"
import { RequirementDiagram } from "effect-diagram/types/requirement"
import { Sankey } from "effect-diagram/types/sankey"
import { Sequence } from "effect-diagram/types/sequence"
import { StateDiagram } from "effect-diagram/types/state"
import { Swimlane } from "effect-diagram/types/swimlane"
import { Timeline } from "effect-diagram/types/timeline"
import { Treemap } from "effect-diagram/types/treemap"
import { TreeView } from "effect-diagram/types/treeview"
import { UseCaseDiagram } from "effect-diagram/types/usecase"
import { Venn } from "effect-diagram/types/venn"
import { Wardley } from "effect-diagram/types/wardley"
import { XyChart } from "effect-diagram/types/xychart"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { drawing, example, Model, options, Toy } from "./toy.ts"

const TYPES: ReadonlyArray<Diagram.Any> = [
  AgentFlow,
  ArchitectureDiagram,
  BlockDiagram,
  C4Diagram,
  ClassDiagram,
  Cynefin,
  ErDiagram,
  EventModeling,
  Flowchart,
  Gantt,
  GitGraph,
  Info,
  Ishikawa,
  Journey,
  Kanban,
  Mindmap,
  Packet,
  Pie,
  QuadrantChart,
  Radar,
  Railroad,
  RequirementDiagram,
  Sankey,
  Sequence,
  StateDiagram,
  Swimlane,
  Timeline,
  Treemap,
  TreeView,
  UseCaseDiagram,
  Venn,
  Wardley,
  XyChart
]

/** The toy with a drawing that writes no description. */
const Mute = Diagram.make(Model, {
  ...options,
  name: "muteToy",
  drawing: (model, context) => Kernel.map(drawing(model, context), (scene) => ({ ...scene, description: "" }))
})

describe("Diagram.describe", () => {
  it("says a type with no hook from its catalog: the title, each collection's count, the first labels", () => {
    expect(Toy.describe).toBeUndefined()
    expect(Diagram.describe(Toy)(example)).toBe(
      "Review: a toy diagram of 3 nodes, 2 edges, 1 group and 1 note: Draft; Review; done."
    )
    const { title: _, ...untitled } = example
    expect(Diagram.describe(Mute)(untitled)).toBe(
      "A mute toy diagram of 3 nodes, 2 edges, 1 group and 1 note: Draft; Review; done."
    )
  })

  it("names four labels, an id where a part has none, and counts the rest", () => {
    const nodes = ["a", "b", "c", "d", "e", "f"].map((
      id,
      i
    ) => (i % 2 === 0 ? { id, label: id.toUpperCase() } : { id }))
    expect(Diagram.describe(Toy)({ nodes, edges: [{ from: "a", to: "b" }] })).toBe(
      "A toy diagram of 6 nodes and 1 edge: A; b; C; d and 2 more."
    )
    expect(Diagram.describe(Toy)({ nodes: [], edges: [] })).toBe("A toy diagram with no parts.")
  })

  it("takes the model's own description first, then the type's hook", () => {
    const Hooked = Diagram.make(Model, { ...options, describe: (m) => `${m.nodes.length} steps` })
    expect(Diagram.describe(Hooked)(example)).toBe("3 steps")
    const said = { ...example, description: "Said by its author." }
    expect(Diagram.describe(Hooked)(said)).toBe("Said by its author.")
    expect(Diagram.describe(Toy)(said)).toBe("Said by its author.")
  })

  it.effect(
    "says of every built-in type's guide example what its scene says, and the author's words when given",
    () =>
      Effect.gen(function*() {
        expect(TYPES.length).toBe(33)
        for (const type of TYPES) {
          const drawn = yield* Diagram.draw(type)(type.guide.example)
          expect(drawn.scene.description, type.name).not.toBe("")
          expect(Diagram.describe(type)(type.guide.example), type.name).toBe(drawn.scene.description)
          // Every model takes a description, which the scene says as given.
          const encoded = Schema.encodeSync(type)(type.guide.example)
          const said = Result.getOrThrow(Diagram.check(type)({ ...encoded, description: "Said by its author." }))
          expect([said.description, Diagram.describe(type)(said)], type.name).toEqual(
            Array(2).fill("Said by its author.")
          )
          expect((yield* Diagram.draw(type)(said)).scene.description, type.name).toBe("Said by its author.")
        }
      }).pipe(Effect.provide(Testing.fixedText())),
    120_000
  )

  it("says each count with a word that agrees with it, of every type's guide example and of one of each part", () => {
    // The guide example with each list of parts cut to its first: one step, one line, one section.
    const one = (model: unknown) =>
      Object.fromEntries(Object.entries(model ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 1) : v]))
    // A word for many: "sections", not "class", "status" or "series" (one or many).
    const many = (word: string) => /s$/.test(word) && !/(ss|us|is|series)$/.test(word)
    // A count and the word it counts ("2 use cases", "1 bar series"); "scored 1 to 5 of 5" counts nothing.
    const counts = (text: string) => [
      ...text.matchAll(/(?<![\w.,:-])(\d+) (?!(?:to|of|in|on|and|or)\b)((?:bar |line |use )?[a-z]+)/g)
    ]
    const wrong: Array<string> = []
    for (const type of TYPES) {
      const said = [type.guide.example, one(type.guide.example)].map((model) => Diagram.describe(type)(model))
      // The words a count of one takes, so a count of two or none that takes one is wrong too.
      const ones = new Set(said.flatMap((text) => counts(text).flatMap(([, n, word]) => (n === "1" ? [word] : []))))
      for (const [all, n, word] of said.flatMap(counts)) {
        if (n === "1" ? many(word ?? "") : ones.has(word ?? "") && !many(word ?? "")) wrong.push(`${type.name}: ${all}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it.effect("is what a board's snapshot says: the scene's description", () =>
    Effect.gen(function*() {
      const example = Kanban.guide.example as KanbanModel
      const model = { ...example, description: "The sprint." }
      const session = yield* Testing.TestSession.make(Kanban)(model, { animate: false })
      expect((yield* session.board.snapshot).description).toBe("The sprint.")
      const plain = yield* Testing.TestSession.make(Kanban)(example, { animate: false })
      const said = (yield* plain.board.snapshot).description
      expect([said, (yield* plain.state).scene.description]).toEqual([
        Diagram.describe(Kanban)(example),
        said
      ])
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))
})

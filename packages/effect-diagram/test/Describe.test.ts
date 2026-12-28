/**
 * `Diagram.describe`: the model's own description, else the type's hook, else words from the catalog and the labels.
 * Every drawing's scene says what `describe` says of its model, a type's of one's own as a built-in one's, and a
 * board's snapshot says what its scene says.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as D from "effect-diagram/kit/Draw"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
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
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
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
  drawing: (model, context) => Effect.map(drawing(model, context), (scene) => ({ ...scene, description: "" }))
})

const decodeSequence = Schema.decodeEffect(Sequence.schema)

describe("Diagram.describe", () => {
  it("says every built-in type's words one way: the head, the counts, what they sit in, the names, the lines", () => {
    const counts = [[3, "step", "steps"], [1, "line", "lines"]] as const
    expect(D.says({ kind: "flowchart", counts })).toBe("A flowchart of 3 steps and 1 line.")
    expect(D.says({ title: "Plan", kind: "event model", counts: [[0, "frame", "frames"]] }))
      .toBe("Plan: an event model of 0 frames.")
    expect(D.says({ title: "", kind: "Ishikawa diagram", within: [2, "category", "categories"], detail: ", for X" }))
      .toBe("An Ishikawa diagram in 2 categories, for X.")
    const items = ["a", "b", "c", "d", "e", "f"]
    expect(D.says({ kind: "mind map", items })).toBe("A mind map: a; b; c; d and 2 more.")
    expect(D.says({ kind: "mind map", items: ["", ...items] })).toBe("A mind map: a; b; c; d and 2 more.")
    expect(D.says({ kind: "mind map", items: [""] })).toBe("A mind map.")
    expect(D.says({ kind: "pie chart", items, most: Infinity })).toBe("A pie chart: a; b; c; d; e; f.")
    expect(D.says({ kind: "packet", counts: [[1, "field", "fields"]], lines: ["- a: bits 0-7", "- b"] }))
      .toBe("A packet of 1 field.\n- a: bits 0-7\n- b")
    expect([D.listed([]), D.listed(["a"]), D.listed(["a", "b", "c"])]).toEqual(["", "a", "a, b and c"])
    expect(D.namesOf([{ id: "a", label: "A" }, { id: "b" }])).toEqual(["A", "b"])
  })

  it("says a type with no hook from its catalog: the title, each collection's count, the first labels", () => {
    expect(Diagram.describe(Toy, example)).toBe(
      "Review: a toy diagram of 3 nodes, 2 edges, 1 group and 1 note: Draft; Review; done."
    )
    const { title: _, ...untitled } = example
    expect(Diagram.describe(Mute, untitled)).toBe(
      "A mute toy diagram of 3 nodes, 2 edges, 1 group and 1 note: Draft; Review; done."
    )
  })

  it("names four labels, an id where a part has none, and counts the rest", () => {
    const nodes = Array.map(["a", "b", "c", "d", "e", "f"], (
      id,
      i
    ) => (i % 2 === 0 ? { id, label: String.toUpperCase(id) } : { id }))
    expect(Diagram.describe(Toy, { nodes, edges: [{ from: "a", to: "b" }] })).toBe(
      "A toy diagram of 6 nodes and 1 edge: A; b; C; d and 2 more."
    )
    expect(Diagram.describe(Toy, { nodes: [], edges: [] })).toBe("A toy diagram with no parts.")
  })

  it("leaves a part whose label is empty out of the names, in a graph type and beside them", () => {
    const parts = [{ id: "a", label: "" }, { id: "b", label: "B" }]
    expect([
      Diagram.describe(Flowchart, { nodes: parts, edges: [] }),
      Diagram.describe(StateDiagram, { states: parts, transitions: [] }),
      Diagram.describe(UseCaseDiagram, { actors: [], useCases: parts, relationships: [] }),
      Diagram.describe(Mindmap, { nodes: [{ id: "r" }, ...Array.map(parts, (p) => ({ ...p, parent: "r" }))] }),
      Diagram.describe(GitGraph, { branches: [{ id: "a", name: "" }, { id: "b", name: "B" }], commits: [] })
    ]).toEqual([
      "A flowchart of 2 steps and 0 lines: B.",
      "A state diagram of 2 states and 0 transitions: B.",
      "A use case diagram of 0 actors, 2 use cases and 0 relationships: B.",
      "A mind map of 3 ideas, around r: B.",
      "A git graph of 0 commits in 2 branches: B."
    ])
  })

  it.effect("names a sequence's message ends by the participants' names, as the drawing shows them", () =>
    Effect.gen(function*() {
      // cli-describe (lane fixes-e): the PKCE sequence's messages were heard as `U to C`, the participants' ids.
      const model = {
        participants: [{ id: "U", label: "User" }, { id: "C", label: "Client app" }, { id: "S" }],
        steps: [
          { type: "message", from: "U", to: "C", text: "Sign in" },
          { type: "message", from: "C", to: "S", text: "Authorize" }
        ]
      }
      expect(Diagram.describe(Sequence, yield* decodeSequence(model))).toBe(
        "A sequence of 3 participants and 2 messages, between User, Client app and S: User to Client app: Sign in; Client app to S: Authorize."
      )
    }))

  it("takes the model's own description first, then the type's hook", () => {
    const Hooked = Diagram.make(Model, { ...options, describe: (m) => `${m.nodes.length} steps` })
    expect(Diagram.describe(Hooked, example)).toBe("3 steps")
    const said = { ...example, description: "Said by its author." }
    expect(Diagram.describe(Hooked, said)).toBe("Said by its author.")
    expect(Diagram.describe(Toy, said)).toBe("Said by its author.")
    // A blank is no words: a reader who can't see the drawing would be told nothing.
    for (const description of ["", "  ", "\n"]) {
      const blank = { ...example, description }
      expect(Diagram.describe(Hooked, blank)).toBe("3 steps")
    }
  })

  it.effect(
    "says of every built-in type's guide example what its scene says, and the author's words when given",
    () =>
      Effect.gen(function*() {
        expect(TYPES.length).toBe(33)
        for (const type of TYPES) {
          const drawn = yield* Diagram.draw(type, type.guide.example)
          expect(drawn.scene.description, type.name).not.toBe("")
          expect(Diagram.describe(type, type.guide.example), type.name).toBe(drawn.scene.description)
          // Every model takes a description, which the scene says as given.
          const encoded = yield* Schema.encodeEffect(type.schema)(type.guide.example)
          const said = Result.getOrThrow(Diagram.check(type, { ...encoded, description: "Said by its author." }))
          expect([said.description, Diagram.describe(type, said)], type.name).toEqual(
            globalThis.Array(2).fill("Said by its author.")
          )
          expect((yield* Diagram.draw(type, said)).scene.description, type.name).toBe("Said by its author.")
        }
      }).pipe(Effect.provide(Testing.fixedText())),
    120_000
  )

  it("says each count with a word that agrees with it, of every type's guide example and of one of each part", () => {
    // The guide example with each list of parts cut to its first, and to its last: one step, one line, one leaf.
    const cut = (model: unknown, end: (parts: Array<unknown>) => Array<unknown>) =>
      Record.fromEntries(Array.map(Record.toEntries(model ?? {}), ([k, v]) => [k, Array.isArray(v) ? end(v) : v]))
    // Each count word, one and many, as the types give them (no English rule makes a plural here).
    // dprint-ignore: a table, a few forms per line
    const forms: ReadonlyArray<readonly [string, string]> = [
      ["actor", "actors"], ["axis", "axes"], ["bar series", "bar series"], ["bit", "bits"], ["block", "blocks"],
      ["boundary", "boundaries"], ["branch", "branches"], ["card", "cards"], ["category", "categories"],
      ["cause", "causes"], ["class", "classes"], ["column", "columns"], ["commit", "commits"],
      ["component", "components"], ["curve", "curves"], ["directory", "directories"], ["domain", "domains"], ["edge", "edges"],
      ["element", "elements"], ["entity", "entities"], ["field", "fields"], ["file", "files"], ["flow", "flows"],
      ["frame", "frames"], ["group", "groups"], ["idea", "ideas"], ["item", "items"], ["lane", "lanes"], ["leaf", "leaves"],
      ["line", "lines"], ["line series", "line series"], ["link", "links"], ["merge", "merges"], ["message", "messages"], ["move", "moves"],
      ["node", "nodes"], ["overlap", "overlaps"], ["participant", "participants"], ["period", "periods"],
      ["point", "points"], ["relation", "relations"], ["relationship", "relationships"],
      ["requirement", "requirements"], ["rule", "rules"], ["section", "sections"], ["service", "services"],
      ["set", "sets"], ["slice", "slices"], ["state", "states"], ["step", "steps"], ["task", "tasks"],
      ["transition", "transitions"], ["use case", "use cases"]
    ]
    // A count and the word it counts ("2 use cases", "1 bar series"); "scored 1 to 5", "0 at the middle", "2 more" count nothing.
    const counts = (text: string) => [
      ...String.matchAll(
        text,
        /(?<![\w.,:-])(\d+) (?!(?:to|of|in|on|and|or|at|more)\b)((?:bar|line) series|use cases?|[a-z]+)/g
      )
    ]
    const wrong = new globalThis.Array<string>()
    const unknown = new globalThis.Array<string>()
    for (const type of TYPES) {
      const example = type.guide.example
      for (const model of [example, cut(example, (v) => v.slice(0, 1)), cut(example, (v) => v.slice(-1))]) {
        for (const [all, n, word] of counts(Diagram.describe(type, model))) {
          const form = Option.getOrUndefined(Array.findFirst(forms, ([one, many]) => word === one || word === many))
          // No "1 sections", no "2 section": the word for 1 with 1, the word for many with any other number.
          if (form === undefined) unknown.push(`${type.name}: ${all}`)
          else if (word !== form[n === "1" ? 0 : 1]) wrong.push(`${type.name}: ${all}`)
        }
      }
    }
    expect({ wrong, unknown }).toEqual({ wrong: [], unknown: [] })
  })

  it.effect("is what a board's snapshot says: the scene's description", () =>
    Effect.gen(function*() {
      const example = Kanban.guide.example
      const model = { ...example, description: "The sprint." }
      const session = yield* Testing.TestSession.make(Kanban)(model, { animate: false })
      expect((yield* session.board.snapshot).description).toBe("The sprint.")
      const plain = yield* Testing.TestSession.make(Kanban)(example, { animate: false })
      const said = (yield* plain.board.snapshot).description
      expect([said, (yield* plain.state).scene.description]).toEqual([
        Diagram.describe(Kanban, example),
        said
      ])
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))
})

describe("the words a drawing carries", () => {
  it.effect("names what a drawing that names nothing drew: the type, the model's title and the type's words", () =>
    Effect.gen(function*() {
      const saysOf = <M, E>(d: Diagram.Diagram<M, E>, model: M) =>
        Effect.map(Diagram.draw(d, model), ({ prepared, scene }) => {
          expect([prepared.scene.type, prepared.scene.title, prepared.scene.description]).toEqual(
            [scene.type, scene.title, scene.description]
          )
          return [scene.type, scene.title, scene.description]
        })
      const bare: Diagram.Drawing<typeof example> = () => Effect.succeed(Scene.empty(100, 50))
      const Bare = Diagram.make(Model, { ...options, name: "bare", drawing: bare })
      const words = "Review: a bare diagram of 3 nodes, 2 edges, 1 group and 1 note: Draft; Review; done."
      expect(yield* saysOf(Bare, example)).toEqual(["bare", "Review", words])
      const Hooked = Diagram.make(Model, { ...options, name: "bare", drawing: bare, describe: () => "Three steps." })
      expect(yield* saysOf(Hooked, example)).toEqual(["bare", "Review", "Three steps."])
      const { title: _, ...untitled } = example
      const said = { ...untitled, description: "Said by its author." }
      expect(yield* saysOf(Hooked, said)).toEqual(["bare", "", "Said by its author."])
      // What the drawing says itself stands.
      const own = { type: "mine", title: "My title", description: "My words." }
      const Own = Diagram.make(Model, {
        ...options,
        name: "bare",
        drawing: () => Effect.succeed({ ...Scene.empty(100, 50), ...own })
      })
      expect(yield* saysOf(Own, example)).toEqual(["mine", "My title", "My words."])
      // A type left blank is no name.
      const blank = { ...Scene.empty(100, 50), type: "" }
      const Blank = Diagram.make(Model, { ...options, name: "bare", drawing: () => Effect.succeed(blank) })
      expect(yield* saysOf(Blank, example)).toEqual(["bare", "Review", words])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("draws without the words of a `describe` that throws, and says so", () =>
    Effect.gen(function*() {
      const Failing = Diagram.make(Model, {
        ...options,
        name: "bare",
        drawing: () => Effect.succeed(Scene.empty(100, 50)),
        describe: () => {
          throw new Error("no first node")
        }
      })
      const { problems, scene } = yield* Diagram.draw(Failing, example)
      expect([scene.type, scene.title, scene.description, scene.width]).toEqual(["bare", "Review", "", 100])
      expect(problems).toEqual([
        { code: "omitted", severity: "warning", at: "", message: "the bare `describe` threw: no first node" }
      ])
      // A model that says its own words never asks for them.
      const own = { ...example, description: "Said by its author." }
      const said = yield* Diagram.draw(Failing, own)
      expect([said.scene.description, said.problems]).toEqual(["Said by its author.", []])
      // An agent's draw asks for the words again, where a drawing has none.
      const drawn = yield* Agent.draw({ diagram: { type: "bare", model: example }, as: "words" }).pipe(
        Effect.provide(Layer.mergeAll(Agent.refs(), Diagram.register([Failing]), Text.layerFontsBuiltin))
      )
      expect(drawn).toMatchObject({ _tag: "Words", words: "", problems: [{ code: "omitted" }] })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("takes a blank from `describe` for no words", () =>
    Effect.gen(function*() {
      const Silent = Diagram.make(Model, {
        ...options,
        name: "bare",
        drawing: () => Effect.succeed(Scene.empty(100, 50)),
        describe: () => "  "
      })
      const { problems, scene } = yield* Diagram.draw(Silent, example)
      expect([scene.description, problems]).toEqual(["", []])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("names the scenes a drawing shows on its way as it names the drawing", () =>
    Effect.gen(function*() {
      const Showing = Diagram.make(Model, {
        ...options,
        name: "bare",
        drawing: () =>
          Effect.map(Kernel.Provisional, (show) => {
            show?.(Scene.empty(100, 20))
            return Scene.empty(100, 50)
          }),
        describe: () => "Three steps."
      })
      const drawn = yield* Stream.runCollect(Diagram.scenes(Showing)(Stream.make(example)))
      expect(
        Array.map(drawn, ({ scene }) => [scene.height, scene.provisional, scene.type, scene.title, scene.description])
      ).toEqual([
        [20, true, "bare", "Review", "Three steps."],
        [50, false, "bare", "Review", "Three steps."]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

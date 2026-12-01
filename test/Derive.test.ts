/**
 * The drag a type's Schema gives (REDESIGN.md at f57f40e5a, "Drag and motion for every type"): a documented example of each of
 * the 33 types walked by the library's own explorer, with no trouble on any, what a drag derived from the Schema
 * may change and may not (decision 3), and what the references its Schema names reconnect. With the flowchart's own
 * moves, a drag reaches every state those moves and the references its Schema names list for a node or a line.
 */
import { describe, expect, it } from "@effect/vitest"
import { Option, Result, Schema } from "effect"
import { readdirSync } from "node:fs"
import { type Mark, Problem, type Selector, Type } from "effect-diagram"
import { Drag, Explore } from "effect-diagram/drag"
import { Ptr, Where } from "effect-diagram/examples"
import * as Types from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { renderMermaid, typeOf } from "./reading.ts"

/** The most marks an example walked here draws: Mermaid's sankey of the UK's energy, 164 marks, takes minutes. */
const MOST_MARKS = 120

/** How long one type's walk may take, in milliseconds, before it counts as one that never ends. */
const WALK_TIME = 120_000

/** Each type's module, by its name. */
const moduleOf = (name: string): Type.AnyModule => typeOf(name)

/** Whether a part of the drawing has somewhere to go. */
const movable = (module: Type.AnyModule, model: unknown, marks: ReadonlyArray<Mark.Mark>): boolean => {
  const rules = Drag.of(module)
  return marks.some((mark) => mark.of.length > 0 && rules.moves(model, mark.of).states.length > 0)
}

/**
 * Each type's example to walk, by its name: the first documented one, drawn in at most MOST_MARKS marks, with a part
 * that has somewhere to go, or the first one drawn where none has.
 */
const WALKED: ReadonlyMap<string, unknown> = (() => {
  const drawn = new Map<string, Array<Readonly<{ model: unknown; marks: ReadonlyArray<Mark.Mark> }>>>()
  for (const file of readdirSync(new URL("./corpus/", import.meta.url)).filter((each) => each.endsWith("-docs.json"))) {
    for (const text of corpus(file.slice(0, -"-docs.json".length))) {
      const rendered = renderMermaid(text)
      if (Result.isFailure(rendered)) continue
      const { type, model, picture } = rendered.success
      drawn.set(type.name, [...(drawn.get(type.name) ?? []), { model, marks: picture.marks }])
    }
  }
  return new Map(
    [...drawn].map(([name, examples]) => {
      const small = examples.filter((example) => example.marks.length <= MOST_MARKS)
      return [name, (small.find((example) => movable(moduleOf(name), example.model, example.marks)) ?? small[0] ?? examples[0])?.model] as const
    })
  )
})()

/**
 * The types whose drag reaches nothing, by why. A row goes when its type's parts can move, and nothing is added to
 * make a change pass.
 */
const STILL: Readonly<Record<string, string>> = {
  info: "its model holds no list"
}

/** A model read from Mermaid, as the type's module types it. */
const read = <M>(module: Type.Module<M>, text: string): M => {
  const rendered = renderMermaid(text)
  if (Result.isFailure(rendered) || rendered.success.type.name !== module.type.name) throw new Error(`Didn't read a ${module.type.name}: ${text}`)
  return rendered.success.model as M
}

/** A mark that draws the part at a path, as a page's press gives the drag one. */
const markOf = (of: Mark.Mark["of"]): Mark.Mark => ({ id: "held", role: "held", of, shape: { type: "box", x: 0, y: 0, width: 10, height: 10 } })

const labels = <S>(rules: Drag.Rules<S>, state: S, of: Mark.Mark["of"]): ReadonlyArray<string> => rules.moves(state, of).states.map((moved) => moved.label)

/** The parts of a list, each once, in any order: what a reorder or a move keeps. */
const sorted = (parts: ReadonlyArray<unknown>): ReadonlyArray<string> => parts.map((part) => JSON.stringify(part)).sort()

const NAMES = [...WALKED.keys()].sort()

describe("each type's drag, its Schema's and its own moves, walked", () => {
  it("has a documented example of each of the 33 types", () => {
    expect(NAMES).toHaveLength(33)
  })

  // A walk is held to its 120 drags, not to a time. Each drag draws every state it can drop, so c4's walk, whose
  // lines can end at any of its parts, takes 11 s alone and has taken 34 s beside the other gates, past vitest's 30.
  // WALK_TIME is what only a walk that never ends reaches.
  it.each(NAMES)(
    "walks %s with no trouble",
    (name) => {
      const report = Explore.walk(Drag.subject(Drag.of(moduleOf(name)), WALKED.get(name)), { states: 6, actions: 120 })
      expect(report.troubles.map(Explore.describe)).toEqual([])
      expect(report.drops > 0 ? "drops" : STILL[name]).toBe(STILL[name] ?? "drops")
    },
    WALK_TIME
  )
})

describe("what a derived drag changes", () => {
  const pie = read(Types.Pie, 'pie title Pets\n "Dogs" : 386\n "Cats" : 85\n "Rats" : 15')

  it("reorders a pie's slices, keeping each one, and leaves their values the data", () => {
    const rules = Drag.derive(Types.Pie)
    expect(labels(rules, pie, ["slices", 0])).toEqual(["Before “Rats”", "Last"])
    expect(rules.moves(pie, ["slices", 0]).slides).toEqual([])
    for (const moved of rules.moves(pie, ["slices", 0]).states) expect(sorted(moved.state.slices)).toEqual(sorted(pie.slices))
  })

  /** A part held at its middle, and where one drag of it through some points drops it at each. */
  const holding = <S>(rules: Drag.Rules<S>, state: S, of: Mark.Mark["of"]) => {
    const subject = Drag.subject(rules, state)
    const picture = subject.draw(state)
    const held = picture.marks.find((mark) => mark.press === true && mark.of.join() === of.join())
    const spec = held === undefined ? undefined : subject.drag(state, held.id)
    if (held === undefined || spec === undefined) throw new Error(`Nothing holds ${of.join(".")}`)
    const context: Drag.Context<S> = { draw: subject.draw, part: held.id, anchor: { x: 0.5, y: 0.5 }, start: state, check: subject.check }
    const through = (pointers: ReadonlyArray<Readonly<{ x: number; y: number }>>): ReadonlyArray<S> => {
      let memory = Drag.start(spec, context)
      return pointers.map((pointer) => {
        const step = Drag.step(spec, context, memory, pointer)
        memory = step.memory
        return step.drop
      })
    }
    return { picture, check: subject.check, through }
  }

  it("slides a quadrant point's x and y, and keeps the point on the chart", () => {
    const quadrant = read(Types.Quadrant, "quadrantChart\n x-axis Low --> High\n y-axis Low --> High\n A: [0.3, 0.6]\n B: [0.7, 0.2]")
    const rules = Drag.derive(Types.Quadrant)
    expect(rules.moves(quadrant, ["points", 0]).slides).toEqual([{ path: ["points", 0, "x"], least: 0, most: 1 }, { path: ["points", 0, "y"], least: 0, most: 1 }])
    const { picture, through } = holding(rules, quadrant, ["points", 0])
    // Dragged past the chart's right edge, and past its top, the point stops at the edge.
    expect(through([{ x: picture.width + 300, y: picture.height / 2 }])[0]?.points[0]?.x).toBeCloseTo(1, 6)
    expect(through([{ x: picture.width / 2, y: -300 }])[0]?.points[0]?.y).toBeCloseTo(1, 6)
  })

  it("slides a Wardley map's component across the map, stops it at the map's edge, where its check takes it, and brings it back", () => {
    const wardley = read(Types.Wardley, "wardley-beta\ntitle Tea\nanchor Business [0.95, 0.63]\ncomponent Cup of Tea [0.79, 0.61]\nBusiness->Cup of Tea")
    const rules = Drag.derive(Types.Wardley)
    expect(rules.moves(wardley, ["nodes", 1]).slides).toEqual([
      { path: ["nodes", 1, "evolution"], least: 0, most: 100 },
      { path: ["nodes", 1, "visibility"], least: 0, most: 100 }
    ])
    const { picture, check, through } = holding(rules, wardley, ["nodes", 1])
    const inside = { x: 600, y: 300 }
    const [past, back] = through([{ x: picture.width + 400, y: 300 }, inside])
    expect(past?.nodes[1]?.evolution).toBeCloseTo(100, 6)
    expect(past === undefined ? false : check?.(past)).toBe(true)
    // Back on the map, the component is where a drag straight there puts it, not where it was pressed.
    const [straight] = through([inside])
    expect(straight?.nodes[1]?.evolution).not.toBe(61)
    expect(back?.nodes[1]?.evolution).toBeCloseTo(straight?.nodes[1]?.evolution ?? Number.NaN, 3)
  })

  it("switches an architecture edge's end to another side", () => {
    const architecture = read(Types.Architecture, "architecture-beta\n service a(server)[A]\n service b(server)[B]\n a:R --> L:b")
    const switched = Drag.derive(Types.Architecture).moves(architecture, ["edges", 0]).states.filter((moved) => moved.move === "switch")
    expect(switched.map((moved) => moved.label)).toEqual(["From side L", "To side R", "From side T", "To side T", "From side B", "To side B"])
    expect(switched[0]?.state.edges[0]?.from).toEqual({ id: "a", side: "L" })
  })

  const kanban = read(Types.Kanban, "kanban\n todo[Todo]\n  a[Write]\n  b[Test]\n done[Done]\n  c[Ship]")

  it("moves a kanban card into another column, at each place there", () => {
    expect(labels(Drag.derive(Types.Kanban), kanban, ["columns", 0, "cards", 0])).toEqual(["Last", "Into “Done”, before “Ship”", "Into “Done”, last"])
  })

  it("moves a mind map's node under another, and never under itself or a node of its own", () => {
    const mindmap = read(Types.Mindmap, "mindmap\n root((r))\n  x\n   x1\n  y")
    expect(labels(Drag.derive(Types.Mindmap), mindmap, ["root", "children", 0])).toEqual(["Last", "Into “y”, last"])
  })

  it("says a part with no name by its place in the list the reader sees", () => {
    const flowchart = read(Types.Flowchart, "flowchart LR\n a --> b\n b --> c\n b --> d")
    // Held, the first line goes before the third, b to d, or last.
    expect(labels(Drag.derive(Types.Flowchart), flowchart, ["edges", 0]).filter((label) => label.startsWith("Before") || label === "Last")).toEqual(["Before part 3", "Last"])
  })

  it("finds the member of a union a part takes, as a railroad's choice holds its terminals", () => {
    const railroad = read(Types.Railroad, 'railroad-ebnf-beta\ndigit = "0" | "1" | "2" ;')
    expect(labels(Drag.derive(Types.Railroad), railroad, ["rules", 0, "definition", "alternatives", 0])).toEqual(["Before “2”", "Last"])
  })

  it("lists each state unchecked, and keeps a drag to those the type's check accepts", () => {
    const git = read(Types.GitGraph, "gitGraph\n commit\n branch dev\n checkout dev\n commit\n checkout main\n merge dev")
    const states = Drag.derive(Types.GitGraph).moves(git, ["ops", 5]).states.map((moved) => moved.state)
    const refused = states.filter((state) => Problem.errors(Types.GitGraph.type.check(state)).length > 0)
    // A merge of dev before dev is made, or before its commit, is no git graph.
    expect(refused.length).toBeGreaterThan(0)
    const subject = Drag.subject(Drag.derive(Types.GitGraph), git)
    expect(refused.map((state) => subject.check?.(state))).toEqual(refused.map(() => false))
    expect(states.filter((state) => subject.check?.(state) === true)).toHaveLength(states.length - refused.length)
  })

  it("gives a part with nowhere to go no drag, and a press on one that can go the state it was pressed in", () => {
    const rules = Drag.derive(Types.Pie)
    expect(Option.isNone(Drag.spec(rules, pie, markOf([])))).toBe(true)
    expect(Option.isNone(Drag.spec(rules, pie, markOf(["title"])))).toBe(true)
    const spec = Drag.spec(rules, pie, markOf(["slices", 1]))
    expect(Option.isSome(spec) && spec.value._tag === "Closest" && spec.value.specs[0]?._tag === "Fixed" ? spec.value.specs[0].state : undefined).toBe(pie)
  })

  it("lets a page narrow the drag to the parts a selector picks and some kinds of change", () => {
    const selected = (select: Selector.Selector) => Result.getOrThrow(Drag.of(Types.Kanban, { select }))
    expect(labels(selected("column"), kanban, ["columns", 0, "cards", 0])).toEqual([])
    expect(labels(selected("card"), kanban, ["columns", 0, "cards", 0])).toHaveLength(3)
    const onlyA = selected({ card: "a" })
    expect([labels(onlyA, kanban, ["columns", 0, "cards", 0]).length, labels(onlyA, kanban, ["columns", 0, "cards", 1])]).toEqual([3, []])
    expect(labels(selected({ card: true, not: { card: "a" } }), kanban, ["columns", 0, "cards", 0])).toEqual([])
    expect(labels(Drag.of(Types.Kanban, { moves: ["reorder"] }), kanban, ["columns", 0, "cards", 0])).toEqual(["Last"])
  })

  it("refuses a selector that names a part its type lacks, with the type's parts listed", () => {
    const problems = (select: Selector.Selector) => Result.match(Drag.of(Types.Kanban, { select }), { onSuccess: () => [], onFailure: (error) => error.problems })
    expect(problems("cards")[0]?.what).toMatch(/"diagram" \| "column" \| "card"/)
    expect(problems({ crad: true })).toMatchObject([{ code: "unknown-key", path: "crad", fix: "Change the key to `\"card\"`" }])
    expect(problems({ card: { lable: "Write" } })).toMatchObject([{ code: "unknown-key", path: "card.lable" }])
  })

  it("offers a type's own moves first, then the Schema's, each state once and none that changes nothing", () => {
    const Model = Schema.Struct({ items: Schema.Array(Schema.String) })
    type Model = typeof Model.Type
    const type: Type.Type<Model> = Type.make({ name: "list", title: () => "", check: () => [], draw: () => ({ title: "", width: 0, height: 0, marks: [] }), describe: () => "" })
    const state: Model = { items: ["a", "b", "c"] }
    const module: Type.Module<Model> = { Model, type, moves: (model) => [{ move: "reorder", label: "Mine", state: { items: ["b", "a", "c"] } }, { move: "switch", label: "No change", state: model }] }
    // The Schema's "Before “c”" makes the type's "Mine", so it goes.
    expect(labels(Drag.of(module), state, ["items", 0])).toEqual(["Mine", "Last"])
    expect(labels(Drag.derive(module), state, ["items", 0])).toEqual(["Before “c”", "Last"])
  })
})

describe("what a reference the Schema names reconnects", () => {
  const subgraph = read(Types.Flowchart, "flowchart LR\n subgraph g1\n a[Ask] --> b[Check]\n end\n b --> c[Done]\n b --> d[Retry]")
  const flowchart = Drag.derive(Types.Flowchart)
  const reconnects = <S>(rules: Drag.Rules<S>, state: S, of: Mark.Mark["of"]): ReadonlyArray<string> =>
    rules.moves(state, of).states.flatMap((moved) => (moved.move === "reconnect" ? [moved.label] : []))

  it("reconnects a line's end to each other node and to each group, and takes a node out of its group", () => {
    expect(reconnects(flowchart, subgraph, ["edges", 0])).toEqual([
      "From “Check”", "To “Ask”", "From “Done”", "To “Done”", "From “Retry”", "To “Retry”", "From “g1”", "To “g1”"
    ])
    const out = flowchart.moves(subgraph, ["nodes", 0]).states.find((moved) => moved.label === "No group")
    expect(out?.state.nodes[0]).toEqual({ id: "a", label: "Ask" })
  })

  it("reconnects a reference in the member of a union a part takes, as a sequence's message names its participants", () => {
    const sequence = read(Types.Sequence, "sequenceDiagram\n participant Carol\n Alice->>Bob: Hi")
    expect(reconnects(Drag.derive(Types.Sequence), sequence, ["items", 0])).toEqual(["From “Carol”", "To “Carol”", "From “Bob”", "To “Alice”"])
  })

  it("reconnects a reference in a record a part holds, as an architecture edge's ends hold their services' ids", () => {
    const architecture = read(Types.Architecture, "architecture-beta\n service a(server)[A]\n service b(server)[B]\n service c(server)[C]\n a:R --> L:b")
    const moved = Drag.derive(Types.Architecture).moves(architecture, ["edges", 0]).states.filter((each) => each.move === "reconnect")
    expect(moved.map((each) => each.label)).toEqual(["From “B”", "To “A”", "From “C”", "To “C”"])
    expect(moved[2]?.state.edges[0]?.from).toEqual({ id: "c", side: "R" })
  })

  /** Of the states listed that change the diagram, those a drag doesn't reach, and how many are listed. */
  const missed = (rules: Drag.Rules<typeof subgraph>, listed: ReadonlyArray<unknown>, state: typeof subgraph, of: Mark.Mark["of"]): Readonly<{ reached: number; missed: ReadonlyArray<string> }> => {
    const key = (value: unknown): string => JSON.stringify(value)
    const derived = new Set(rules.moves(state, of).states.map((moved) => key(moved.state)))
    const changed = listed.map(key).filter((each) => each !== key(state))
    return { reached: changed.length, missed: changed.filter((each) => !derived.has(each)) }
  }

  /** A line's end at each node: every node it can be reconnected to, whether or not the flowchart's rule keeps it there. */
  const endsAt = (diagram: typeof subgraph, edge: number, end: "from" | "to"): ReadonlyArray<typeof subgraph> =>
    diagram.nodes.map((node) => ({ ...diagram, edges: diagram.edges.map((each, index) => (index === edge ? { ...each, [end]: node.id } : each)) }))

  /** A node in each group, and out of every group: every group move it can make, whether or not the rule keeps it. */
  const groupsAt = (diagram: typeof subgraph, index: number): ReadonlyArray<typeof subgraph> => {
    const node = diagram.nodes[index]
    if (node === undefined) return []
    const { group: _, ...outside } = node
    const moved = [...(diagram.groups ?? []).map((group) => ({ ...node, group: group.id })), outside]
    return moved.map((each) => ({ ...diagram, nodes: diagram.nodes.map((other, at) => (at === index ? each : other)) }))
  }

  it("reaches a line's end at every other node, whichever of them the flowchart's rule keeps", () => {
    for (const diagram of [Ptr.feeds, subgraph]) {
      const found = diagram.edges.map((_, index) => missed(flowchart, [...endsAt(diagram, index, "from"), ...endsAt(diagram, index, "to")], diagram, ["edges", index]))
      expect(found.flatMap((each) => each.missed)).toEqual([])
      expect(found.reduce((sum, each) => sum + each.reached, 0)).toBeGreaterThan(0)
    }
  })

  it("reaches, with the flowchart's own moves, every order, lane and band they list, and a node in every other group and out of its own", () => {
    const own = Drag.of(Types.Flowchart)
    for (const diagram of [Ptr.feeds, subgraph, Where.everyRecord]) {
      const listed = (index: number) => [...Types.Flowchart.moves(diagram, ["nodes", index]).map((moved) => moved.state), ...groupsAt(diagram, index)]
      const found = diagram.nodes.map((_, index) => missed(own, listed(index), diagram, ["nodes", index]))
      expect(found.flatMap((each) => each.missed)).toEqual([])
      expect(found.reduce((sum, each) => sum + each.reached, 0)).toBeGreaterThan(0)
    }
  })

  it("offers the flowchart's own moves first, each saying where among its mates a node lands", () => {
    const own = Drag.of(Types.Flowchart)
    // A node of PTR's feeds, in lane `in`, into the next lane before its first node, then to a place in its own.
    expect(labels(own, Ptr.feeds, ["nodes", 0]).slice(0, 2)).toEqual(["Into lane “system”, before “PTR”", "Before “Retail equipment”"])
    expect(labels(own, Where.everyRecord, ["nodes", 0])).toContain("Into band “PostalOne!”")
    expect(Types.Flowchart.moves(Ptr.feeds, ["edges", 0])).toEqual([])
  })
})

describe("the page a walk drags", () => {
  const flow = Types.Flowchart.make({ title: "Mail", nodes: { drop: { label: "Drop off" }, sort: { label: "Sort" } }, edges: [{ from: "drop", to: "sort" }] })

  it("probes each state by its type's placement where the type places, each card where the drawing puts it", () => {
    const subject = Drag.subject(Drag.of(Types.Flowchart), flow)
    for (const id of ["node:drop", "node:sort"]) expect(subject.place?.(flow, id)?.shape, id).toEqual(subject.draw(flow).marks.find((mark) => mark.id === id)?.shape)
    expect(subject.place?.(flow, "edge:drop>sort")).toBe(undefined)
  })

  it("gives no probe for a type that places none, so a walk finds each mark in a state's drawing", () => {
    const pie = Types.Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2]] })
    expect(Drag.subject(Drag.of(Types.Pie), pie).place).toBe(undefined)
  })
})

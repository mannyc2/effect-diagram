/**
 * The states a part can take, each drawn, for an agent to pick from (idea D), on a diagram of any type: what one
 * drag of the part can leave, as `Drag.of` gives it, each the type's check passes, with those that look as the
 * diagram does or as a choice before them left out, and the numbers a drag slides named with their ranges.
 * `test/cli.test.ts` and `test/mcp.test.ts` hold the command and the tool that give them.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Problem, type Type } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Ptr } from "effect-diagram/examples"
import * as Types from "effect-diagram/types"
import { Flowchart } from "effect-diagram/types"
import { renderMermaid } from "./reading.ts"

const rules = Drag.of(Types.Flowchart)

const draw = (diagram: Flowchart.Model) => Types.Flowchart.type.draw(diagram)

/** A flow of four boxes, one of them in a group. */
const flow = Flowchart.make({
  title: "Labels",
  layout: { type: "flow", direction: "right" },
  groups: { money: { label: "Money" } },
  nodes: { a: { label: "Shipper" }, b: { label: "Site" }, c: { label: "USPS" }, d: { label: "Bank", group: "money" } },
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "a", to: "d" }]
})

/** A model read from Mermaid, with the drag its type's module gives and a draw. */
const read = <M>(module: Type.Module<M>, text: string) => {
  const rendered = renderMermaid(text)
  if (Result.isFailure(rendered) || rendered.success.type.name !== module.type.name) throw new Error(`Didn't read a ${module.type.name}: ${text}`)
  return { model: rendered.success.model as M, rules: Drag.of(module), draw: (state: M) => module.type.draw(state) }
}

const passes = <S>(type: Type.Type<S>, state: S): boolean => Problem.errors(type.check(state)).length === 0

describe("the states a part can take", () => {
  it("lists each other place of a node laid in columns, each a diagram that passes, said in words", () => {
    const { choices, left } = Drag.choices(rules, Ptr.feeds, "node:files", draw)
    expect(left).toBe(0)
    // The flowchart's own moves, into each lane at each place and to each place in its own, take turns with its
    // Schema's, which set its lane and its span. Setting its lane to "out" is offered before the own move into
    // "out" before its first node, and draws as it does, so it says it.
    expect(choices.map((choice) => choice.label)).toEqual([
      "Into lane “system”, before “PTR”",
      "Before “Retail equipment”",
      "Into lane “system”, last",
      "Before “Processing machines”",
      "Lane “out”",
      "Through “system”",
      "Before “Other USPS systems”",
      "Into lane “out”, before “Tracking API and webhooks”",
      "Last",
      "Into lane “out”, before “Extract files to mailers”",
      "Into lane “out”, before “Automated Package Verification”",
      "Into lane “out”, last"
    ])
    for (const choice of choices) {
      expect(passes(Types.Flowchart.type, choice.state), choice.label).toBe(true)
      expect(choice.changes, choice.label).toMatch(/^Moved: /)
    }
  })

  it("leaves out an order a flow draws as the diagram does, and keeps a move into a group", () => {
    expect(rules.moves(flow, ["nodes", 1]).states.length).toBeGreaterThan(2)
    const { choices } = Drag.choices(rules, flow, "node:b", draw)
    expect(choices.map((choice) => choice.label)).toEqual(["Group “Money”"])
    expect(choices[0]?.state.nodes.find((node) => node.id === "b")?.group).toBe("money")
  })

  it("lists each other part a line's end can name, from and to, its own other end and a group among them, and its other place", () => {
    const { choices } = Drag.choices(rules, flow, "edge:a>b", draw)
    expect(choices.map((choice) => choice.label)).toEqual(["From “Site”", "To “Shipper”", "Last", "From “USPS”", "To “USPS”", "From “Bank”", "To “Bank”", "From “Money”", "To “Money”"])
    // A line from a node to itself is a choice: the flowchart's check passes it, as Mermaid draws it (REDESIGN.md at f57f40e5a, fact D).
    expect(choices.slice(0, 2).map((choice) => choice.state.edges[0])).toEqual([{ from: "b", to: "b" }, { from: "a", to: "a" }])
    expect(choices[2]?.state.edges.at(-1)).toEqual({ from: "a", to: "b" })
    expect(choices.slice(3, 7).map((choice) => choice.state.edges[0])).toEqual([{ from: "c", to: "b" }, { from: "a", to: "c" }, { from: "d", to: "b" }, { from: "a", to: "d" }])
    expect(choices[3]?.changes).toContain("Came: edge:c>b.\nWent: edge:a>b.")
  })

  it("names each part a drag can move, and gives none for a part the diagram doesn't have", () => {
    expect(Drag.parts(rules, flow, draw(flow))).toEqual(["frame:money", "edge:a>b", "edge:b>c", "edge:a>d", "node:a", "node:b", "node:c", "node:d"])
    expect(Drag.choices(rules, flow, "node:x", draw)).toMatchObject({ choices: [], slides: [], left: 0 })
  })

  it("gives both ends of a line in a long flow, and a flow node's group, before the caps, and counts what they leave", () => {
    // Sixty nodes give each end of a line more places than the caps hold and leave more than a hundred: each state
    // is checked by the flowchart's whole check, which draws it, so a longer chain only makes the test slower.
    const ids = Array.from({ length: 60 }, (_, index) => `n${index}`)
    const chain: Flowchart.Model = {
      title: "A chain",
      layout: { type: "flow", direction: "right" },
      groups: [{ id: "g", label: "G" }],
      nodes: ids.map((id, index) => ({ id, label: id, ...(index === 59 ? { group: "g" } : {}) })),
      edges: ids.slice(1).map((id, index) => ({ from: `n${index}`, to: id }))
    }
    const ends = Drag.choices(rules, chain, "edge:n0>n1", draw)
    expect(ends.choices).toHaveLength(Drag.MOST.choices)
    expect(ends.choices.filter((choice) => choice.label.startsWith("To "))).toHaveLength(Drag.MOST.choices / 2)
    expect(ends.left).toBeGreaterThan(100)
    expect(Drag.choices(rules, chain, "node:n50", draw).choices[0]?.label).toBe("Group “G”")
  })

  it("gives no more than its most, however many places there are", () => {
    const ids = Array.from({ length: 30 }, (_, index) => `n${index}`)
    const long: Flowchart.Model = {
      title: "A long lane",
      lanes: [{ id: "a", label: "A" }],
      layout: { type: "columns" },
      nodes: ids.map((id) => ({ id, label: id, lane: "a" })),
      edges: []
    }
    expect(Drag.choices(rules, long, "node:n0", draw).choices).toHaveLength(Drag.MOST.choices)
  })

  it("lists a part's states on any type: a pie's slice's other places, a kanban card's, a message's ends", () => {
    const pie = read(Types.Pie, 'pie title Pets\n "Dogs" : 386\n "Cats" : 85\n "Rats" : 15')
    const kanban = read(Types.Kanban, "kanban\n todo[Todo]\n  a[Write]\n  b[Test]\n done[Done]\n  c[Ship]")
    const sequence = read(Types.Sequence, "sequenceDiagram\n Alice->>Bob: Hi\n Bob->>Alice: Yo")
    const slice = Drag.choices(pie.rules, pie.model, "slice:Dogs", pie.draw).choices
    const card = Drag.choices(kanban.rules, kanban.model, "card:a", kanban.draw).choices
    const message = Drag.choices(sequence.rules, sequence.model, "message:Alice>Bob:Hi", sequence.draw).choices
    expect(slice.map((choice) => choice.label)).toEqual(["Before “Rats”", "Last"])
    expect(card.map((choice) => choice.label)).toEqual(["Last", "Into “Done”, before “Ship”", "Into “Done”, last"])
    expect(message.map((choice) => choice.label)).toEqual(["Last", "From “Bob”", "To “Alice”"])
    for (const choice of slice) expect(passes(Types.Pie.type, choice.state), choice.label).toBe(true)
    for (const choice of card) expect(passes(Types.Kanban.type, choice.state), choice.label).toBe(true)
    for (const choice of message) expect(passes(Types.Sequence.type, choice.state), choice.label).toBe(true)
    // A pie slice's value is what the pie says: no drag changes it (decision 3), so no choice does.
    expect(slice.map((choice) => choice.state.slices.map((each) => each.value).sort((a, b) => a - b))).toEqual([[15, 85, 386], [15, 85, 386]])
  })

  it("names each number a part's drag slides, with its range, in place of a list no sheet could hold", () => {
    const quadrant = read(Types.Quadrant, "quadrantChart\n x-axis Low --> High\n y-axis Low --> High\n A: [0.3, 0.6]\n B: [0.7, 0.2]")
    const point = Drag.choices(quadrant.rules, quadrant.model, "point:A", quadrant.draw)
    expect(point.choices).toEqual([])
    expect(point.slides).toEqual([{ path: ["points", 0, "x"], least: 0, most: 1 }, { path: ["points", 0, "y"], least: 0, most: 1 }])
    expect(Drag.parts(quadrant.rules, quadrant.model, point.picture)).toEqual(["point:A", "point:B"])
  })

  it("draws the diagram as it is and each choice, numbered, as one sheet", () => {
    const { picture, choices } = Drag.choices(rules, flow, "edge:a>b", draw)
    const labels = Drag.sheet(picture, choices).marks.filter((mark) => mark.role === "sheet-label").map((mark) => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" "))
    expect(labels).toEqual(["As it is", "1. From “Site”", "2. To “Shipper”", "3. Last", "4. From “USPS”", "5. To “USPS”", "6. From “Bank”", "7. To “Bank”", "8. From “Money”", "9. To “Money”"])
  })
})

/**
 * A flowchart's own moves, which its drag offers before those its Schema gives (`Flowchart.moves`): each other place
 * among the nodes of a node's lane, or each other row, each place in each other lane with its span kept while it
 * fits, and each other band. A node a reader drags by them lands where it's dropped.
 */
import { describe, expect, it } from "@effect/vitest"
import { Mark, Picture } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Ptr, Where } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"

const lanes = Flowchart.make({
  title: "Three lanes",
  lanes: { a: { label: "A" }, b: { label: "B" }, c: { label: "C" } },
  layout: { type: "columns" },
  nodes: {
    x: { label: "X", lane: "a" },
    y: { label: "Y", lane: "a" },
    z: { label: "Z", lane: "a" },
    w: { label: "W", lane: "b" },
    v: { label: "V", lane: "b", through: "c" }
  },
  edges: [{ from: "x", to: "w" }, { from: "y", to: "v" }]
})

const idsIn = (diagram: Flowchart.Model, lane: string): ReadonlyArray<string> => diagram.nodes.filter((node) => node.lane === lane).map((node) => node.id)

const nodeOf = (diagram: Flowchart.Model, id: string): Flowchart.Model["nodes"][number] | undefined => diagram.nodes.find((node) => node.id === id)

/** The states a node's own moves of one kind leave: "reorder" among its mates, "move" to another lane or band. */
const movesOf = (diagram: Flowchart.Model, id: string, move: "move" | "reorder"): ReadonlyArray<Flowchart.Model> =>
  Flowchart.moves(diagram, ["nodes", diagram.nodes.findIndex((node) => node.id === id)]).flatMap((moved) => (moved.move === move ? [moved.state] : []))

/** The states a node's moves to another band leave. */
const bandsOf = (diagram: Flowchart.Model, id: string): ReadonlyArray<Flowchart.Model> =>
  movesOf(diagram, id, "move").filter((state) => nodeOf(state, id)?.band !== nodeOf(diagram, id)?.band)

describe("a flowchart's own moves", () => {
  it("orders a node among the nodes in its lane: before each other, and last", () => {
    expect(movesOf(lanes, "y", "reorder").map((diagram) => idsIn(diagram, "a"))).toEqual([["y", "x", "z"], ["x", "z", "y"]])
  })

  it("orders by row where a columns layout gives the node one, swapping with the node that had it", () => {
    const rowed: Flowchart.Model = { ...lanes, layout: { type: "columns", rows: { x: 0, y: 1, z: 2 } } }
    const rows = movesOf(rowed, "y", "reorder").map((diagram) => (diagram.layout?.type === "columns" ? diagram.layout.rows : undefined))
    expect(rows).toEqual([{ x: 1, y: 0, z: 2 }, { x: 0, y: 2, z: 1 }, { x: 0, y: 3, z: 2 }])
  })

  it("moves a node to each place in each other lane, and keeps a span shifted with it while it fits", () => {
    expect(movesOf(lanes, "x", "move").map((diagram) => [idsIn(diagram, "b"), idsIn(diagram, "c")])).toEqual([
      [["x", "w", "v"], []],
      [["w", "x", "v"], []],
      [["w", "v", "x"], []],
      [["w", "v"], ["x"]]
    ])
    const spans = movesOf(lanes, "v", "move").map((diagram) => nodeOf(diagram, "v"))
    // From b through c is two lanes: in a it's a through b; in c it would run off the end, so it's one lane.
    expect(spans.map((node) => [node?.lane, node?.through])).toEqual([["a", "b"], ["a", "b"], ["a", "b"], ["a", "b"], ["c", undefined]])
  })

  it("puts a node moved to a lane with no nodes in it after every other node", () => {
    // Lane c holds no node of its own (v is in b and only runs through c), so x goes after the four that stay.
    expect(movesOf(lanes, "x", "move").at(-1)?.nodes.map((node) => node.id)).toEqual(["y", "z", "w", "v", "x"])
  })

  it("moves a node to each other band", () => {
    const first = Where.everyRecord.nodes[0]!
    const bands = (Where.everyRecord.bands ?? []).map((band) => band.id).filter((band) => band !== first.band)
    expect(bandsOf(Where.everyRecord, first.id).map((diagram) => nodeOf(diagram, first.id)?.band)).toEqual(bands)
  })

  it("puts a node moved to another band after the nodes already in its new cell", () => {
    const banded = Flowchart.make({
      title: "Two bands",
      lanes: { a: { label: "A" } },
      bands: { top: { label: "Top" }, low: { label: "Low" } },
      layout: { type: "columns" },
      nodes: { m: { label: "M", lane: "a", band: "top" }, p: { label: "P", lane: "a", band: "low" }, q: { label: "Q", lane: "a", band: "low" } },
      edges: [{ from: "m", to: "p" }]
    })
    expect(bandsOf(banded, "m").map((diagram) => diagram.nodes.map((node) => `${node.id} in ${node.band}`))).toEqual([["p in low", "q in low", "m in low"]])
  })
})

describe("a node dragged by them", () => {
  /** The drag a page gives a flowchart: its own moves, then its Schema's. */
  const DRAG = Drag.of(Flowchart)

  /** What a press on a part at its middle drops once moved onto another part's middle in six-pixel steps, as a reader drags it. */
  const droppedOn = (diagram: Flowchart.Model, part: string, onto: string): Flowchart.Model => {
    const subject = Drag.subject(DRAG, diagram)
    const picture = subject.draw(diagram)
    const spec = subject.drag(diagram, part)
    const [held, target] = [Picture.find(picture, part), Picture.find(picture, onto)]
    if (spec === undefined || held === undefined || target === undefined) throw new Error(`${part} doesn't drag onto ${onto}`)
    const context: Drag.Context<Flowchart.Model> = { draw: subject.draw, part, anchor: { x: 0.5, y: 0.5 }, start: diagram, check: subject.check, drag: subject.drag }
    const [from, to] = [Mark.middle(held), Mark.middle(target)]
    const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 6))
    let pressed = Drag.press(spec, context)
    let dropped = diagram
    for (let index = 1; index <= count; index++) {
      const t = index / count
      const moved = Drag.move(pressed, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })
      pressed = moved.held
      dropped = moved.step.drop
    }
    return dropped
  }

  it("reorders a node in its lane where it's dropped", () => {
    expect(idsIn(Ptr.feeds, "in")).toEqual(["files", "scanners", "retail", "machines", "systems"])
    expect(idsIn(droppedOn(Ptr.feeds, "node:files", "node:machines"), "in")).toEqual(["scanners", "retail", "machines", "files", "systems"])
  })

  it("moves a node to another lane", () => {
    expect(nodeOf(droppedOn(Ptr.feeds, "node:site", "node:retail"), "site")?.lane).toBe("in")
  })
})

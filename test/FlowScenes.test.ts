import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { Flowchart } from "effect-diagram/types"

// What the flow layout draws, held still: 203 flows recorded before the speed lane of Nov 10, 2026, from the
// examples, the guide's flows, the repeats, the bench's random graphs of 8, 20 and 50 nodes, and a spread of the
// property tests' graphs (every mix of groups, lanes, wrapping, square lines and direction). Each is recorded as what
// the layout was given, its boxes' sizes, its lines' ends and labels' sizes, its groups, its lanes, its wrap and its
// way, and here becomes the flowchart that gives the layout those, drawn by its type. A change made for speed alone
// keeps every drawing. A change meant to move one records them again, and says which moved:
//
//   UPDATE_FLOW_SCENES=1 bun x vitest run test/FlowScenes.test.ts
//
// Until Nov 21 the hashes were of what the layout itself gave for each recorded input, and these moved then: case
// 168 on Nov 10, whose box at a row's end sends two lines through the turn, now one line that splits on the next row
// (test/WrapFork.test.ts); the 38 cases with square lines or a wrap's turn, also on Nov 10, when a corner took
// Pele's radius of 12 and its quadratic turn; 18 more, 17 with square lines and one wrap's turn, when a corner took
// the whole of a leg that ends its line, as Pele's does; and cases 5, 81, 83, 85, 86, 91, 95, 100 and 101 on Nov 21,
// each with a named group reading down whose name put its steps to one side, when such a group came to reach past the
// far side of what it holds as far as its name reaches past the near side (test/types/swimlane.test.ts). On Nov 21
// the hashes became those of each flowchart's drawing, recorded from the drawings of that day. On Nov 28, 64 cases
// with named groups or lanes moved when headerOf/markerBox retired Geometry.textWidth onto Label.layout glyph metrics.

type Size = Readonly<{ width: number; height: number }>

/** A flow as the layout was given it: each box's size, group and first and last lane, by their places. */
type Recorded = Readonly<{
  direction: "right" | "down"
  lines: "curved" | "square"
  wrap?: number
  wrapAtLeast?: number
  nodes: ReadonlyArray<Readonly<{ size: Size; group?: number; lane?: readonly [number, number] }>>
  edges: ReadonlyArray<Readonly<{ from: number; to: number; label?: Size }>>
  groups: ReadonlyArray<Readonly<{ header?: Size; group?: number }>>
  lanes: ReadonlyArray<Readonly<{ header?: Size }>>
}>

const file = new URL("./flow-scenes.json", import.meta.url)

const recorded: ReadonlyArray<Readonly<{ hash: string; input: Recorded }>> = JSON.parse(readFileSync(file, "utf8"))

/** The flow's margin, which a wrap's width takes in twice where the layout was given the room inside it. */
const MARGIN = 24

/**
 * The flowchart a recorded flow came from, as near as its record says: each box at its size, each line's label at
 * its size, a group or a lane named where it had a header, and the wrap's room with its margins.
 */
const modelOf = (input: Recorded, index: number): Flowchart.Model => ({
  title: `Flow ${index}`,
  nodes: input.nodes.map((node, at) => ({
    id: `n${at}`,
    label: `Step ${at}`,
    ...(node.group === undefined ? {} : { group: `g${node.group}` }),
    ...(node.lane === undefined ? {} : { lane: `l${node.lane[0]}`, ...(node.lane[1] === node.lane[0] ? {} : { through: `l${node.lane[1]}` }) })
  })),
  edges: input.edges.map((edge, at) => ({ from: `n${edge.from}`, to: `n${edge.to}`, ...(edge.label === undefined ? {} : { label: `Line ${at}` }) })),
  ...(input.groups.length === 0 ? {} : {
    groups: input.groups.map((group, at) => ({
      id: `g${at}`,
      ...(group.header === undefined ? {} : { label: `Group ${at}` }),
      ...(group.group === undefined ? {} : { group: `g${group.group}` })
    }))
  }),
  ...(input.lanes.length === 0 ? {} : { lanes: input.lanes.map((lane, at) => ({ id: `l${at}`, ...(lane.header === undefined ? {} : { label: `Lane ${at}` }) })) }),
  layout: {
    type: "flow",
    direction: input.direction,
    lines: input.lines,
    sizes: Object.fromEntries(input.nodes.map((node, at) => [`n${at}`, node.size])),
    labels: Object.fromEntries(input.edges.flatMap((edge, at) => (edge.label === undefined ? [] : [[String(at), { width: edge.label.width, height: edge.label.height }]]))),
    ...(input.wrap === undefined ? {} : { wrap: input.wrap + MARGIN * 2 }),
    ...(input.wrapAtLeast === undefined ? {} : { wrapAtLeast: input.wrapAtLeast })
  }
})

/** A hash of where the drawing puts every box, line, label, frame and header: its scene without its marks. */
const hashOf = (input: Recorded, index: number): string => {
  const { marks, ...placed } = Result.getOrThrow(Flowchart.drawing(modelOf(input, index))).scene
  return createHash("sha256").update(JSON.stringify(placed)).digest("hex").slice(0, 16)
}

const cases = process.env["UPDATE_FLOW_SCENES"] === "1" ? recorded.map(({ input }, index) => ({ hash: hashOf(input, index), input })) : recorded

if (process.env["UPDATE_FLOW_SCENES"] === "1") writeFileSync(file, JSON.stringify(cases))

describe("flow scenes", () => {
  it("draws every recorded flow as it did when its hash was taken", () => {
    const changed = cases.flatMap(({ hash, input }, index) =>
      hashOf(input, index) === hash ? [] : [`case ${index}: ${input.nodes.length} nodes, ${input.edges.length} edges, ${input.groups.length} groups`]
    )
    expect(cases.length).toBe(203)
    expect(changed).toEqual([])
  })
})

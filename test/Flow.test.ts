import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Problem } from "effect-diagram"
import { LabelsBank } from "effect-diagram/examples"
import { Mermaid } from "effect-diagram/mermaid"
import { TestPicture } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"
import { crossingsOf, shuffled } from "./crossings.ts"
import { BOX, boxOf, drawn, drawnBy, said, type Scene } from "./flowchart-drawn.ts"
import { counterfeit, lanes, ship } from "./guide.ts"

const decodeFlowchart = (text: string) => Result.getOrThrow(Mermaid.Flowchart.decode(text))

/** A flow's gap between two boxes across its rows, and its margin, where a layout gives neither. */
const FLOW = { gap: 24, margin: 24 } as const

/** How far a group's frame reaches past what it holds. */
const FRAME_PADDING = 16

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const DRAWING = new Set([
  "overlap",
  "off-plane",
  "crosses-node",
  "label-covers-node",
  "labels-overlap",
  "short-line",
  "frame-covers-node",
  "frames-overlap",
  "frame-off-plane",
  "line-crosses-frame-label"
])

/**
 * The drawing checks' problems, each as its code and path, after the check finds no other error: an error in the
 * model or its layout keeps the check from drawing it, so a drawing check could find nothing for that alone.
 */
const drawingProblems = (diagram: Flowchart.Model): ReadonlyArray<string> => {
  const problems = Flowchart.check(diagram)
  expect(said(Problem.errors(problems).filter((problem) => !DRAWING.has(problem.code)))).toEqual([])
  return said(problems.filter((problem) => DRAWING.has(problem.code)))
}

const Graph = Schema.Struct({
  sizes: Schema.Array(Schema.Struct({ width: between(40, 240), height: between(24, 90) })).check(Schema.isBetweenLength(1, 8)),
  edges: Schema.Array(
    Schema.Struct({ from: between(0, 7), to: between(0, 7), label: Schema.Literals(["", "owns", "paid by wire", "talked to buyers on"]) })
  ).check(Schema.isBetweenLength(2, 14)),
  homes: Schema.Array(between(-1, 2)).check(Schema.isBetweenLength(8, 8)),
  nests: Schema.Array(between(-1, 1)).check(Schema.isBetweenLength(3, 3)),
  titles: Schema.Array(Schema.Literals(["", "A", "In Akram’s name"])).check(Schema.isBetweenLength(3, 3)),
  direction: Schema.Literals(["right", "down"]),
  lines: Schema.Literals(["curved", "square"])
})
type Graph = typeof Graph.Type

const modelOf = (graph: Graph, options: Readonly<{ isGrouped: boolean; isForward: boolean }>): Flowchart.Model => {
  const count = graph.sizes.length
  const edges = graph.edges.flatMap((edge) => {
    const a = edge.from % count
    const b = edge.to % count
    if (a === b) return []
    return [{ ...edge, from: options.isForward ? Math.min(a, b) : a, to: options.isForward ? Math.max(a, b) : b }]
  })
  return {
    title: "Flow",
    layout: {
      type: "flow",
      direction: graph.direction,
      lines: graph.lines,
      sizes: Object.fromEntries(graph.sizes.map((size, index) => [`n${index}`, size]))
    },
    nodes: graph.sizes.map((_, index) => {
      const home = graph.homes[index] ?? -1
      return { id: `n${index}`, label: `Node ${index}`, ...(options.isGrouped && home >= 0 ? { group: `g${home}` } : {}) }
    }),
    edges: edges.map((edge) => ({ from: `n${edge.from}`, to: `n${edge.to}`, ...(edge.label === "" ? {} : { label: edge.label }) })),
    ...(options.isGrouped
      ? {
        groups: graph.nests.map((nest, index) => {
          const title = graph.titles[index] ?? ""
          return { id: `g${index}`, ...(title === "" ? {} : { label: title }), ...(nest >= 0 && nest < index ? { group: `g${nest}` } : {}) }
        })
      }
      : {})
  }
}

const onBorder = (box: TestPicture.Box, point: TestPicture.Point): boolean =>
  !TestPicture.inside(TestPicture.shrink(box, 0.5), point) &&
  point.x >= box.x - 0.5 && point.x <= TestPicture.right(box) + 0.5 && point.y >= box.y - 0.5 && point.y <= TestPicture.bottom(box) + 0.5

describe("flow", () => {
  it("draws LabelsBank's links with no place written down, and nothing for the checks to find", () => {
    expect(LabelsBank.flowing.layout).toEqual({ type: "flow", node: { width: 224, height: 60 } })
    expect(Flowchart.check(LabelsBank.flowing)).toEqual([])
  })

  it.prop("draws any graph with nothing for the drawing checks to find", { graph: Graph }, ({ graph }) => {
    expect(drawingProblems(modelOf(graph, { isGrouped: true, isForward: false }))).toEqual([])
  }, { arbitrary: { runs: 400 } })

  it("keeps a group's label clear of a line that enters the group, where a shuffled order of its boxes has the fewest crossings", () => {
    // The graph a run of the property above found on Nov 9, 2026: the group's header no longer came first in its layer.
    const graph: Graph = {
      sizes: [40, 40, 40, 40, 40].map((width) => ({ width, height: 24 })).concat({ width: 40, height: 73 }),
      edges: [
        { from: 6, to: 7, label: "" },
        { from: 6, to: 3, label: "" },
        { from: 1, to: 6, label: "owns" },
        { from: 4, to: 0, label: "" },
        { from: 0, to: 5, label: "owns" },
        { from: 2, to: 7, label: "owns" },
        { from: 2, to: 3, label: "owns" },
        { from: 6, to: 3, label: "talked to buyers on" },
        { from: 1, to: 2, label: "" },
        { from: 2, to: 4, label: "paid by wire" }
      ],
      homes: [-1, 1, 1, 1, 1, -1, 1, 1],
      nests: [-1, -1, 1],
      titles: ["A", "In Akram’s name", ""],
      direction: "down",
      lines: "square"
    }
    expect(drawingProblems(modelOf(graph, { isGrouped: true, isForward: false }))).toEqual([])
  })

  it.prop("points every edge of a graph with no loop the way the flow reads", { graph: Graph }, ({ graph }) => {
    const { scene } = drawn(modelOf(graph, { isGrouped: false, isForward: true }))
    const along = (box: TestPicture.Box): number => (graph.direction === "right" ? TestPicture.center(box).x : TestPicture.center(box).y)
    scene.edges.forEach(({ from, to }) => {
      expect(along(boxOf(scene, from))).toBeLessThan(along(boxOf(scene, to)))
    })
  })

  it.prop("draws every line unbroken from its first box to its second", { graph: Graph }, ({ graph }) => {
    const { scene } = drawn(modelOf(graph, { isGrouped: true, isForward: false }))
    scene.edges.forEach(({ from, to, curves, arrows }) => {
      curves.slice(1).forEach((curve, index) => {
        const before = curves[index]?.end ?? curve.start
        expect(Math.hypot(curve.start.x - before.x, curve.start.y - before.y)).toBeLessThan(0.5)
      })
      const start = curves[0]?.start ?? { x: -1, y: -1 }
      const tip = arrows[0]?.[0] ?? { x: -1, y: -1 }
      expect(onBorder(boxOf(scene, from), start)).toBe(true)
      expect(onBorder(boxOf(scene, to), tip)).toBe(true)
    })
  })

  it.prop("keeps every node a frame's padding inside its group, and every group inside the one it sits in", { graph: Graph }, ({ graph }) => {
    const diagram = modelOf(graph, { isGrouped: true, isForward: false })
    const { scene } = drawn(diagram)
    // The group each node and each group sits in. The type draws a group with nothing in it as a box where it sits.
    const around = new Map([...diagram.nodes.map((node) => [node.id, node.group] as const), ...(diagram.groups ?? []).map((group) => [group.id, group.group] as const)])
    const inner = (id: string | undefined): TestPicture.Box | undefined => {
      const frame = scene.frames.find((each) => each.id === id)?.box
      return frame === undefined ? undefined : TestPicture.shrink(frame, FRAME_PADDING - 0.01)
    }
    expect(scene.nodes.length + scene.frames.length).toBe(diagram.nodes.length + (diagram.groups ?? []).length)
    scene.nodes.forEach(({ id, box }) => {
      const room = inner(around.get(id))
      if (room !== undefined) expect(TestPicture.within(room, box)).toBe(true)
    })
    scene.frames.forEach(({ id, box }) => {
      const room = inner(around.get(id))
      if (room !== undefined) expect(TestPicture.within(room, box)).toBe(true)
    })
  }, { arbitrary: { runs: 400 } })

  it.prop(
    "draws every line of chains that share no box straight",
    {
      chains: Schema.Array(Schema.Array(Schema.Struct({ width: between(40, 240), height: between(24, 90), isLabelled: Schema.Boolean }))
        .check(Schema.isBetweenLength(1, 4))).check(Schema.isBetweenLength(1, 4)),
      direction: Schema.Literals(["right", "down"]),
      lines: Schema.Literals(["curved", "square"])
    },
    ({ chains, direction, lines }) => {
      const { scene } = drawn({
        title: "Chains",
        layout: {
          type: "flow",
          direction,
          lines,
          sizes: Object.fromEntries(chains.flatMap((chain, at) => chain.map(({ width, height }, step) => [`c${at}s${step}`, { width, height }])))
        },
        nodes: chains.flatMap((chain, at) => chain.map((_, step) => ({ id: `c${at}s${step}`, label: "Box" }))),
        edges: chains.flatMap((chain, at) =>
          chain.slice(1).map(({ isLabelled }, step) => ({ from: `c${at}s${step}`, to: `c${at}s${step + 1}`, ...(isLabelled ? { label: "owns" } : {}) }))
        )
      })
      scene.edges.forEach(({ curves, arrows }) => {
        const start = curves[0]?.start ?? { x: 0, y: 0 }
        const tip = arrows[0]?.[0] ?? { x: 0, y: 0 }
        expect(direction === "right" ? Math.abs(start.y - tip.y) : Math.abs(start.x - tip.x)).toBeLessThan(0.5)
      })
    }
  )

  it.prop(
    "wraps any graph into rows with nothing for the drawing checks to find",
    { graph: Graph, wrap: between(280, 1000) },
    ({ graph, wrap }) => {
      const diagram = modelOf(graph, { isGrouped: false, isForward: false })
      expect(drawingProblems(diagram.layout?.type === "flow" ? { ...diagram, layout: { ...diagram.layout, wrap } } : diagram)).toEqual([])
    },
    { arbitrary: { runs: 400 } }
  )
})

/** The diagram drawn as a flow of the layout's own boxes, a flow's other choices as given. */
const sceneOf = (diagram: Flowchart.Model, spec: Omit<Flowchart.Flow, "type" | "node"> = {}): Scene =>
  drawnBy(diagram, { ...spec, type: "flow", node: BOX }).scene

const middle = (scene: Scene, id: string): number => Math.round(TestPicture.center(boxOf(scene, id)).x)

describe("the guide's flows", () => {
  it("cross no line over another, in whatever order their nodes and edges are written", () => {
    const crossed = [ship, counterfeit].flatMap((diagram) =>
      (["right", "down"] as const).flatMap((direction) =>
        (["curved", "square"] as const).flatMap((lines) =>
          Array.from({ length: 40 }, (_, seed) => seed + 1).filter((seed) =>
            crossingsOf({ ...shuffled(diagram, seed), layout: { type: "flow", direction, lines, node: BOX } }) > 0
          ).map((seed) => `${diagram.title} ${direction} ${lines} ${seed}`)
        )
      )
    )
    expect(crossed).toEqual([])
  })

  it("keep the boxes of a run in one column, so a fork takes two columns and a box two boxes lead to takes no third", () => {
    const forked = sceneOf(ship, { direction: "down" })
    expect(new Set(["manifest", "charged", "scanned"].map((id) => middle(forked, id))).size).toBe(1)
    expect(middle(forked, "compared")).toBe(middle(forked, "adjusted"))
    expect(new Set(["warning", "error", "collected"].map((id) => middle(forked, id))).size).toBe(1)
    expect(new Set(forked.nodes.map((node) => middle(forked, node.id))).size).toBe(2)
    const met = sceneOf(counterfeit, { direction: "down" })
    expect(middle(met, "entry")).toBe(middle(met, "sorting"))
    expect(new Set(met.nodes.map((node) => middle(met, node.id))).size).toBe(2)
    expect(met.width).toBeLessThanOrEqual(BOX.width * 2 + FLOW.gap + FLOW.margin * 2)
  })

  it("turn to a second row where one row is longer than the room, and fit it", () => {
    const one = sceneOf(ship)
    const two = sceneOf(ship, { wrap: 1180 })
    expect(one.rows).toBe(1)
    expect(one.width).toBeGreaterThan(1180)
    expect(two.rows).toBe(2)
    expect(two.width).toBeLessThanOrEqual(1180)
    expect(Flowchart.check({ ...ship, layout: { type: "flow", wrap: 1180 } })).toEqual([])
    expect(Flowchart.check({ ...ship, layout: { type: "flow", wrap: 1180, lines: "square" } })).toEqual([])
  })

  it("don't wrap where a row but the last would hold fewer steps than the layout asks", () => {
    expect(sceneOf(ship, { wrap: 1180, wrapAtLeast: 3 }).rows).toBe(2)
    expect(sceneOf(ship, { wrap: 700 }).rows).toBeGreaterThan(2)
    const kept = sceneOf(ship, { wrap: 700, wrapAtLeast: 3 })
    expect(kept.rows).toBe(1)
    expect(kept.width).toBeGreaterThan(700)
    // A label takes a step of its own between two boxes, and isn't one of the three.
    const labelled = decodeFlowchart("flowchart LR\n  a -->|first| b -->|second| c -->|third| d")
    expect(sceneOf(labelled, { wrap: 700 }).rows).toBeGreaterThan(1)
    expect(sceneOf(labelled, { wrap: 700, wrapAtLeast: 3 }).rows).toBe(1)
  })

  it("carries the flow's rail, whose stops are the order a reader takes the boxes in however the flow was written", () => {
    const scene = sceneOf(shuffled(ship, 7))
    expect(scene.rail?.steps.map((step) => step.node)).toEqual(["manifest", "charged", "scanned"])
    expect(scene.order.flatMap((section) => section.nodes).slice(0, 3)).toEqual(["manifest", "charged", "scanned"])
    expect(scene.order.flatMap((section) => section.nodes)).toHaveLength(ship.nodes.length)
  })
})

describe("a flow with lanes", () => {
  it("keeps each box to its lane under the lane's name, and stretches a box across the lanes it runs through", () => {
    const scene = sceneOf(lanes, { direction: "down" })
    const [retail, bmeu] = scene.headers
    expect(scene.headers.map((header) => header.label)).toEqual(["Retail", "BMEU"])
    expect(TestPicture.right(boxOf(scene, "counter"))).toBeLessThanOrEqual(boxOf(scene, "dock").x)
    expect(TestPicture.center(retail?.box ?? TestPicture.NONE).x).toBeLessThan(boxOf(scene, "dock").x)
    expect(TestPicture.center(bmeu?.box ?? TestPicture.NONE).x).toBeGreaterThan(TestPicture.right(boxOf(scene, "counter")))
    for (const id of ["start", "paid"]) {
      expect(boxOf(scene, id).x).toBeLessThanOrEqual(boxOf(scene, "counter").x)
      expect(TestPicture.right(boxOf(scene, id))).toBeGreaterThanOrEqual(TestPicture.right(boxOf(scene, "dock")))
    }
    expect(Flowchart.check({ ...lanes, layout: { type: "flow", direction: "down" } })).toEqual([])
  })

  it("keeps a lane's nodes a lane's inset from its band, across it and at both its ends, as Pele pads a lane", () => {
    const diagram: Flowchart.Model = {
      title: "Orders",
      lanes: [{ id: "customer", label: "Customer" }, { id: "warehouse", label: "Warehouse" }],
      nodes: [
        { id: "browse", label: "Browse catalogue", lane: "customer" },
        { id: "pay", label: "Pay", lane: "customer" },
        { id: "pick", label: "Pick items", lane: "warehouse" },
        { id: "ship", label: "Ship order", lane: "warehouse" }
      ],
      edges: [{ from: "browse", to: "pay" }, { from: "pay", to: "pick" }, { from: "pick", to: "ship" }],
      layout: { type: "flow", direction: "right", node: BOX }
    }
    const { scene } = drawn(diagram)
    const laneOf = new Map(diagram.nodes.map((node) => [node.id, node.lane]))
    expect(scene.nodes.map((node) => node.id)).toEqual(diagram.nodes.map((node) => node.id))
    scene.nodes.forEach(({ id, box }) => {
      const head = scene.headers.find((header) => header.id === laneOf.get(id))?.box
      expect(head).toBeDefined()
      if (head === undefined) return
      expect(box.y - head.y).toBeGreaterThanOrEqual(16 - 0.01)
      expect(head.y + head.height - (box.y + box.height)).toBeGreaterThanOrEqual(16 - 0.01)
      expect(box.x - (head.x + head.width)).toBeGreaterThanOrEqual(16 - 0.01)
      expect(scene.width - FLOW.margin - (box.x + box.width)).toBeGreaterThanOrEqual(16 - 0.01)
    })
  })
})

describe("a rounded corner", () => {
  const fan: Flowchart.Model = {
    title: "Fan",
    nodes: ["a", "b", "c", "d"].map((id) => ({ id, label: id })),
    edges: [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "a", to: "d" }]
  }
  /** A flow of small boxes close together, so its square lines turn on legs shorter than two corners' 12. */
  const tight = (layout: Partial<Flowchart.Flow>): Flowchart.Placing => ({ type: "flow", direction: "right", node: { width: 40, height: 16 }, ...layout })
  /** How far across each corner of the drawn line runs, from its first corner to its last. */
  const corners = (diagram: Flowchart.Model, edge: number): ReadonlyArray<number> =>
    (drawn(diagram).scene.edges[edge]?.curves ?? [])
      .filter((curve) => Math.abs(curve.end.x - curve.start.x) >= 0.01 && Math.abs(curve.end.y - curve.start.y) >= 0.01)
      .map((curve) => Math.abs(curve.end.x - curve.start.x))

  it("takes the whole of a leg that ends the line, short of a marker's run, and half of one it shares, as Pele's stepped corner does", () => {
    const own = fan.edges.map((edge) => ({ ...edge, lines: "square" as const }))
    // a to d leaves on a bare start's leg of 10, which is the first corner's whole, where half of it gave 5. Into
    // its head, a last leg of 10 keeps the head's 8 and a quarter of the rest, 0.5, straight: its corner is 1.5.
    expect(corners({ ...fan, edges: own, layout: tight({ rankGap: 20, gap: 4 }) }, 2)).toEqual([10, 1.5])
    // In a square flow, a to c's corners share a leg of 20, 10 each, and into its head a last leg of 20 keeps the
    // head's 8 and a quarter of the rest, 3, straight: its corner is 9.
    expect(corners({ ...fan, layout: tight({ lines: "square", rankGap: 40, gap: 4 }) }, 1)).toEqual([10, 9])
    // a to c's two corners share a leg of 16, 8 each.
    expect(corners({ ...fan, edges: own, layout: tight({ rankGap: 60, gap: 0 }) }, 1)).toEqual([8, 8])
  })

  it("draws a curved or straight line on a square flow's tracks in one piece where it runs straight into or out of a group, as the flow joins its route from each level's", () => {
    const grouped: Flowchart.Model = {
      title: "Grouped",
      groups: [{ id: "g", label: "G" }],
      nodes: [{ id: "a", label: "a" }, { id: "b", label: "b", group: "g" }, { id: "c", label: "c", group: "g" }, { id: "d", label: "d" }],
      edges: [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "c", to: "d" }, { from: "a", to: "d" }]
    }
    // a to b runs straight into the group and c to d straight out of it; a to c and a to d turn.
    const pieces = (lines: "curved" | "straight", direction: "right" | "down") =>
      drawn({ ...grouped, edges: grouped.edges.map((edge) => ({ ...edge, lines })), layout: { type: "flow", direction, lines: "square", node: { width: 40, height: 16 } } })
        .scene.edges.map((edge) => edge.curves.length)
    expect([pieces("curved", "right"), pieces("curved", "down"), pieces("straight", "right"), pieces("straight", "down")].map(([ab, , cd]) => [ab, cd])).toEqual(Array(4).fill([1, 1]))
  })
})

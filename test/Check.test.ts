/**
 * What the flowchart's check finds, `Flowchart.check`, which its type's check is: what the model says, what its
 * layout names, and what its drawing shows, each problem at the place in the diagram that mends it, many with the
 * change that does.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Picture, Problem } from "effect-diagram"
import { LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { Json } from "effect-diagram/formats"
import { Flowchart } from "effect-diagram/types"
import { BROKEN } from "./fixes/Broken.ts"
import { pcPostageAtCounter, permitAtBmeu } from "./repeats.ts"
import { BOX, codes, drawn, mended, pictureOf, said } from "./flowchart-drawn.ts"

type Pinned = Flowchart.Model["nodes"][number] & Readonly<{ at: Flowchart.Pin; size?: Flowchart.Size }>

/** A diagram whose layout pins each node where the test says, at the size it says, or the layout's own box. */
const pinned = (nodes: ReadonlyArray<Pinned>, edges: Flowchart.Model["edges"] = []): Flowchart.Model => ({
  title: "Test",
  layout: {
    type: "pinned",
    node: BOX,
    at: Object.fromEntries(nodes.map((node) => [node.id, node.at])),
    sizes: Object.fromEntries(nodes.flatMap((node) => (node.size === undefined ? [] : [[node.id, node.size]])))
  },
  nodes: nodes.map(({ at: _, size: __, ...node }) => node),
  edges
})

/** The diagram with one node's pin moved. */
const repinned = (diagram: Flowchart.Model, id: string, at: Flowchart.Pin): Flowchart.Model =>
  diagram.layout?.type !== "pinned" ? diagram : { ...diagram, layout: { ...diagram.layout, at: { ...diagram.layout.at, [id]: at } } }

const SHIPPING = pinned(
  [
    { id: "shipper", label: "Shipper", at: { x: 120, y: 60 } },
    { id: "usps", label: "USPS", at: { x: 420, y: 60 } }
  ],
  [{ from: "shipper", to: "uspss" }]
)

describe("the diagrams kace's pages draw", () => {
  it("have no problems", () => {
    expect(Flowchart.check(LabelsBank.links)).toEqual([])
    expect(Flowchart.check(Ptr.feeds)).toEqual([])
    expect(Flowchart.check(permitAtBmeu)).toEqual([])
    expect(Flowchart.check(pcPostageAtCounter)).toEqual([])
    expect(Flowchart.check(Where.everyRecord)).toEqual([])
    Where.PAYMENT_IDS.forEach((payment) => Where.entriesOf(payment).forEach((entry) => expect(Flowchart.check(Where.recordsOf(payment, entry))).toEqual([])))
  })
})

describe("bands", () => {
  const BANDED: Flowchart.Model = {
    title: "Records",
    lanes: [{ id: "pay", label: "Pay" }, { id: "settle", label: "Settle" }],
    bands: [
      { id: "eps", label: "Enterprise Payment System" },
      { id: "eps", label: "Again" },
      { id: "ptr", label: "Product Tracking and Reporting" }
    ],
    nodes: [
      { id: "account", label: "Account", lane: "pay", band: "eps" },
      { id: "scan", label: "Scan", lane: "settle", band: "pttr" }
    ],
    edges: [],
    layout: { type: "columns" }
  }

  it("refuses two bands with one id, and names the band a node most likely meant, which apply puts it in", () => {
    expect(codes(BANDED)).toEqual(["duplicate-band bands[1].id", "missing-band nodes[1].band"])
    expect(Flowchart.check(BANDED)[1]?.fix).toContain("`\"ptr\"`")
    expect(mended(BANDED, Flowchart.check(BANDED)).nodes[1]?.band).toBe("ptr")
  })

  it("warns that only a columns layout draws bands", () => {
    expect(codes({ ...Where.everyRecord, layout: { type: "flow" } })).toContain("unused-bands bands")
    expect(codes(Where.everyRecord)).not.toContain("unused-bands bands")
  })
})

describe("references", () => {
  it("names the node an edge most likely meant", () => {
    const [problem] = Flowchart.check(SHIPPING)
    expect(problem?.code).toBe("missing-node")
    expect(problem?.path).toBe("edges[0].to")
    expect(problem?.fix).toContain("`\"usps\"` (USPS)")
  })

  it("refuses a diagram with an error, and lets one with only warnings through", () => {
    expect(Result.isFailure(Flowchart.checked(SHIPPING))).toBe(true)
    const warned = pinned([{ id: "a", label: "Website · seized", at: { x: 120, y: 60 } }])
    expect(codes(warned)).toEqual(["dotted-words nodes[0].label"])
    expect(Result.isSuccess(Flowchart.checked(warned))).toBe(true)
  })

  it("finds duplicate ids, missing lanes, backward spans and, for columns, nodes with no lane", () => {
    const diagram: Flowchart.Model = {
      title: "Columns",
      lanes: [{ id: "pay" }, { id: "enter" }],
      layout: { type: "columns" },
      nodes: [
        { id: "a", label: "A", lane: "pay" },
        { id: "a", label: "Also A", lane: "payy" },
        { id: "b", label: "B", lane: "enter", through: "pay" },
        { id: "c", label: "C" }
      ],
      edges: [],
      route: true,
      steps: [{ nodes: ["a"], lane: "settle", note: "A starts it." }]
    }
    expect(codes(diagram)).toEqual([
      "duplicate-id nodes[1].id",
      "missing-lane nodes[1].lane",
      "backward-span nodes[2].through",
      "missing-lane steps[0].lane",
      "no-lane nodes[3].lane"
    ])
    expect(Flowchart.check(diagram)[1]?.fix).toContain("`\"pay\"`")
  })

  it("finds a group's lane that no lane has, and warns of a lane on a group that holds something, which sits in the lanes of what it holds", () => {
    const diagram: Flowchart.Model = {
      title: "Groups",
      lanes: [{ id: "pay" }, { id: "enter" }],
      groups: [{ id: "empty", lane: "pay" }, { id: "lost", lane: "payy" }, { id: "full", lane: "enter" }, { id: "outer", lane: "pay" }, { id: "inner", group: "outer" }],
      nodes: [{ id: "a", label: "A", lane: "pay", group: "full" }],
      edges: []
    }
    // Each group with nothing in it is drawn as a box after the nodes, and the other groups close up, and each is
    // warned of at its own place in `groups`.
    expect(said(Flowchart.check(diagram))).toEqual(["missing-lane groups[1].lane", "unread-lane groups[2].lane", "unread-lane groups[3].lane", "empty-group groups[0]", "empty-group groups[1]", "empty-group groups[4]"])
    expect(Flowchart.check(diagram)[0]?.fix).toContain("`\"pay\"`")
    expect(Flowchart.check(diagram)[1]?.severity).toBe("warning")
  })

  it("refuses two lanes with one id, and a node that stretches from no lane", () => {
    const diagram: Flowchart.Model = {
      title: "Lanes",
      lanes: [{ id: "pay" }, { id: "pay" }, { id: "enter" }],
      nodes: [{ id: "a", label: "A", through: "enter" }],
      edges: []
    }
    expect(codes(diagram)).toEqual(["duplicate-lane lanes[1].id", "no-lane nodes[0].lane"])
  })

  it("asks for a source on every edge only when the diagram says they're required", () => {
    const edges = [{ from: "a", to: "b" }]
    const nodes = [
      { id: "a", label: "A", at: { x: 120, y: 60 } },
      { id: "b", label: "B", at: { x: 420, y: 60 } }
    ]
    expect(codes(pinned(nodes, edges))).toEqual([])
    expect(codes({ ...pinned(nodes, edges), sources: "required" })).toEqual(["missing-source edges[0].source"])
  })

  it("asks a route for one node in each step, and only a route's steps for a lane", () => {
    const nodes = [
      { id: "a", label: "A", at: { x: 120, y: 60 } },
      { id: "b", label: "B", at: { x: 420, y: 60 } }
    ]
    const edges = [{ from: "a", to: "b" }]
    const steps = [{ nodes: ["a", "b"], note: "A pays B." }, { nodes: [], note: "Nothing happens." }]
    expect(codes({ ...pinned(nodes, edges), route: true, steps })).toEqual(["route-step steps[0].nodes", "route-step steps[1].nodes"])
    expect(Flowchart.check({ ...pinned(nodes, edges), route: true, steps })[0]?.fix).toContain("Split it into 2 steps")
    expect(codes({ ...pinned(nodes, edges), route: true })).toEqual(["empty-route route"])
    expect(codes({ ...pinned(nodes, edges), lanes: [{ id: "pay" }], steps: [{ nodes: ["a"], lane: "pay", note: "A pays." }] }))
      .toEqual(["unused-lane steps[0].lane"])
  })

  it("points out nodes the lines join to each other and to none of the rest", () => {
    const diagram = pinned(
      [
        { id: "a", label: "A", at: { x: 120, y: 60 } },
        { id: "b", label: "B", at: { x: 420, y: 60 } },
        { id: "c", label: "C", at: { x: 120, y: 200 } },
        { id: "d", label: "D", at: { x: 420, y: 200 } },
        { id: "e", label: "E", at: { x: 720, y: 200 } }
      ],
      [{ from: "a", to: "b" }, { from: "c", to: "d" }, { from: "e", to: "d" }]
    )
    expect(codes(diagram)).toEqual(["apart nodes[0]"])
    expect(Flowchart.check(diagram)[0]?.what).toBe(`"a" and "b" connect to each other and to none of the rest`)
    expect(codes({ ...diagram, edges: [...diagram.edges, { from: "b", to: "c" }] })).toEqual([])
    expect(codes({ ...diagram, edges: [...diagram.edges, { from: "b", to: "cc" }] })).toEqual(["missing-node edges[3].to"])
  })

  it("points out a node nothing connects to", () => {
    const diagram = pinned(
      [
        { id: "a", label: "A", at: { x: 120, y: 60 } },
        { id: "b", label: "B", at: { x: 420, y: 60 } },
        { id: "c", label: "C", at: { x: 720, y: 60 } }
      ],
      [{ from: "a", to: "b" }]
    )
    expect(codes(diagram)).toEqual(["orphan-node nodes[2]"])
  })
})

describe("groups", () => {
  const nodes = [
    { id: "wallet", label: "Wallet", at: { x: 120, y: 80 }, group: "mony" },
    { id: "bank", label: "Bank", at: { x: 120, y: 160 }, group: "money" },
    { id: "akram", label: "Akram", at: { x: 300, y: 120 } }
  ]
  const edges = [{ from: "akram", to: "wallet" }, { from: "akram", to: "bank" }]

  it("names the group a node most likely meant, and apply puts it there", () => {
    const diagram = { ...pinned(nodes, edges), groups: [{ id: "money", label: "In Akram’s name" }] }
    expect(codes(diagram)).toContain("missing-group nodes[0].group")
    expect(mended(diagram, Flowchart.check(diagram)).nodes[0]?.group).toBe("money")
  })

  it("refuses a group inside itself", () => {
    const loop = { ...pinned(nodes.slice(1, 2)), groups: [{ id: "money", group: "cash" }, { id: "cash", group: "money" }] }
    expect(codes(loop)).toEqual(["group-loop groups[0].group", "group-loop groups[1].group"])
    expect(Result.isFailure(Flowchart.checked(loop))).toBe(true)
  })

  it("moves a box off the frame of a group it isn't in", () => {
    const diagram: Flowchart.Model = {
      ...pinned(
        nodes.map(({ group: _, ...node }) => (node.id === "akram" ? { ...node, at: { x: 330, y: 120 } } : { ...node, group: "money" })),
        edges
      ),
      groups: [{ id: "money", label: "In Akram’s name" }]
    }
    expect(codes(diagram)).toEqual(["frame-covers-node layout.at.akram"])
    expect(codes(mended(diagram, Flowchart.check(diagram)))).toEqual([])
  })

  it("reports a line through a group's label", () => {
    const diagram: Flowchart.Model = {
      ...pinned(
        [
          { id: "a", label: "A", at: { x: 200, y: 200 }, group: "money" },
          { id: "p", label: "P", at: { x: 30, y: 144 }, size: { width: 40, height: 24 } },
          { id: "q", label: "Q", at: { x: 400, y: 144 }, size: { width: 40, height: 24 } }
        ],
        [{ from: "p", to: "q" }, { from: "a", to: "q" }]
      ),
      groups: [{ id: "money", label: "In Akram’s name" }]
    }
    expect(codes(diagram)).toContain("line-crosses-frame-label edges[0]")
  })

})

describe("layouts", () => {
  const two: Flowchart.Model = {
    title: "Two",
    lanes: [{ id: "pay" }, { id: "enter" }],
    nodes: [
      { id: "shipper", label: "Shipper", lane: "pay" },
      { id: "usps", label: "USPS", lane: "enter" }
    ],
    edges: [{ from: "shipper", to: "usps" }]
  }

  it("draws a diagram with no layout as a flow, and finds nothing to say about it", () => {
    expect(codes(two)).toEqual([])
  })

  it("checks the drawing that the options given draw, as `Flowchart.drawing` draws it with them", () => {
    const diagram = pinned([{ id: "a", label: "A", at: { x: 120, y: 60 } }, { id: "b", label: "B", at: { x: 330, y: 60 } }])
    expect(codes(diagram)).toEqual([])
    // A card the page measured wider than the layout's box takes that room, and its box runs onto the other.
    const sizes = { "node:b": { width: 320 } }
    expect(drawn(diagram, { sizes }).scene.nodes.map((node) => node.box.width)).toEqual([BOX.width, 320])
    expect(said(Flowchart.check(diagram, { sizes }))).toEqual(["overlap layout.at.b"])
  })

  it("asks a pinned layout for every node's pin, and warns about a pin for no node", () => {
    const diagram: Flowchart.Model = { ...two, layout: { type: "pinned", at: { shipper: { x: 120, y: 60 }, uspss: { x: 420, y: 60 } } } }
    expect(codes(diagram)).toEqual(["no-pin layout.at.usps", "unknown-node layout.at.uspss"])
    expect(Flowchart.check(diagram)[1]?.fix).toContain("`\"usps\"`")
  })

  it("warns when a columns layout names a lane or node the diagram doesn't have", () => {
    const diagram: Flowchart.Model = {
      ...two,
      layout: { type: "columns", widths: { payy: 200 }, rows: { shiper: 1 }, sizes: { usps: { height: 80 }, uspss: { height: 60 } } }
    }
    expect(codes(diagram)).toEqual(["unknown-lane layout.widths.payy", "unknown-node layout.rows.shiper", "unknown-node layout.sizes.uspss"])
  })

  it("renames a layout's key that names nothing to the nearest id with no key of its own, keeping its value and its place", () => {
    const changes = (diagram: Flowchart.Model) => Flowchart.check(diagram).flatMap((problem) => (problem.code.startsWith("unknown-") ? [[problem.path, problem.change]] : []))
    const pinned: Flowchart.Model = { ...two, layout: { type: "pinned", at: { uspss: { x: 420, y: 60 }, shipper: { x: 120, y: 60 } } } }
    expect(changes(pinned)).toEqual([["layout.at.uspss", Problem.set("layout.at", { usps: { x: 420, y: 60 }, shipper: { x: 120, y: 60 } })]])
    // "uspss" is one letter off "usps", which has a size already.
    const sized: Flowchart.Model = { ...two, layout: { type: "columns", sizes: { usps: { height: 80 }, uspss: { height: 60 } } } }
    expect(changes(sized)).toEqual([["layout.sizes.uspss", undefined]])
  })

  it("refuses columns for a diagram with no lanes", () => {
    const { lanes: _, ...laneless } = two
    expect(codes({ ...laneless, nodes: laneless.nodes.map(({ lane: __, ...node }) => node), layout: { type: "columns" } }))
      .toEqual(["no-lanes lanes"])
  })

  it("refuses a hub that's no node, and warns that only a circle has a middle", () => {
    const misspelled: Flowchart.Model = { ...two, layout: { type: "along", track: "circle", hub: "usp" } }
    expect(codes(misspelled)).toEqual(["missing-node layout.hub"])
    expect(mended(misspelled, Flowchart.check(misspelled)).layout).toEqual({ type: "along", track: "circle", hub: "usps" })
    expect(codes({ ...two, layout: { type: "along", track: "right", hub: "usps" } })).toEqual(["unused-hub layout.hub"])
  })

  it("checks the layout the diagram names, whichever it is, and draws by none it finds an error in", () => {
    expect(codes({ ...Ptr.feeds, layout: { type: "along", track: "circle", hub: "ptr" } })).toEqual([])
    expect(codes({ ...LabelsBank.links, layout: { type: "columns" } })).toEqual(["no-lanes lanes"])
    expect(Result.isFailure(Flowchart.drawing({ ...LabelsBank.links, layout: { type: "columns" } }))).toBe(true)
  })
})

const Point = Schema.Struct({
  x: Schema.Int.check(Schema.isBetween({ minimum: -60, maximum: 400 })),
  y: Schema.Int.check(Schema.isBetween({ minimum: -40, maximum: 200 }))
})

describe("apply", () => {
  it("fixes a misspelled edge end and lane, so the check comes back clean", () => {
    const diagram: Flowchart.Model = {
      title: "Typos",
      lanes: [{ id: "pay" }, { id: "enter" }],
      layout: { type: "columns" },
      nodes: [
        { id: "shipper", label: "Shipper", lane: "pay" },
        { id: "usps", label: "USPS", lane: "entre" }
      ],
      edges: [{ from: "shipper", to: "uspss" }]
    }
    expect(codes(diagram)).toEqual(["missing-node edges[0].to", "missing-lane nodes[1].lane", "orphan-node nodes[1]"])
    const fixed = mended(diagram, Flowchart.check(diagram))
    expect(fixed.edges[0]?.to).toBe("usps")
    expect(codes(fixed)).toEqual([])
  })

  it("moves a box to where its line's label has room, not just off the box it covered", () => {
    const draft = repinned(LabelsBank.links, "whatsapp", { x: 440, y: 200 })
    expect(codes(draft)).toContain("overlap layout.at.whatsapp")
    expect(codes(mended(draft, Flowchart.check(draft)))).toEqual([])
  })

  it.prop(
    "a move fixes the problem it carries and adds none",
    {
      points: Schema.Array(Point).check(Schema.isBetweenLength(2, 6)),
      labels: Schema.Array(Schema.Literals(["", "owns", "paid by wire", "talked to buyers on"])).check(Schema.isBetweenLength(1, 5))
    },
    ({ points, labels }) => {
      const diagram = pinned(
        points.map((point, index) => ({ id: `n${index}`, label: `Node ${index}`, at: point })),
        labels.flatMap((label, index) =>
          index + 1 < points.length ? [{ from: `n${index}`, to: `n${index + 1}`, ...(label === "" ? {} : { label }) }] : []
        )
      )
      const keyOf = (problem: Problem.Problem): string => `${problem.code} ${problem.path} ${problem.what}`
      const before = Flowchart.check(diagram)
      const was = new Set(before.map(keyOf))
      const moved = new Set(before.filter((problem) => problem.change !== undefined).map(keyOf))
      const after = Flowchart.check(mended(diagram, before)).map(keyOf)
      expect(after.filter((key) => !was.has(key) || moved.has(key))).toEqual([])
    }
  )

  it.prop(
    "moves pinned nodes clear of each other and back onto the drawing",
    { points: Schema.Array(Point).check(Schema.isBetweenLength(2, 6)) },
    ({ points }) => {
      const diagram = pinned(points.map((point, index) => ({ id: `n${index}`, label: `Node ${index}`, at: point })))
      const fixed = mended(diagram, Flowchart.check(diagram))
      expect(codes(fixed).filter((code) => code.startsWith("overlap") || code.startsWith("off-plane"))).toEqual([])
    }
  )
})

describe("the drawing", () => {
  it("reports a line that runs under a box it doesn't connect", () => {
    const diagram = pinned(
      [
        { id: "a", label: "A", at: { x: 120, y: 60 } },
        { id: "b", label: "B", at: { x: 420, y: 60 } },
        { id: "c", label: "C", at: { x: 720, y: 60 } }
      ],
      [{ from: "a", to: "c" }, { from: "a", to: "b" }]
    )
    expect(codes(diagram)).toEqual(["crosses-node edges[0]"])
  })

  it("reports a label that sits on a box", () => {
    const diagram = pinned(
      [
        { id: "a", label: "A", at: { x: 120, y: 60 } },
        { id: "b", label: "B", at: { x: 120, y: 160 } },
        { id: "c", label: "C", at: { x: 260, y: 110 } }
      ],
      [{ from: "a", to: "b", label: "a label long enough to reach the next box" }, { from: "c", to: "a" }]
    )
    expect(codes(diagram)).toContain("label-covers-node edges[0].label")
  })

  it("reports a line too short to show its label and its arrow", () => {
    const diagram = (gap: number): Flowchart.Model =>
      pinned(
        [
          { id: "site", label: "Site", at: { x: 120, y: 60 } },
          { id: "chat", label: "Chat", at: { x: 120, y: 116 + gap } }
        ],
        [{ from: "site", to: "chat", label: "talked to buyers on" }]
      )
    expect(codes(diagram(64))).toEqual([])
    expect(codes(diagram(40))).toEqual(["short-line edges[0].label"])
  })

  it("moves a route's marker off a neighbor's box, and reports one it can't", () => {
    const diagram = (width: number): Flowchart.Model => ({
      title: "Markers",
      lanes: [{ id: "a" }, { id: "b" }, { id: "c" }],
      layout: { type: "columns", gap: 0, width },
      nodes: [
        { id: "left", label: "L", lane: "a" },
        { id: "stop", label: "S", lane: "b" },
        { id: "right", label: "R", lane: "c" }
      ],
      edges: [],
      route: true,
      steps: [
        { nodes: ["stop"], lane: "a", note: "It starts in a." },
        { nodes: ["stop"], lane: "b", note: "Then b." },
        { nodes: ["stop"], lane: "c", note: "Then c." }
      ]
    })
    expect(codes(diagram(80))).toEqual([])
    expect(codes(diagram(24))).toEqual(["marker-covers-node steps[0]"])
  })

  it("runs a route around a box when a gap allows, and reports it when none does", () => {
    const diagram = (blocked: ReadonlyArray<number>): Flowchart.Model => ({
      title: "Path",
      lanes: [{ id: "a" }, { id: "b" }, { id: "c" }],
      layout: { type: "columns", rows: { start: 0, ...Object.fromEntries(blocked.map((row) => [`b${row}`, row])), end: 2 } },
      nodes: [
        { id: "start", label: "Start", lane: "a" },
        ...blocked.map((row) => ({ id: `b${row}`, label: `B ${row}`, lane: "b" })),
        { id: "end", label: "End", lane: "c" }
      ],
      edges: [],
      route: true,
      steps: [{ nodes: ["start"], note: "It starts here." }, { nodes: ["end"], note: "It ends here." }]
    })
    expect(codes(diagram([1]))).toEqual([])
    expect(codes(diagram([0, 1, 2]))).toEqual(["route-crosses-node steps[1]"])
  })
})

/** Why a press target has a least size, as each problem about one says it. */
const FINGER = "A finger needs 24 by 24 pixels to press it and not its neighbour"

describe("a press target under 24 by 24 pixels", () => {
  /** Two boxes with a line between them, the first at the size given. */
  const sized = (size: Flowchart.Size): Flowchart.Model =>
    pinned(
      [
        { id: "a", label: "A", at: { x: 120, y: 60 }, size },
        { id: "b", label: "B", at: { x: 420, y: 60 } }
      ],
      [{ from: "a", to: "b" }]
    )

  /** A flow of two boxes whose line says "pays" in the room given. */
  const labelled = (room: Flowchart.Size, line: Flowchart.Model["edges"][number]["line"] = "solid"): Flowchart.Model => ({
    title: "Test",
    layout: { type: "flow", labels: { "0": room } },
    nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [{ from: "a", to: "b", label: "pays", line }]
  })

  it("is a warning at the box, with its size and where to give it more", () => {
    expect(Flowchart.check(sized({ width: 16, height: 20 }))).toEqual([
      {
        code: "target-size",
        severity: "warning",
        path: "nodes[0]",
        what: `"a" is 16 by 20 pixels`,
        why: FINGER,
        fix: "Give it 24 pixels or more across and down in `layout.sizes`, or every box in `layout.node`"
      }
    ])
  })

  it("is a box under 24 pixels either way, and no box of 24", () => {
    expect(codes(sized({ width: 23, height: 60 }))).toEqual(["target-size nodes[0]"])
    expect(codes(sized({ width: 60, height: 23 }))).toEqual(["target-size nodes[0]"])
    expect(codes(sized({ width: 24, height: 24 }))).toEqual([])
    // The 24 these fixes say is the least the marks' check holds a press target to.
    expect(Picture.TARGET).toBe(24)
  })

  it("is a warning at a line's label, which a reader presses too, unless the line isn't drawn", () => {
    expect(Flowchart.check(labelled({ width: 10, height: 12 }))).toEqual([
      {
        code: "target-size",
        severity: "warning",
        path: "edges[0].label",
        what: `The label "pays" is 10 by 12 pixels`,
        why: FINGER,
        fix: "Give it 24 pixels or more across and down in `layout.labels`"
      }
    ])
    expect(codes(labelled({ width: 24, height: 24 }))).toEqual([])
    expect(codes(labelled({ width: 10, height: 12 }, "invisible"))).toEqual([])
    // A layout can give a room to a line with no words. No label is drawn there to press.
    const wordless: Flowchart.Model = { ...labelled({ width: 10, height: 12 }), edges: [{ from: "a", to: "b" }] }
    expect(pictureOf(drawn(wordless)).marks.filter((mark) => mark.role === "label")).toEqual([])
    expect(codes(wordless)).toEqual([])
  })

  it("is the same warning at a line's label in every layout, each of which gives a label its room in `layout.labels`", () => {
    const room = { width: 10, height: 12 }
    const pair = (layout: Flowchart.Placing): Flowchart.Model => ({
      title: "Test",
      lanes: [{ id: "l" }, { id: "m" }],
      nodes: [{ id: "a", label: "A", lane: "l" }, { id: "b", label: "B", lane: "m" }],
      edges: [{ from: "a", to: "b", label: "pays" }],
      layout
    })
    const layouts: ReadonlyArray<Flowchart.Placing> = [
      { type: "pinned", at: { a: { x: 120, y: 60 }, b: { x: 420, y: 60 } }, labels: { "0": room } },
      { type: "columns", gap: 120, labels: { "0": room } },
      { type: "along", track: "right", gap: 120, labels: { "0": room } }
    ]
    for (const layout of layouts) {
      expect(Flowchart.check(pair(layout)), layout.type).toEqual(Flowchart.check(labelled(room)))
    }
  })

  it("names the place each layout sets a box's size, and the size given there mends it", () => {
    const pair: Flowchart.Model = { title: "Test", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] }
    const inColumns = (row: number): Flowchart.Model => ({ ...pair, lanes: [{ id: "l" }], nodes: pair.nodes.map((node) => ({ ...node, lane: "l" })), layout: { type: "columns", row } })
    const inRow = (side: number): Flowchart.Model => ({ ...pair, layout: { type: "along", track: "right", node: { width: side, height: side } } })
    const said = (problems: ReadonlyArray<Problem.Problem>): ReadonlyArray<string> => problems.map((problem) => `${problem.code} ${problem.path}: ${problem.fix}`)
    const fixes = (diagram: Flowchart.Model): ReadonlyArray<string> => said(Flowchart.check(diagram))
    const columns = "Give it 24 pixels or more: its column in `layout.widths`, its row in `layout.row`, or its own size in `layout.sizes`"
    expect(fixes(inColumns(12))).toEqual([`target-size nodes[0]: ${columns}`, `target-size nodes[1]: ${columns}`])
    expect(fixes(inColumns(24))).toEqual([])
    const along = "Give it 24 pixels or more across and down in `layout.sizes`, or every box in `layout.node`"
    expect(fixes(inRow(20))).toEqual([`target-size nodes[0]: ${along}`, `target-size nodes[1]: ${along}`])
    expect(fixes(inRow(24))).toEqual([])
    const inFlow = (side: number): Flowchart.Model => ({ ...pair, layout: { type: "flow", sizes: { b: { width: side, height: side } } } })
    expect(fixes(inFlow(20))).toEqual([`target-size nodes[1]: ${along}`])
    expect(fixes(inFlow(24))).toEqual([])
  })

  it("leaves a box that overlaps another its move, since a move mends no size", () => {
    const diagram = pinned([
      { id: "a", label: "A", at: { x: 120, y: 60 } },
      { id: "b", label: "B", at: { x: 130, y: 64 }, size: { width: 16, height: 16 } }
    ])
    const [overlap, small] = Flowchart.check(diagram)
    expect([overlap?.code, overlap?.path, small?.code, small?.path]).toEqual(["overlap", "layout.at.b", "target-size", "nodes[1]"])
    expect(overlap?.change?.path).toBe("/layout/at/b")
    expect(small?.change).toBeUndefined()
    expect(codes(mended(diagram, Flowchart.check(diagram)))).toEqual(["target-size nodes[1]"])
  })
})


const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** Up to eight boxes, each with a size of its own, a lane it may stretch from, a group it may be in and a pin. */
const Random = Schema.Struct({
  boxes: Schema.Array(Schema.Struct({
    width: between(40, 240),
    height: between(24, 120),
    lane: between(0, 3),
    more: between(0, 2),
    home: between(-1, 2),
    x: between(-60, 400),
    y: between(-40, 300)
  })).check(Schema.isBetweenLength(1, 8)),
  edges: Schema.Array(Schema.Struct({
    from: between(0, 7),
    to: between(0, 7),
    label: Schema.Literals(["", "owns", "paid by wire", "talked to buyers on"])
  })).check(Schema.isBetweenLength(0, 10)),
  stops: Schema.Array(between(0, 7)).check(Schema.isBetweenLength(0, 4)),
  isGrouped: Schema.Boolean
})
type Random = typeof Random.Type

/** Every layout a flowchart is drawn by, the along layout on each of its tracks. */
const WAYS = ["pinned", "columns", "flow", "right", "down", "circle"] as const
type Way = (typeof WAYS)[number]

const contentOf = (random: Random): Flowchart.Model => {
  const count = random.boxes.length
  const stops = random.stops.map((stop) => stop % count)
  // A group with nothing in it is a box to the type, so each group named holds a box.
  const homes = random.isGrouped ? [0, 1, 2].filter((home) => random.boxes.some((box) => box.home === home)) : []
  return {
    title: "Random",
    lanes: [0, 1, 2, 3].map((index) => ({ id: `l${index}` })),
    nodes: random.boxes.map((box, index) => {
      const last = Math.min(3, box.lane + box.more)
      return {
        id: `n${index}`,
        label: `Node ${index}`,
        lane: `l${box.lane}`,
        ...(last === box.lane ? {} : { through: `l${last}` }),
        ...(random.isGrouped && box.home >= 0 ? { group: `g${box.home}` } : {})
      }
    }),
    edges: random.edges.flatMap(({ from, to, label }) =>
      from % count === to % count ? [] : [{ from: `n${from % count}`, to: `n${to % count}`, ...(label === "" ? {} : { label }) }]
    ),
    ...(homes.length === 0 ? {} : { groups: homes.map((index) => ({ id: `g${index}`, label: index === 1 ? "In Akram’s name" : `G${index}` })) }),
    ...(stops.length < 2 ? {} : { route: true, steps: stops.map((stop) => ({ nodes: [`n${stop}`], note: `At node ${stop}` })) })
  }
}

const pinsOf = (random: Random): Readonly<Record<string, Flowchart.Pin>> =>
  Object.fromEntries(random.boxes.map((box, index) => [`n${index}`, { x: box.x, y: box.y }]))

/**
 * Each box's size as its layout's own, which the layout draws it at. A columns layout takes only its height, since
 * a column's node keeps its lane's width.
 */
const sizesOf = (random: Random, way: Way): Readonly<Record<string, Flowchart.Size>> =>
  Object.fromEntries(random.boxes.map((box, index) => [`n${index}`, way === "columns" ? { height: box.height } : { width: box.width, height: box.height }]))

const layoutOf = (random: Random, way: Way): Flowchart.Placing => {
  const sizes = sizesOf(random, way)
  return way === "pinned" ? { type: "pinned", at: pinsOf(random), sizes }
    : way === "columns" ? { type: "columns", sizes }
    : way === "flow" ? { type: "flow", sizes }
    : { type: "along", track: way, sizes }
}

/** The codes of what a flowchart's drawing shows, which its check finds after what the model and its layout say. */
const DRAWN: ReadonlySet<string> = new Set([
  "overlap",
  "off-plane",
  "frame-covers-node",
  "frame-off-plane",
  "frames-overlap",
  "crosses-node",
  "route-crosses-node",
  "label-covers-node",
  "labels-overlap",
  "line-crosses-frame-label",
  "marker-covers-node",
  "short-line",
  "target-size"
])

/** The diagram drawn this way, and what the flowchart's check finds in its drawing. */
const drawnAs = (random: Random, way: Way): Readonly<{ diagram: Flowchart.Model; problems: ReadonlyArray<Problem.Problem> }> => {
  const diagram: Flowchart.Model = { ...contentOf(random), layout: layoutOf(random, way) }
  const problems = Flowchart.check(diagram)
  // An error in the model or its layout keeps the check from drawing it, so each case here is one the check draws.
  expect(found(problems.filter((problem) => problem.severity === "error" && !DRAWN.has(problem.code))), way).toEqual([])
  return { diagram, problems: problems.filter((problem) => DRAWN.has(problem.code)) }
}

const found = (problems: ReadonlyArray<Problem.Problem>): ReadonlyArray<string> =>
  problems.map((problem) => `${problem.code} ${problem.path} ${problem.what}`)

/** The codes of a box's problems, which a move can mend. */
const MOVABLE = new Set(["overlap", "off-plane", "frame-covers-node"])

const pointsInto = (diagram: Flowchart.Model, path: string): boolean => {
  const ids = new Set(diagram.nodes.map((node) => node.id))
  const place = /^layout\.(at|rows)\.(.+)$/.exec(path)
  if (place !== null) return ids.has(place[2] ?? "")
  const item = /^(nodes|edges|groups|steps)\[(\d+)\](\.label)?$/.exec(path)
  const index = Number(item?.[2])
  switch (item?.[1]) {
    case "nodes": return index < diagram.nodes.length && item[3] === undefined
    case "edges": return diagram.edges[index] !== undefined && (item[3] === undefined || diagram.edges[index]?.label !== undefined)
    case "groups": return index < (diagram.groups ?? []).length && item[3] === undefined
    case "steps": return index < (diagram.steps ?? []).length && item[3] === undefined
    default: return false
  }
}

/** Where a box's problem points: the pin or the row the layout gives it, or the node, for a layout that places it from the rest. */
const placeFor = (way: Way, path: string): boolean =>
  way === "pinned" ? path.startsWith("layout.at.") : way === "columns" ? path.startsWith("layout.rows.") : /^nodes\[\d+\]$/.test(path)

describe("the checks read the drawing", () => {
  it.prop("find each problem in the drawing at a place in the diagram, a box's at the place its layout gives it", { random: Random }, ({ random }) => {
    WAYS.forEach((way) => {
      const { diagram, problems } = drawnAs(random, way)
      problems.forEach((problem) => {
        expect(pointsInto(diagram, problem.path), `${way}: ${problem.path}`).toBe(true)
        if (MOVABLE.has(problem.code)) expect(placeFor(way, problem.path), `${way}: ${problem.path}`).toBe(true)
      })
    })
  })

  it.prop("pinned: move a box only to its pin in layout.at", { random: Random }, ({ random }) => {
    drawnAs(random, "pinned").problems.forEach((problem) => {
      if (problem.change === undefined) return
      expect(MOVABLE.has(problem.code)).toBe(true)
      expect(problem.path).toMatch(/^layout\.at\.n\d$/)
      expect(problem.change.path).toBe(`/${problem.path.replaceAll(".", "/")}`)
    })
  })

  it.prop("columns: find no box on another and none off the drawing, however tall its boxes", { random: Random }, ({ random }) => {
    const { problems } = drawnAs(random, "columns")
    expect(found(problems.filter((problem) => problem.code === "overlap" || problem.code === "off-plane"))).toEqual([])
  })

  it.prop("flow: find nothing in the drawing to fix, at any sizes its boxes take", { random: Random }, ({ random }) => {
    expect(found(drawnAs({ ...random, stops: [] }, "flow").problems)).toEqual([])
  })

  it.prop("along: find no box on another and none off the drawing, on a row, a column or a ring", { random: Random }, ({ random }) => {
    ;(["right", "down", "circle"] as const).forEach((track) => {
      const { problems } = drawnAs(random, track)
      expect(found(problems.filter((problem) => problem.code === "overlap" || problem.code === "off-plane")), track).toEqual([])
    })
  })

  it.prop(
    "say each box and label under 24 by 24 pixels that the drawing's marks have, at the same place and size, and no other",
    {
      sizes: Schema.Array(Schema.Struct({ width: between(8, 40), height: between(8, 40) })).check(Schema.isBetweenLength(2, 5)),
      lines: Schema.Array(Schema.Struct({ width: between(8, 40), height: between(8, 40), line: Schema.Literals(["solid", "dashed", "invisible"]), isWorded: Schema.Boolean })).check(Schema.isBetweenLength(4, 4)),
      way: Schema.Literals(["pinned", "columns", "flow", "along"])
    },
    ({ sizes, lines, way }) => {
      const ids = sizes.map((_, index) => `n${index}`)
      const own = { sizes: Object.fromEntries(sizes.map((size, index) => [`n${index}`, size])) }
      const layout: Flowchart.Placing = way === "pinned" ? { type: "pinned", at: Object.fromEntries(ids.map((id, index) => [id, { x: 100 + 150 * index, y: 60 }])), ...own }
        : way === "columns" ? { type: "columns", ...own }
        : way === "flow" ? { type: "flow", labels: Object.fromEntries(lines.map(({ width, height }, index) => [String(index), { width, height }])), ...own }
        : { type: "along", track: "right", ...own }
      const diagram: Flowchart.Model = {
        title: "Small",
        lanes: [{ id: "l" }],
        nodes: ids.map((id) => ({ id, label: id, lane: "l" })),
        edges: ids.slice(1).flatMap((id, index) => {
          const each = lines[index]
          return each === undefined ? [] : [{ from: `n${index}`, to: id, line: each.line, ...(each.isWorded ? { label: "pays" } : {}) }]
        }),
        layout
      }
      // Each says a size as "16 by 20 pixels" among words the two choose differently, so the path and the size are compared.
      const small = (problems: ReadonlyArray<Problem.Problem>): ReadonlyArray<string> =>
        problems.filter((problem) => problem.code === "target-size").map((problem) => `${problem.path} is ${/[\d.]+ by [\d.]+ pixels/.exec(problem.what)?.[0] ?? problem.what}`).sort()
      expect(small(Flowchart.check(diagram)), way).toEqual(small(Picture.problems(pictureOf(drawn(diagram)))))
    }
  )
})

/**
 * Whether a problem's path names the part of the diagram it was found in that the problem is about: a node, a group,
 * a lane, a band or a kind whose id its words quote, a line whose ends, words, id or name they quote, a step by its
 * number, and a key of the layout's by the id they quote. A path to a field of the diagram's own, as `lanes` or
 * `route`, names no part to check.
 */
const namesItsPart = (diagram: Flowchart.Model, problem: Problem.Problem): boolean => {
  const quotes = (text: string | undefined): boolean => text !== undefined && problem.what.includes(`"${text}"`)
  const key = /^layout\.\w+\.(.+)$/.exec(problem.path)
  if (key !== null) return quotes(key[1])
  const item = /^(\w+)\[(\d+)\]/.exec(problem.path)
  if (item === null) return true
  const index = Number(item[2])
  if (item[1] === "steps") return (diagram.steps ?? [])[index] !== undefined && problem.what.toLowerCase().includes(`step ${index + 1}`)
  if (item[1] === "edges") {
    const edge = diagram.edges[index]
    return edge !== undefined && ([edge.from, edge.to, edge.label, edge.id].some(quotes) || problem.what.includes(`"edge:${edge.id ?? `${edge.from}>${edge.to}`}`))
  }
  const list: unknown = Reflect.get(diagram, item[1] ?? "")
  const part: unknown = Array.isArray(list) ? list[index] : undefined
  return typeof part === "object" && part !== null && "id" in part && typeof part.id === "string" && quotes(part.id)
}

/** The problems of a diagram whose path names no part it's about, each with its path and words. */
const astray = (diagram: Flowchart.Model, problems: ReadonlyArray<Problem.Problem>): ReadonlyArray<string> =>
  problems.flatMap((problem) => (namesItsPart(diagram, problem) ? [] : [`${problem.code} ${problem.path}: ${problem.what}`]))

/**
 * The diagram with a group with nothing in it before its own groups, and its first own group collapsed. The type
 * draws each as a box after the nodes, and leaves out the collapsed group's nodes and the lines inside it, so the
 * nodes, lines and groups it draws close up.
 */
const boxed = (diagram: Flowchart.Model): Flowchart.Model => ({
  ...diagram,
  groups: [{ id: "spare" }, ...(diagram.groups ?? []).map((group, index) => (index === 0 ? { ...group, collapsed: true } : group))]
})

describe("a group the type draws as a box", () => {
  it.prop("names the part the problem is about, by every layout, in a diagram the type draws a group with nothing in it and a collapsed one as boxes", { random: Random }, ({ random }) => {
    WAYS.forEach((way) => {
      const diagram = boxed({ ...contentOf(random), layout: layoutOf(random, way) })
      // Said as one text, which a falsified property prints in full.
      expect(astray(diagram, Flowchart.check(diagram)).join("\n"), way).toBe("")
    })
  })
})

describe("reading JSON", () => {
  const reader = Json.reader("flowchart", Flowchart.Model)

  it("turns JSON that doesn't fit the schema into problems at its paths", () => {
    const result = reader.decode(JSON.stringify({
      title: "Broken",
      layout: { type: "pinned" },
      nodes: [{ id: "a" }],
      edges: []
    }))
    const paths = Result.match(result, { onFailure: (invalid) => invalid.problems.map((problem) => problem.path), onSuccess: () => [] })
    expect(paths).toEqual(expect.arrayContaining(["layout.at", "nodes[0].label"]))
  })

  it("checks a diagram that fits the schema", () => {
    const read = Result.getOrThrow(reader.decode(JSON.stringify(SHIPPING)))
    const problems = Result.match(Flowchart.checked(read), { onFailure: (invalid) => invalid.problems, onSuccess: () => [] })
    expect(problems.map((problem) => problem.code)).toEqual(["missing-node"])
  })
})

describe("what keeps a diagram from being drawn", () => {
  const CHAIN: Flowchart.Model = { title: "Mail", nodes: [{ id: "drop", label: "Drop off" }, { id: "sort", label: "Sort" }], edges: [{ from: "drop", to: "sort" }] }
  const [drop, sort] = CHAIN.nodes

  /** A diagram whose only problem is a warning of the code it names, of each rule that says only warnings. */
  const WARNED: ReadonlyArray<readonly [string, Flowchart.Model]> = [
    ["empty-label", { ...CHAIN, nodes: [{ id: "drop", label: " " }, sort!] }],
    ["dotted-words", { ...CHAIN, nodes: [{ id: "drop", label: "Drop · off" }, sort!] }],
    ["missing-source", { ...CHAIN, sources: "required" }],
    ["orphan-node", { ...CHAIN, nodes: [drop!, sort!, { id: "lost", label: "Lost" }] }],
    ["apart", { ...CHAIN, nodes: [drop!, sort!, { id: "held", label: "Held" }, { id: "kept", label: "Kept" }], edges: [...CHAIN.edges, { from: "held", to: "kept" }] }]
  ]

  const severities = (model: Flowchart.Model) => Flowchart.type.check(model).map((problem) => [problem.code, problem.severity ?? "error"])

  /**
   * A diagram with an error of the code it names, of each rule of what a diagram says that can say one: its own and
   * the broken diagrams' whose problem is an error.
   */
  const BLOCKED: ReadonlyArray<readonly [string, Flowchart.Model]> = [
    ["duplicate-id", { ...CHAIN, nodes: [drop!, sort!, { id: "sort", label: "Sort again" }] }],
    ["duplicate-edge-id", { ...CHAIN, edges: [{ from: "drop", to: "sort", id: "on" }, { from: "sort", to: "drop", id: "on" }] }],
    ["route-step", { ...CHAIN, route: true, steps: [{ nodes: ["drop", "sort"], note: "Both at once." }] }],
    ["duplicate-kind", { ...CHAIN, kinds: [{ id: "post", label: "Post" }, { id: "post", label: "Mail" }] }],
    ...BROKEN.flatMap((broken) => {
      if (!broken.site.includes("check/ModelCheck.ts") || broken.type !== "flowchart") return []
      const model = JSON.parse(broken.text) as Flowchart.Model
      return severities(model).some(([code, severity]) => code === broken.code && severity === "error") ? [[broken.code, model] as const] : []
    })
  ]

  it.each(WARNED)("draws and places a diagram whose only problem is a warning, %s, as a rule that says only warnings finds it", (code, model) => {
    expect(severities(model)).toContainEqual([code, "warning"])
    expect(severities(model).every(([, severity]) => severity === "warning")).toBe(true)
    expect(Flowchart.type.draw(model).marks.length).toBeGreaterThan(0)
    expect(Flowchart.type.place?.(model).marks.length).toBeGreaterThan(0)
  })

  it.each(BLOCKED)("draws and places nothing of a diagram with an error of what it says, %s", (code, model) => {
    expect(severities(model)).toContainEqual([code, "error"])
    expect([Flowchart.type.draw(model).marks, Flowchart.type.place?.(model).marks]).toEqual([[], []])
  })

  it("holds an error of each rule that can say one", () => {
    expect(new Set(BLOCKED.map(([code]) => code))).toEqual(new Set(["duplicate-id", "duplicate-edge-id", "route-step", "duplicate-kind", "missing-lane", "missing-band", "missing-node", "missing-group"]))
  })
})

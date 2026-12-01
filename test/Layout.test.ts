/**
 * Where a flowchart's layouts put its boxes, lines, route and bands, read from the drawing its type makes,
 * `Flowchart.drawing`: columns and their rows, the ports lines land on, a pinned line's ends, a route's markers and
 * turns, a line's way across the gaps between columns, a label's pill, and bands.
 */
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Where } from "effect-diagram/examples"
import { TestPicture } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"
import { BOX, boxOf, drawn, said, type Scene } from "./flowchart-drawn.ts"

const upTo = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum }))

const EPSILON = 0.01

/** A columns layout's own measures, where a layout gives none: its margin, a row's height and the gap under it. */
const COLUMNS = { margin: 16, row: 52, rowGap: 12 } as const

/** How far in from a box's corner the first and last line into one side land. */
const PORT_INSET = 10

/** How long an arrowhead is, from its tip to its base. */
const ARROW_LENGTH = 8

/** The room a pill gives its words, across both sides. */
const PILL_PADDING = 18

const Cells = Schema.Array(Schema.Struct({ column: upTo(4), row: upTo(6) })).check(Schema.isBetweenLength(1, 16))

const Widths = Schema.Array(upTo(200)).check(Schema.isBetweenLength(5, 5))

const Align = Schema.Literals(["top", "center"])

type Cell = Readonly<{ column: number; row: number }>

const distinct = (cells: ReadonlyArray<Cell>): ReadonlyArray<Cell> =>
  cells.filter((cell, index) => cells.findIndex((other) => other.column === cell.column && other.row === cell.row) === index)

const inColumns = (
  cells: ReadonlyArray<Cell>,
  widths: ReadonlyArray<number>,
  align: Flowchart.Align,
  steps: ReadonlyArray<Flowchart.Step> = []
): Flowchart.Model => {
  const nodes = distinct(cells).map((cell, index) => ({ id: `n${index}`, label: `Node ${index}`, lane: `c${cell.column}`, row: cell.row }))
  return {
    title: "Cells",
    lanes: widths.map((_, index) => ({ id: `c${index}`, label: `Column ${index}` })),
    layout: {
      type: "columns",
      align,
      widths: Object.fromEntries(widths.map((width, index) => [`c${index}`, 40 + width])),
      rows: Object.fromEntries(nodes.map((node) => [node.id, node.row]))
    },
    nodes: nodes.map(({ row: _, ...node }) => node),
    edges: [],
    ...(steps.length === 0 ? {} : { route: true, steps })
  }
}

/** The drawing's whole plane, from its top left corner. */
const planeOf = (scene: Scene): TestPicture.Box => ({ x: 0, y: 0, width: scene.width, height: scene.height })

describe("columns", () => {
  it.prop("puts every node in its own space, inside the drawing", { cells: Cells, widths: Widths, align: Align }, ({ cells, widths, align }) => {
    const { scene } = drawn(inColumns(cells, widths, align))
    scene.nodes.forEach((a, i) => {
      expect(TestPicture.within(planeOf(scene), a.box)).toBe(true)
      scene.nodes.slice(0, i).forEach((b) => expect(TestPicture.overlaps(a.box, b.box)).toBe(false))
    })
  })

  it.prop("centers each column's stack on one line", { cells: Cells, widths: Widths }, ({ cells, widths }) => {
    const { scene } = drawn(inColumns(cells, widths, "center"))
    const middles = scene.order
      .filter((section) => section.nodes.length > 0)
      .map((section) => {
        const boxes = section.nodes.map((id) => boxOf(scene, id))
        return (Math.min(...boxes.map((box) => box.y)) + Math.max(...boxes.map(TestPicture.bottom))) / 2
      })
    middles.forEach((middle) => expect(Math.abs(middle - (middles[0] ?? 0))).toBeLessThan(EPSILON))
  })

  it.prop(
    "stretches a node across exactly the columns it names",
    { first: upTo(4), more: upTo(4), widths: Widths },
    ({ first, more, widths }) => {
      const last = Math.min(4, first + more)
      const { scene } = drawn({
        title: "Span",
        lanes: widths.map((_, index) => ({ id: `c${index}` })),
        layout: { type: "columns", widths: Object.fromEntries(widths.map((width, index) => [`c${index}`, 40 + width])) },
        nodes: [
          { id: "lane", label: "Lane", lane: `c${first}`, through: `c${last}` },
          { id: "start", label: "Start", lane: `c${first}` },
          { id: "end", label: "End", lane: `c${last}` }
        ],
        edges: []
      })
      expect(boxOf(scene, "lane").x).toBeCloseTo(boxOf(scene, "start").x)
      expect(TestPicture.right(boxOf(scene, "lane"))).toBeCloseTo(TestPicture.right(boxOf(scene, "end")))
    }
  )
})

const Spans = Schema.Array(Schema.Struct({ lane: upTo(4), more: upTo(2) })).check(Schema.isBetweenLength(1, 12))

describe("rows", () => {
  it.prop("gives a node with no row the first one free in every lane it stretches across", { spans: Spans }, ({ spans }) => {
    const lanes = spans.map(({ lane, more }) => [lane, Math.min(4, lane + more)] as const)
    const { scene } = drawn({
      title: "Free rows",
      lanes: [0, 1, 2, 3, 4].map((index) => ({ id: `c${index}` })),
      layout: { type: "columns" },
      nodes: lanes.map(([first, last], index) => ({
        id: `n${index}`,
        label: `Node ${index}`,
        lane: `c${first}`,
        ...(last === first ? {} : { through: `c${last}` })
      })),
      edges: []
    })
    const rowOf = (box: TestPicture.Box): number => Math.round((box.y - COLUMNS.margin) / (COLUMNS.row + COLUMNS.rowGap))
    const rows = scene.nodes.map(({ box }) => rowOf(box))
    const shares = (i: number, j: number): boolean => {
      const [a, b] = [lanes[i] ?? [0, 0], lanes[j] ?? [0, 0]]
      return a[0] <= b[1] && b[0] <= a[1]
    }
    rows.forEach((row, i) => {
      rows.slice(0, i).forEach((other, j) => expect(shares(i, j) && other === row).toBe(false))
      Array.from({ length: row }, (_, below) => below).forEach((below) =>
        expect(rows.slice(0, i).some((other, j) => other === below && shares(i, j))).toBe(true)
      )
    })
  })
  it.prop(
    "pushes the boxes under a card taller than its row down, in each lane it stretches across, so none overlap",
    { spans: Spans, heights: Schema.Array(upTo(150)).check(Schema.isBetweenLength(12, 12)) },
    ({ spans, heights }) => {
      const lanes = spans.map(({ lane, more }) => [lane, Math.min(4, lane + more)] as const)
      const diagram = (sized: boolean): Flowchart.Model => ({
        title: "Tall cards",
        lanes: [0, 1, 2, 3, 4].map((index) => ({ id: `c${index}` })),
        layout: {
          type: "columns",
          ...(sized ? { sizes: Object.fromEntries(lanes.flatMap((_, index) => ((heights[index] ?? 0) > 0 ? [[`n${index}`, { height: heights[index] ?? 1 }]] : []))) } : {})
        },
        nodes: lanes.map(([first, last], index) => ({
          id: `n${index}`,
          label: `Node ${index}`,
          lane: `c${first}`,
          ...(last === first ? {} : { through: `c${last}` })
        })),
        edges: []
      })
      const even = drawn(diagram(false)).scene
      const tall = drawn(diagram(true)).scene
      tall.nodes.forEach((a, i) => {
        expect(TestPicture.within(planeOf(tall), a.box)).toBe(true)
        expect(a.box.y).toBeGreaterThanOrEqual(even.nodes[i]?.box.y ?? 0)
        tall.nodes.slice(0, i).forEach((b) => expect(TestPicture.overlaps(a.box, b.box)).toBe(false))
      })
    }
  )
})

const Sources = Schema.Array(upTo(8)).check(Schema.isBetweenLength(2, 9))

describe("ports", () => {
  it.prop("spreads lines into one side in the order their other ends come", { rows: Sources }, ({ rows }) => {
    const sources = rows.filter((row, index) => rows.indexOf(row) === index)
    const { scene } = drawn({
      title: "Fan in",
      lanes: [{ id: "from" }, { id: "to" }],
      layout: { type: "columns", rows: { target: 4, ...Object.fromEntries(sources.map((row) => [`s${row}`, row])) } },
      nodes: [
        { id: "target", label: "Target", lane: "to" },
        ...sources.map((row) => ({ id: `s${row}`, label: `Source ${row}`, lane: "from" }))
      ],
      edges: sources.map((row) => ({ from: `s${row}`, to: "target", arrow: "none" as const }))
    })
    const target = boxOf(scene, "target")
    const landings = scene.edges
      .map((edge) => ({
        from: boxOf(scene, edge.from).y,
        at: edge.curves[edge.curves.length - 1]?.end ?? { x: NaN, y: NaN }
      }))
      .sort((a, b) => a.from - b.from)
    landings.forEach(({ at }, index) => {
      expect(at.x).toBeCloseTo(target.x)
      expect(at.y).toBeGreaterThanOrEqual(target.y + PORT_INSET - EPSILON)
      expect(at.y).toBeLessThanOrEqual(TestPicture.bottom(target) - PORT_INSET + EPSILON)
      const before = landings[index - 1]
      if (before !== undefined) expect(at.y).toBeGreaterThan(before.at.y)
    })
  })
})

const Pins = Schema.Struct({ ax: upTo(600), ay: upTo(400), bx: upTo(600), by: upTo(400) })

const onBorder = (box: TestPicture.Box, point: TestPicture.Point): boolean => {
  const isAcross = point.y >= box.y - EPSILON && point.y <= TestPicture.bottom(box) + EPSILON
  const isDown = point.x >= box.x - EPSILON && point.x <= TestPicture.right(box) + EPSILON
  return (
    (isAcross && (Math.abs(point.x - box.x) < EPSILON || Math.abs(point.x - TestPicture.right(box)) < EPSILON)) ||
    (isDown && (Math.abs(point.y - box.y) < EPSILON || Math.abs(point.y - TestPicture.bottom(box)) < EPSILON))
  )
}

describe("pinned", () => {
  it.prop("starts and ends each line on its boxes' borders", { pins: Pins }, ({ pins }) => {
    const { scene } = drawn({
      title: "Pins",
      layout: { type: "pinned", node: BOX, at: { a: { x: 120 + pins.ax, y: 60 + pins.ay }, b: { x: 120 + pins.bx, y: 60 + pins.by } } },
      nodes: [
        { id: "a", label: "A" },
        { id: "b", label: "B" }
      ],
      edges: [{ from: "a", to: "b", arrow: "none" }]
    })
    const [a, b] = [boxOf(scene, "a"), boxOf(scene, "b")]
    if (TestPicture.overlaps(a, b)) return
    const curve = scene.edges[0]?.curves[0]
    expect(curve !== undefined && onBorder(a, curve.start) && onBorder(b, curve.end)).toBe(true)
  })

  it("ends an arrow's tip on the border and stops the line at its base", () => {
    const { scene } = drawn({
      title: "Arrow",
      layout: { type: "pinned", node: BOX, at: { a: { x: 120, y: 60 }, b: { x: 520, y: 60 } } },
      nodes: [
        { id: "a", label: "A" },
        { id: "b", label: "B" }
      ],
      edges: [{ from: "a", to: "b" }]
    })
    const edge = scene.edges[0]
    const tip = edge?.arrows[0]?.[0]
    expect(tip?.x).toBeCloseTo(520 - 98)
    expect(edge?.curves[0]?.end.x).toBeCloseTo(520 - 98 - ARROW_LENGTH)
  })
})

const Visits = Schema.Array(Schema.Literals(["a", "b", "c"])).check(Schema.isBetweenLength(1, 12))

describe("route", () => {
  it.prop("gives each run of steps at one node one marker, numbered in order", { visits: Visits }, ({ visits }) => {
    const { scene } = drawn({
      title: "Visits",
      layout: { type: "pinned", node: BOX, at: { a: { x: 120, y: 60 }, b: { x: 400, y: 60 }, c: { x: 680, y: 60 } } },
      nodes: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
        { id: "c", label: "C" }
      ],
      edges: [],
      route: true,
      steps: visits.map((node) => ({ nodes: [node], note: "" }))
    })
    const markers = scene.route?.marks ?? []
    const runs = visits.filter((node, index) => node !== visits[index - 1]).length
    expect(markers.length).toBe(runs)
    expect(markers.flatMap((marker) => Array.from({ length: marker.last - marker.first + 1 }, (_, k) => marker.first + k)))
      .toEqual(visits.map((_, index) => index + 1))
    markers.forEach((marker) => {
      expect(marker.label).toBe(marker.first === marker.last ? `${marker.first}` : `${marker.first}–${marker.last}`)
      visits.slice(marker.first - 1, marker.last).forEach((node) => expect(node).toBe(marker.node))
    })
  })

  const Route = Schema.Array(Schema.Struct({ step: upTo(1), row: upTo(5) })).check(Schema.isBetweenLength(2, 5))

  it.prop("turns only in the gaps between columns", { route: Route, widths: Widths }, ({ route, widths }) => {
    let column = -1
    const cells = route.map(({ step, row }) => {
      column = Math.min(4, column + 1 + step)
      return { column, row }
    })
    const unique = distinct(cells)
    if (unique.length !== cells.length || new Set(cells.map((cell) => cell.column)).size !== cells.length) return
    const { scene } = drawn(inColumns(cells, widths, "top", cells.map((_, index) => ({ nodes: [`n${index}`], note: "" }))))
    const gaps = gapsOf(scene)
    const legs = scene.route?.legs ?? []
    legs.flat().forEach((curve) => {
      if (Math.abs(curve.start.y - curve.end.y) < EPSILON) return
      const xs = TestPicture.sample(curve).map((point) => point.x)
      const inAGap = gaps.some((gap) => Math.min(...xs) >= gap.left - EPSILON && Math.max(...xs) <= gap.right + EPSILON)
      expect(inAGap).toBe(true)
    })
  })
})

type Gap = Readonly<{ left: number; right: number }>

/** The gaps between a drawing's columns, each from one column's header's right to the next one's left. */
const gapsOf = (scene: Scene): ReadonlyArray<Gap> =>
  scene.headers.slice(1).map((header, index) => ({ left: TestPicture.right(scene.headers[index]?.box ?? header.box), right: header.box.x }))

describe("a line's way across", () => {
  // The definition the router keeps to: the first gap, left to right, whose way no box's inside, two pixels in,
  // has a point of any curve's sampling in; the last gap's way where every gap's is blocked.
  const through = (start: TestPicture.Point, end: TestPicture.Point, gap: Gap): ReadonlyArray<TestPicture.Curve> => [
    ...(gap.left - start.x > 0.5 ? [TestPicture.straight(start, { x: gap.left, y: start.y })] : []),
    TestPicture.across({ x: gap.left, y: start.y }, { x: gap.right, y: end.y }),
    ...(end.x - gap.right > 0.5 ? [TestPicture.straight({ x: gap.right, y: end.y }, end)] : [])
  ]
  const isClear = (route: ReadonlyArray<TestPicture.Curve>, boxes: ReadonlyArray<TestPicture.Box>): boolean =>
    !route.some((curve) => boxes.some((box) => TestPicture.sample(curve).some((point) => TestPicture.inside(TestPicture.shrink(box, 2), point))))
  const definition = (start: TestPicture.Point, end: TestPicture.Point, gaps: ReadonlyArray<Gap>, boxes: ReadonlyArray<TestPicture.Box>) => {
    if (Math.abs(end.y - start.y) < 0.5) return [TestPicture.straight(start, end)]
    if (end.x <= start.x) return [TestPicture.across(start, end)]
    const routes = gaps.filter((gap) => gap.left >= start.x - 0.5 && gap.right <= end.x + 0.5).map((gap) => through(start, end, gap))
    return routes.find((route) => isClear(route, boxes)) ?? routes[routes.length - 1] ?? [TestPicture.across(start, end)]
  }

  /**
   * Each line the drawing runs out of its box's right side into its other box's left, as drawn, beside the way the
   * definition gives between its two ends past every other box, and the drawing's gaps.
   */
  const waysIn = (diagram: Flowchart.Model) => {
    const { scene } = drawn(diagram)
    const gaps = gapsOf(scene)
    return scene.edges.flatMap((edge) => {
      const [first, last] = [edge.curves[0], edge.curves[edge.curves.length - 1]]
      const [from, to] = [boxOf(scene, edge.from), boxOf(scene, edge.to)]
      if (first === undefined || last === undefined || Math.abs(first.start.x - TestPicture.right(from)) > EPSILON || Math.abs(last.end.x - to.x) > EPSILON) return []
      const others = scene.nodes.flatMap((node) => (node.id === edge.from || node.id === edge.to ? [] : [node.box]))
      return [{ drawn: edge.curves, defined: definition(first.start, last.end, gaps, others), start: first.start, end: last.end, gaps }]
    })
  }

  const Lines = Schema.Array(Schema.Struct({ from: upTo(15), to: upTo(15) })).check(Schema.isBetweenLength(1, 10))

  it.prop(
    "takes the first gap whose way no box's inside meets, as sampling each curve against every box does",
    { cells: Cells, widths: Widths, lines: Lines },
    ({ cells, widths, lines }) => {
      const diagram = inColumns(cells, widths, "top")
      const count = diagram.nodes.length
      const edges = lines.flatMap(({ from, to }) =>
        from % count === to % count ? [] : [{ from: `n${from % count}`, to: `n${to % count}`, arrow: "none" as const }]
      )
      waysIn({ ...diagram, edges }).forEach(({ drawn: route, defined }) => expect(route).toEqual(defined))
    }
  )

  it("takes a later gap where a box blocks the first, and the last where each is blocked", () => {
    // A line from the first column's top row to the fourth's third, past boxes in the columns between: it crosses gaps 0, 1 and 2.
    const line = (blockers: ReadonlyArray<Cell>) => {
      const diagram = inColumns([{ column: 0, row: 0 }, { column: 3, row: 2 }, ...blockers], [0, 0, 0, 0, 0], "top")
      const [way] = waysIn({ ...diagram, edges: [{ from: "n0", to: "n1", arrow: "none" }] })
      if (way === undefined) throw new Error("the line runs across no gap")
      return way
    }
    const first = line([])
    const later = line([{ column: 1, row: 2 }])
    const blocked = line([{ column: 1, row: 0 }, { column: 2, row: 2 }])
    ;[first, later, blocked].forEach(({ drawn: route, defined }) => expect(route).toEqual(defined))
    expect(first.drawn).toEqual(through(first.start, first.end, first.gaps[0]!))
    expect(later.drawn).toEqual(through(later.start, later.end, later.gaps[1]!))
    expect(later.drawn).not.toEqual(first.drawn)
    expect(blocked.drawn).toEqual(through(blocked.start, blocked.end, blocked.gaps[2]!))
  })
})

/** The box a pinned line's label is drawn in, the line between two boxes far apart. */
const pillOf = (label: string): Readonly<{ box: TestPicture.Box | undefined; line: TestPicture.Curve | undefined }> => {
  const { scene } = drawn({
    title: "Pill",
    layout: { type: "pinned", node: BOX, at: { a: { x: 120, y: 60 }, b: { x: 720, y: 60 } } },
    nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [{ from: "a", to: "b", label, arrow: "none" }]
  })
  return { box: scene.edges[0]?.label, line: scene.edges[0]?.curves[0] }
}

/** The box a flow's line's label is drawn in, between two boxes of the layout's own size, a flow's other choices as given. */
const flowPillOf = (label: string, layout: Omit<Flowchart.Flow, "type" | "node"> = {}): TestPicture.Box | undefined =>
  drawn({
    title: "Pill",
    layout: { ...layout, type: "flow", node: BOX },
    nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [{ from: "a", to: "b", label }]
  }).scene.edges[0]?.label

describe("text", () => {
  it("estimates a pill's words within 3 pixels of Geist at 12px, as Chrome draws them", () => {
    const measured: ReadonlyArray<readonly [string, number]> = [
      ["owns", 30],
      ["seized", 36],
      ["paid by wire", 67],
      ["sold to", 38],
      ["held", 24],
      ["talked to buyers on", 106]
    ]
    expect(measured.filter(([text, width]) => Math.abs((pillOf(text).box?.width ?? 0) - PILL_PADDING - width) > 3)).toEqual([])
  })

  it("draws a pill 24 pixels across at least, the least a finger presses, about the point it's given", () => {
    // An "i" is 0.28 of an em, 3.36 pixels at 12. With the pill's 18 of padding that is 21.36, under the least.
    const { box, line } = pillOf("i")
    expect([box?.width, box?.height]).toEqual([24, 24])
    // A straight line's label sits at its middle.
    const middle = line === undefined ? undefined : TestPicture.pointAt(line, 0.5)
    expect(box === undefined ? undefined : TestPicture.center(box)).toEqual(middle)
    // Two of them wrapped one to a line, as a flow wraps its words at 5, are no wider than one.
    expect(flowPillOf("i i", { words: 5 })?.width).toBe(24)
    // The room a layout gives a label is the layout's to give, about the same point, and a check's to report.
    const [own, given] = [flowPillOf("i"), flowPillOf("i", { labels: { "0": { width: 10, height: 12 } } })]
    expect([given?.width, given?.height]).toEqual([10, 12])
    expect(given === undefined ? undefined : TestPicture.center(given).y).toBe(own === undefined ? undefined : TestPicture.center(own).y)
    const small: Flowchart.Model = {
      title: "Pill",
      layout: { type: "flow", node: BOX, labels: { "0": { width: 10, height: 12 } } },
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      edges: [{ from: "a", to: "b", label: "i" }]
    }
    expect(said(Flowchart.check(small))).toEqual(["target-size edges[0].label"])
  })

  it("draws a pill of longer words as wide as the words and its padding", () => {
    // Chrome draws "owns" 30 pixels wide, as the table above has it, and the padding is 18. Wrapped at 35, as a flow
    // wraps its words there, "owns owns" is two such lines.
    const widths = [pillOf("owns").box?.width ?? 0, flowPillOf("owns owns", { words: 35 })?.width ?? 0]
    widths.forEach((width) => {
      expect(width).toBeGreaterThan(45)
      expect(width).toBeLessThan(51)
    })
  })
})

describe("bands", () => {
  it("puts a band's nodes in one row across every column, inside the band, right of its name, with the bands in order", () => {
    const { scene } = drawn(Where.everyRecord)
    expect(scene.bands.map((band) => band.id)).toEqual((Where.everyRecord.bands ?? []).map((band) => band.id))
    scene.bands.forEach((band, index) => {
      const inBand = Where.everyRecord.nodes.filter((node) => node.band === band.id).map((node) => boxOf(scene, node.id))
      expect(new Set(inBand.map((box) => box.y)).size).toBe(1)
      inBand.forEach((box) => {
        expect(box.y).toBeGreaterThanOrEqual(band.box.y)
        expect(box.y + box.height).toBeLessThanOrEqual(band.box.y + band.box.height + EPSILON)
        expect(box.x).toBeGreaterThanOrEqual(band.header.x + band.header.width)
      })
      const next = scene.bands[index + 1]
      if (next !== undefined) expect(band.box.y + band.box.height).toBeLessThanOrEqual(next.box.y + EPSILON)
    })
  })

  it("draws a band with no node as tall as one with a row, so each drawing of the same bands has them in the same place", () => {
    const every = drawn(Where.everyRecord).scene
    const stamps = drawn(Where.recordsOf("stamps", "counter")).scene
    expect(stamps.bands.map((band) => band.box)).toEqual(every.bands.map((band) => band.box))
    expect([stamps.width, stamps.height]).toEqual([every.width, every.height])
  })

  it("puts a node with no band below the bands, and a node the layout gives a row in that row of its band", () => {
    const { scene } = drawn({
      title: "Bands",
      lanes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      bands: [{ id: "top", label: "Top" }, { id: "bottom", label: "Bottom" }],
      nodes: [
        { id: "first", label: "First", lane: "a", band: "top" },
        { id: "second", label: "Second", lane: "a", band: "top" },
        { id: "low", label: "Low", lane: "b", band: "bottom" },
        { id: "loose", label: "Loose", lane: "b" }
      ],
      edges: [],
      layout: { type: "columns", rows: { second: 2 } }
    })
    const [top, bottom] = scene.bands
    expect(boxOf(scene, "second").y).toBeGreaterThan(boxOf(scene, "first").y + boxOf(scene, "first").height)
    expect(boxOf(scene, "second").y + boxOf(scene, "second").height).toBeLessThanOrEqual((top?.box.y ?? 0) + (top?.box.height ?? 0) + EPSILON)
    expect(boxOf(scene, "low").y).toBeGreaterThanOrEqual(bottom?.box.y ?? Infinity)
    expect(boxOf(scene, "loose").y).toBeGreaterThanOrEqual((bottom?.box.y ?? 0) + (bottom?.box.height ?? 0) - EPSILON)
    expect(scene.bands).toHaveLength(2)
  })
})

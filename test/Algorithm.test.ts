/**
 * Algorithms as values: the rule for which one draws (`Algorithm.choose`), and the options every graph algorithm
 * reads from a diagram's layout (`Algorithm.Common`), as effect-diagram/layered's reads them under its own.
 */
import { describe, expect, it } from "@effect/vitest"
import { Algorithm, Drawer, Figure, Mark, type Picture } from "effect-diagram"
import * as Layered from "effect-diagram/layered"
import { Flowchart, Mindmap } from "effect-diagram/types"

const CHAIN = (direction?: "right" | "down" | "left" | "up") => Flowchart.make({
  title: "A chain",
  ...(direction === undefined ? {} : { layout: { type: "flow", direction } }),
  nodes: { first: { label: "First" }, second: { label: "Second" }, third: { label: "Third" } },
  edges: [{ from: "first", to: "second" }, { from: "second", to: "third" }]
})

/** Each node's middle, in the order the chain writes its nodes. */
const middles = (picture: Picture.Picture): ReadonlyArray<Mark.Point> =>
  ["first", "second", "third"].map((id) => {
    const mark = picture.marks.find((each) => each.id === `node:${id}`)
    return mark === undefined ? { x: Number.NaN, y: Number.NaN } : Mark.middle(mark)
  })

/** How the chain reads: across where its nodes share a row, down where they share a column. */
const reading = (picture: Picture.Picture): string => {
  const [first, second, third] = middles(picture)
  if (first === undefined || second === undefined || third === undefined) return "none"
  if (first.y === second.y && second.y === third.y) return first.x < third.x ? "right" : "left"
  if (first.x === second.x && second.x === third.x) return first.y < third.y ? "down" : "up"
  return "neither"
}

const tree = (name: string): Algorithm.Tree => ({ family: "tree", name, lines: "sides", place: () => [] })

describe("Algorithm.choose", () => {
  const [flow, columns] = [Layered.algorithm(), { ...Layered.algorithm(), name: "columns" }]
  const own = [flow, columns] as const

  it("takes the one given, a host's, where it's of the family of the type's own", () => {
    const given = { ...Layered.algorithm(), name: "given" }
    expect(Algorithm.choose(own, "columns", given)).toBe(given)
  })

  it("takes none given of another family, and draws by the type's own", () => {
    expect(Algorithm.choose(own, "columns", tree("outline"))).toBe(columns)
  })

  it("takes the type's own the data names, else the type's first", () => {
    expect(Algorithm.choose(own, "columns")).toBe(columns)
    expect(Algorithm.choose(own, undefined)).toBe(flow)
    expect(Algorithm.choose(own, "elk")).toBe(flow)
  })
})

describe("the options every graph algorithm reads", () => {
  const drawn = (model: Flowchart.Model, algorithm?: Algorithm.Graph): Picture.Picture =>
    Flowchart.type.draw(model, algorithm === undefined ? {} : { algorithm })

  it("are read by the layered algorithm from the flow the diagram names: a chain written down is drawn down", () => {
    expect(reading(drawn(CHAIN("down")))).toBe("down")
    expect(reading(drawn(CHAIN("down"), Layered.algorithm()))).toBe("down")
    expect(reading(drawn(CHAIN(), Layered.algorithm()))).toBe("right")
  })

  it("are read under the algorithm's own: the spec it's given wins", () => {
    expect(reading(drawn(CHAIN("down"), Layered.algorithm({ direction: "right" })))).toBe("right")
  })

  it("read a flow that reads left or up as one across or down, the two ways the layered algorithm reads", () => {
    expect(reading(drawn(CHAIN("left"), Layered.algorithm()))).toBe("right")
    expect(reading(drawn(CHAIN("up"), Layered.algorithm()))).toBe("down")
  })
})

describe("Flowchart.withAlgorithms", () => {
  const LAYERED = Flowchart.withAlgorithms([Layered.algorithm()])

  it("makes a flowchart placed by the algorithms given, its first where the data names none of them, as a host's would place it", () => {
    expect(LAYERED.draw(CHAIN("down"))).toEqual(Flowchart.type.draw(CHAIN("down"), { algorithm: Layered.algorithm() }))
    expect(reading(LAYERED.draw(CHAIN("down")))).toBe("down")
  })

  it("checks by them: the layered algorithm says it leaves a diagram's lanes out, where the flowchart's own flow says nothing", () => {
    const laned: Flowchart.Model = { ...CHAIN(), lanes: [{ id: "shop" }, { id: "post" }], nodes: CHAIN().nodes.map((node, at) => ({ ...node, lane: at === 1 ? "post" : "shop" })) }
    expect([Flowchart.type.check(laned), LAYERED.check(laned)].map((problems) => problems.map((problem) => problem.code))).toEqual([[], ["layered-lanes"]])
  })
})

describe("a tree's algorithm", () => {
  const MAP = Mindmap.make({
    title: "The post",
    root: { text: "Post", shape: "square", children: [{ text: "Letters", shape: "square", children: [{ text: "Stamps", shape: "square" }] }, { text: "Parcels", shape: "square" }] }
  })

  /** Each box's middle, by its node's mark. */
  const boxes = (picture: Picture.Picture): ReadonlyArray<Mark.Point> =>
    picture.marks.filter((mark) => mark.role === "root" || mark.role === "node").map((mark) => Mark.middle(mark))

  /** A column, a host's own: each node under the one before, by its middle. */
  const column: Algorithm.Tree = {
    family: "tree",
    name: "column",
    lines: "outline",
    place: (root) => {
      const out: Array<Readonly<{ x: number; y: number }>> = []
      let y = 0
      const visit = (node: Algorithm.Sized): void => {
        out.push({ x: 0, y })
        y += node.height + 4
        node.children.forEach(visit)
      }
      visit(root)
      return out
    }
  }

  it("draws a type not built on the flowchart's model: a host's, given for the mind map, places each node", () => {
    const own = boxes(Mindmap.type.draw(MAP))
    const columned = boxes(Drawer.fromOptions({ layouts: { mindmap: column } }).draw(Figure.make(Mindmap.type), MAP))
    expect(new Set(own.map((point) => point.x)).size).toBeGreaterThan(1)
    expect(columned.every((point) => Math.abs(point.x - (columned[0]?.x ?? 0)) < 1)).toBe(true)
    expect(new Set(columned.map((point) => point.y)).size).toBe(4)
  })

  it("places the mind map by its own two otherwise: its sides spread both ways from the root, its outline runs down", () => {
    const [root, ...rest] = [...boxes(Mindmap.type.draw(MAP))].reverse()
    expect(rest.some((point) => point.x > (root?.x ?? 0)) && rest.some((point) => point.x < (root?.x ?? 0))).toBe(true)
    const [top, ...below] = [...boxes(Mindmap.type.draw(MAP, { form: "down" }))].reverse()
    expect(below.every((point) => point.y > (top?.y ?? 0) && point.x > (top?.x ?? 0))).toBe(true)
  })

  it("leaves a graph's algorithm given for the mind map out, as of another family, and draws it by its own", () => {
    expect(Drawer.fromOptions({ layouts: { mindmap: Layered.algorithm() } }).draw(Figure.make(Mindmap.type), MAP)).toEqual(Mindmap.type.draw(MAP))
  })
})

import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { BlockDiagram } from "@effect-diagram/types/types/block"
import { mermaid } from "@effect-diagram/types/types/block/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/block-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(BlockDiagram, mermaid)
const reading = td.reading()
const read = (text: string): BlockDiagram => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: BlockDiagram, width = 1440, layout?: BlockDiagram["layout"]) =>
  td.drawing().succeedEffect({ ...model, ...(layout && { layout }) }, { width })
const laws = td.laws()
const boxOf = (scene: Scene.Scene, id: string) => Scene.bounds(Array.filter(scene.marks, (m) => m.id === id))
/** Whether a drawn box is inside another. */
const isIn = (b: Scene.Box, o: Scene.Box) =>
  b.width > 0 && b.x > o.x && b.y > o.y && b.x + b.width < o.x + o.width && b.y + b.height < o.y + o.height

const SAMPLE = `block
  columns 3
  a["A label"] space:2
  block:g:2
    columns 2
    h(("Circle")) i>"Odd"]
  end
  arr<["Go"]>(right, down)
  b c
  a -- "x" --> b
  b -.-> c
  c <--> a
  classDef hot fill:#f96,stroke:#333
  class a,c hot
  style b fill:#9f6`

layer(Testing.TestTextMetrics.layer())("BlockDiagram", (it) => {
  // A space is empty cells, nothing to draw: the type says it has no mark.
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 30 examples", () => laws.verifyCorpusEffect(docs, "block", 30))

  it("reads a grid's blocks, spaces, groups, arrows and spans, its edges and its classes", () => {
    const m = read(SAMPLE)
    expect(m.columns).toBe(3)
    expect(m.blocks).toEqual([
      { id: "a", label: "A label", class: "hot" },
      { kind: "space", span: 2 },
      { id: "g", kind: "group", span: 2, columns: 2 },
      { id: "h", label: "Circle", shape: "circle", parent: "g" },
      { id: "i", label: "Odd", shape: "odd", parent: "g" },
      { id: "arr", label: "Go", points: ["right", "down"] },
      { id: "b" },
      { id: "c", class: "hot" }
    ])
    expect(m.edges).toEqual([
      { from: "a", to: "b", label: "x" },
      { from: "b", to: "c", line: "dotted" },
      { from: "c", to: "a", tail: "arrow" }
    ])
    expect(m.look?.rules?.length).toBe(2)
    // A block an edge names first takes its place where a later line names it; `&nbsp;` is a space.
    const late = read("block\n  a --> b\n  block:g\n    b\n  end\n  x<[\"&nbsp;go\"]>(x)")
    expect(late.blocks).toEqual([
      { id: "a" },
      { id: "g", kind: "group" },
      { id: "b", parent: "g" },
      { id: "x", label: " go", points: ["x"] }
    ])
    // A group without an id is numbered; a span that is not a count is refused.
    expect(Array.map(read("block\n  block\n    a\n  end\n  block\n  end").blocks, (b) => b.id)).toEqual([
      "group-1",
      "a",
      "group-2"
    ])
    reading.fail("block\n  a b:x c")
  })

  it.effect("fills its columns in order, spans and groups taking their cells, blocks growing to fill them", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(read(docs[5] ?? ""))
      // A tuple of the eight boxes, so each is there by its type and the checks need no fallback.
      const of = (id: string) => boxOf(scene, `blocks/${id}`)
      const a = of("a")
      const g1 = of("group1")
      const h = of("h")
      const i = of("i")
      const j = of("j")
      const g = of("g")
      const g2 = of("group2")
      const l = of("l")
      // `a:3` spans the three columns; group1 two of them with g beside it, as tall as it; group2 under both.
      expect(a.width).toBeCloseTo(g1.width + g.width + 24, 0)
      expect(g.height).toBeCloseTo(g1.height, 0)
      expect(g.x).toBeGreaterThan(g1.x + g1.width)
      expect(i.y).toBeCloseTo(h.y)
      expect(j.x).toBeCloseTo(h.x)
      expect(j.y).toBeGreaterThan(h.y + h.height)
      expect(g2.y).toBeGreaterThan(g1.y + g1.height)
      expect(l.y).toBeGreaterThan(g2.y)
      // Each width reports what does not fit: a row too long for 390 scrolls, said.
      const found: Array<string> = []
      for (const width of [390, 768, 1440]) {
        for (const [k, text] of docs.entries()) {
          const { problems } = yield* draw(read(text), width)
          found.push(
            ...Array.map(
              Array.filter(
                problems,
                (p) => !["scrolls", "text-floor", "form-changed", "low-contrast"].includes(p.code)
              ),
              (p) => `#${k}@${width} ${p.code}`
            )
          )
        }
      }
      expect(found).toEqual([])
      // The authors' colours under their floors are kept and said, with the part and the ratio: text under 4.5:1 on
      // its own fill, an outline under 3:1 on what its block sits on where the block's fill does not part it from that.
      const low: Array<string> = []
      for (const [k, text] of docs.entries()) {
        const { problems } = yield* draw(read(text), 390)
        low.push(...Array.flatMap(problems, (p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : [])))
      }
      expect(low).toEqual([
        "#22 blocks/B (#333) on #161a1f in dark is 1.38:1, under 3:1",
        "#23 blocks/id1 (#333) on #111418 in dark is 1.46:1, under 3:1",
        "#23 blocks/id2 (#f66) on #ffffff in light is 2.86:1, under 3:1",
        "#23 blocks/id2#label (#fff) on #bbf in light is 1.80:1, under 4.5:1",
        "#24 blocks/B (#f66) on #ffffff in light is 2.86:1, under 3:1",
        "#24 blocks/B#label (#fff) on #bbf in light is 1.80:1, under 4.5:1",
        "#25 blocks/Database#1 (#333) on #969 in light is 2.84:1, under 3:1"
      ])
    }))

  it.effect("re-forms a grid too wide for its room: each grid at half its columns, then at one, reported", () =>
    Effect.gen(function*() {
      const m = read(`block
  columns 3
  read["Mermaid.read"] check["Diagram.salvage"] model["the checked model"]
  block:draw:3
    columns 3
    measure["Text.measure"] layout["Layout.layered"] paint["Look.paint"]
  end
  svg["Svg.write"] png["Png.write"] scene["Scene.snapshot"]
  read --> check
  check --> draw`)
      expect((yield* draw(m)).scene.fit.form).toBe("cells")
      const formed: Array<readonly [string, Array<string>]> = []
      for (const width of [390, 260]) {
        const { scene, problems } = yield* draw(m, width)
        expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
        expect(Array.map(Array.filter(problems, (p) => p.code === "form-changed"), (p) => p.at)).toEqual(
          ["/layout", "/columns", "/blocks/draw/columns"]
        )
        const changes = Array.filter(scene.fit.changes, (c) => String.endsWith(c.path, "columns"))
        formed.push([
          scene.fit.form,
          Array.map(changes, (c) => `${c.op} ${c.path} ${Formatter.format("value" in c ? c.value : undefined)}`)
        ])
      }
      expect(formed).toEqual([
        ["halved", ["replace /columns 2", "replace /blocks/draw/columns 2"]],
        ["stacked", ["replace /columns 1", "replace /blocks/draw/columns 1"]]
      ])
      // Order holds, row by row: at half, the third block opens the second row, under the first.
      const halved = (yield* draw(m, 390)).scene
      const first = boxOf(halved, "blocks/read")
      const third = boxOf(halved, "blocks/model")
      expect(third.x).toBeCloseTo(first.x)
      expect(third.y).toBeGreaterThan(first.y + first.height)
    }))

  it.effect("names a group with no label by its id, as a block with no label is", () =>
    Effect.gen(function*() {
      // cli-types-marks-look (lane fixes-e): `draw --as parts` named the CSS box model's groups by their keys.
      const text =
        "block\n  columns 1\n  block:margin\n    columns 1\n    content\n  end\n  block:top[\"Top\"]\n    b\n  end\n"
      const { scene } = yield* td.drawing().succeedEffect(read(text))
      const label = (part: string) =>
        Option.getOrUndefined(Array.findFirst(Scene.parts(scene), (p) => p.part === part))?.label
      expect([label("blocks/margin"), label("blocks/content"), label("blocks/top")]).toEqual([
        "margin",
        "content",
        "Top"
      ])
    }))

  it.effect("puts a pinned block where its pin says, and says nothing of the cell it leaves", () =>
    Effect.gen(function*() {
      const model = read("block\n  columns 3\n  a b c")
      const centers = ({ points }: Scene.Scene) => Array.map(["a", "b", "c"], (id) => points[`blocks/${id}`])
      const still = centers((yield* draw(model)).scene)
      const both = yield* draw(model, 1440, { rules: [{ _tag: "Pin", part: "b", x: 200, y: 150 }] })
      expect(both.problems).toEqual([])
      // From the grid's corner, which is 16 px in from the drawing's.
      expect(centers(both.scene)).toEqual([still[0], { x: 216, y: 166 }, still[2]])
      // On one axis, the block keeps its cell's place on the other.
      const down = yield* draw(model, 1440, { rules: [{ _tag: "Pin", part: "b", y: 150 }] })
      expect(down.problems).toEqual([])
      expect(centers(down.scene)).toEqual([still[0], { x: still[1]?.x, y: 166 }, still[2]])
    }))

  it.effect("draws with each of its engines", () =>
    Effect.gen(function*() {
      const model = read(docs[0] ?? "")
      const found: Array<readonly [string, number, Array<string>]> = []
      for (const engine of ["manual", "layered", "grid"]) {
        const { problems, scene } = yield* draw(model, 1440, { engine })
        const drawn = Array.filter(scene.marks, (m) => m.role === "node" && String.startsWith(m.id, "blocks/")).length
        found.push([engine, drawn, Array.map(Array.filter(problems, (p) => p.severity !== "info"), (p) => p.code)])
      }
      expect(found).toEqual([["manual", 6, []], ["layered", 6, []], ["grid", 6, []]])
    }))
})

layer(Testing.TestTextMetrics.layer())("BlockDiagram: written as Mermaid", (it) => {
  it("writes a group with no id under one of its own, and says so", () => {
    const nameless: BlockDiagram = {
      blocks: [{ id: "group-1" }, { kind: "group", label: "Work" }, { kind: "group" }],
      edges: []
    }
    const { problems, text } = write(nameless)
    expect(Array.map(problems, (p) => [p.code, p.message])).toEqual([
      ["lossy", "/blocks/#1 is not kept"],
      ["lossy", "/blocks/#1 is not kept"],
      ["lossy", "the text adds {\"id\":\"group_1\",\"kind\":\"group\",\"label\":\"Work\"} at /blocks"],
      ["lossy", "the text adds {\"id\":\"group-2\",\"kind\":\"group\"} at /blocks"]
    ])
    expect(read(text).blocks).toEqual([
      { id: "group-1" },
      { id: "group_1", kind: "group", label: "Work" },
      { id: "group-2", kind: "group" }
    ])
  })

  it("writes a group the text does not name with no name, as Mermaid's ids hold no -", () => {
    const text = "block\n  a\n  block\n    columns 1\n    b\n    block:in[\"In\"]\n      c\n    end\n  end\n"
    expect(write(read(text)).text).toBe(text)
  })

  it("writes the description as front matter, as Mermaid's block has no line for it", () => {
    expect(write(read("block\n  accDescr: what is here\n  a")).text).toBe(
      "---\ndescription: what is here\n---\nblock\n  a\n"
    )
  })

  it("keeps an arrow's one space, which is no words, and names an arrow with no label by its id, as it is drawn", () => {
    const model = read("block\n  down<[\" \"]>(down)")
    expect(model.blocks).toEqual([{ id: "down", label: " ", points: ["down"] }])
    const plain: BlockDiagram = { blocks: [{ id: "down", points: ["down"] }], edges: [] }
    expect(write(plain).text).toBe("block\n  down<[\"down\"]>(down)\n")
    expect(read(write(plain).text)).toEqual(plain)
  })

  it("writes what it reads", () => {
    const m = read(SAMPLE)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
    const odd: BlockDiagram = {
      blocks: [{ id: "a", label: "a&b \"q\"", shape: "trap-t", span: 2 }, { id: "b", points: [] }],
      edges: [{ from: "a", to: "b", head: "none", tail: "arrow", line: "thick", label: "both ways" }]
    }
    expect(read(write(odd).text)).toEqual(odd)
  })
})

layer(Testing.TestTextMetrics.layer())("BlockDiagram: a draft's groups in themselves", (it) => {
  it.effect("draws a group that names itself as its parent at the top, its blocks in it", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        blocks: [{ id: "g", kind: "group", parent: "g" }, { id: "b", parent: "g" }, { id: "a" }],
        edges: []
      })
      const a = boxOf(scene, "blocks/a")
      const b = boxOf(scene, "blocks/b")
      const g = boxOf(scene, "blocks/g")
      expect(problems).toEqual([])
      // The frame, two blocks and their words; `a` in the next column of the one row.
      expect(scene.marks).toHaveLength(5)
      expect(isIn(b, g)).toBe(true)
      expect(a.x).toBeGreaterThan(g.x + g.width)
    }))

  it.effect("draws the first of two groups in each other at the top, the other in it", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        blocks: [
          { id: "out", kind: "group", parent: "in" },
          { id: "in", kind: "group", parent: "out" },
          { id: "b", parent: "in" },
          { id: "a" }
        ],
        edges: []
      })
      const a = boxOf(scene, "blocks/a")
      const b = boxOf(scene, "blocks/b")
      const inner = boxOf(scene, "blocks/in")
      const out = boxOf(scene, "blocks/out")
      expect(problems).toEqual([])
      expect([isIn(inner, out), isIn(b, inner)]).toEqual([true, true])
      expect(a.x).toBeGreaterThan(out.x + out.width)
    }))
})

layer(Testing.TestTextMetrics.layer())("BlockDiagram: what is not drawn", (it) => {
  it.effect("says which block it leaves out for having no id, by its place among all the blocks", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        blocks: [{ kind: "space" }, { label: "Lost" }, { id: "a" }],
        edges: []
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["omitted", "/blocks/#1"]])
      const ids = Array.map(scene.marks, (m) => m.id)
      expect(Array.map(["blocks/#1", "blocks/a"], (part) => Array.some(ids, String.startsWith(part)))).toEqual([
        false,
        true
      ])
      expect(scene.description).toBe("A block diagram of 2 blocks and 0 edges: Lost; a.")
    }))

  it.effect("leaves out an edge that ends at a space, and says so of the edge", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        blocks: [{ id: "gap", kind: "space" }, { id: "a" }],
        edges: [{ from: "a", to: "gap" }]
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["omitted", "/edges/a->gap"]])
    }))

  it.effect("leaves out an edge to a block that is not there, and says at its end which one", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        blocks: [{ id: "a" }],
        edges: [{ from: "a", to: "x" }, { from: "y", to: "a" }]
      })
      expect(Array.map(problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["omitted", "/edges/a->x/to", "the edge a->x names x, which is no part"],
        ["omitted", "/edges/y->a/from", "the edge y->a names y, which is no part"]
      ])
    }))
})

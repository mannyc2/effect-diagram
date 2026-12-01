/**
 * The block diagram's Mermaid reader and type: documented examples, round-tripping, styles, layout and drawing.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TestPicture } from "effect-diagram/testing"
import { Block, Flowchart } from "effect-diagram/types"
import { corpus, encoded, refused } from "../harness.ts"

/** Words on a line that a drawing wraps onto three lines at its 200 pixels. */
const WRAPPED = "Drives the parcel from the depot to the door of the customer and back again"

const GENERATED = /^(group|id)-\d+$/

/** Normalized model view for comparing round-tripped block diagrams. */
const projectOurs = (model: Block.Model): unknown => {
  const item = (found: Block.Item): ReadonlyArray<unknown> => {
    if (found.type === "space") return Array.from({ length: found.span ?? 1 }, () => "space")
    if (found.type === "group") {
      return [{
        group: GENERATED.test(found.id) ? null : found.id,
        label: found.label ?? "",
        columns: found.columns ?? -1,
        span: found.span ?? 1,
        class: found.class ?? "",
        style: found.style ?? {},
        items: found.items.flatMap(item)
      }]
    }
    return [{
      id: found.id,
      label: found.label ?? found.id,
      shape: found.shape ?? "na",
      points: found.points ?? null,
      span: found.span ?? 1,
      class: found.class ?? "",
      style: found.style ?? {}
    }]
  }
  return {
    columns: model.columns ?? -1,
    items: model.items.flatMap(item),
    links: model.links.map((link) => ({ from: link.from, to: link.to, label: link.label ?? "", line: link.line ?? "solid", arrow: link.arrow ?? "none" })),
    classes: model.classes
  }
}

describe("block reader", () => {
  describe("the documented examples", () => {
    it("has 30 examples, and reads every one", () => {
      const all = corpus("block")
      expect(all.length).toBe(30)
      const failed = all.filter((text) => Result.isFailure(Mermaid.Block.decode(text)))
      expect(failed.length).toBe(0)
    })
  })

  describe("round trip", () => {
    corpus("block").forEach((text, index) => {
      it(`writes example ${index} back as the same model`, () => {
        const read = Mermaid.Block.decode(text)
        if (Result.isFailure(read)) return
        const out = encoded(Mermaid.Block, read.success)
        const again = Mermaid.Block.decode(out)
        if (Result.isFailure(again)) throw new Error(`${again.failure.message}\n${out}`)
        expect(again.success).toEqual(read.success)
      })
    })
  })

  describe("a link's line", () => {
    /** Two blocks and a labelled arrow between them, drawn with the line. */
    const linked = (line: NonNullable<Block.Link["line"]>): Block.Model =>
      Block.make({ title: "", items: [Block.block("a"), Block.block("b")], links: [{ from: "a", to: "b", label: "calls", line, arrow: "end" }] })
    const SAID: ReadonlyArray<NonNullable<Block.Link["line"]>> = ["solid", "dotted", "thick"]
    const UNSAID: ReadonlyArray<NonNullable<Block.Link["line"]>> = ["dashed", "invisible"]

    // Mermaid's block text draws a link three ways: `-->`, `-.->` and `==>`.
    it.each(SAID)("writes a link whose line is %s so that it reads back", (line) => {
      const model = linked(line)
      const text = encoded(Mermaid.Block, model)
      expect(projectOurs(Result.getOrThrow(Mermaid.Block.decode(text)))).toEqual(projectOurs(model))
    })

    // The text has one broken line, which reads as dotted, and none that isn't drawn.
    it.each(UNSAID)("gives no text for a link whose line is %s, and says which link and why", (line) => {
      const why = ["not-written", "links[0].line", `A block's text draws no ${line} line`]
      expect(refused(Mermaid.Block.encode?.(linked(line)))).toEqual([why])
    })
  })

  describe("what it says when it can't read", () => {
    it("points at the line and column, in plain words", () => {
      const read = Mermaid.Block.decode("block\n  columns 3\n  a b:x c")
      expect(Result.isFailure(read)).toBe(true)
      if (Result.isFailure(read)) {
        const problem = read.failure.problems[0]
        expect(problem?.at?.line).toBe(3)
        expect(problem?.at?.source).toBe("  a b:x c")
        expect(problem?.what).not.toBe("")
        expect(problem?.fix).not.toBe("")
      }
    })

    it("puts a failure after Mermaid's codes at the column its author sees", () => {
      // Each code is read hidden behind Mermaid's placeholder letters, three characters longer, so a place after them maps back to author columns.
      for (const [text, expected] of [
        ['block-beta\n  a["#35;#35;"] b[ )', [2, 19]],
        ['block-beta\n  style a fill:#f9f;\n  a["#quot;"] b[ )', [3, 17]]
      ] as const) {
        const read = Mermaid.Block.decode(text)
        expect([text, Result.isFailure(read) ? [read.failure.problems[0]?.at?.line, read.failure.problems[0]?.at?.column] : "read"]).toEqual([text, expected])
      }
    })

    it("fails on a text that isn't a block diagram", () => {
      const read = Mermaid.Block.decode("flowchart TD\n  a --> b")
      expect(Result.isFailure(read) && read.failure.problems[0]?.code).toBe("not-block")
    })
  })

  describe("what the model holds of it", () => {
    it("reads a group's grid, a span, a link's label and an arrow block's ways", () => {
      const read = Mermaid.Block.decode(`block
  columns 3
  a:2 space b
  block:g:2
    columns 2
    c(("C")) d>"D"]
  end
  e<["E"]>(right, down)
  a-- "x" -->b
  b-.->c
  classDef hot fill:#f96,stroke:#333
  class a hot
  style b fill:#9f6,url(javascript:alert(1))`)
      if (Result.isFailure(read)) throw new Error(read.failure.message)
      const model = read.success
      expect(model.columns).toBe(3)
      expect(model.items.map((item) => item.type)).toEqual(["block", "space", "block", "group", "block"])
      const group = model.items[3]
      expect(group?.type === "group" && group.span).toBe(2)
      expect(group?.type === "group" && group.columns).toBe(2)
      expect(group?.type === "group" && group.items.map((inner) => inner.type === "block" ? inner.shape : "")).toEqual(["circle", "asymmetric"])
      const arrow = model.items[4]
      expect(arrow?.type === "block" && arrow.points).toEqual(["right", "down"])
      expect(model.links).toEqual([{ from: "a", to: "b", label: "x", arrow: "end" }, { from: "b", to: "c", line: "dotted", arrow: "end" }])
      expect(model.classes["hot"]).toEqual({ fill: "#f96", stroke: "#333" })
      const b = model.items[2]
      expect(b?.type === "block" && b.style).toEqual({ fill: "#9f6" })
    })

    /** Each block by its id, and each group by its id with what it holds. */
    const tree = (items: ReadonlyArray<Block.Item>): ReadonlyArray<unknown> =>
      items.map((item) => (item.type === "group" ? { [item.id]: tree(item.items) } : item.type === "block" ? item.id : "space"))

    // Mermaid 12.3.0's database places a block where the first statement that names it is, a link's or its own, so
    // a group declared after its links comes out empty, and Pele's does the same. The grammar puts a group's
    // statements in the group.
    it.each([
      ["a group's blocks", "block:g\n  a\n  b\nend", "a --> b", [{ g: ["a", "b"] }]],
      ["a group in a group", "block:g\n  block:h\n    a\n  end\nend\nb", "b --> a", [{ g: [{ h: ["a"] }] }, "b"]],
      ["a group a link names", "a\nblock:g\n  c\nend", "a --> g", ["a", { g: ["c"] }]],
      ["a block's span, and the label and shape a link gives it", "b\nblock:g\n  columns 2\n  a:2\nend", "a((\"Ay\")) --> b", ["b", { g: ["a"] }]],
      ["a group declared twice", "block:g\n  a\nend\nblock:g\n  b\nend", "a --> b", [{ g: ["a", "b"] }]],
      ["a block declared twice, and the label a link gives it", "block:g\n  a[\"Y\"]\n  b\n  a[\"Z\"]\nend", "a[\"X\"] --> b", [{ g: ["a", "b"] }]]
    ] as const)("reads %s alike with the links first or last, each block in the group its own statement is in", (_, statements, links, held) => {
      const indented = (lines: string): string => lines.split("\n").map((line) => `  ${line}`).join("\n")
      const before = Result.getOrThrow(Mermaid.Block.decode(`block\n${indented(links)}\n${indented(statements)}\n`))
      const after = Result.getOrThrow(Mermaid.Block.decode(`block\n${indented(statements)}\n${indented(links)}\n`))
      expect(tree(before.items)).toEqual(held)
      expect(before).toEqual(after)
      expect(Block.check(before)).toEqual([])
    })

    it("takes the label and shape a link gives a block before the block's own statement, and keeps the span that statement gives it", () => {
      const model = Result.getOrThrow(Mermaid.Block.decode("block\n  a((\"Ay\")) --> b\n  b\n  block:g\n    columns 2\n    a:2\n  end\n"))
      const group = model.items[1]
      expect(group?.type === "group" ? group.items : group).toEqual([{ type: "block", id: "a", label: "Ay", shape: "circle", span: 2 }])
    })
  })

  describe("what it leaves out of a style, and where", () => {
    /** Ours, read through the Mermaid entry, with each note as its path, line, column, words and fix. */
    const ours = (text: string) => {
      const read = Mermaid.Block.read(text)
      if (Result.isFailure(read)) throw new Error(read.failure.message)
      const { model, notes } = read.success
      expect(notes.map((note) => [note.code, note.severity])).toEqual(notes.map(() => ["left-out", "warning"]))
      return { model, notes: notes.map((note) => [note.path, note.at?.line, note.at?.column, note.what, note.fix]), whys: notes.map((note) => note.why) }
    }
    const COMMAS = "Write a comma between its parts: "
    const ALLOWED = "Remove it, or style the block's class on the page"

    it.each([
      {
        name: "a style line's last ; after a colour",
        text: "block\n  a b\n  style a fill:#f9f,stroke:#333,stroke-width:4px;font-weight:bold\n",
        style: { fill: "#f9f", stroke: "#333" },
        classes: {},
        notes: [["items[0].style", 3, 33, 'The style "stroke-width:4px;font-weight:bold" is left out', `${COMMAS}"stroke-width:4px,font-weight:bold"`]]
      },
      {
        name: "a style's one ; after a colour",
        text: "block\n  a b\n  style a fill:#f9f;stroke:#333\n",
        style: {},
        classes: {},
        notes: [["items[0].style", 3, 11, 'The style "fill:#f9f;stroke:#333" is left out', `${COMMAS}"fill:#f9f,stroke:#333"`]]
      },
      {
        name: "a classDef's ; after a colour",
        text: "block\n  a b\n  classDef c fill:#f9f;stroke:#333\n  class a c\n",
        style: {},
        classes: { c: {} },
        notes: [["classes.c", 3, 14, 'The style "fill:#f9f;stroke:#333" is left out', `${COMMAS}"fill:#f9f,stroke:#333"`]]
      },
      {
        name: "a classDef's first ; between commas, with no colour",
        text: "block\n  a\n  classDef c stroke-width:4px;font-weight:bold,fill:#f9f\n  class a c\n",
        style: {},
        classes: { c: { fill: "#f9f" } },
        notes: [["classes.c", 3, 14, 'The style "stroke-width:4px;font-weight:bold" is left out', `${COMMAS}"stroke-width:4px,font-weight:bold"`]]
      },
      {
        name: "a style's ; that Mermaid leaves, which parts it",
        text: "block\n  a\n  style a stroke-width:4px;font-weight:bold\n",
        style: { "stroke-width": "4px", "font-weight": "bold" },
        classes: {},
        notes: []
      },
      {
        name: "a comma inside brackets",
        text: "block\n  a\n  style a fill:rgb(255,0,0),stroke:#333\n",
        style: { stroke: "#333" },
        classes: {},
        notes: [["items[0].style", 3, 11, 'The style "fill:rgb(255,0,0)" is left out', "Write the value with no comma, such as a colour as #ff0000"]]
      },
      {
        name: "a bracket that doesn't close, and a part after it that draws",
        text: "block\n  a\n  style a fill:rgb(255,stroke:#333,font-family:serif\n",
        style: { stroke: "#333" },
        classes: {},
        notes: [
          ["items[0].style", 3, 11, 'The style "fill:rgb(255" is left out', ALLOWED],
          ["items[0].style", 3, 36, 'The style "font-family:serif" is left out', ALLOWED]
        ]
      },
      {
        name: "a part with no colon",
        text: "block\n  a\n  style a fill#969;\n",
        style: {},
        classes: {},
        notes: [["items[0].style", 3, 11, 'The style "fill#969;" is left out', "Write it as property:value, such as fill:#f9f"]]
      },
      {
        name: "what the allow-list refuses",
        text: "block\n  a\n  style a fill:#9f6,font-family:serif,stroke:#333,url(javascript:alert(1))\n",
        style: { fill: "#9f6", stroke: "#333" },
        classes: {},
        notes: [
          ["items[0].style", 3, 21, 'The style "font-family:serif" is left out', ALLOWED],
          ["items[0].style", 3, 51, 'The style "url(javascript:alert(1))" is left out', ALLOWED]
        ]
      },
      {
        name: "a part before a line's last ; after a colour, which is not the part's",
        text: "block\n  a\n  style a fill:#f9f,font-family:serif;\n",
        style: { fill: "#f9f" },
        classes: {},
        notes: [["items[0].style", 3, 21, 'The style "font-family:serif" is left out', ALLOWED]]
      },
      {
        name: "a class defined twice, its later part over its earlier",
        text: "block\n  a\n  classDef c fill:#f9f\n  classDef c fill:#333,stroke:#333\n  class a c\n",
        style: {},
        classes: { c: { fill: "#333", stroke: "#333" } },
        notes: []
      }
    ])("$name: parses allowed styles and reports what it leaves out at its line and column", ({ text, style, classes, notes }) => {
      const read = ours(text)
      const block = read.model.items[0]
      expect({ style: block?.type === "block" ? block.style ?? {} : "no block", classes: read.model.classes }).toEqual({ style, classes })
      expect(read.notes).toEqual(notes)
      // A class it leaves every style out of is still the class its blocks are in.
      expect(Mermaid.Block.type.check(read.model)).toEqual([])
    })

    it("says which ; Mermaid took out: a line's last after a colour, or a classDef's first between commas", () => {
      expect([
        ...ours("block\n  a\n  style a fill:#f9f;stroke:#333\n").whys,
        ...ours("block\n  a\n  classDef c stroke-width:4px;font-weight:bold\n").whys
      ]).toEqual([
        'Mermaid takes out a line\'s last ";" after a colour, so its parts run together',
        'Mermaid takes out a classDef\'s first ";" between commas, so its parts run together'
      ])
    })

    it("notes a block's style at the block's place in the model and the style's in the text, in a group, and before the block is declared", () => {
      const text = "block\n  style b fill:#f9f;stroke:#333\n  block:g\n    b\n  end\n"
      expect(ours(text).notes).toEqual([["items[0].items[0].style", 2, 11, 'The style "fill:#f9f;stroke:#333" is left out', `${COMMAS}"fill:#f9f,stroke:#333"`]])
    })

    it("says a style that a later style statement for its block replaces is left out", () => {
      const text = "block\n  a\n  style a fill:#f9f\n  style a stroke:#333,font-family:serif\n"
      const read = ours(text)
      const [a] = read.model.items
      expect(a?.type === "block" && a.style).toEqual({ stroke: "#333" })
      expect(read.notes).toEqual([
        ["items[0].style", 3, 11, 'The style "fill:#f9f" for "a" is left out', "Write all of a's style in one statement"],
        ["items[0].style", 4, 23, 'The style "font-family:serif" is left out', ALLOWED]
      ])
    })

    it("says a style or class statement that names no block is left out", () => {
      const text = "block\n  a\n  style x fill:#f9f\n  class y c\n  style a,b stroke:#333\n  classDef c fill:#f9f\n"
      const read = ours(text)
      expect(read.model.items).toEqual([{ type: "block", id: "a" }])
      expect(read.notes).toEqual([
        ["", 3, 9, 'The style for "x" is left out', "Name a block the diagram has"],
        ["", 4, 9, 'The class for "y" is left out', "Name a block the diagram has"],
        ["", 5, 9, 'The style for "a,b" is left out', "Write a style statement for each block"]
      ])
    })

    it("writes a class it leaves every style out of so that it reads back", () => {
      const { model } = ours("block\n  a b\n  classDef c fill:#f9f;stroke:#333\n  class a c\n")
      const text = encoded(Mermaid.Block, model)
      const again = ours(text)
      expect([again.model, again.notes]).toEqual([model, []])
    })

    it("leaves out nothing of the documented examples' styles but example 28's, which has no colon", () => {
      const said = corpus("block").flatMap((text, index) => ours(text).notes.map((note) => [index, ...note]))
      expect(said).toEqual([[28, "items[0].style", 3, 13, 'The style "fill#969;" is left out', "Write it as property:value, such as fill:#f9f"]])
    })
  })
})

const sample = Block.make({
  title: "Request",
  columns: 2,
  items: [
    Block.block("db", { label: "Database", shape: "cylinder" }),
    Block.block("go", { points: ["down"] }),
    Block.group("tier", { label: "App tier", columns: 2, span: 2, items: [Block.block("web"), Block.block("api", { label: "API" })] }),
    Block.space(),
    Block.block("out", { span: 1 })
  ],
  links: [{ from: "tier", to: "out", label: "calls" }, { from: "api", to: "db" }]
})

describe("the block type", () => {
  it("won't compile a link to a block that isn't there", () => {
    Block.make({
      title: "t",
      items: [Block.block("a")],
      // @ts-expect-error "b" is not a block
      links: [{ from: "a", to: "b" }]
    })
  })

  it("finds a link to nothing, a block named twice, a span of 0 and a class nothing defines", () => {
    const broken: Block.Model = {
      ...sample,
      items: [...sample.items, Block.block("web", { span: 0, class: "ghost" })],
      links: [...sample.links, { from: "web", to: "nowhere" }]
    }
    const codes = Block.check(broken).map((problem) => problem.code)
    expect(codes).toContain("duplicate-id")
    expect(codes).toContain("bad-span")
    expect(codes).toContain("unknown-end")
    expect(codes).toContain("unknown-class")
  })

  it("keeps the blocks of a group inside its frame, in its columns, and a spanning block across them", () => {
    const picture = Block.type.draw(sample)
    const box = (id: string) => {
      const found = picture.marks.find((mark) => mark.id === id)
      if (found === undefined || found.shape.type !== "box") throw new Error(`${id} is missing`)
      return found.shape
    }
    const frame = box("frame:tier")
    for (const id of ["web", "api"]) {
      const inside = box(`node:${id}`)
      expect(inside.x).toBeGreaterThan(frame.x)
      expect(inside.x + inside.width).toBeLessThan(frame.x + frame.width)
      expect(inside.y).toBeGreaterThan(frame.y)
    }
    expect(box("node:web").y).toBe(box("node:api").y)
    expect(box("node:web").x).toBeLessThan(box("node:api").x)
    expect(Type.problems(Block.type, sample)).toEqual([])
  })

  it("draws a line to a group at the group's frame, and an arrow block as an arrow", () => {
    const picture = Block.type.draw(sample)
    const line = picture.marks.find((mark) => mark.id === "edge:tier>out")
    expect(line?.shape.type).toBe("path")
    const go = picture.marks.find((mark) => mark.id === "node:go")
    expect(go?.shape.type).toBe("path")
  })

  it("names in each mark's `of`, and each line's `joins`, the block, group or link of the model it draws, past a space and a link it draws no line for", () => {
    // Mermaid's text can't write a group with nothing in it, so the model has `e`'s one block taken out, and the link to `e` draws no line.
    const text = "block\n  columns 2\n  block:g\n    x y\n  end\n  space\n  z\n  block:e\n    q\n  end\n  w\n  z --> e\n  x --> y\n  z --> g\n  w --> w\n  z --> w\n"
    const written = Result.getOrThrow(Mermaid.Block.decode(text))
    const model: Block.Model = { ...written, items: written.items.map((item) => (item.type === "group" && item.id === "e" ? { ...item, items: [] } : item)) }
    const marks = new Map(Block.type.draw(model).marks.map((mark) => [mark.id, mark] as const))
    const ids = ["node:x", "node:y:label", "frame:g", "node:z", "frame:e", "node:w", "edge:x>y", "edge:z>g", "edge:w>w", "edge:z>w:arrow:0"]
    expect(ids.map((id) => marks.get(id)?.of)).toEqual([
      ["items", 0, "items", 0],
      ["items", 0, "items", 1, "label"],
      ["items", 0],
      ["items", 2],
      ["items", 3],
      ["items", 4],
      ["links", 1],
      ["links", 2],
      ["links", 3],
      ["links", 4]
    ])
    // A line joins the parts it is written between: the one to `g` joins `g`, though the layout runs it to `g`'s first block.
    expect(marks.get("edge:z>g")?.joins).toEqual([["items", 2], ["items", 0]])
  })

  it("joins each link's line to the parts of the model it is written between, a group where it runs to or from one, as the flowchart and C4 join one", () => {
    const joins = (picture: ReturnType<typeof Block.type.draw>) => picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.joins])
    const model = Result.getOrThrow(Mermaid.Block.decode("block\n  columns 4\n  a\n  block:g\n    b\n  end\n  c\n  block:g2\n    block:inner\n      d\n    end\n  end\n  a --> g\n  g --> c\n  a --> b\n  g --> g2\n  c --> inner\n"))
    const expected = [
      ["edge:a>g", [["items", 0], ["items", 1]]],
      ["edge:g>c", [["items", 1], ["items", 2]]],
      ["edge:a>b", [["items", 0], ["items", 1, "items", 0]]],
      ["edge:g>g2", [["items", 1], ["items", 3]]],
      ["edge:c>inner", [["items", 2], ["items", 3, "items", 0]]]
    ]
    expect(joins(Block.type.draw(model))).toEqual(expected)
    // And so with a page's icons, which draw its marks again.
    expect(joins(Block.type.draw(model, { icons: () => undefined }))).toEqual(expected)
  })

  it("keeps between two blocks, across and down, the room of the words drawn on their line, with an icon the page draws as without, as a flow keeps it", () => {
    const icons = (code: string) => (code === "fa:fa-car" ? { path: "M0 0h24v24H0z" } : undefined)
    // The gap between the two blocks, side by side or one over the other, less the pill drawn on the line between
    // them: the arrow heads either side.
    const spare = (columns: number, said: string, options?: Type.Drawing): number => {
      const marks = Block.type.draw(Result.getOrThrow(Mermaid.Block.decode(`block\n  columns ${columns}\n  a["Client"] b["Server"]\n  a -- "${said}" --> b\n`)), options).marks
      const box = (id: string) => {
        const shape = marks.find((mark) => mark.id === id)?.shape
        return shape?.type === "box" ? shape : { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN }
      }
      const [a, b, pill] = [box("node:a"), box("node:b"), box("edge:a>b:label")]
      return columns === 1 ? b.y - (a.y + a.height) - pill.height : b.x - (a.x + a.width) - pill.width
    }
    for (const columns of [2, 1]) {
      const plain = spare(columns, "Drives the parcel")
      expect(plain).toBeGreaterThan(16)
      // With an icon, its words on one line, and wrapped onto two as the drawing wraps them.
      const iconed = ["fa:fa-car Drives the parcel", "fa:fa-car Drives the parcel from the depot to the door of the customer"]
      for (const said of iconed) expect(spare(columns, said, { icons }), `${columns}: ${said}`).toBeCloseTo(plain, 0)
      // Plain words wrapped onto three lines as the drawing wraps them, and words written on two: their pill's room,
      // not the room of their text set on one line. Before, the three lines left 250 px across, and down the page
      // the pill took more than the room kept for it.
      for (const said of [WRAPPED, "first line<br>second"]) expect(spare(columns, said), `${columns}: ${said}`).toBeCloseTo(plain, 0)
    }
  })

  it("sets apart the pills of two lines that cross, each with words written on two lines, by the room they're drawn in", () => {
    const model = Result.getOrThrow(Mermaid.Block.decode('block\n  columns 2\n  a["Client"] b["Server"]\n  c["Depot"] d["Door"]\n  a -- "first line<br>second" --> d\n  b -- "one<br>two" --> c\n'))
    const pills = Block.type.draw(model).marks.flatMap((mark) => (mark.role === "label" && mark.shape.type === "box" ? [mark.shape] : []))
    const [p, q] = pills
    if (p === undefined || q === undefined || pills.length !== 2) throw new Error(`two pills, not ${pills.length}`)
    // Before, the grid looked for a spot by the room of one line, 24 tall, and set the second pill, 38 tall, over the first.
    expect(TestPicture.overlaps(p, q)).toBe(false)
    expect(Block.check(model).map((problem) => problem.code)).not.toContain("labels-overlap")
  })

  it("keeps its margin about the pill of words wrapped onto three lines, on a line run over a block, by the room they're drawn in", () => {
    const model = Result.getOrThrow(Mermaid.Block.decode(`block\n  columns 3\n  a["Client"] b["Server"] c["Depot"]\n  a -- "${WRAPPED}" --> c\n`))
    const picture = Block.type.draw(model)
    const boxes = picture.marks.flatMap((mark) => ((mark.role === "node" || mark.role === "label") && mark.shape.type === "box" ? [mark.shape] : []))
    const left = Math.min(...boxes.map((box) => box.x))
    const top = Math.min(...boxes.map((box) => box.y))
    const right = picture.width - Math.max(...boxes.map((box) => box.x + box.width))
    // Before, the grid bounded the drawing by the room of the words on one line, 24 tall and 436 wide: the pill, 53
    // tall, sat 11.5 from the top, and the drawing was 42 wider on the left.
    expect([left, top, right]).toEqual([16, 16, 16])
  })

  it("keeps its margin about a pill of icons the page draws, wider than the blocks above and below it", () => {
    const icons = (code: string) => (code === "fa:fa-car" ? { path: "M0 0h24v24H0z" } : undefined)
    const said = `${Array(8).fill("fa:fa-car").join(" ")} ships`
    const picture = Block.type.draw(Result.getOrThrow(Mermaid.Block.decode(`block\n  columns 1\n  a["Client"] b["Server"]\n  a -- "${said}" --> b\n`)), { icons })
    const boxes = picture.marks.flatMap((mark) => ((mark.role === "node" || mark.role === "label") && mark.shape.type === "box" ? [mark.shape] : []))
    const left = Math.min(...boxes.map((box) => box.x))
    const right = picture.width - Math.max(...boxes.map((box) => box.x + box.width))
    // Before, the grid bounded the drawing by the room of the words left with the icons out, "ships": the pill of
    // eight icons stood 47.5 past the picture's edge on either side.
    expect([left, right]).toEqual([16, 16])
  })

  it("names a line to or from a group for the group, as the flowchart names one, so a line to the group's first block keeps its own name", () => {
    const lines = (picture: ReturnType<typeof Block.type.draw>) => picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name])
    const model = Result.getOrThrow(Mermaid.Block.decode("block\n  columns 4\n  a\n  block:g\n    b\n  end\n  c\n  block:g2\n    d\n  end\n  a --> g\n  g --> c\n  a --> b\n  g --> g2\n"))
    // A line between two blocks is named by its ends, as before; one the layout runs to a group's first block is
    // given the name its written ends give it.
    expect(Block.lower(model).diagram.edges.map((edge) => edge.id)).toEqual(["a>g", "g>c", undefined, "g>g2"])
    const block = Block.type.draw(model)
    // Its marks by the ends it's written between, and what a screen reader calls it by them, "from a to g".
    expect(lines(block)).toEqual([
      ["edge:a>g", "from a to g"],
      ["edge:g>c", "from g to c"],
      ["edge:a>b", "from a to b"],
      ["edge:g>g2", "from g to g2"]
    ])
    // And so with a page's icons, which draw its marks again.
    expect(lines(Block.type.draw(model, { icons: () => undefined }))).toEqual(lines(block))
    const flowchart = Flowchart.type.draw(Result.getOrThrow(Mermaid.Flowchart.decode("flowchart LR\n  a --> g\n  g --> c\n  a --> b\n  g --> g2\n  subgraph g\n    b\n  end\n  subgraph g2\n    d\n  end\n")))
    expect(lines(flowchart)).toEqual(lines(block))
    // Called by the group's words where it has them, and by its label where the line has one.
    const named = Block.make({ title: "t", items: [Block.block("a"), Block.group("tier", { label: "App tier", items: [Block.block("web")] })], links: [{ from: "a", to: "tier" }, { from: "tier", to: "a", label: "calls" }] })
    expect(lines(Block.type.draw(named))).toEqual([["edge:a>tier", "from a to App tier"], ["edge:tier>a", "calls"]])
  })

  it("decodes through its Schema", () => {
    const decoded = Schema.decodeUnknownResult(Block.Model)(JSON.parse(JSON.stringify(sample)))
    expect(Result.isSuccess(decoded)).toBe(true)
    expect(Result.isFailure(Schema.decodeUnknownResult(Block.Model)({ ...sample, columns: 0 }))).toBe(true)
  })

  it("says the diagram in words", () => {
    const words = Block.type.describe(sample)
    expect(words).toContain("2 columns.")
    expect(words).toContain("- App tier (2 columns)")
    expect(words).toContain("App tier to out (calls)")
  })
})

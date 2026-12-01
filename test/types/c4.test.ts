/**
 * The C4 diagram's Mermaid reader and diagram type: documented examples, round-tripping, checking, layout and drawing.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mark, Picture, Problem, Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TestPicture } from "effect-diagram/testing"
import { C4, Flowchart } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"

/** Words on a line that a drawing wraps onto three lines at its 200 pixels. */
const WRAPPED = "Drives the parcel from the depot to the door of the customer and back again"

describe("c4 reader", () => {
  describe("the documented examples", () => {
    it("has 6 examples, and reads every one", () => {
      const all = corpus("c4")
      expect(all.length).toBe(6)
      expect(all.filter((text) => Result.isFailure(Mermaid.C4.decode(text))).length).toBe(0)
    })
  })

  describe("round trip", () => {
    corpus("c4").forEach((text, index) => {
      it(`writes example ${index} back as the same model`, () => {
        const read = Mermaid.C4.decode(text)
        if (Result.isFailure(read)) return
        const out = encoded(Mermaid.C4, read.success)
        const again = Mermaid.C4.decode(out)
        if (Result.isFailure(again)) throw new Error(`${again.failure.message}\n${out}`)
        expect(again.success).toEqual(read.success)
      })
    })
  })

  describe("an id with a quote in it", () => {
    // An argument with no quotes around it runs to the next comma, so it can hold a quote. One between quotes
    // ends at its next quote, and an id is kept as written, so `#quot;` there would be another id.
    it("is written with no quotes around it in each place an id stands, so that it comes back", () => {
      const model: C4.Model = {
        title: "",
        level: "context",
        elements: [
          { id: "the \"web\" app", label: "Web", kind: "system", boundary: "our \"bank\"", style: { fill: "red" } },
          { id: "b", label: "B", kind: "person" }
        ],
        boundaries: [
          { id: "our \"bank\"", label: "Bank", kind: "system" },
          { id: "an \"empty\" one", label: "Empty", kind: "boundary" }
        ],
        relations: [
          { from: "b", to: "the \"web\" app", label: "Uses", style: { color: "blue" } },
          { from: "our \"bank\"", to: "b", label: "Tells" }
        ],
        elementsInRow: 4,
        boundariesInRow: 2
      }
      const out = encoded(Mermaid.C4, model)
      expect(Result.getOrThrow(Mermaid.C4.decode(out))).toEqual(model)
    })
  })

  describe("an id that no argument holds as it is", () => {
    const withId = (id: string): C4.Model => ({
      title: "",
      level: "context",
      elements: [{ id, label: "A", kind: "system" }, { id: "b", label: "B", kind: "person" }],
      boundaries: [],
      relations: [{ from: "b", to: id, label: "Uses" }],
      elementsInRow: 4,
      boundariesInRow: 2
    })

    // An argument that starts with a quote is read up to its next quote, and one that starts with `$` as a named
    // one. A `)` first ends the statement, and a comma ends an argument. Mermaid trims each. So such an id goes
    // between quotes, and its own quote goes out as Mermaid's code for one.
    it.each([
      ["a quote first", "\"a\" b", "#quot;a#quot; b"],
      ["a quote after a space", " \"a", "#quot;a"],
      ["a quote after a dollar sign", "$x\"y", "$x#quot;y"],
      ["a quote after a closing bracket", ")a\"b", ")a#quot;b"],
      ["a quote and a comma", "a\", b", "a#quot;, b"]
    ])("comes back with #quot; for its quote and the rest as it was: %s", (_, id, comes) => {
      const out = encoded(Mermaid.C4, withId(id))
      expect(Result.getOrThrow(Mermaid.C4.decode(out))).toEqual(withId(comes))
    })

    it("keeps the quotes around an id that has a space and no quote, as its author wrote it", () => {
      const text = "C4Context\n  System(\"my id\", \"A\")\n  Person(b, \"B\")\n  Rel(b, \"my id\", \"Uses\")\n"
      expect(encoded(Mermaid.C4, Result.getOrThrow(Mermaid.C4.decode(text)))).toBe(text)
    })
  })

  describe("what it says when it can't read", () => {
    it("points at the line and column, in plain words", () => {
      const read = Mermaid.C4.decode("C4Context\n  title Bank\n  Person(a, \"A\")\n  Rel(a, b\n")
      expect(Result.isFailure(read)).toBe(true)
      if (Result.isFailure(read)) {
        const problem = read.failure.problems[0]
        expect(problem?.at?.line).toBeGreaterThanOrEqual(3)
        expect(problem?.what).not.toBe("")
        expect(problem?.fix).not.toBe("")
      }
    })

    it("puts a failure after Mermaid's codes at the column its author sees", () => {
      // Each code is read hidden behind Mermaid's placeholder letters, three characters longer, so a place after them must map back to author columns.
      for (const [text, expected] of [
        ['C4Context\nPerson(a, "#35;#35;#35;") )', [2, 27]],
        ['C4Context\n  title #quot;Bank#quot;\n  Person(a, "#35;") )', [3, 21]]
      ] as const) {
        const read = Mermaid.C4.decode(text)
        expect([text, Result.isFailure(read) ? [read.failure.problems[0]?.at?.line, read.failure.problems[0]?.at?.column] : "read"]).toEqual([text, expected])
      }
    })

    it("fails on a text that isn't a C4 diagram", () => {
      const read = Mermaid.C4.decode("block\n  a b")
      expect(Result.isFailure(read) && read.failure.problems[0]?.code).toBe("not-c4")
    })

    // Mermaid's c4Diagram.jison reads a boundary as `boundaryStartStatement diagramStatements boundaryStopStatement`,
    // and `diagramStatements` starts with a `diagramStatement`: an element, a boundary, a relation or a style update.
    it("reads no boundary with nothing in its braces, and points at the `}` or at a title written first", () => {
      for (const [text, expected] of [
        ['C4Context\n  Boundary(b, "Empty") {\n  }\n', [3, 3]],
        ['C4Context\n  Boundary(b, "Empty") {\n\n  }\n', [4, 3]],
        ['C4Context\n  Boundary(b, "Empty")\n  {\n  }\n', [4, 3]],
        ['C4Context\n  Boundary(b, "Outer") {\n    Boundary(c, "Inner") {\n    }\n  }\n', [4, 5]],
        ['C4Context\n  Boundary(b, "Empty") {\n    title Empty\n  }\n', [3, 5]]
      ] as const) {
        const read = Mermaid.C4.decode(text)
        expect([text, Result.isFailure(read) ? [read.failure.problems[0]?.at?.line, read.failure.problems[0]?.at?.column] : "read"]).toEqual([text, expected])
      }
      // A boundary with no element in it is read where its braces hold a statement, as the writer gives it a style update that changes nothing.
      const text = 'C4Context\n  Boundary(b, "Empty") {\n    UpdateElementStyle("b")\n  }\n'
      expect(Result.getOrThrow(Mermaid.C4.decode(text)).boundaries).toEqual([{ id: "b", label: "Empty", kind: "boundary" }])
    })
  })

  describe("what the model holds of it", () => {
    it("reads kinds, boundaries, relations, styles and the layout config", () => {
      const read = Mermaid.C4.decode(`C4Container
  title Bank
  Person_Ext(p, "Customer", "Banks here", $tags="vip")
  System_Boundary(s, "Bank") {
    ContainerDb(db, "Database", "SQL", "Stores things")
    Container_Boundary(c, "Api") {
      ComponentQueue_Ext(q, "Queue", "Kafka")
    }
  }
  Node_L(n, "Server", "Linux") {
    Container(app, "App")
  }
  Rel_Down(p, db, "Reads", "SQL")
  BiRel(db, q, "Syncs")
  UpdateElementStyle(p, $bgColor="red", $borderColor="url(javascript:alert(1))")
  UpdateRelStyle(p, db, $textColor="blue", $lineColor="#333")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")`)
      if (Result.isFailure(read)) throw new Error(read.failure.message)
      const model = read.success
      expect(model.level).toBe("container")
      expect([model.elementsInRow, model.boundariesInRow]).toEqual([3, 1])
      expect(model.elements.map((element) => [element.id, element.kind, element.variant ?? null, element.external ?? false, element.boundary ?? null])).toEqual([
        ["p", "person", null, true, null],
        ["db", "container", "database", false, "s"],
        ["q", "component", "queue", true, "c"],
        ["app", "container", null, false, "n"]
      ])
      expect(model.elements[0]?.tags).toBe("vip")
      expect(model.elements[0]?.style).toEqual({ fill: "red" })
      expect(model.boundaries.map((boundary) => [boundary.id, boundary.kind, boundary.node ?? null, boundary.boundary ?? null])).toEqual([
        ["s", "system", null, null],
        ["c", "container", null, "s"],
        ["n", "node", "nodeL", null]
      ])
      expect(model.relations.map((relation) => [relation.from, relation.to, relation.way ?? null, relation.both ?? false])).toEqual([["p", "db", "down", false], ["db", "q", null, true]])
      expect(model.relations[0]?.style).toEqual({ color: "blue", stroke: "#333" })
    })

    it("writes elements in the order the model lists them, with their boundaries opened again where needed", () => {
      const model: C4.Model = {
        title: "",
        level: "context",
        elements: [
          { id: "a", label: "A", kind: "person" },
          { id: "b", label: "B", kind: "system", boundary: "x" },
          { id: "c", label: "C", kind: "system" },
          { id: "d", label: "D", kind: "system", boundary: "x" }
        ],
        boundaries: [{ id: "x", label: "X", kind: "enterprise" }, { id: "y", label: "Y", kind: "boundary", boundary: "x" }],
        relations: [],
        elementsInRow: 4,
        boundariesInRow: 2
      }
      const out = encoded(Mermaid.C4, model)
      const again = Mermaid.C4.decode(out)
      if (Result.isFailure(again)) throw new Error(`${again.failure.message}\n${out}`)
      expect(again.success).toEqual(model)
    })
  })
})

const sample = C4.make({
  title: "Banking",
  elements: {
    customer: { label: "Customer", kind: "person", description: "A customer of the bank" },
    web: { label: "Web app", kind: "container", technology: "Java", boundary: "bank" },
    db: { label: "Database", kind: "container", variant: "database", boundary: "bank" },
    mail: { label: "E-mail", kind: "system", external: true }
  },
  boundaries: { bank: { label: "Internet banking", kind: "system" } },
  relations: [
    { from: "customer", to: "web", label: "Uses", technology: "HTTPS" },
    { from: "web", to: "db", label: "Reads", both: true },
    { from: "bank", to: "mail", label: "Sends e-mail" }
  ]
})

/** The elements of a small diagram, for a relation between any two of them. */
const Name = Schema.Literals(["a", "b", "c", "d"])

describe("the c4 type", () => {
  it("won't compile a relation that ends at nothing", () => {
    C4.make({
      title: "t",
      elements: { a: { label: "A", kind: "system" } },
      // @ts-expect-error "b" is neither an element nor a boundary
      relations: [{ from: "a", to: "b", label: "x" }]
    })
  })

  it("changes the boundary a boundary sits in to the nearest boundary that isn't it or inside it", () => {
    const sitting = (outer: string): C4.Model => ({
      ...sample,
      elements: [],
      relations: [],
      boundaries: [
        { id: "bank", label: "Bank", kind: "boundary", boundary: outer },
        { id: "banks", label: "Inside", kind: "boundary", boundary: "bank" },
        { id: "shop", label: "Shop", kind: "boundary" }
      ]
    })
    const changes = (model: C4.Model) => C4.check(model).flatMap((problem) => (problem.code === "unknown-boundary" ? [problem.change] : []))
    expect(changes(sitting("shp"))).toEqual([Problem.set("boundaries[0].boundary", "shop")])
    // One letter off its own id and the id of the boundary inside it, and nowhere near the third.
    expect(changes(sitting("bnk"))).toEqual([undefined])
  })

  it("finds a name used twice, a boundary inside itself, a relation to nothing and a row of 0", () => {
    const broken: C4.Model = {
      ...sample,
      elements: [...sample.elements, { id: "web", label: "Again", kind: "system", boundary: "ghost" }],
      boundaries: sample.boundaries.map((boundary) => ({ ...boundary, boundary: "bank" })),
      relations: [...sample.relations, { from: "web", to: "nowhere", label: "x" }],
      elementsInRow: 0
    }
    const codes = C4.check(broken).map((problem) => problem.code)
    expect(codes).toEqual(expect.arrayContaining(["duplicate-id", "unknown-boundary", "boundary-cycle", "unknown-end", "bad-row"]))
  })

  it("draws a boundary's elements inside its frame, with a person's head, a database's lid and an outside element dashed", () => {
    const picture = C4.type.draw(sample)
    const box = (id: string) => {
      const found = picture.marks.find((mark) => mark.id === id)
      if (found === undefined) throw new Error(`${id} is missing`)
      return found
    }
    const frame = box("frame:bank").shape
    if (frame.type !== "box") throw new Error("a frame is a box")
    for (const id of ["web", "db"]) {
      const inside = box(`node:${id}`).shape
      if (inside.type !== "box" && inside.type !== "path") throw new Error("an element has an outline")
      const around = Mark.shapeBox(inside)
      expect(around.x).toBeGreaterThan(frame.x)
      expect(around.x + around.width).toBeLessThan(frame.x + frame.width)
    }
    expect(box("frame:bank").dash).toBe("dashed")
    expect(box("node:mail").dash).toBe("dashed")
    expect(picture.marks.some((mark) => mark.id === "node:customer:head")).toBe(true)
    expect(Type.problems(C4.type, sample)).toEqual([])
  })

  it("puts an element's words in its box: its kind, name, technology and description", () => {
    const picture = C4.type.draw(sample)
    const words = (id: string) => picture.marks.find((mark) => mark.id === id)?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")
    expect(words("node:web:tag")).toBe("«container»")
    expect(words("node:web:label")).toBe("Web app")
    expect(words("node:web:technology")).toBe("[Java]")
    expect(words("node:customer:description")).toBe("A customer of the bank")
  })

  it("ends a relation to a boundary at its frame", () => {
    const { diagram, lifts } = C4.lower(sample)
    expect(diagram.edges[2]?.from).toBe("web")
    expect(lifts[2]).toEqual({ from: "bank" })
    const picture = C4.type.draw(sample)
    const line = picture.marks.find((mark) => mark.id === "edge:bank>mail")
    const frame = picture.marks.find((mark) => mark.id === "frame:bank")
    if (line?.shape.type !== "path" || frame?.shape.type !== "box") throw new Error("the line and the frame are drawn")
    const [first] = line.shape.segments
    expect(first?.[0]).toBe("M")
    const [, x, y] = first as readonly ["M", number, number]
    const onFrame = Math.abs(x - frame.shape.x) < 1 || Math.abs(x - (frame.shape.x + frame.shape.width)) < 1 || Math.abs(y - frame.shape.y) < 1 || Math.abs(y - (frame.shape.y + frame.shape.height)) < 1
    expect(onFrame).toBe(true)
  })

  it("names a relation to or from a boundary for the boundary, as the flowchart and the block diagram name a line to a group, so one written to the boundary's first element keeps its own name", () => {
    // The bank's first element is the web app, which the layout runs the bank's relations from and to.
    const model: C4.Model = { ...sample, relations: [...sample.relations, { from: "web", to: "mail", label: "" }, { from: "customer", to: "bank", label: "" }] }
    // A relation between two elements is named by its ends, as before; one the layout runs to the boundary's first
    // element is given the name its written ends give it.
    expect(C4.lower(model).diagram.edges.map((edge) => edge.id)).toEqual([undefined, undefined, "bank>mail", undefined, "customer>bank"])
    const lines = (picture: Mark.Picture) => picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name])
    const c4 = C4.type.draw(model)
    // Its marks by the ends it's written between, and what a screen reader calls it by them.
    expect(lines(c4)).toEqual([
      ["edge:customer>web", "Uses [HTTPS]"],
      ["edge:web>db", "Reads"],
      ["edge:bank>mail", "Sends e-mail"],
      ["edge:web>mail", "from Web app to E-mail"],
      ["edge:customer>bank", "from Customer to Internet banking"]
    ])
    // And so with a page's icons, which draw its marks again, and stacked.
    expect(lines(C4.type.draw(model, { icons: () => undefined }))).toEqual(lines(c4))
    expect(lines(C4.type.draw(model, { room: 300 })).map(([id]) => id).sort()).toEqual(lines(c4).map(([id]) => id).sort())
    const flowchart = Flowchart.type.draw(Result.getOrThrow(Mermaid.Flowchart.decode("flowchart LR\n  customer\n  subgraph bank\n    web\n    db\n  end\n  mail\n  customer --> web\n  web --> db\n  bank --> mail\n  web --> mail\n  customer --> bank\n")))
    expect(lines(flowchart).map(([id]) => id)).toEqual(lines(c4).map(([id]) => id))
  })

  it("joins each relation's line to the parts of the model it is written between, a boundary where it runs to or from one, wide and stacked", () => {
    const joins = (picture: Mark.Picture) =>
      picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.joins] as const).sort(([a], [b]) => a.localeCompare(b))
    const expected = [
      ["edge:bank>mail", [["boundaries", 0], ["elements", 3]]],
      ["edge:customer>web", [["elements", 0], ["elements", 1]]],
      ["edge:web>db", [["elements", 1], ["elements", 2]]]
    ]
    expect(joins(C4.type.draw(sample))).toEqual(expected)
    expect(joins(C4.type.draw(sample, { icons: () => undefined }))).toEqual(expected)
    expect(joins(C4.type.draw(sample, { room: 300 }))).toEqual(expected)
    // Written the other way round, a relation joins the parts the way its arrow reads, as it's drawn.
    const back: C4.Model = { ...sample, relations: [...sample.relations.slice(0, 2), { from: "mail", to: "bank", label: "Sends e-mail", way: "back" }] }
    expect(joins(C4.type.draw(back))).toEqual(expected)
    expect(joins(C4.type.draw(back, { room: 300 }))).toEqual(expected)
  })

  it("names in each mark the part of the model it draws: an element, a relation past one drawn as no line, and a boundary", () => {
    // The bank's first part is the web app, so a relation from the bank to it runs from the web app to itself, and is no line.
    const looped = { ...sample, relations: [{ from: "bank", to: "web", label: "Holds" }, ...sample.relations] }
    expect(C4.type.check(looped)).toEqual([])
    const of = new Map(C4.type.draw(looped).marks.map((mark) => [mark.id, mark.of]))
    expect([of.get("node:db:detail:0"), of.get("edge:customer>web:label"), of.get("edge:bank>mail"), of.get("frame:bank:label")]).toEqual([
      ["elements", 2],
      ["relations", 1, "label"],
      ["relations", 3],
      ["boundaries", 0, "label"]
    ])
  })

  it("says which relation it leaves out, for one from an element or a boundary back to itself", () => {
    // Mermaid and Pele draw such a relation as a loop. The grid has no room for one, so the rest is drawn and the check names what is missing, with the code the flowchart gives such a line.
    const model: C4.Model = { ...sample, relations: [{ from: "web", to: "web", label: "again" }, ...sample.relations, { from: "bank", to: "bank", label: "audits" }] }
    expect(C4.check(model).map((problem) => [problem.code, problem.severity, problem.path])).toEqual([["self-edge", "warning", "relations[0]"], ["self-edge", "warning", "relations[4]"]])
    const lines = (drawn: C4.Model): ReadonlyArray<string> => C4.type.draw(drawn).marks.filter((mark) => mark.role === "line").map((mark) => mark.id)
    expect(lines(model)).toEqual(lines(sample))
  })

  it.prop("draws each relation between two elements or says it is left out", { ends: Schema.Array(Schema.Tuple([Name, Name])) }, ({ ends }) => {
    const model: C4.Model = {
      ...sample,
      elements: Name.literals.map((id) => ({ id, label: id, kind: "system" as const })),
      boundaries: [],
      relations: ends.slice(0, 6).map(([from, to]) => ({ from, to, label: "x" }))
    }
    const leftOut = C4.check(model).filter((problem) => problem.code === "self-edge").map((problem) => problem.path)
    expect(leftOut).toEqual(model.relations.flatMap((relation, index) => (relation.from === relation.to ? [`relations[${index}]`] : [])))
    expect(C4.type.draw(model).marks.filter((mark) => mark.role === "line").length + leftOut.length).toBe(model.relations.length)
  }, { arbitrary: { runs: 100 } })

  it("decodes through its Schema", () => {
    expect(Result.isSuccess(Schema.decodeUnknownResult(C4.Model)(JSON.parse(JSON.stringify(sample))))).toBe(true)
    expect(Result.isFailure(Schema.decodeUnknownResult(C4.Model)({ ...sample, level: "everything" }))).toBe(true)
  })

  it("says the diagram in words", () => {
    const words = C4.type.describe(sample)
    expect(words).toContain("Customer (person): A customer of the bank")
    expect(words).toContain("Web app (container, Java)")
    expect(words).toContain("Web app and Database: Reads (both ways)")
    expect(words).toContain("Internet banking to E-mail: Sends e-mail")
  })

  it("says a relation with no words, or none once its codes are read, by its ends alone", () => {
    const said = (label: string) =>
      C4.type.describe(C4.make({
        title: "Shop",
        elements: { a: { label: "Ann", kind: "person" }, s: { label: "Shop", kind: "system" } },
        relations: [{ from: "a", to: "s", label }, { from: "s", to: "a", label, both: true }]
      })).split("\n").slice(-2)
    expect([said(""), said("  "), said("fa:fa-box")]).toEqual(Array(3).fill(["- Ann to Shop", "- Shop and Ann (both ways)"]))
    expect(said("uses")).toEqual(["- Ann to Shop: uses", "- Shop and Ann: uses (both ways)"])
  })

  it("draws a technology in brackets where it draws something, its words or an icon the page draws, and no brackets where nothing is left", () => {
    const model = C4.make({
      title: "Shop",
      elements: {
        a: { label: "Ann", kind: "person" },
        s: { label: "Shop", kind: "system", technology: "fa:fa-box", boundary: "bank" },
        t: { label: "Till", kind: "system", technology: "fa:fa-box Java", boundary: "bank" }
      },
      boundaries: { bank: { label: "Bank", kind: "system", technology: "fa:fa-box" } },
      relations: [
        { from: "a", to: "s", label: "uses", technology: "fa:fa-box" },
        { from: "s", to: "t", label: "", technology: "fa:fa-box" },
        { from: "a", to: "bank", label: "visits" }
      ]
    })
    // Each mark's words, an icon the page draws read as "<icon>", for the marks that draw a technology or a name with one.
    const said = (picture: Mark.Picture): Readonly<Record<string, string>> =>
      Object.fromEntries(
        picture.marks.flatMap((mark) => {
          const words = mark.words?.lines.map((line) => line.runs.map((run) => (run.inline === undefined ? run.text : "<icon>")).join("")).join(" ")
          return words === undefined || !/^(frame:bank:label|edge:a>s:label|edge:s>t:label|node:[st]:technology|edge:a>bank)$/.test(mark.id) ? [] : [[mark.id, words] as const]
        })
      )
    const icons = (name: string) => (name === "fa:fa-box" ? { path: "M0 0h24v24H0z" } : undefined)
    // With no drawing for the icon, nothing of the shop's technology, the bank's or the relations' is left: no brackets,
    // and no words where a relation has none. The till's technology has a word, which is drawn in them.
    expect(said(C4.type.draw(model))).toEqual({ "frame:bank:label": "Bank", "edge:a>s:label": "uses", "node:t:technology": "[Java]" })
    expect(said(C4.type.draw(model, { icons }))).toEqual({
      "frame:bank:label": "Bank [<icon>]",
      "edge:a>s:label": "uses [<icon>]",
      "edge:s>t:label": "[<icon>]",
      "node:s:technology": "[<icon>]",
      "node:t:technology": "[<icon> Java]"
    })
    // Stacked, the same, and the bank said by its name where a relation reaches it.
    expect(said(C4.type.draw(model, { room: 200 }))).toEqual({ "frame:bank:label": "Bank", "edge:a>bank": "Bank, visits", "edge:a>s:label": "uses", "node:t:technology": "[Java]" })
    expect(said(C4.type.draw(model, { room: 200, icons }))).toEqual({
      "frame:bank:label": "Bank [<icon>]",
      "edge:a>bank": "Bank [<icon>], visits",
      "edge:a>s:label": "uses [<icon>]",
      "edge:s>t:label": "[<icon>]",
      "node:s:technology": "[<icon>]",
      "node:t:technology": "[<icon> Java]"
    })
  })

  it("says a line break where its text has a `<br/>`, as it draws one, and not the tag, and a `<br/>` its codes write as words", () => {
    const broken = modelOf([
      "C4Deployment",
      '  title Shop<br/>and till',
      '  Deployment_Node(dn, "Laptop", "Google Chrome,<br/> Apple Safari") {',
      '    Container(web, "Web<br>app", "Java<BR />Spring", "Serves<br/>the pages")',
      "  }",
      '  System(db, "Database")',
      '  Rel(web, db, "Reads<br/>rows", "SQL")',
      '  Rel(db, web, "Shows #lt;br/#gt; as text")'
    ].join("\n"))
    const words = C4.type.describe(broken)
    expect(words).not.toMatch(/<br\s*\/?>(?! as text)/i)
    expect(words).toContain("# Shop\nand till")
    expect(words).toContain("- Laptop [Google Chrome,\n Apple Safari]")
    expect(words).toContain("- Web\napp (container, Java\nSpring): Serves\nthe pages")
    expect(words).toContain("- Web\napp to Database: Reads\nrows [SQL]")
    expect(words).toContain("- Database to Web\napp: Shows <br/> as text")
  })
})

/** Three elements in a row: Ann uses the shop, and the till feeds it. */
const SHOP = 'C4Context\n  Person(a, "Ann")\n  System(s, "Shop")\n  System(t, "Till")\n  Rel(a, s, "Uses")\n  Rel(t, s, "Feeds")\n'
const modelOf = (text: string): C4.Model => Result.getOrThrow(Mermaid.C4.decode(text))
const wordsOf = (mark: Mark.Mark): string | undefined => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")

describe("a C4 relation's line colour", () => {
  /** Mermaid: "UpdateRelStyle(from, to, ?textColor, ?lineColor, ?offsetX, ?offsetY): This call updates the default relationship colors". */
  const relations = (picture: Mark.Picture, from = ""): ReadonlyArray<Mark.Mark> => picture.marks.filter((mark) => mark.id.startsWith(`edge:${from}`))
  const bare = C4.type.draw(modelOf(SHOP))

  it("draws the line and each of its heads in the colour, and nothing else of the drawing differently", () => {
    // Ann and the shop use each other, so their line has a head at each end.
    const both = SHOP.replace("Rel(a, s", "BiRel(a, s")
    const plain = C4.type.draw(modelOf(both))
    // The words are given a colour beside the line's, as Mermaid's own examples give both. It is no part of the line's style: the words take it.
    const red = C4.type.draw(modelOf(`${both}  UpdateRelStyle(a, s, $textColor="blue", $lineColor="red")\n`))
    expect(relations(red, "a>s").map((mark) => [mark.role, mark.style])).toEqual([["line", { stroke: "red" }], ["arrow", { fill: "red" }], ["arrow", { fill: "red" }], ["label", undefined], ["label", { fill: "blue" }]])
    // But for their colours the marks are the plain drawing's, with the label's words in a mark of their own.
    const words = Picture.find(red, "edge:a>s:label:words")?.words
    const joined = red.marks.flatMap(({ style: _, ...mark }) => (mark.id === "edge:a>s:label:words" ? [] : mark.id === "edge:a>s:label" ? [{ ...mark, words }] : [mark]))
    expect(joined).toEqual(plain.marks.map(({ style: _, ...mark }) => mark))
    expect(red.marks.filter((mark) => !mark.id.startsWith("edge:a>s"))).toEqual(plain.marks.filter((mark) => !mark.id.startsWith("edge:a>s")))
  })

  it("colours the relation it is given for, the second and not the first", () => {
    const second = C4.type.draw(modelOf(`${SHOP}  UpdateRelStyle(t, s, $lineColor="red")\n`))
    expect(relations(second, "a>s")).toEqual(relations(bare, "a>s"))
    expect(relations(second, "t>s").map((mark) => [mark.role, mark.style])).toEqual([["line", { stroke: "red" }], ["arrow", { fill: "red" }], ["label", undefined]])
  })

  it("leaves a line as it was when only its words are given a colour", () => {
    const words = C4.type.draw(modelOf(`${SHOP}  UpdateRelStyle(a, s, $textColor="blue")\n`))
    expect(relations(words).filter((mark) => mark.role !== "label")).toEqual(relations(bare).filter((mark) => mark.role !== "label"))
  })

  it("leaves a relation as it was beside an element given colours of its own, named or not", () => {
    // Ann is the first element and uses the shop in the first relation. An element with no name has no words to colour.
    for (const shop of [SHOP, SHOP.replace('"Ann"', '""')]) {
      const beside = C4.type.draw(modelOf(`${shop}  UpdateElementStyle(a, $fontColor="red", $bgColor="grey", $borderColor="red")\n`))
      expect(Picture.find(beside, "node:a")?.style, shop).toEqual({ fill: "grey", color: "red", stroke: "red" })
      expect(relations(beside), shop).toEqual(relations(C4.type.draw(modelOf(shop))))
    }
  })
})

describe("a C4 relation's text colour", () => {
  /** Mermaid: "UpdateRelStyle(from, to, ?textColor, ?lineColor, ?offsetX, ?offsetY)", the colours of a relation's words and its line. */
  const bare = C4.type.draw(modelOf(SHOP))
  const blue = C4.type.draw(modelOf(`${SHOP}  UpdateRelStyle(a, s, $textColor="blue")\n`))
  /** The attributes of the SVG text element that says the words. */
  const textSaying = (svg: string, said: string): string | undefined => new RegExp(`<text([^>]*)>(?:(?!</text>).)*${said}`, "s").exec(svg)?.[1]

  it("draws the relation's words in the colour, where they were, over the label's box", () => {
    const uses = blue.marks.filter((mark) => wordsOf(mark) === "Uses")
    expect(uses.map((mark) => [mark.shape.type, mark.style])).toEqual([["text", { fill: "blue" }]])
    expect(textSaying(Svg.render(blue), "Uses")).toContain('style="fill:blue"')
    expect(textSaying(Svg.render(bare), "Uses")).not.toContain("style=")
    // The words are in the box the label's words were in, and the box is where it was, with none of its own.
    const label = Picture.find(bare, "edge:a>s:label")
    expect(uses.map((mark) => Mark.shapeBox(mark.shape))).toEqual([label === undefined ? undefined : Mark.shapeBox(label.shape)])
    expect(Picture.find(blue, "edge:a>s:label")?.shape).toEqual(label?.shape)
    expect(Picture.find(blue, "edge:a>s:label")?.words).toBeUndefined()
  })

  it("moves nothing, says the same words, and leaves the other relation's words as they were", () => {
    for (const mark of bare.marks) expect(Picture.find(blue, mark.id)?.shape, mark.id).toEqual(mark.shape)
    expect(blue.marks.flatMap((mark) => wordsOf(mark) ?? [])).toEqual(bare.marks.flatMap((mark) => wordsOf(mark) ?? []))
    expect(Picture.find(blue, "edge:t>s:label")).toEqual(Picture.find(bare, "edge:t>s:label"))
    expect(Picture.problems(blue)).toEqual(Picture.problems(bare))
  })

  it("leaves a label as it was where only the line is given a colour", () => {
    const red = C4.type.draw(modelOf(`${SHOP}  UpdateRelStyle(a, s, $lineColor="red")\n`))
    expect(Picture.find(red, "edge:a>s:label")).toEqual(Picture.find(bare, "edge:a>s:label"))
  })
})

const boxOf = (picture: Mark.Picture, id: string): Mark.Box => {
  const mark = Picture.find(picture, id)
  if (mark === undefined) throw new Error(`no mark ${id}`)
  return Mark.shapeBox(mark.shape)
}

describe("a C4 relation's way", () => {
  /** C4-PlantUML draws `Rel_Back(a, b)` as `a <-- b`, and Pele puts its one head at the element it is written from. */
  it("draws Rel_Back's head at the element it is written from, and says the relation the way its arrow reads", () => {
    // The till feeds the shop, written from the shop.
    const model = modelOf(SHOP.replace("Rel(t, s", "Rel_Back(s, t"))
    const wide = C4.type.draw(model)
    const [ann, shop, till] = [boxOf(wide, "node:a"), boxOf(wide, "node:s"), boxOf(wide, "node:t")]
    // Ann, the shop and the till stand in a row, in the order they are written.
    expect(ann.x + ann.width).toBeLessThan(shop.x)
    expect(shop.x + shop.width).toBeLessThan(till.x)
    // Both relations end at the shop, so each has its one head there: Ann's at its left side and the till's at its right.
    const heads = wide.marks.filter((mark) => mark.role === "arrow").map((mark) => Mark.shapeBox(mark.shape)).sort((a, b) => a.x - b.x)
    expect(heads).toHaveLength(2)
    const [fromAnn, fromTill] = heads
    expect(fromAnn === undefined ? undefined : fromAnn.x + fromAnn.width).toBeCloseTo(shop.x, 0)
    expect(fromTill?.x).toBeCloseTo(shop.x + shop.width, 0)
    expect(C4.type.describe(model)).toContain("- Till to Shop: Feeds")
    // Stacked, the relation is said under the till's card, which it leaves.
    const narrow = C4.type.draw(model, { room: 200 })
    const said = narrow.marks.find((mark) => wordsOf(mark) === "Shop, Feeds")
    expect(said === undefined ? undefined : Mark.shapeBox(said.shape).y).toBeGreaterThanOrEqual(boxOf(narrow, "node:t").y + boxOf(narrow, "node:t").height)
  })

  it("draws and says Rel_Back as the relation written the other way round: wide and stacked, named or not, from a boundary too", () => {
    const BANK = 'C4Context\n  Boundary(b, "Bank") {\n    System(l, "Ledger")\n  }\n  Person(p, "Customer")\n'
    const pairs: ReadonlyArray<readonly [back: string, forward: string]> = [
      [SHOP.replace("Rel(t, s", "Rel_Back(s, t"), SHOP],
      [SHOP.replace('Rel(t, s, "Feeds")', 'Rel_Back(s, t, "")'), SHOP.replace('Rel(t, s, "Feeds")', 'Rel(t, s, "")')],
      [`${BANK}  Rel_Back(b, p, "visits")\n`, `${BANK}  Rel(p, b, "visits")\n`],
      [`${BANK}  Rel_Back(p, b, "serves")\n`, `${BANK}  Rel(b, p, "serves")\n`]
    ]
    for (const [back, forward] of pairs) {
      for (const room of [undefined, 200]) expect(C4.type.draw(modelOf(back), { room }), `${back} in ${room}`).toEqual(C4.type.draw(modelOf(forward), { room }))
      expect(C4.type.describe(modelOf(back)), back).toBe(C4.type.describe(modelOf(forward)))
    }
  })

  /** Mermaid: "The position of shapes is adjusted by changing the order in which statements are written." */
  it("draws Rel_U, Rel_D, Rel_L and Rel_R as it draws Rel, since the order of the statements places the elements", () => {
    const drawn = (keyword: string): Mark.Picture => C4.type.draw(modelOf(SHOP.replace("Rel(a, s", `${keyword}(a, s`)))
    for (const keyword of ["Rel_U", "Rel_Up", "Rel_D", "Rel_Down", "Rel_L", "Rel_Left", "Rel_R", "Rel_Right"]) expect(drawn(keyword), keyword).toEqual(drawn("Rel"))
  })

  it("keeps between two elements, across and down, the room of the words drawn on their line, with an icon the page draws as without, as a flow keeps it", () => {
    const icons = (code: string) => (code === "fa:fa-car" ? { path: "M0 0h24v24H0z" } : undefined)
    // The gap between the two elements, side by side or one over the other, less the pill drawn on the line between
    // them: the arrow heads either side.
    const spare = (inRow: number, said: string, options?: Type.Drawing): number => {
      const text = `C4Context\n  UpdateLayoutConfig($c4ShapeInRow="${inRow}")\n  Person(a, "Client")\n  System(b, "Server")\n  Rel(a, b, "${said}")\n`
      const marks = C4.type.draw(modelOf(text), options).marks
      const box = (id: string) => {
        const shape = marks.find((mark) => mark.id === id)?.shape
        return shape?.type === "box" ? shape : { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN }
      }
      const [a, b, pill] = [box("node:a"), box("node:b"), box("edge:a>b:label")]
      return inRow === 1 ? b.y - (a.y + a.height) - pill.height : b.x - (a.x + a.width) - pill.width
    }
    for (const inRow of [2, 1]) {
      const plain = spare(inRow, "Drives the parcel")
      expect(plain).toBeGreaterThan(16)
      // With an icon, its words on one line, and wrapped onto two as the drawing wraps them.
      const iconed = ["fa:fa-car Drives the parcel", "fa:fa-car Drives the parcel from the depot to the door of the customer"]
      for (const said of iconed) expect(spare(inRow, said, { icons }), `${inRow}: ${said}`).toBeCloseTo(plain, 0)
      // Plain words wrapped onto three lines as the drawing wraps them, and words written on two: their pill's room,
      // not the room of their text set on one line. Before, the three lines left 250 px across, and down the page
      // the pill took more than the room kept for it.
      for (const said of [WRAPPED, "first line<br>second"]) expect(spare(inRow, said), `${inRow}: ${said}`).toBeCloseTo(plain, 0)
    }
  })

  it("sets the pill of icons the page draws, wrapped onto two lines, on no element, on a relation run over one", () => {
    const icons = (code: string) => (code === "fa:fa-car" ? { path: "M0 0h24v24H0z" } : undefined)
    const said = `${Array(14).fill("fa:fa-car").join(" ")} ships`
    const text = `C4Context\n  UpdateLayoutConfig($c4ShapeInRow="3")\n  System(a, "Client")\n  System(b, "Server")\n  System(c, "Depot")\n  Rel(a, c, "${said}")\n`
    const marks = C4.type.draw(modelOf(text), { icons }).marks
    const boxes = (role: string) => marks.flatMap((mark) => (mark.role === role && mark.shape.type === "box" ? [mark.shape] : []))
    const [pill] = boxes("label")
    if (pill === undefined) throw new Error("no pill")
    // Before, the grid looked for a spot by the room of "ships" on one line, 24 tall, and set the pill, 40 tall, on Server.
    const covered = boxes("node").filter((box) => TestPicture.overlaps(pill, box))
    expect(covered).toEqual([])
  })

  it("sets apart the pills of two relations that cross, each with words written on two lines, by the room they're drawn in", () => {
    const text = 'C4Context\n  UpdateLayoutConfig($c4ShapeInRow="2")\n  Person(a, "Client")\n  System(b, "Server")\n  System(c, "Depot")\n  System(d, "Door")\n  Rel(a, d, "first line<br>second")\n  Rel(b, c, "one<br>two")\n'
    const model = modelOf(text)
    const pills = C4.type.draw(model).marks.flatMap((mark) => (mark.role === "label" && mark.shape.type === "box" ? [mark.shape] : []))
    const [p, q] = pills
    if (p === undefined || q === undefined || pills.length !== 2) throw new Error(`two pills, not ${pills.length}`)
    // Before, the grid looked for a spot by the room of one line, 24 tall, and set the second pill, 38 tall, over the first.
    expect(TestPicture.overlaps(p, q)).toBe(false)
    expect(C4.check(model).map((problem) => problem.code)).not.toContain("labels-overlap")
  })
})

describe("a C4 diagram in a narrow room", () => {
  const model = C4.make({
    title: "",
    elements: {
      akram: { kind: "person", label: "Faheem Akram", description: "Owned the site. Charged" },
      site: { kind: "system", label: "LabelsBank.com", description: "Sold counterfeit postage at $2 a label" },
      buyers: { kind: "person", external: true, label: "Over 5,200 buyers" },
      bank: { kind: "system", external: true, label: "Bank account, Pakistan", description: "In Akram’s name" }
    },
    relations: [
      { from: "akram", to: "site", label: "owns" },
      { from: "site", to: "buyers", label: "sold labels to" },
      { from: "akram", to: "bank", label: "holds" }
    ],
    elementsInRow: 3
  })
  const textOf = (mark: Mark.Mark | undefined): string | undefined => mark?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")

  it("puts fewer elements in a row where its rows don't fit, before it stacks", () => {
    const wide = C4.type.draw(model)
    const two = C4.type.draw({ ...model, elementsInRow: 2 })
    expect(wide.width).toBeGreaterThan(two.width)
    expect(C4.type.draw(model, { room: two.width })).toEqual(two)
    expect(C4.type.draw(model, { room: wide.width })).toEqual(wide)
  })

  it("stacks its elements as the wide drawing paints them, each relation an arrow down or said under its element", () => {
    // A room narrower than a column of one element to a row, its lines routed beside it.
    const wide = C4.type.draw({ ...model, elementsInRow: 1 })
    const room = Math.min(326, Math.floor(wide.width) - 1)
    const phone = C4.type.draw(model, { room })
    expect(phone.width).toBeLessThanOrEqual(room)
    expect(Picture.problems(phone)).toEqual([])
    // Each element's words at the wide drawing's sizes, its card the width of the room.
    for (const id of ["akram:tag", "akram:label", "site:description", "bank:label"]) {
      expect(phone.marks.find((mark) => mark.id === `node:${id}`)?.words?.size).toBe(wide.marks.find((mark) => mark.id === `node:${id}`)?.words?.size)
    }
    expect(phone.marks.filter((mark) => mark.role === "node").every((mark) => Mark.shapeBox(mark.shape).width === room)).toBe(true)
    // Akram's card, said under it: the bank he holds; then an arrow down, owns, to the site.
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:akram>bank"))).toBe("Bank account, Pakistan, holds")
    expect(phone.marks.find((mark) => mark.id === "edge:akram>site")?.shape.type).toBe("path")
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:akram>site:label"))).toBe("owns")
    expect(phone.marks.find((mark) => mark.id === "node:akram")?.of).toEqual(["elements", 0])
  })

  it("reads a code once in the element a relation is said to reach, as the element's own card reads it", () => {
    // Mermaid reads a code once: `#35;` is a `#`, so `#35;9731;` is the text `#9731;` and no snowman.
    const stacked = (label: string): Picture.Picture => {
      const coded = C4.make({
        title: "",
        elements: { akram: { kind: "person", label: "Faheem #35;9731; Akram" }, site: { kind: "system", label: "LabelsBank.com" }, bank: { kind: "system", external: true, label: "Bank #35;9731;" } },
        relations: [{ from: "akram", to: "site", label: "owns" }, { from: "akram", to: "bank", label }],
        elementsInRow: 3
      })
      // A room narrower than a column of one element to a row, so the diagram is a stack.
      return C4.type.draw(coded, { room: Math.min(326, Math.floor(C4.type.draw({ ...coded, elementsInRow: 1 }).width) - 1) })
    }
    const phone = stacked("holds #35;9731;")
    expect(textOf(phone.marks.find((mark) => mark.id === "node:bank:label"))).toBe("Bank #9731;")
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:akram>bank"))).toBe("Bank #9731;, holds #9731;")
    expect(phone.marks.find((mark) => mark.id === "edge:akram>bank")?.name).toBe("holds #9731;")
    // A relation with no words is named by its ends, each with its code read once.
    const bare = stacked("").marks.find((mark) => mark.id === "edge:akram>bank")
    expect(textOf(bare)).toBe("Bank #9731;")
    expect(bare?.name).toBe("from Faheem #9731; Akram to Bank #9731;")
  })

  it("draws a relation into a boundary that opens at the top of the one under it as an arrow down to that boundary, not said", () => {
    // Inner opens where Outer does, so the relations into Inner enter the stack where Outer begins.
    const nested = modelOf('C4Context\n  Person(a, "Customer")\n  Enterprise_Boundary(outer, "Outer") {\n    System_Boundary(inner, "Inner") {\n      System(x, "Shop")\n      System(y, "Bank")\n    }\n  }\n  Rel(a, x, "Uses")\n  Rel(a, y, "Uses")\n')
    // A room narrower than a column of one element to a row, so the diagram is a stack.
    const room = Math.min(326, Math.floor(C4.type.draw({ ...nested, elementsInRow: 1 }).width) - 1)
    const phone = C4.type.draw(nested, { room })
    expect(phone.width).toBeLessThanOrEqual(room)
    expect(Picture.problems(phone)).toEqual([])
    const lines = phone.marks.filter((mark) => mark.role === "line")
    expect(lines.map((line) => [line.id, line.shape.type, line.name])).toEqual([["edge:a>x", "path", "Uses"]])
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:a>x:label"))).toBe("Uses")
    expect(boxOf(phone, "edge:a>x").y).toBeCloseTo(boxOf(phone, "node:a").y + boxOf(phone, "node:a").height)
    expect(boxOf(phone, "edge:a>x").y + boxOf(phone, "edge:a>x").height).toBeCloseTo(boxOf(phone, "frame:outer").y)
  })
})

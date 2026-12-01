import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mark as MarkNs, Picture, Problem, Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Wardley } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"
import { typeOf } from "../reading.ts"

const read = (text: string): Wardley.Model => Result.getOrThrow(Mermaid.Wardley.decode(text))

describe("wardley", () => {
  it("is registered, with its schema", () => {
    expect(typeOf("wardley").type).toBe(Wardley.type)
    expect(typeOf("wardley").Model).toBe(Wardley.Model)
  })

  it("reads values up to 1 as fractions and larger ones as percentages, and merges a name written twice", () => {
    const model = read("wardley-beta\nanchor Need [0.9, 0.5]\ncomponent Need [40.5, 60.5] (buy)\ncomponent Kettle [0.43, 0.35] label [-5, 3] (inertia)\n")
    expect(model.nodes.map((node) => [node.id, node.kind, node.visibility, node.evolution])).toEqual([["Need", "component", 40.5, 60.5], ["Kettle", "component", 43, 35]])
    expect(model.nodes[0]?.sourcing).toBe("buy")
    expect(model.nodes[1]).toMatchObject({ inertia: true, labelOffset: { x: -5, y: 3 } })
  })

  it("resolves a link to a part of a pipeline by its label, and names the part Parent_Part", () => {
    const model = read("wardley-beta\ncomponent DB [0.4, 0.6]\npipeline DB {\n component \"SQL\" [0.5]\n component \"NoSQL\" [0.7]\n}\nSQL -> NoSQL\n")
    expect(model.nodes.map((node) => node.id)).toEqual(["DB", "DB_SQL", "DB_NoSQL"])
    expect(model.links[0]).toMatchObject({ source: "DB_SQL", target: "DB_NoSQL" })
    expect(model.pipelines).toEqual([{ node: "DB", parts: ["DB_SQL", "DB_NoSQL"] }])
  })

  it("points where a text can't be read, a value is off the map, or a pipeline has no component", () => {
    const syntax = Mermaid.Wardley.decode("wardley-beta\ncomponent A [0.5\n")
    expect(Result.isFailure(syntax) && syntax.failure.problems[0]?.at?.line).toBe(2)
    const off = Mermaid.Wardley.decode("wardley-beta\n\ncomponent A [0.5, 150.0]\n")
    expect(Result.isFailure(off) && off.failure.problems[0]?.at?.line).toBe(3)
    expect(Result.isFailure(off) && off.failure.problems[0]?.what).toContain("must be between")
    const pipe = Mermaid.Wardley.decode("wardley-beta\npipeline Nothing {\n component X [0.5]\n}\n")
    expect(Result.isFailure(pipe) && pipe.failure.problems[0]?.code).toBe("semantic")
    expect(Result.isFailure(Mermaid.Wardley.decode("pie\n"))).toBe(true)
  })

  it("changes a pipeline's node to the nearest without a pipeline, and a part to the nearest pipeline part it doesn't hold", () => {
    const made = Wardley.make({
      nodes: {
        Tea: { evolution: 20, visibility: 90 },
        Teas: { evolution: 25, visibility: 85 },
        Kettle: { evolution: 40, visibility: 50 },
        Kettles: { evolution: 45, visibility: 45 },
        Kettler: { evolution: 50, visibility: 40 }
      }
    })
    const parts = new Set(["Kettle", "Kettles"])
    const base: Wardley.Model = { ...made, nodes: made.nodes.map((node) => (parts.has(node.id) ? { ...node, kind: "pipeline-component" } : node)) }
    const changes = (model: Wardley.Model, code: string) => Wardley.type.check(model).flatMap((problem) => (problem.code === code ? [problem.change] : []))
    // "Tes" is one letter off "Tea", which has a pipeline already, and off "Teas", which hasn't.
    expect(changes({ ...base, pipelines: [{ node: "Tea", parts: [] }, { node: "Tes", parts: [] }] }, "pipeline-of-nowhere")).toEqual([Problem.set("pipelines[1].node", "Teas")])
    // "Kettl" is one letter off "Kettle" and two off "Kettles", which the pipeline holds already, and one off "Kettler", a component that isn't a part.
    expect(changes({ ...base, pipelines: [{ node: "Tea", parts: ["Kettle", "Kettles", "Kettl"] }] }, "part-of-nowhere")).toEqual([undefined])
    expect(changes({ ...base, pipelines: [{ node: "Tea", parts: ["Kettles", "Kettl"] }] }, "part-of-nowhere")).toEqual([Problem.set("pipelines[0].parts[1]", "Kettle")])
  })

  it("checks what is wrong, each with its fix", () => {
    const bad: Wardley.Model = {
      ...Wardley.make({ nodes: { A: { evolution: 50, visibility: 50 }, B: { evolution: 150, visibility: 50 } } }),
      links: [{ source: "A", target: "Bee" }, { source: "A", target: "A" }],
      trends: [{ node: "Nope", evolution: 50 }],
      stages: [{ name: "One", boundary: 0.5 }, { name: "Two" }]
    }
    const codes = Wardley.type.check(bad).map((problem) => problem.code).sort()
    expect(codes).toEqual(["link-to-itself", "link-to-nowhere", "out-of-range", "stage-boundaries-some", "trend-of-nowhere"])
    for (const problem of Wardley.type.check(bad)) expect(problem.fix).not.toBe("")
    const near = Wardley.type.check(bad).find((problem) => problem.code === "link-to-nowhere")
    expect(near?.change).toEqual(Problem.set("links[0].target", "B"))
    expect(Result.isFailure(Type.render(Wardley.type, bad))).toBe(true)
  })

  it("refuses a second pipeline for one component, where Mermaid's reader keeps only the last one written", () => {
    const model = read(corpus("wardley")[10] ?? "")
    const [pipeline] = model.pipelines
    if (pipeline === undefined) throw new Error("The corpus map has a pipeline")
    const twice: Wardley.Model = { ...model, pipelines: [pipeline, { ...pipeline, parts: pipeline.parts.slice(1) }] }
    expect(Wardley.type.check(model)).toEqual([])
    expect(Wardley.type.check(twice)).toEqual([expect.objectContaining({ code: "pipeline-twice", severity: "error", path: "pipelines[1]" })])
    expect(Result.isFailure(Type.render(Wardley.type, twice))).toBe(true)
    expect(read(`${encoded(Mermaid.Wardley, model)}\n  pipeline Database {\n    component "Other DB" [0.40]\n  }\n`).pipelines).toHaveLength(1)
  })

  it("draws every part with an id, a role and a path into the model, and nothing for the checks to find", () => {
    const model = read(corpus("wardley")[18] ?? "")
    const picture = Wardley.type.draw(model)
    const ids = picture.marks.map((mark) => mark.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(["title", "node:Customer", "node:API Gateway", "link:Customer>Mobile App", "trend:API Gateway", "accelerator:Cloud Native", "deaccelerator:Legacy Data", "note:Build mobile-first experience", "annotation:1", "annotations", "stage:Custom", "axis"]))
    expect(Picture.problems(picture)).toEqual([])
    expect(Picture.marksOf(picture, ["nodes", 1]).map((mark) => mark.id)).toContain("node:Mobile App")
    const customer = picture.marks.find((mark) => mark.id === "node:Customer")
    expect(customer?.press).toBe(true)
    expect(Picture.hit(picture, MarkNs.middle(customer as MarkNs.Mark))?.id).toBe("node:Customer")
  })

  it("names a link by its ends, a trend by its component, and a stage, a note, a force and an annotation by their words or number, which a reorder keeps", () => {
    const model = read(corpus("wardley")[18] ?? "")
    const ids = (map: Wardley.Model): ReadonlyArray<string> => Wardley.type.draw(map).marks.map((mark) => mark.id).sort()
    const reversed: Wardley.Model = {
      ...model,
      links: [...model.links].reverse(),
      trends: [...model.trends].reverse(),
      annotations: [...model.annotations].reverse(),
      notes: [...model.notes].reverse(),
      accelerators: [...model.accelerators].reverse(),
      stages: ["Genesis", "Custom", "Product", "Commodity"].map((name) => ({ name }))
    }
    expect(Wardley.type.check(reversed)).toEqual([])
    expect(ids({ ...reversed, stages: [...(reversed.stages ?? [])].reverse() }).filter((id) => !id.endsWith(":line"))).toEqual(ids(reversed).filter((id) => !id.endsWith(":line")))
    expect(ids(reversed)).toEqual(ids({ ...model, stages: reversed.stages }))
    // Two notes that say the same, or two annotations of one number, are numbered in the order written.
    const [note] = model.notes
    if (note === undefined) throw new Error("The corpus map has a note")
    const twice = ids({ ...model, notes: [note, { ...note, visibility: note.visibility / 2 }], annotations: [...model.annotations, ...model.annotations.slice(0, 1)] })
    expect(twice).toEqual(expect.arrayContaining([`note:${note.text}`, `note:${note.text}#2`, "annotation:1", "annotation:1#2"]))
  })

  it("draws the usual four stages where the map names none, their words of no part, as no list holds them", () => {
    const model = read(corpus("wardley")[0] ?? "")
    expect(model.stages).toBeUndefined()
    const marks = Wardley.type.draw(model).marks
    const words = marks.filter((mark) => mark.role === "stage-label")
    expect(words.map((mark) => mark.id)).toEqual(["stage:Genesis", "stage:Custom Built", "stage:Product", "stage:Commodity"])
    expect(words.map((mark) => mark.of)).toEqual(words.map(() => []))
    // The lines between them are the order's, of the list as the Schema names it, held or left out.
    expect(marks.filter((mark) => mark.role === "stage-line").map((mark) => mark.of)).toEqual([["stages"], ["stages"], ["stages"]])
    const named = Wardley.type.draw({ ...model, stages: [{ name: "Early" }, { name: "Late" }] }).marks.filter((mark) => mark.role === "stage-label")
    expect(named.map((mark) => mark.of)).toEqual([["stages", 0], ["stages", 1]])
  })

  it("draws a pipeline's box, its parent as a square, and a part's label under it", () => {
    const picture = Wardley.type.draw(read(corpus("wardley")[10] ?? ""))
    expect(picture.marks.some((mark) => mark.id === "pipeline:Database")).toBe(true)
    expect(picture.marks.some((mark) => mark.id === "node:Database:dot" && mark.kind === "pipeline")).toBe(true)
    expect(Picture.problems(picture)).toEqual([])
  })

  it("narrows to the room it's given", () => {
    const model = read(corpus("wardley")[0] ?? "")
    const wide = Wardley.type.draw(model)
    const narrow = Wardley.type.draw(model, { room: 520 })
    expect(narrow.width).toBeLessThanOrEqual(520)
    expect(narrow.width).toBeLessThan(wide.width)
    expect(Picture.problems(narrow).filter((problem) => problem.severity === "error")).toEqual([])
  })

  it("draws the same map to the same SVG, in light and dark", () => {
    const model = read(corpus("wardley")[7] ?? "")
    const a = Svg.render(Wardley.type.draw(model), { theme: "dark" })
    expect(Svg.render(Wardley.type.draw(model), { theme: "dark" })).toBe(a)
    expect(a).toContain("Cloud Platform")
  })

  it("says itself in words, with places as percentages", () => {
    const text = Wardley.type.describe(read(corpus("wardley")[0] ?? ""))
    expect(text).toContain("# Tea Shop Value Chain")
    expect(text).toContain("- Kettle: visibility 43%, evolution 35%")
    expect(text).toContain("Cup of Tea needs Tea.")
    expect(text).toContain("Kettle is evolving towards 62%.")
  })

  it("writes every corpus model back as Mermaid that reads the same", () => {
    for (const text of corpus("wardley")) {
      const model = read(text)
      expect(read(encoded(Mermaid.Wardley, model))).toEqual(model)
    }
  })

  it("keeps links, flows, labels, quotes and a pipeline through the round trip", () => {
    const model = Wardley.make({
      title: "Round trip",
      accTitle: "Short",
      accDescr: "one\ntwo",
      showGrid: true,
      size: { width: 700, height: 500 },
      stages: [{ name: "A / one", boundary: 0.25 }, { name: "B", boundary: 1 }],
      nodes: {
        Need: { kind: "anchor", visibility: 95, evolution: 60 },
        "Quoted \"name\"": { visibility: 50.5, evolution: 33.25, sourcing: "market", inertia: true, labelOffset: { x: -10, y: 4 } },
        DB: { visibility: 40, evolution: 60 }
      },
      pipelines: { DB: { SQL: { evolution: 50 }, NoSQL: { evolution: 70, labelOffset: { x: 1, y: 2 } } } },
      links: [
        { source: "Need", target: "Quoted \"name\"", dashed: true, flow: "bidirectional", label: "backup" },
        { source: "DB_SQL", target: "DB_NoSQL", flow: "backward" },
        { source: "Need", target: "DB", flow: "forward" }
      ],
      trends: [{ node: "DB", evolution: 80 }],
      annotations: [{ number: 2, visibility: 50, evolution: 50, text: "second" }, { number: 1, visibility: 60, evolution: 20, text: "first" }],
      annotationsAt: { visibility: 10, evolution: 90 },
      notes: [{ text: "A \"note\"", visibility: 30, evolution: 40 }],
      accelerators: [{ name: "Cloud", visibility: 20, evolution: 80 }],
      deaccelerators: [{ name: "Legacy", visibility: 15, evolution: 75 }]
    })
    expect(Type.problems(Wardley.type, model).filter((problem) => problem.severity === "error")).toEqual([])
    expect(read(encoded(Mermaid.Wardley, model))).toEqual(model)
  })

  it("makes a model only from ids it has", () => {
    Wardley.make({
      nodes: { A: { visibility: 1, evolution: 1 } },
      // @ts-expect-error a link to an id the nodes don't have doesn't compile
      links: [{ source: "A", target: "B" }]
    })
    Wardley.make({
      nodes: { A: { visibility: 1, evolution: 1 } },
      // @ts-expect-error a trend of an id the nodes don't have doesn't compile
      trends: [{ node: "Z", evolution: 5 }]
    })
    expect(Wardley.make({ nodes: { A: { visibility: 1, evolution: 1 } }, pipelines: { A: { P: { evolution: 2 } } }, links: [{ source: "A", target: "A_P" }] }).nodes.map((node) => node.id)).toEqual(["A", "A_P"])
  })

  it("decodes through its schema", () => {
    const model = read(corpus("wardley")[0] ?? "")
    expect(Result.isSuccess(Schema.decodeUnknownResult(Wardley.Model)(model))).toBe(true)
    expect(Result.isFailure(Schema.decodeUnknownResult(Wardley.Model)({ ...model, nodes: [{ id: "x" }] }))).toBe(true)
  })
})

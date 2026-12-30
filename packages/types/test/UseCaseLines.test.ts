/**
 * A use case diagram's statements: what each Mermaid line makes of an actor, a use case, a system round them, JSON data
 * and the relations between them, and how each is written back.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { UseCaseDiagram } from "@effect-diagram/types/types/usecase"
import { mermaid } from "@effect-diagram/types/types/usecase/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(UseCaseDiagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines } = TestDiagram.Asserts

type Relationship = UseCaseDiagram["relationships"][number]
type Actor = NonNullable<UseCaseDiagram["actors"]>[number]
type UseCase = UseCaseDiagram["useCases"][number]
const said = (text: string) => Array.map(read(`usecase-beta\n${text}`).problems, (p) => [p.code, p.message])

describe("a relation in Mermaid's usecase-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, relation: Omit<Relationship, "from" | "to">, written?: string]> = [
    ["a --> b", {}],
    ["a -- b", { head: "none" }],
    ["a --o b", { head: "circle" }],
    ["a --x b", { head: "cross" }],
    ["a <-- b", { tail: "arrow", head: "none" }],
    ["a <--> b", { tail: "arrow" }],
    ["a o--o b", { tail: "circle", head: "circle" }],
    ["a x--> b", { tail: "cross" }],
    ["a ---> b", { length: 2 }],
    ["a ----> b", { length: 3 }],
    ["a --- b", { head: "none", length: 2 }],
    ["a --|> b", { type: "generalization" }],
    ["a ---|> b", { type: "generalization", length: 2 }],
    ["a ..> : include b", { type: "include" }],
    ["a ..> : extend b", { type: "extend" }],
    ["a -- \"may\" --> b", { label: "may" }],
    ["a -- may do --> b", { label: "may do" }, "a -- \"may do\" --> b"],
    ["a -- \"may\" ---> b", { label: "may", length: 2 }],
    ["a -- \"may\" -- b", { label: "may", head: "none" }],
    ["a l1@--> b", { id: "l1" }],
    ["a l1@..> : include b", { id: "l1", type: "include" }]
  ]
  for (const [line, relation, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: UseCaseDiagram = {
        useCases: [{ id: "a" }, { id: "b" }],
        relationships: [{ from: "a", to: "b", ...relation }]
      }
      expect(read(`usecase-beta\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["usecase-beta", "a", "b", written], []])
    })
  }
})

describe("an actor in Mermaid's usecase-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, actor: Actor, written?: string]> = [
    ["actor a", { id: "a" }],
    ["actor a(\"Ann\")", { id: "a", label: "Ann" }],
    ["actor a(Ann Lee)", { id: "a", label: "Ann Lee" }, "actor a(\"Ann Lee\")"],
    ["actor a(\"a\")", { id: "a" }, "actor a"],
    ["actor a[\"Ann\"]", { id: "a", label: "Ann" }, "actor a(\"Ann\")"],
    ["actor a@{ type: hollow }", { id: "a", kind: "hollow" }],
    ["actor a@{ type: awesome }", { id: "a", kind: "awesome" }],
    ["actor a@{ business: true }", { id: "a", business: true }],
    ["actor a@{ business: false }", { id: "a" }, "actor a"],
    ["actor a@{ icon: \"fa:user\" }", { id: "a", icon: "fa:user" }],
    ["actor a <<Person>>", { id: "a", stereotype: "Person" }],
    ["actor a <<>>", { id: "a" }, "actor a"]
  ]
  for (const [line, actor, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: UseCaseDiagram = { actors: [actor], useCases: [], relationships: [] }
      expect(read(`usecase-beta\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["usecase-beta", written], []])
    })
  }

  it("that a relation named before is an actor after all, and is no rectangle", () => {
    const { model } = read("usecase-beta\na[\"Ann\"] \na --> b\nactor a@{ type: hollow }")
    expect([model?.actors, model?.useCases]).toEqual([[{ id: "a", label: "Ann", kind: "hollow" }], [{ id: "b" }]])
  })

  it("that a later line names alone stays an actor, and takes what that line says", () => {
    const { model } = read("usecase-beta\nactor a\na(\"Ann\")")
    expect([model?.actors, model?.useCases]).toEqual([[{ id: "a", label: "Ann" }], []])
  })

  it("loses a type it cannot have, and says so", () => {
    expect(said("actor a@{ type: package }")).toEqual([["lossy", "type: package on a is not kept"]])
    expect(said("actor a@{ colour: red }")).toEqual([["lossy", "colour: red on a is not kept"]])
    expect(said("a@{ type: hollow }")).toEqual([["lossy", "type: hollow on a is not kept"]])
  })
})

describe("a use case in Mermaid's usecase-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, useCase: UseCase, written?: string]> = [
    ["a", { id: "a" }],
    ["a(\"Buy it\")", { id: "a", label: "Buy it" }],
    ["a[\"Buy it\"]", { id: "a", label: "Buy it", shape: "rect" }],
    ["a[\"a\"]", { id: "a", shape: "rect" }],
    ["a@{ business: true }", { id: "a", business: true }],
    ["a(\"Buy it\")@{ business: true } <<Core>>", { id: "a", label: "Buy it", business: true, stereotype: "Core" }],
    ["\"Buy it\"", { id: "Buy_it", label: "Buy it" }, "Buy_it(\"Buy it\")"]
  ]
  for (const [line, useCase, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: UseCaseDiagram = { useCases: [useCase], relationships: [] }
      expect(read(`usecase-beta\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["usecase-beta", written], []])
    })
  }

  it("whose id is a word of Mermaid's is written in quotes, which can have no label: an error says so", () => {
    const quoted = write({ useCases: [{ id: "note" }], relationships: [] })
    expect([lines(quoted.text), quoted.problems]).toEqual([["usecase-beta", "\"note\""], []])
    const both = write({ useCases: [{ id: "note", label: "Note it" }], relationships: [] })
    expect(Array.map(both.problems, (p) => p.severity)).toContain("error")
  })
})

describe("a system in Mermaid's usecase-beta", () => {
  it("holds the use cases and the actors its lines make, up to its end", () => {
    const text = "systemBoundary s[\"Shop\"]\na\nactor b\nend\nc"
    const { model, problems } = read(`usecase-beta\n${text}`)
    expect(problems).toEqual([])
    // What no system holds comes first, as it is written.
    expect(model).toEqual({
      actors: [{ id: "b", boundary: "s" }],
      useCases: [{ id: "c" }, { id: "a", boundary: "s" }],
      boundaries: [{ id: "s", label: "Shop" }],
      relationships: []
    })
    expect(model && read(write(model).text)).toEqual({ model, problems: [] })
  })

  it("takes in an actor made before it that a line in it names, unless another system holds it", () => {
    const { model } = read("usecase-beta\nactor b\nsystemBoundary s\nb\nend\nsystemBoundary t\nb\nend")
    expect(model?.actors).toEqual([{ id: "b", boundary: "s" }])
  })

  it("may be a package, and nothing else", () => {
    const of = (type: string) => read(`usecase-beta\nsystemBoundary s@{ type: ${type} }\na\nend`)
    expect(of("package")).toMatchObject({ model: { boundaries: [{ id: "s", kind: "package" }] }, problems: [] })
    expect(Array.map(of("hollow").problems, (p) => p.message)).toEqual(["type: hollow on s is not kept"])
  })
})

describe("data and notes in Mermaid's usecase-beta", () => {
  it("data is a JSON object, and a relation that named it before makes no use case of it", () => {
    const { model, problems } = read("usecase-beta\na --> d\njson d@{ \"n\": 1, \"deep\": { \"on\": [true, null] } }")
    expect(problems).toEqual([])
    expect([model?.useCases, model?.data]).toEqual([[{ id: "a" }], [{
      id: "d",
      json: { n: 1, deep: { on: [true, null] } }
    }]])
    expect(model && read(write(model).text)).toEqual({ model, problems: [] })
  })

  it("data that is no JSON is an error at its line", () => {
    const { model, problems } = read("usecase-beta\na\njson d@{ n: 1 }")
    expect(model).toBe(undefined)
    expect(Array.map(problems, (p) => [p.code, p.span?.line, p.message])).toEqual([
      ["syntax", 3, "line 3: expected a JSON object after d@"]
    ])
  })

  it("a note is for a part, made before it or after, and for none when there is none", () => {
    const { model } = read("usecase-beta\nactor a\nnote for a \"one\"\nnote for b \"two\"\nnote for c \"three\"\nb")
    expect(model?.notes).toEqual([
      { id: "note0", text: "one", for: "a" },
      { id: "note1", text: "two", for: "b" },
      { id: "note2", text: "three" }
    ])
  })
})

describe("a use case diagram's alt text", () => {
  it("counts actors, use cases and relations, and names the use cases", () => {
    const model: UseCaseDiagram = {
      actors: [{ id: "x" }],
      useCases: [{ id: "a", label: "Buy" }, { id: "b" }],
      relationships: [{ from: "x", to: "a" }]
    }
    expect(Diagram.describe(UseCaseDiagram, model)).toBe(
      "A use case diagram of 1 actor, 2 use cases and 1 relationship: Buy; b."
    )
  })
})

layer(Testing.TestTextMetrics.layer())("a use case diagram drawn", (it) => {
  const draw = (model: UseCaseDiagram) =>
    Effect.map(td.drawing().succeedEffect(model, { width: 1440 }), ({ scene }) => scene)
  /** All the words of a part, line by line. */
  const words = (scene: Effect.Success<ReturnType<typeof draw>>, part: string) =>
    Array.flatMap(scene.marks, (m) => (isText(m) && m.part === part ? m.lines : []))

  const relations: ReadonlyArray<readonly [name: string, more: Partial<Relationship>, says: ReadonlyArray<string>]> = [
    ["an include says so", { type: "include" }, ["«include»"]],
    ["an extend says so, before its label", { type: "extend", label: "if late" }, ["«extend» if late"]],
    ["an association says its label alone", { label: "uses" }, ["uses"]],
    ["a generalization says nothing", { type: "generalization" }, []]
  ]
  for (const [name, more, says] of relations) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const scene = yield* draw({
          useCases: [{ id: "a" }, { id: "b" }],
          relationships: [{ from: "a", to: "b", id: "r", ...more }]
        })
        expect(words(scene, "relationships/r")).toEqual(says)
      }))
  }

  it.effect("only includes and extends are dotted", () =>
    Effect.gen(function*() {
      const types = ["include", "extend", "generalization"] as const
      const scene = yield* draw({
        useCases: [{ id: "a" }, { id: "b" }],
        relationships: [
          { id: "plain", from: "a", to: "b" },
          ...Array.map(types, (type) => ({ id: type, from: "a", to: "b", type }))
        ]
      })
      const dashed = Array.flatMap(
        scene.marks,
        (
          m
        ) => (m.id === m.part && String.startsWith("relationships/")(m.id) && m.paint?.dash !== undefined ? [m.id] : [])
      )
      expect(dashed).toEqual(["relationships/include", "relationships/extend"])
    }))

  it.effect("a generalization's head is hollow, and an association's is not", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        useCases: [{ id: "a" }, { id: "b" }],
        relationships: [{ id: "plain", from: "a", to: "b" }, { id: "is", from: "a", to: "b", type: "generalization" }]
      })
      const paint = (id: string) => Array.filter(scene.marks, (m) => m.id === `relationships/${id}#head0`)[0]?.paint
      expect(paint("plain")?.fill).toBeDefined()
      expect(paint("is")?.stroke).toEqual(paint("plain")?.fill)
      expect(paint("is")?.fill).not.toEqual(paint("plain")?.fill)
    }))

  it.effect("a stereotype stands in guillemets over the name, for an actor and a use case", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        actors: [{ id: "x", label: "Ann", stereotype: "Person" }, { id: "y" }],
        useCases: [{ id: "a", stereotype: "Core" }],
        relationships: [{ from: "x", to: "a" }, { from: "y", to: "a" }]
      })
      expect([words(scene, "actors/x"), words(scene, "actors/y"), words(scene, "useCases/a")]).toEqual([
        ["«Person»", "Ann"],
        ["y"],
        ["«Core»", "a"]
      ])
    }))

  it.effect("data shows its keys and values: text bare at the top, quoted inside", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        useCases: [{ id: "a" }],
        data: [{ id: "d", json: { name: "Ann", list: [1, "two"], deep: { on: true, s: "x" }, none: null } }, {
          id: "e",
          json: {}
        }],
        relationships: [{ from: "a", to: "d" }, { from: "a", to: "e" }]
      })
      const said = Array.join(words(scene, "data/d"), " ")
      for (const value of ["Ann", "[1, \"two\"]", "{ \"on\": true, \"s\": \"x\" }", "null"]) {
        expect(said).toContain(value)
      }
      expect(said).not.toContain("\"Ann\"")
      expect(words(scene, "data/e")).toEqual(["e"])
    }))

  it.effect("runs left to right when there is room", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        actors: [{ id: "x" }],
        useCases: [{ id: "a" }],
        relationships: [{ from: "x", to: "a" }]
      })
      const actor = box(scene, "actors/x")
      const use = box(scene, "useCases/a")
      expect(actor.x + actor.width).toBeLessThan(use.x)
    }))
})

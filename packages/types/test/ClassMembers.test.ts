/**
 * A class diagram's statements: what each Mermaid line leaves in the model (classes, their members, relations and
 * namespaces) and how each is written back; and the words a class is drawn with, attributes over methods.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { ClassDiagram } from "@effect-diagram/types/types/class"
import { mermaid } from "@effect-diagram/types/types/class/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(ClassDiagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts
const said = (text: string) => Array.map(read(`classDiagram\n${text}`).problems, (p) => [p.code, p.severity, p.message])

type Relation = ClassDiagram["relations"][number]
const ab = [{ id: "A" }, { id: "B" }]

describe("a relation in Mermaid's classDiagram", () => {
  const cases: ReadonlyArray<readonly [line: string, relation: Omit<Relation, "from" | "to">]> = [
    ["A -- B", {}],
    ["A --> B", { head: "arrow" }],
    ["A <-- B", { tail: "arrow" }],
    ["A <|-- B", { tail: "triangle" }],
    ["A --|> B", { head: "triangle" }],
    ["A o-- B", { tail: "diamond" }],
    ["A --o B", { head: "diamond" }],
    ["A *-- B", { tail: "filled-diamond" }],
    ["A --* B", { head: "filled-diamond" }],
    ["A <|--* B", { tail: "triangle", head: "filled-diamond" }],
    ["A .. B", { line: "dashed" }],
    ["A ..> B", { line: "dashed", head: "arrow" }],
    ["A ..|> B", { line: "dashed", head: "triangle" }],
    ["A --> B : owns: all", { head: "arrow", label: "owns: all" }],
    ["A \"1\" --> \"0..*\" B : owns", { head: "arrow", fromLabel: "1", toLabel: "0..*", label: "owns" }],
    ["A \"1\" -- B", { fromLabel: "1" }],
    ["A -- \"many\" B", { toLabel: "many" }]
  ]
  for (const [line, relation] of cases) {
    it(`${line} is read as it says, and written the same`, () => {
      const model: ClassDiagram = { classes: ab, relations: [{ from: "A", to: "B", ...relation }] }
      expect(read(`classDiagram\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["classDiagram", "class A", "class B", line], []])
    })
  }

  it("to an interface's circle makes a circle of its own each time, after the classes", () => {
    const { model, problems } = read("classDiagram\nA --() Shape\nShape ()-- B : has")
    expect(problems).toEqual([])
    expect(model).toEqual({
      classes: [
        { id: "A" },
        { id: "B" },
        { id: "interface0", label: "Shape", kind: "lollipop" },
        { id: "interface1", label: "Shape", kind: "lollipop" }
      ],
      relations: [{ from: "A", to: "interface0" }, { from: "interface1", to: "B", label: "has" }]
    })
    if (model === undefined) return
    const written = write(model)
    expect([Array.sort(lines(written.text).slice(3), Order.String), written.problems]).toEqual([
      ["A --() Shape", "Shape ()-- B : has"],
      []
    ])
  })
})

describe("a class in Mermaid's classDiagram", () => {
  const cases: ReadonlyArray<readonly [text: string, one: ClassDiagram["classes"][number]]> = [
    ["class A", { id: "A" }],
    ["class A[\"The first\"]", { id: "A", label: "The first" }],
    ["class A~T~", { id: "A", generic: "T" }],
    ["class A~List~int~~", { id: "A", generic: "List~int~" }],
    ["class `The first!`", { id: "The_first", label: "The first!" }],
    ["class A-b", { id: "A-b" }],
    ["class A:::hot", { id: "A", class: "hot" }],
    ["class A {\n+int age\n+run() bool\n}", { id: "A", members: ["+int age", "+run() bool"] }],
    ["class A {\n<<interface>>\n+run()\n}", { id: "A", annotations: ["interface"], members: ["+run()"] }],
    ["class A\nA : +int age\nA : run()", { id: "A", members: ["+int age", "run()"] }],
    ["class A\nA : <<interface>>", { id: "A", annotations: ["interface"] }],
    ["class A\n<<interface>> A\n<<service>> A", { id: "A", annotations: ["interface", "service"] }],
    ["class A\nclick A href \"https://x.org\"", { id: "A", link: "https://x.org" }],
    ["class A\nlink A \"https://x.org\"", { id: "A", link: "https://x.org" }]
  ]
  for (const [text, one] of cases) {
    it(`${JSON.stringify(text)} is read as it says`, () => {
      expect(read(`classDiagram\n${text}`)).toEqual({ model: { classes: [one], relations: [] }, problems: [] })
    })
  }

  it("says what a click has that is not kept", () => {
    expect(said("class A\nclick A href \"/x\" \"A tip\"")).toEqual([
      ["lossy", "info", "the link's tooltip or target is not kept: \"A tip\""]
    ])
    expect(said("class A\ncallback A \"run\"")).toEqual([["lossy", "info", "the callback on A \"run\" is not kept"]])
  })
})

describe("a class diagram written as Mermaid", () => {
  const texts: ReadonlyArray<readonly [name: string, text: ReadonlyArray<string>]> = [
    ["a class's name, type and words", ["class A~T~[\"The first\"]"]],
    ["its annotations, then its members, in a block", ["class A {", "<<interface>>", "+int age", "+run() bool", "}"]],
    ["a namespace round its classes", ["class A", "namespace N[\"The N\"] {", "class B", "}"]],
    ["a namespace in another", ["namespace N {", "class A", "namespace M {", "class B", "}", "}"]],
    ["notes, of a class and of none", ["class A", "note for A \"one\"", "note \"two\""]],
    ["a link", ["class A", "click A href \"https://x.org\""]],
    ["a way", ["direction RL", "class A"]],
    ["a class named by a word of the grammar in backticks", ["class `class`", "class `style`"]]
  ]
  for (const [name, text] of texts) {
    it(`writes ${name} as they are read`, () => {
      const all = ["classDiagram", ...text]
      const { model, problems } = read(Array.join(all, "\n"))
      expect(problems).toEqual([])
      if (model === undefined) return expect.fail("a model")
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([all, []])
    })
  }

  it("cannot name a class by a word that starts another line", () => {
    const errors = (id: string) =>
      Array.length(Array.filter(write({ classes: [{ id }], relations: [] }).problems, (p) => p.severity === "error"))
    expect(Array.map(["click", "note", "cssClass"], (id) => errors(id) > 0)).toEqual([true, true, true])
    expect(Array.map(["clicks", "noted", "class"], errors)).toEqual([0, 0, 0])
  })
})

layer(Testing.TestTextMetrics.layer())("a class's box", (it) => {
  /** The words of a class's box, from its top down. */
  const words = (one: ClassDiagram["classes"][number]) =>
    Effect.map(td.drawing().succeedEffect({ classes: [one], relations: [] }, { width: 1440 }), ({ scene }) => {
      const own = Array.filter(Array.filter(scene.marks, isText), (m) => m.part === `classes/${one.id}`)
      const down = Array.sortWith(own, (m) => m.y, Order.Number)
      return Array.flatMap(down, (m) => m.lines)
    })

  it.effect("has its annotations over its name, then its attributes, then its methods, each in their order", () =>
    Effect.gen(function*() {
      expect(
        yield* words({
          id: "A",
          label: "Shape",
          generic: "T",
          annotations: ["interface", "service"],
          members: ["+area() int", "+List~int~ points", "+move(by) void", "-name"]
        })
      ).toEqual(["«interface»", "«service»", "Shape<T>", "+List<int> points", "-name", "+area() int", "+move(by) void"])
    }))

  it.effect("has its id where it has no name", () =>
    Effect.gen(function*() {
      expect(yield* words({ id: "A", members: ["x"] })).toEqual(["A", "x"])
    }))
})

layer(Testing.TestTextMetrics.layer())("a class's relation", (it) => {
  it.effect("is dashed when it says so, and has at each end the mark it names: a triangle hollow, a filled diamond not", () =>
    Effect.gen(function*() {
      const { scene } = yield* td.drawing().succeedEffect({
        classes: [{ id: "A" }, { id: "B" }],
        relations: [
          { from: "A", to: "B", line: "dashed", head: "triangle", tail: "filled-diamond" },
          { from: "B", to: "A" }
        ]
      }, { width: 1440 })
      const paint = (id: string) => Array.filter(scene.marks, (m) => m.id === `relations/${id}`)[0]?.paint
      expect([paint("A->B")?.dash !== undefined, paint("B->A")?.dash !== undefined]).toEqual([true, false])
      const ink = paint("A->B")?.stroke
      expect(paint("A->B#tail0")?.fill).toEqual(ink)
      expect(paint("A->B#head0")?.stroke).toEqual(ink)
      expect(paint("A->B#head0")?.fill).not.toEqual(ink)
      expect([paint("B->A#head0"), paint("B->A#tail0")]).toEqual([undefined, undefined])
    }))
})

it("a class diagram read aloud counts its classes and relations", () => {
  expect(Diagram.describe(ClassDiagram, {
    classes: [{ id: "A", label: "Shape", namespace: "N" }, { id: "B" }],
    relations: [{ from: "A", to: "B" }],
    namespaces: [{ id: "N" }]
  })).toBe("A class diagram of 2 classes and 1 relation: Shape; B.")
})

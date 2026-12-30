/**
 * A state diagram's statements: what each Mermaid line leaves in the model, which state holds which, and how each is
 * written back. A text of lines as the library writes them reads and is written the same, line for line.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { StateDiagram } from "@effect-diagram/types/types/state"
import { mermaid } from "@effect-diagram/types/types/state/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(StateDiagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

const said = (text: string) =>
  Array.map(read(`stateDiagram-v2\n${text}`).problems, (p) => [p.code, p.severity, p.message])

describe("a state in Mermaid's stateDiagram", () => {
  const cases: ReadonlyArray<readonly [text: string, state: StateDiagram["states"][number]]> = [
    ["Still", { id: "Still" }],
    ["Still : It waits", { id: "Still", label: "It waits" }],
    ["Still : It waits\nStill : long\nStill : and longer", {
      id: "Still",
      label: "It waits",
      details: ["long", "and longer"]
    }],
    ["Still :", { id: "Still" }],
    ["Still:::hot", { id: "Still", class: "hot" }],
    ["Still:::hot : It waits", { id: "Still", class: "hot", label: "It waits" }],
    ["state Still", { id: "Still" }],
    ["state \"It waits\" as Still", { id: "Still", label: "It waits" }],
    ["state \"It waits\" as Still\nStill : long", { id: "Still", label: "It waits", details: ["long"] }],
    ["state Still <<fork>>", { id: "Still", kind: "fork" }],
    ["state Still <<JOIN>>", { id: "Still", kind: "join" }],
    ["state Still [[choice]]", { id: "Still", kind: "choice" }],
    ["state Still <<other>>", { id: "Still" }],
    ["Still\nstate Still <<fork>>", { id: "Still" }],
    ["Still\nclick Still \"https://x.org\"", { id: "Still", link: "https://x.org" }],
    ["Still\nclick Still href \"https://x.org\"", { id: "Still", link: "https://x.org" }]
  ]
  for (const [text, state] of cases) {
    it(`${JSON.stringify(text)} is read as it says`, () => {
      expect(read(`stateDiagram-v2\n${text}`)).toEqual({ model: { states: [state], transitions: [] }, problems: [] })
    })
  }

  const lost: ReadonlyArray<readonly [text: string, message: string]> = [
    ["Still\nclick Still \"/x\" \"A tip\"", "the click's tooltip or target is not kept"],
    ["Still\nclick Still call run()", "the callback on Still call run() is not kept"],
    ["hide empty description", "hide empty description is not kept"],
    ["scale 350 width", "scale 350 width is not kept"]
  ]
  for (const [text, message] of lost) {
    it(`says ${message}`, () => {
      expect(said(text)).toEqual([["lossy", "info", message]])
    })
  }

  it("says a divider that stands in no state", () => {
    expect(said("a\n--\nb")).toEqual([
      ["syntax", "error", expect.stringContaining("-- divides a state's block, and none is open")]
    ])
  })
})

describe("a move in Mermaid's stateDiagram", () => {
  const moves = (text: string) => read(`stateDiagram-v2\n${text}`).model?.transitions

  it("goes from one state to another, its words after a colon", () => {
    expect(moves("a --> b\nb-->a : go: now\nb --> b :")).toEqual([
      { from: "a", to: "b" },
      { from: "b", to: "a", label: "go: now" },
      { from: "b", to: "b" }
    ])
  })

  it("starts and ends at one point of its scope each, however many moves do", () => {
    const { model } = read("stateDiagram-v2\n[*] --> a\n[*] --> b\na --> [*]\nb --> [*]\nstate b {\n[*] --> c\n}")
    expect(Array.map(Array.filter(model?.states ?? [], (s) => s.kind !== undefined), (s) => [s.id, s.kind, s.parent]))
      .toEqual(
        expect.arrayContaining([
          ["root_start", "start", undefined],
          ["root_end", "end", undefined],
          ["b_start", "start", "b"]
        ])
      )
    expect(model?.states).toHaveLength(6)
    expect(model?.transitions).toEqual(expect.arrayContaining([
      { from: "root_start", to: "a" },
      { from: "root_start", to: "b" },
      { from: "a", to: "root_end" },
      { from: "b", to: "root_end" },
      { from: "b_start", to: "c" }
    ]))
  })

  it("gives each of its ends the classes named there", () => {
    expect(read("stateDiagram-v2\na:::hot --> b:::cold : go").model?.states).toEqual([
      { id: "a", class: "hot" },
      { id: "b", class: "cold" }
    ])
  })
})

describe("a state that holds others", () => {
  const parents = (text: string) =>
    Array.sort(
      Array.map(read(`stateDiagram-v2\n${text}`).model?.states ?? [], (s) => `${s.id} in ${s.parent ?? "none"}`),
      Order.String
    )

  const cases: ReadonlyArray<readonly [name: string, text: string, states: ReadonlyArray<string>]> = [
    ["holds the states its lines name", "state A {\na --> b\nc\n}\nd", [
      "A in none",
      "a in A",
      "b in A",
      "c in A",
      "d in none"
    ]],
    ["takes a state named before it", "a --> b\nstate A {\na\n}", ["A in none", "a in A", "b in none"]],
    ["loses a state that a later one names", "state A {\na\n}\nstate B {\na\n}", ["A in none", "B in none", "a in B"]],
    ["keeps a state that a line outside names again", "state A {\na\n}\na --> b", ["A in none", "a in A", "b in none"]],
    ["may be in another", "state A {\nstate B {\na\n}\n}", ["A in none", "B in A", "a in B"]],
    ["has no region for a divider with nothing after it", "state A {\na\n--\n}", [
      "A in none",
      "a in divider-id-1",
      "divider-id-1 in A"
    ]],
    ["has a region for each part between its dividers", "state A {\na\n--\nb --> c\n--\nd\n}", [
      "A in none",
      "a in divider-id-1",
      "b in divider-id-2",
      "c in divider-id-2",
      "d in divider-id-3",
      "divider-id-1 in A",
      "divider-id-2 in A",
      "divider-id-3 in A"
    ]]
  ]
  for (const [name, text, states] of cases) {
    it(name, () => {
      expect(parents(text)).toEqual(Array.sort(states, Order.String))
    })
  }

  it("has its own way where it is not the one around it, down unless it says", () => {
    const ways = (text: string) => read(`stateDiagram-v2\n${text}`).model?.layout
    const group = (group: string, direction: string) => ({ _tag: "Group", group, direction })
    expect(ways("state A {\na\n}")).toBe(undefined)
    expect(ways("state A {\ndirection LR\na\n}")).toEqual({ rules: [group("A", "LR")] })
    expect(ways("direction TD\nstate A {\ndirection TB\na\n}")).toEqual({ direction: "TB" })
    expect(ways("direction LR\nstate A {\ndirection LR\na\n}")).toEqual({ direction: "LR" })
    expect(ways("direction LR\nstate A {\na\n}")).toEqual({ direction: "LR", rules: [group("A", "TB")] })
  })
})

describe("a state diagram written as Mermaid", () => {
  const texts: ReadonlyArray<readonly [name: string, text: ReadonlyArray<string>]> = [
    ["states and what is under them", ["state a", "a : It waits", "a : long", "b"]],
    ["kinds", ["state a <<fork>>", "state b <<join>>", "state c <<choice>>"]],
    ["moves and their words", ["a", "b", "a --> b", "b --> a : go: now"]],
    ["points", ["a", "[*] --> a", "a --> [*] : done"]],
    ["a state in another, with its name and a way of its own", [
      "b",
      "state \"The first\" as A {",
      "direction LR",
      "a",
      "[*] --> a",
      "}",
      "A --> b"
    ]],
    ["a move from a state in one to a state outside, at the top", ["b", "state A {", "a", "}", "a --> b"]],
    ["regions", ["state A {", "a", "--", "b", "c", "b --> c", "--", "d", "}"]],
    ["one region", ["state A {", "a", "--", "}"]],
    ["the way at the top", ["direction LR", "a"]],
    ["a state named by a word of the grammar", ["state style", "state default"]],
    ["a link", ["a", "click a href \"https://x.org\""]]
  ]
  for (const [name, text] of texts) {
    it(`writes ${name} as they are read`, () => {
      const all = ["stateDiagram-v2", ...text]
      const { model, problems } = read(Array.join(all, "\n"))
      expect(problems).toEqual([])
      if (model === undefined) return expect.fail("a model")
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([all, []])
    })
  }

  it("writes a note of a line on its own line, one of several as a block, and one of no state by its id", () => {
    const model: StateDiagram = {
      states: [{ id: "a" }],
      transitions: [],
      notes: [
        { id: "note0", for: "a", side: "left", text: "one" },
        { id: "note1", for: "a", side: "right", text: "two\nlines" },
        { id: "N1", text: "free" }
      ]
    }
    const { problems, text } = write(model)
    expect(problems).toEqual([])
    expect(lines(text)).toEqual([
      "stateDiagram-v2",
      "note left of a : one",
      "note right of a",
      "two",
      "lines",
      "end note",
      "note \"free\" as N1",
      "a"
    ])
    expect(read(text).model).toEqual(model)
  })

  const names: ReadonlyArray<readonly [id: string, reads: boolean]> = [
    ["noted", true],
    ["end", true],
    ["note", false],
    ["scale", false],
    ["a-b", false]
  ]
  for (const [id, reads] of names) {
    it(`${reads ? "can" : "cannot"} write a state by the name ${id}`, () => {
      const { problems } = write({ states: [{ id }], transitions: [] })
      const errors = Array.map(Array.filter(problems, (p) => p.severity === "error"), (p) => p.message)
      if (reads) expect(errors).toEqual([])
      else expect(errors).toContain(`Mermaid reads no id ${id} in states`)
    })
  }
})

it("a state diagram reads as many moves as it has states joined in a chain, each once and in order", () => {
  // With its states, just within the 2,000 parts a document may hold.
  const n = 999
  const chain = Array.join(["stateDiagram-v2", ...Array.makeBy(n, (i) => `S${i} --> S${i + 1}`)], "\n")
  const { model } = td.reading().all(chain)
  expect(model?.states).toHaveLength(n + 1)
  expect(model?.transitions).toEqual(Array.makeBy(n, (i) => ({ from: `S${i}`, to: `S${i + 1}` })))
})

layer(Testing.TestTextMetrics.layer())("a state diagram's drawing", (it) => {
  it.effect("writes a state's words, and none in a point, a choice, a fork or a region", () =>
    Effect.gen(function*() {
      const text = "stateDiagram-v2\n[*] --> a\na : It waits\na : long\nstate c <<choice>>\nstate f <<fork>>\n" +
        "a --> c\nc --> f\nstate \"The first\" as A {\nb\n--\nd\n}\nf --> A\nA --> [*]"
      const model = read(text).model
      if (model === undefined) return expect.fail("a model")
      const { scene } = yield* td.drawing().succeedEffect(model, { width: 1440 })
      const texts = Array.filter(scene.marks, isText)
      const words = Array.flatMap(
        texts,
        ({ lines, part }) =>
          part !== undefined && String.startsWith("states/")(part) ? [`${part}: ${Array.join(lines, " ")}`] : []
      )
      expect(Array.sort(words, Order.String)).toEqual([
        "states/A: The first",
        "states/a: It waits",
        "states/a: long",
        "states/b: b",
        "states/d: d"
      ])
    }))
})

it("a state diagram read aloud names its states and not its points", () => {
  expect(Diagram.describe(StateDiagram, {
    title: "Tea",
    states: [{ id: "root_start", kind: "start" }, { id: "a", label: "Boil" }, { id: "b" }],
    transitions: [{ from: "root_start", to: "a" }, { from: "a", to: "b" }]
  })).toMatch(/^Tea: a state diagram of \d states and 2 transitions: Boil; b\.$/)
})

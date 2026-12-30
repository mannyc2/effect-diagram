/**
 * An event model's frames: how Mermaid writes them, their data, notes and specifications; which lane each stands in;
 * and which frames an arrow runs from into each.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { EventModeling } from "@effect-diagram/types/types/eventmodeling"
import { mermaid } from "@effect-diagram/types/types/eventmodeling/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(EventModeling, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines } = TestDiagram.Asserts

type Frame = EventModeling["frames"][number]
const ui: Frame = { id: "01", kind: "ui", entity: "Cart" }
const added: Frame = { id: "02", kind: "event", entity: "Added" }

describe("a frame in Mermaid's eventmodeling", () => {
  const cases: ReadonlyArray<readonly [line: string, frame: Omit<Frame, "id">, written?: string]> = [
    ["tf 03 ui Cart", { kind: "ui", entity: "Cart" }],
    ["tf 03 pcr Mailer", { kind: "processor", entity: "Mailer" }],
    ["tf 03 processor Mailer", { kind: "processor", entity: "Mailer" }, "tf 03 pcr Mailer"],
    ["tf 03 cmd Add", { kind: "command", entity: "Add" }],
    ["tf 03 command Add", { kind: "command", entity: "Add" }, "tf 03 cmd Add"],
    ["tf 03 rmo Items", { kind: "readmodel", entity: "Items" }],
    ["tf 03 readmodel Items", { kind: "readmodel", entity: "Items" }, "tf 03 rmo Items"],
    ["tf 03 evt Cart.Added", { kind: "event", entity: "Cart.Added" }],
    ["timeframe 03 event Added", { kind: "event", entity: "Added" }, "tf 03 evt Added"],
    ["rf 03 evt Added", { kind: "event", entity: "Added", reset: true }],
    ["resetframe 03 evt Added", { kind: "event", entity: "Added", reset: true }, "rf 03 evt Added"],
    ["tf 03 cmd Add ->> 01", { kind: "command", entity: "Add", sources: ["01"] }],
    ["tf 03 cmd Add ->> 01 ->> 02", { kind: "command", entity: "Add", sources: ["01", "02"] }],
    ["tf 03 cmd Add { a: 1 }", { kind: "command", entity: "Add", data: "a: 1" }],
    ["tf 03 cmd Add `json` { a: 1 }", { kind: "command", entity: "Add", dataType: "json", data: "a: 1" }],
    ["tf 03 cmd Add \"a: 1\"", { kind: "command", entity: "Add", data: "a: 1" }, "tf 03 cmd Add { a: 1 }"],
    ["tf 03 cmd Add 'a: 1'", { kind: "command", entity: "Add", data: "a: 1" }, "tf 03 cmd Add { a: 1 }"]
  ]
  for (const [line, frame, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: EventModeling = { frames: [ui, added, { id: "03", ...frame }] }
      const before = ["tf 01 ui Cart", "tf 02 evt Added"]
      expect(read(`eventmodeling\n${Array.join([...before, line], "\n")}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["eventmodeling", ...before, written], []])
    })
  }

  it("shows a data block by its name, before the block or after it", () => {
    const model: EventModeling = {
      frames: [{ ...ui, ref: "d1" }],
      data: [{ id: "d1", dataType: "json", value: "a: 1\n  b: 2" }]
    }
    const text = "data d1 `json` {\n    a: 1\n      b: 2\n}"
    expect(read(`eventmodeling\ntf 01 ui Cart [[d1]]\n${text}`)).toEqual({ model, problems: [] })
    expect(read(`eventmodeling\n${text}\ntf 01 ui Cart [[d1]]`)).toEqual({ model, problems: [] })
    expect(read(write(model).text)).toEqual({ model, problems: [] })
  })

  it("comments and empty lines are no frames", () => {
    expect(read("eventmodeling\n// one\n\n%% two\ntf 01 ui Cart")).toEqual({ model: { frames: [ui] }, problems: [] })
  })

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["tf 02 box Add", "box is no entity type: ui, pcr, cmd, rmo or evt"],
    ["tf 01 cmd Add", "frame 01 is used twice: give the later one a number"],
    ["tf 02 cmd", "does not read: tf 02 cmd"]
  ]
  for (const [line, says] of wrong) {
    it(`${line} is an error at its line`, () => {
      const { model, problems } = read(`eventmodeling\ntf 01 ui Cart\n${line}`)
      expect(model).toBe(undefined)
      expect(Array.map(problems, (p) => [p.code, p.span?.line])).toEqual([["syntax", 3]])
      expect(problems[0]?.message).toContain(says)
    })
  }

  const names: ReadonlyArray<readonly [entity: string, written: string]> = [
    ["Add item now", "Add_item_now"],
    ["3D", "_3D"],
    ["", "_"],
    ["Cart.Added", "Cart.Added"]
  ]
  for (const [entity, written] of names) {
    it(`an entity called "${entity}" is written as the one word ${written}`, () => {
      const { problems, text } = write({ frames: [{ ...ui, entity }] })
      expect(lines(text)[1]).toBe(`tf 01 ui ${written}`)
      expect(problems).toHaveLength(entity === written ? 0 : 1)
    })
  }
})

describe("what an event model names and does not have", () => {
  const cases: ReadonlyArray<readonly [name: string, line: string, model: EventModeling, says: string]> = [
    [
      "a source, the others staying",
      "tf 02 evt Added ->> 01 ->> 09",
      { frames: [ui, { ...added, sources: ["01"] }] },
      "frame 02 is fed by 09, which is no frame, so it is dropped"
    ],
    [
      "its only source",
      "tf 02 evt Added ->> 09",
      { frames: [ui, added] },
      "frame 02 is fed by 09, which is no frame, so it is dropped"
    ],
    [
      "a data block",
      "tf 02 evt Added [[none]]",
      { frames: [ui, added] },
      "frame 02 shows none, which is no data block, so it is dropped"
    ],
    [
      "a note's frame",
      "note 09 { hm }",
      { frames: [ui], notes: [] },
      "09 is no frame for a note on it, so it is dropped"
    ],
    [
      "a specification's frame",
      "gwt 09 given evt A then evt B",
      { frames: [ui], specifications: [] },
      "09 is no frame for a note on it, so it is dropped"
    ]
  ]
  for (const [name, line, model, says] of cases) {
    it(`${name}: is dropped, and said once`, () => {
      const got = read(`eventmodeling\ntf 01 ui Cart\n${line}`)
      expect(got.model).toEqual(model)
      expect(Array.map(got.problems, (p) => [p.code, p.severity, p.message])).toEqual([
        ["eventmodeling/dropped-ref", "warning", says]
      ])
    })
  }
})

describe("a specification in Mermaid's eventmodeling", () => {
  const of = (specification: Omit<NonNullable<EventModeling["specifications"]>[number], "frame">): EventModeling => ({
    frames: [ui],
    specifications: [{ frame: "01", ...specification }]
  })
  const cases: ReadonlyArray<readonly [line: string, model: EventModeling]> = [
    [
      "gwt 01 given evt A then evt B",
      of({ given: [{ kind: "event", name: "A" }], then: [{ kind: "event", name: "B" }] })
    ],
    [
      "gwt 01 given evt A.x cmd B when ui C pcr D then rmo E",
      of({
        given: [{ kind: "event", name: "A.x" }, { kind: "command", name: "B" }],
        when: [{ kind: "ui", name: "C" }, { kind: "processor", name: "D" }],
        then: [{ kind: "readmodel", name: "E" }]
      })
    ]
  ]
  for (const [line, model] of cases) {
    it(`${line} is read as it says, and written the same`, () => {
      expect(read(`eventmodeling\ntf 01 ui Cart\n${line}`)).toEqual({ model, problems: [] })
      expect(lines(write(model).text)).toEqual(["eventmodeling", "tf 01 ui Cart", line])
    })
  }
})

describe("an event model's lanes", () => {
  const cases: ReadonlyArray<readonly [frame: readonly [Frame["kind"], string], lane: string]> = [
    [["ui", "Home"], "UI/Automation"],
    [["processor", "Mailer"], "UI/Automation"],
    [["ui", "Shop.Home"], "UI/A: Shop"],
    [["command", "Add"], "Command/Read Model"],
    [["readmodel", "Items"], "Command/Read Model"],
    [["readmodel", "Cart.Items"], "C/RM: Cart"],
    [["event", "Added"], "Events"],
    [["event", "Cart.Added"], "Stream: Cart"],
    [["event", "Cart.Item.Added"], "Events"],
    [["event", ".Added"], "Events"]
  ]
  for (const [[kind, entity], lane] of cases) {
    it(`${kind} ${entity} is in ${lane}`, () => {
      expect(Diagram.describe(EventModeling, { frames: [{ id: "01", kind, entity }] })).toBe(
        `An event model of 1 frame in 1 lane: ${lane}.`
      )
    })
  }

  it("go screens, commands, events, each kind's own before its namespaces, each once", () => {
    const frames = Array.map(
      [["event", "B.x"], ["event", "y"], ["command", "A.z"], ["ui", "S.a"], ["event", "B.w"], [
        "processor",
        "p"
      ]] as const,
      ([kind, entity], i): Frame => ({ id: `${i}`, kind, entity })
    )
    expect(Diagram.describe(EventModeling, { title: "Shop", frames: Array.take(frames, 5) })).toBe(
      "Shop: an event model of 5 frames in 4 lanes: UI/A: S; C/RM: A; Events; Stream: B."
    )
    expect(Diagram.describe(EventModeling, { frames })).toBe(
      "An event model of 6 frames in 5 lanes: UI/Automation; UI/A: S; C/RM: A; Events and 1 more."
    )
  })
})

const draw = (model: EventModeling, width = 1440) => td.drawing().succeedEffect(model, { width })
/** The arrows drawn, as `from>to`. */
const arrows = (scene: Scene.Scene) =>
  Array.flatMap(scene.marks, ({ id }) => {
    const [, to, from] = /^frames\/([^#]+)#from\/([^#]+)$/.exec(id) ?? []
    return from === undefined ? [] : [`${from}>${to}`]
  })
const words = (scene: Scene.Scene, id: string) =>
  Option.getOrUndefined(
    Array.findFirst(
      scene.marks,
      (m) => isText(m) && m.id === id ? Option.some(Array.join(m.lines, " ")) : Option.none()
    )
  )
const at = (id: string, kind: Frame["kind"], more: Partial<Frame> = {}): Frame => ({
  id,
  kind,
  entity: `E${id}`,
  ...more
})

layer(Testing.TestTextMetrics.layer())("the arrows into a frame", (it) => {
  const cases: ReadonlyArray<readonly [name: string, frames: ReadonlyArray<Frame>, arrows: ReadonlyArray<string>]> = [
    ["from the last before it in another lane", [at("1", "ui"), at("2", "command"), at("3", "event")], ["1>2", "2>3"]],
    ["past those in its own lane", [at("1", "ui"), at("2", "event"), at("3", "event")], ["1>2", "1>3"]],
    ["none into the first, nor with only its own lane before it", [at("1", "ui"), at("2", "ui")], []],
    ["none into one that starts time anew", [at("1", "ui"), at("2", "event", { reset: true })], []],
    [
      "from what it names, even when it starts time anew",
      [at("1", "ui"), at("2", "command"), at("3", "event", { reset: true, sources: ["1"] })],
      ["1>2", "1>3"]
    ],
    [
      "from each it names, once, and no other",
      [at("1", "ui"), at("2", "command"), at("3", "readmodel"), at("4", "event", { sources: ["1", "2", "1"] })],
      ["1>2", "1>3", "1>4", "2>4"]
    ],
    ["from one in its own lane when it names it", [at("1", "ui"), at("2", "ui", { sources: ["1"] })], ["1>2"]]
  ]
  for (const [name, frames, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { problems, scene } = yield* draw({ frames })
        expect(arrows(scene)).toEqual(expected)
        expect(problems).toEqual([])
      }))
  }

  it.effect("is not drawn from the frame itself or a later one, and that is said at the source", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        frames: [at("1", "ui"), at("2", "event", { sources: ["1", "2", "3"] }), at("3", "ui")]
      })
      expect(arrows(scene)).toEqual(["1>2", "2>3"])
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["omitted", "/frames/2/sources/1"],
        ["omitted", "/frames/2/sources/2"]
      ])
    }))

  it.effect("narrow, one past a neighbour runs left of the cards, two at once each on a line of its own", () =>
    Effect.gen(function*() {
      const frames = [
        at("1", "ui"),
        at("2", "command"),
        at("3", "event", { sources: ["1"] }),
        at("4", "readmodel", { sources: ["2"] })
      ]
      const { scene } = yield* draw({ frames }, 390)
      const lefts = Array.map(Array.make("1", "2", "3", "4"), (id) => box(scene, `frames/${id}#box`).x)
      const card = Array.min(lefts, Order.Number)
      const one = box(scene, "frames/3#from/1").x
      const two = box(scene, "frames/4#from/2").x
      expect([one < card, two < card]).toEqual([true, true])
      expect(one).not.toBeCloseTo(two, 1)
      expect(box(scene, "frames/2#from/1").x).toBeGreaterThanOrEqual(card)
    }))
})

layer(Testing.TestTextMetrics.layer())("a frame's card", (it) => {
  it.effect("says its number, kind and namespace over its name", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({
        frames: [{ id: "01", kind: "readmodel", entity: "Cart.Items" }, {
          id: "02",
          kind: "processor",
          entity: "Mailer"
        }]
      })
      expect([words(scene, "frames/01#caption"), words(scene, "frames/01")]).toEqual([
        "01 · read model · Cart",
        "Items"
      ])
      expect([words(scene, "frames/02#caption"), words(scene, "frames/02")]).toEqual(["02 · automation", "Mailer"])
      expect(box(scene, "frames/01#caption").y).toBeLessThan(box(scene, "frames/01").y)
    }))

  it.effect("shows the data block it names, or else its own; a block nobody shows and an empty one are said", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        frames: [
          at("1", "ui", { ref: "d", data: "own" }),
          at("2", "command", { data: "own" }),
          at("3", "event", { ref: "e" })
        ],
        data: [{ id: "d", value: "block" }, { id: "e", value: "" }, { id: "f", value: "lost" }]
      })
      const shown = Array.flatMap(
        scene.marks,
        (m) => isText(m) && String.endsWith("#data")(m.id) ? [[m.part, m.id, Array.join(m.lines, " ")] as const] : []
      )
      expect(Array.filter(shown, ([, , words]) => words !== "")).toEqual([["data/d", "frames/1#data", "block"], [
        "frames/2",
        "frames/2#data",
        "own"
      ]])
      expect(Array.map(problems, (p) => [p.at, p.message])).toEqual([
        ["/data/e", expect.stringContaining("data e is empty")],
        ["/data/f", expect.stringContaining("data f is shown by no frame")]
      ])
    }))

  for (const width of [1440, 390]) {
    it.effect(`has its notes under it, then its specifications, in one column, at ${width} px`, () =>
      Effect.gen(function*() {
        const { problems, scene } = yield* draw({
          frames: [at("1", "ui"), at("2", "event")],
          notes: [{ frame: "2", text: "first" }, { frame: "9", text: "lost" }, { frame: "2", text: "second" }],
          specifications: [{
            frame: "2",
            given: [{ kind: "event", name: "A" }, { kind: "event", name: "B" }],
            when: [],
            then: [{ kind: "event", name: "C" }]
          }]
        }, width)
        const ids = ["frames/2", "notes/#0", "notes/#2", "specifications/#0"]
        const stack = Array.map(ids, (id) => box(scene, `${id}#box`))
        Array.forEach(Array.zip(stack, Array.drop(stack, 1)), ([one, next]) => {
          expect(next.y).toBeGreaterThan(one.y + one.height)
          expect(next.x).toBeCloseTo(one.x, 6)
        })
        expect(words(scene, "specifications/#0")).toBe("Given A, B Then C")
        expect(Array.flatMap(problems, (p) => (p.code === "omitted" ? [p.at] : []))).toEqual(["/notes/#1"])
      }))
  }
})

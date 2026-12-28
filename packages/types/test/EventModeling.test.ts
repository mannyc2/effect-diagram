import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { EventModeling } from "@effect-diagram/types/types/eventmodeling"
import { drawable } from "@effect-diagram/types/types/eventmodeling/draw"
import { mermaid } from "@effect-diagram/types/types/eventmodeling/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/eventmodeling-docs.json" with { type: "json" }
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(EventModeling, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): EventModeling => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: EventModeling, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  td.drawing().succeedEffect(model, { width, layout })
const laws = td.laws()
const { box, codes, lines } = TestDiagram.Asserts
const inputs = Array.map(docs, read)
const FULL = Array.join([
  "eventmodeling",
  "entity Cart.Item",
  "tf 01 ui CartUI",
  "tf 02 cmd AddItem `json` { description: string }",
  "tf 03 evt Cart.ItemAdded [[Added]]",
  "rf 04 evt External.Changed",
  "tf 05 rmo Items ->> 03 ->> 09",
  "// a comment",
  "data Added `json` {",
  "    description: 'john'",
  "      price: 20.4",
  "}",
  "data Unused { x }",
  "note 02 {",
  "  Ask twice",
  "}",
  "gwt 03 given cmd AddItem when ui CartUI then evt ItemAdded rmo Items"
], "\n")

layer(Testing.TestTextMetrics.layer())("EventModeling", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect(
    "the corpus law holds on Mermaid's 12 examples",
    () => laws.verifyCorpusEffect(docs, "eventmodeling-docs", 12)
  )

  it("reads frames, their sources, blocks and data, notes, specifications and entities", () => {
    const m = read(FULL)
    expect(m.entities).toEqual(["Cart.Item"])
    expect(m.frames).toEqual([
      { id: "01", kind: "ui", entity: "CartUI" },
      { id: "02", kind: "command", entity: "AddItem", dataType: "json", data: "description: string" },
      { id: "03", kind: "event", entity: "Cart.ItemAdded", ref: "Added" },
      { id: "04", kind: "event", entity: "External.Changed", reset: true },
      { id: "05", kind: "readmodel", entity: "Items", sources: ["03"] }
    ])
    expect(Array.map(readAll(FULL).problems, (p) => [p.code, p.severity, p.message])).toEqual([
      ["eventmodeling/dropped-ref", "warning", "frame 05 is fed by 09, which is no frame, so it is dropped"]
    ])
    expect(m.data).toEqual([
      { id: "Added", dataType: "json", value: "description: 'john'\n  price: 20.4" },
      { id: "Unused", value: "x" }
    ])
    expect(m.notes).toEqual([{ frame: "02", text: "Ask twice" }])
    expect(m.specifications).toEqual([{
      frame: "03",
      given: [{ kind: "command", name: "AddItem" }],
      when: [{ kind: "ui", name: "CartUI" }],
      then: [{ kind: "event", name: "ItemAdded" }, { kind: "readmodel", name: "Items" }]
    }])
    expect(Array.map(inputs[2]?.frames ?? [], (f) => f.kind)).toEqual(["ui", "command", "event"])
  })

  it("refuses a frame number used twice and an unknown kind, at their lines", () => {
    const syntax = (text: string) =>
      Array.map(Array.filter(readAll(text).problems, (p) => p.code === "syntax"), (p) => p.message)
    expect(syntax("eventmodeling\ntf 01 ui A\ntf 01 cmd B")).toEqual([
      expect.stringMatching(/^line 3: frame 01 is used twice/)
    ])
    expect(syntax("eventmodeling\ntf 01 box A")).toEqual([expect.stringMatching(/^line 2: box is no entity type/)])
  })

  it("writes frames, blocks, notes and specifications, and back", () => {
    const m = read(FULL)
    const r = write({
      ...m,
      title: "Cart",
      frames: [...m.frames, { id: "06", kind: "event", entity: "Item removed" }]
    })
    expect(lines(r.text)).toEqual([
      "title: Cart",
      "eventmodeling",
      "entity Cart.Item",
      "tf 01 ui CartUI",
      "tf 02 cmd AddItem `json` { description: string }",
      "tf 03 evt Cart.ItemAdded [[Added]]",
      "rf 04 evt External.Changed",
      "tf 05 rmo Items ->> 03",
      "tf 06 evt Item_removed",
      "data Added `json` {",
      "description: 'john'",
      "price: 20.4",
      "}",
      "data Unused {",
      "x",
      "}",
      "note 02 {",
      "Ask twice",
      "}",
      "gwt 03 given cmd AddItem when ui CartUI then evt ItemAdded rmo Items"
    ])
    expect(codes(r.problems)).toEqual(["lossy"])
    expect(read(write(m).text)).toEqual(m)
  })

  it.effect("names each group's own lane before its namespaces, and feeds a frame from the last in another lane", () =>
    Effect.gen(function*() {
      const wide = (yield* draw(read(FULL), 1440)).scene
      const names = Array.filter(wide.marks, (k) => /^lanes\/\d+\/name$/.test(k.id)).sort((a, b) =>
        Scene.bounds([a]).y - Scene.bounds([b]).y
      )
      expect(Array.map(names, (k) => (isText(k) ? Array.join(k.lines, " ") : k.id))).toEqual([
        "UI/Automation",
        "Command/Read Model",
        "Stream: Cart",
        "Stream: External"
      ])
      const y = (id: string) => box(wide, `frames/${id}#box`).y
      expect([y("01") < y("02"), y("05") === y("02"), y("02") < y("03"), y("03") < y("04")]).toEqual([
        true,
        true,
        true,
        true
      ])
      const arrows = (text: string) =>
        draw(read(text), 1440).pipe(
          Effect.map((d) => Array.flatMap(d.scene.marks, (k) => (/#from\/[^/#]+$/.test(k.id) ? [k.id] : [])))
        )
      expect(yield* arrows("eventmodeling\ntf 01 cmd A\ntf 02 evt B\ntf 03 evt C")).toEqual([
        "frames/02#from/01",
        "frames/03#from/01"
      ])
      // 02 names 03, which comes after it: no arrow runs back in time, and 03 is fed by 02 as the last in another lane.
      expect(yield* arrows("eventmodeling\ntf 01 evt A\ntf 02 rmo B ->> 03\ntf 03 evt C")).toEqual([
        "frames/03#from/02"
      ])
    }))

  it.effect("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () =>
    Effect.gen(function*() {
      for (const m of [...inputs, read(FULL)]) {
        for (const width of [390, 768, 1440]) {
          const { scene, problems } = yield* draw(m, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
          expect(Array.filter(problems, (p) => p.code === "scrolls" || p.code === "overlap")).toEqual([])
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
        }
      }
    }))
})

layer(Testing.TestTextMetrics.layer())("EventModeling", (it) => {
  it.effect("runs time across with lanes down, and down at 390 px, saying so; and reports what it leaves out", () =>
    Effect.gen(function*() {
      const m = read(FULL)
      const wide = yield* draw(m, 1440)
      expect(wide.scene.fit.form).toBe("wide")
      expect(box(wide.scene, "frames/02#box").x).toBeGreaterThan(box(wide.scene, "frames/01#box").x)
      expect(box(wide.scene, "frames/02#box").y).toBeGreaterThan(box(wide.scene, "frames/01#box").y)
      expect(box(wide.scene, "notes/#0#box").y).toBeGreaterThan(box(wide.scene, "frames/04#box").y)
      expect(Array.map(Array.filter(wide.scene.marks, (k) => String.includes(k.id, "#from/")), (k) => k.id)).toEqual([
        "frames/02#from/01",
        "frames/02#from/01#head",
        "frames/03#from/02",
        "frames/03#from/02#head",
        "frames/05#from/03",
        "frames/05#from/03#head"
      ])
      expect(Array.map(wide.problems, (p) => [p.code, p.severity, p.at])).toEqual([[
        "omitted",
        "warning",
        "/data/Unused"
      ]])
      const { scene, problems } = yield* draw(m, 390)
      expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["omitted", "form-changed"]])
      expect(box(scene, "frames/02#box").y).toBeGreaterThan(box(scene, "frames/01#box").y)
      expect(box(scene, "frames/02#box").x).toBeGreaterThan(box(scene, "frames/01#box").x)
      const later = (yield* draw(read("eventmodeling\ntf 01 evt A\ntf 02 rmo B ->> 03\ntf 03 evt C"), 1440)).problems
      expect(Array.map(later, (p) => [p.code, p.at])).toEqual([["omitted", "/frames/02/sources/0"]])
    }))

  it.effect(
    "fits the narrow form at 390 px however many lanes: the steps in a third of the room at most, none past that",
    () =>
      Effect.gen(function*() {
        const rows = [
          ["01", "command", "Author.Open"],
          ["02", "event", "pull_request.opened"],
          ["03", "processor", "Actions.RunChecks"],
          ["04", "event", "check_suite.completed"],
          ["05", "command", "Author.PushToHead"],
          ["06", "readmodel", "PullRequest.Checks"],
          ["07", "command", "Reviewer.Review"],
          ["08", "event", "pull_request_review.submitted"],
          ["09", "command", "Maintainer.Merge"]
        ] as const
        const pr: EventModeling = { frames: Array.map(rows, ([id, kind, entity]) => ({ id, kind, entity })) }
        const many: EventModeling = {
          frames: globalThis.Array.from(
            { length: 40 },
            (_, i) => ({ id: `f${i}`, kind: "event", entity: `stream_${i}.happened` })
          )
        }
        for (const [m, lanes] of [[pr, 8], [many, 40]] as const) {
          const { scene, problems } = yield* draw(m, 390)
          expect(Array.filter(scene.marks, (k) => /^lanes\/\d+\/name$/.test(k.id)).length).toBe(lanes)
          expect([scene.fit.form, Array.filter(problems, (p) => p.code === "scrolls"), scene.width]).toEqual([
            "narrow",
            [],
            390
          ])
        }
      })
  )

  it.effect("narrow, names the lanes one under the other, each below every line of the name before it", () =>
    Effect.gen(function*() {
      const rows = [
        ["ui", "CartUI"],
        ["command", "AddItem"],
        ["event", "Warehouse and inventory management, all regions.ItemAdded"],
        ["event", "Billing.Invoiced"]
      ] as const
      const m: EventModeling = { frames: Array.map(rows, ([kind, entity], i) => ({ id: `${i}`, kind, entity })) }
      for (const width of [200, 260, 320]) {
        const { scene, problems } = yield* draw(m, width)
        const names = Array.filter(Array.filter(scene.marks, isText), (k) => /^lanes\/\d+\/name$/.test(k.id))
        const [ui = 0, command = 0, warehouse = 0, billing = 0] = Array.map(names, (k) => k.lines.length)
        expect([ui, billing, warehouse > 1]).toEqual([1, 1, true])
        // A line is 16 px high, and the first card stands under the last name.
        const y = (k: { readonly y: number }) => Math.round(k.y - (names[0]?.y ?? 0))
        expect(Array.map(names, y)).toEqual([0, 16, 16 * (1 + command), 16 * (1 + command + warehouse)])
        expect(y(box(scene, "frames/0#box"))).toBeGreaterThan(16 * (2 + command + warehouse))
        expect(Array.filter(problems, (p) => p.code === "overlap")).toEqual([])
      }
    }))

  it.effect("sorts frames by an Order rule and reports a rule it does not honour", () =>
    Effect.gen(function*() {
      const m = inputs[0] ?? { frames: [] }
      const ordered = (yield* draw(m, 1440, { rules: [{ _tag: "Order", targets: ["03", "02"] }] })).scene
      expect(box(ordered, "frames/03#box").x).toBeLessThan(box(ordered, "frames/02#box").x)
      expect(codes((yield* draw(m, 1440, { rules: [{ _tag: "Pin", part: "01", x: 0 }] })).problems)).toContain(
        "unhonored"
      )
    }))

  it.effect("paints by the look's rules: a frame's card and words, a note's box, a frame hidden; a size is unhonored", () =>
    Effect.gen(function*() {
      const m = read("eventmodeling\ntf 01 cmd A.Do\ntf 02 evt a.Done\ntf 03 rmo A.Seen")
      const { scene, problems } = yield* draw({
        ...m,
        notes: [{ frame: "02", text: "why" }],
        look: {
          rules: [
            { when: { ids: ["02"] }, set: { fill: "dangerTint", color: "danger" } },
            { when: { collection: "notes" }, set: { fill: "accentTint", size: "title" } },
            { when: { ids: ["03"] }, set: { hidden: true } }
          ]
        }
      }, 1440)
      const paint = (id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))?.paint
      expect([paint("frames/02#box")?.fill, paint("frames/02")?.fill, paint("notes/#0#box")?.fill]).toEqual([
        "dangerTint",
        "danger",
        "accentTint"
      ])
      expect(Array.filter(scene.marks, (k) => k.part === "frames/03")).toEqual([])
      expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "/look/rules/1/set/size"
      ])
    }))

  it.effect("draws the same through the Schema-free drawable and the type, problems included", () =>
    Effect.gen(function*() {
      const m = read(FULL)
      const a = yield* Diagram.draw(drawable, m, { width: 768 })
      expect(a).toEqual(yield* draw(m, 768))
    }))
})

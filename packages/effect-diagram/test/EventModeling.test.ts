import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { EventModeling, Model as EventModel } from "effect-diagram/types/eventmodeling"
import type { Model_ as Model } from "effect-diagram/types/eventmodeling"
import { drawable } from "effect-diagram/types/eventmodeling/draw"
import { mermaid } from "effect-diagram/types/eventmodeling/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/eventmodeling-docs.json" with { type: "json" }

const isModel = Schema.is(EventModel)
const readAll = (text: string) => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isSuccess(r)) return { model: r.success.model, problems: r.success.problems }
  return { model: undefined, problems: "problems" in r.failure.reason ? r.failure.reason.problems : [] }
}
const read = (text: string): Model => {
  const { model, problems } = readAll(text)
  if (!isModel(model)) throw new Error(problems.map((p) => p.message).join("; "))
  return model
}
const draw = (model: Model, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  Effect.runSync(Diagram.draw(EventModeling)(model, { width, layout }).pipe(Effect.provide(Testing.fixedText())))
const box = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return Scene.bounds([m])
}
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const corpus: ReadonlyArray<string> = docs
const inputs = corpus.map(read)
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter((l) => l !== "" && l !== "---")
const FULL = [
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
].join("\n")

describe("EventModeling", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(EventModeling)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 12 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(
        mermaid,
        corpus.map((text, i) => ({ name: `eventmodeling-docs #${i}`, text }))
      )
      expect([result.ok, result.held, result.total]).toEqual([true, 12, 12])
    }))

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
    expect(readAll(FULL).problems.map((p) => [p.code, p.severity, p.message])).toEqual([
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
    expect(inputs[2]?.frames.map((f) => f.kind)).toEqual(["ui", "command", "event"])
  })

  it("refuses a frame number used twice and an unknown kind, at their lines", () => {
    const syntax = (text: string) => readAll(text).problems.filter((p) => p.code === "syntax").map((p) => p.message)
    expect(syntax("eventmodeling\ntf 01 ui A\ntf 01 cmd B")).toEqual([
      expect.stringMatching(/^line 3: frame 01 is used twice/)
    ])
    expect(syntax("eventmodeling\ntf 01 box A")).toEqual([expect.stringMatching(/^line 2: box is no entity type/)])
  })

  it("writes frames, blocks, notes and specifications, and back", () => {
    const m = read(FULL)
    const r = Mermaid.write(mermaid)({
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
    expect(read(Mermaid.write(mermaid)(m).text)).toEqual(m)
  })

  it("names each group's own lane before its namespaces, and feeds a frame from the last in another lane", () => {
    const wide = draw(read(FULL), 1440).scene
    const names = wide.marks.filter((k) => /^lanes\/\d+\/name$/.test(k.id)).sort((a, b) =>
      Scene.bounds([a]).y - Scene.bounds([b]).y
    )
    expect(names.map((k) => (k._tag === "Text" ? k.lines.join(" ") : k.id))).toEqual([
      "UI/Automation",
      "Command/Read Model",
      "Stream: Cart",
      "Stream: External"
    ])
    const y = (id: string) => box(wide, `frames/${id}/box`).y
    expect([y("01") < y("02"), y("05") === y("02"), y("02") < y("03"), y("03") < y("04")]).toEqual([
      true,
      true,
      true,
      true
    ])
    const arrows = (text: string) =>
      draw(read(text), 1440).scene.marks.flatMap((k) => (/\/from\/[^/]+$/.test(k.id) ? [k.id] : []))
    expect(arrows("eventmodeling\ntf 01 cmd A\ntf 02 evt B\ntf 03 evt C")).toEqual([
      "frames/02/from/01",
      "frames/03/from/01"
    ])
    // 02 names 03, which comes after it: no arrow runs back in time, and 03 is fed by 02 as the last in another lane.
    expect(arrows("eventmodeling\ntf 01 evt A\ntf 02 rmo B ->> 03\ntf 03 evt C")).toEqual(["frames/03/from/02"])
  })

  it("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () => {
    for (const m of [...inputs, read(FULL)]) {
      for (const width of [390, 768, 1440]) {
        const { scene, problems } = draw(m, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
        expect(problems.filter((p) => p.code === "scrolls" || p.code === "overlap")).toEqual([])
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
      }
    }
  })

  it("runs time across with lanes down, and down at 390 px, saying so; and reports what it leaves out", () => {
    const m = read(FULL)
    const wide = draw(m, 1440)
    expect(wide.scene.fit.form).toBe("wide")
    expect(box(wide.scene, "frames/02/box").x).toBeGreaterThan(box(wide.scene, "frames/01/box").x)
    expect(box(wide.scene, "frames/02/box").y).toBeGreaterThan(box(wide.scene, "frames/01/box").y)
    expect(box(wide.scene, "notes/#0/box").y).toBeGreaterThan(box(wide.scene, "frames/04/box").y)
    expect(wide.scene.marks.filter((k) => k.id.includes("/from/")).map((k) => k.id)).toEqual([
      "frames/02/from/01",
      "frames/02/from/01/head",
      "frames/03/from/02",
      "frames/03/from/02/head",
      "frames/05/from/03",
      "frames/05/from/03/head"
    ])
    expect(wide.problems.map((p) => [p.code, p.severity, p.at])).toEqual([["omitted", "warning", "/data/Unused"]])
    const { scene, problems } = draw(m, 390)
    expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["omitted", "form-changed"]])
    expect(box(scene, "frames/02/box").y).toBeGreaterThan(box(scene, "frames/01/box").y)
    expect(box(scene, "frames/02/box").x).toBeGreaterThan(box(scene, "frames/01/box").x)
    const later = draw(read("eventmodeling\ntf 01 evt A\ntf 02 rmo B ->> 03\ntf 03 evt C"), 1440).problems
    expect(later.map((p) => [p.code, p.at])).toEqual([["omitted", "/frames/02/sources/0"]])
  })

  it("fits the narrow form at 390 px however many lanes: the steps in a third of the room at most, none past that", () => {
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
    const pr: Model = { frames: rows.map(([id, kind, entity]) => ({ id, kind, entity })) }
    const many: Model = {
      frames: Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, kind: "event", entity: `stream_${i}.happened` }))
    }
    for (const [m, lanes] of [[pr, 8], [many, 40]] as const) {
      const { scene, problems } = draw(m, 390)
      expect(scene.marks.filter((k) => /^lanes\/\d+\/name$/.test(k.id)).length).toBe(lanes)
      expect([scene.fit.form, problems.filter((p) => p.code === "scrolls"), scene.width]).toEqual(["narrow", [], 390])
    }
  })

  it("sorts frames by an Order rule and reports a rule it does not honour", () => {
    const m = inputs[0] ?? { frames: [] }
    const ordered = draw(m, 1440, { rules: [{ _tag: "Order", targets: ["03", "02"] }] }).scene
    expect(box(ordered, "frames/03/box").x).toBeLessThan(box(ordered, "frames/02/box").x)
    expect(codes(draw(m, 1440, { rules: [{ _tag: "Pin", part: "01", x: 0 }] }).problems)).toContain("unhonored")
  })

  it("paints by the look's rules: a frame's card and words, a note's box, a frame hidden; a size is unhonored", () => {
    const m = read("eventmodeling\ntf 01 cmd A.Do\ntf 02 evt a.Done\ntf 03 rmo A.Seen")
    const { scene, problems } = draw({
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
    const paint = (id: string) => scene.marks.find((k) => k.id === id)?.paint
    expect([paint("frames/02/box")?.fill, paint("frames/02")?.fill, paint("notes/#0/box")?.fill]).toEqual([
      "dangerTint",
      "danger",
      "accentTint"
    ])
    expect(scene.marks.filter((k) => k.part === "frames/03")).toEqual([])
    expect(problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/look/rules/1/set/size"])
  })

  it("draws the same through the Schema-free drawable and the type, problems included", () => {
    const m = read(FULL)
    const a = Effect.runSync(Diagram.draw(drawable)(m, { width: 768 }).pipe(Effect.provide(Testing.fixedText())))
    expect(a).toEqual(draw(m, 768))
  })
})

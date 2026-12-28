import { expect, layer } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Cynefin } from "effect-diagram/types/cynefin"
import type { Model_ as Model } from "effect-diagram/types/cynefin"
import { mermaid } from "effect-diagram/types/cynefin/mermaid"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import docs from "./corpus/cynefin-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

const td = new TestDiagram.Asserts(Cynefin, mermaid)
const reading = td.reading()
const read = reading.succeed
const model = (text: string): Model => read(text).model
const write = td.writing().succeed
const draw = (m: Model, width?: number) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

layer(Testing.TestTextMetrics.layer())("Cynefin", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 3 examples", () => laws.verifyCorpusEffect(docs, "cynefin", 3))

  it("reads blocks, items on a domain's line, moves and the config, and writes them back", () => {
    const text = `---
config:
  cynefin:
    seed: 42
    showDomainDescriptions: false
---
cynefin-beta
  accTitle: Triage
  complex "Probe" 'Sense'
  clear
    "Restart"
  complex --> chaotic : "Lost control"
  clear --> chaotic`
    const m = model(text)
    expect(m).toMatchObject({ title: "Triage", seed: 42, showDescriptions: false })
    expect(Array.map(m.domains, (d) => d.id)).toEqual(["complex", "clear", "chaotic"])
    expect(m.items).toEqual([
      { id: "Probe", domain: "complex", text: "Probe" },
      { id: "Sense", domain: "complex", text: "Sense" },
      { id: "Restart", domain: "clear", text: "Restart" }
    ])
    expect(m.moves).toEqual([
      { id: "complex-chaotic", from: "complex", to: "chaotic", label: "Lost control" },
      { id: "clear-chaotic", from: "clear", to: "chaotic" }
    ])
    expect(model(write(m).text)).toEqual(m)
  })

  it("keeps a later block's items, reported, and refuses what is not a domain", () => {
    const r = read("cynefin-beta\n  clear\n    \"a\"\n  clear\n    \"b\"")
    expect(Array.map(r.model.items, (i) => i.text)).toEqual(["b"])
    expect(Array.map(r.problems, (p) => [p.code, p.severity])).toEqual([["lossy", "info"]])
    for (const bad of ["complex --> simple", "\"an item first\"", "complex \"a\" b"]) {
      reading.fail(`cynefin-beta\n${bad}`)
    }
  })

  it.effect("draws the five domains in the room, counting what confusion cannot show", () =>
    Effect.gen(function*() {
      const m = model(
        `cynefin-beta\n  confusion\n    "a"\n    "b"\n    "c"\n    "d"\n  complex --> complicated : "Pattern"`
      )
      const d = yield* draw(m, 390)
      expect(d.scene.width).toBeLessThanOrEqual(390)
      expect(Array.filter(d.scene.marks, (k) => k.role === "group").length).toBe(5)
      expect(Array.some(d.scene.marks, (k) => k.id === "more.confusion")).toBe(true)
      expect(Array.map(d.problems, (p) => p.code)).toContain("omitted")
      expect(Array.some(d.scene.marks, (k) => k.id === "moves/complex-complicated#label")).toBe(true)
    }))

  it.effect("an item moved into a full confusion is counted at its +1 more: a pointer lands it there, the keys reach it (M2)", () =>
    Effect.gen(function*() {
      // Confusion shows its first three items and counts the rest. Test, in complex, moved into it is its fourth,
      // counted: drawn at the "+1 more" that counts it. Pressed at its middle, its place is that box's middle, as the
      // moved model draws it; and an arrow from the press reaches it.
      const item = (id: string, domain: string) => ({ id, domain, text: id })
      const full: Model = {
        domains: [{ id: "x", name: "confusion" }, { id: "c", name: "complex" }],
        items: [item("one", "x"), item("two", "x"), item("three", "x"), item("Test", "c")],
        moves: []
      }
      const moved: Model = { ...full, items: [...full.items.slice(0, 3), item("Test", "x")] }
      const { scene } = yield* Diagram.drawTotal(Cynefin, full)
      const after = yield* Diagram.drawTotal(Cynefin, moved)
      const more = Array.findFirst(after.scene.marks, (k) => k.id === "more.confusion")
      const middle = Option.map(more, (k) => {
        const b = Scene.bounds([k])
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      })
      const into = Array.findFirst(
        DragTarget.moves(Cynefin, full, scene, { collection: "items", id: "Test" }),
        (c) => c.key === "into:domain:domains/x"
      )
      const press = Drag.grabPoint(scene, "items/Test", { _tag: "Body", u: 0.5, v: 0.5 }) ?? { x: 0, y: 0 }
      const place = yield* Effect.result(
        Drag.targetOf(DragTarget.make(Cynefin), full, scene, "items/Test", press, Option.getOrThrow(into))
      )
      expect(place).toEqual(Result.succeed(Option.getOrThrow(middle)))
      const reached = yield* Effect.scoped(Effect.gen(function*() {
        const made = yield* Board.makeRecorded(Cynefin)(full, { animate: false })
        const key = (k: "Space" | "Escape" | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight") =>
          Effect.andThen(made.board.input({ _tag: "Key", key: k, shift: false }), made.settle)
        const shown: Array<string> = []
        for (const arrow of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const) {
          yield* made.board.select(["items/Test"])
          yield* key("Space")
          yield* key(arrow)
          const held = (yield* SubscriptionRef.get(made.board.state)).interaction
          if (isDragging(held)) shown.push(...Option.toArray(Option.map(held.preview.choice, (c) => c.key)))
          yield* key("Escape")
        }
        return shown
      }))
      expect(reached).toContain("into:domain:domains/x")
    }))

  it.effect("honours Nudge on items and words, keeps the regions, and applies the look's rules", () =>
    Effect.gen(function*() {
      // Cynefin reported every layout rule unhonored and ignored the look's rules silently.
      const base = model(docs[1] ?? "")
      const item = base.items[0]?.id ?? ""
      const move = base.moves[0]?.id ?? ""
      const rules = [
        { _tag: "Nudge" as const, targets: [item], dx: 1, dy: 1 },
        { _tag: "Nudge" as const, targets: ["complex"], dx: -1 },
        { _tag: "Align" as const, targets: [item], axis: "x" as const }
      ]
      const look = {
        rules: [{ when: { collection: "domains", ids: ["clear"] }, set: { fill: "#dcfce7", weight: 700 as const } }]
      }
      const plain = (yield* draw(base, 1440)).scene
      const { problems, scene } = yield* draw({ ...base, layout: { rules }, look }, 1440)
      const box = (s: typeof scene, id: string) => {
        const k = Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))
        return k === undefined
          ? undefined
          : [
            Math.round(isRect(k) || isText(k) ? k.x : 0),
            Math.round(isRect(k) || isText(k) ? k.y : 0)
          ]
      }
      const shift = (id: string) => {
        const a = box(plain, id) ?? [0, 0]
        const b = box(scene, id) ?? [0, 0]
        return [(b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0)]
      }
      expect(shift(`items/${item}`)).toEqual([14, 14])
      expect(shift(`items/${item}#text`)).toEqual([14, 14])
      expect(shift("label.complex")).toEqual([-14, 0])
      const region = (s: typeof scene) =>
        Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === "region.complex"))
      expect(isPath(region(scene)) && isPath(region(plain))).toBe(true)
      expect(yield* encodeJson(region(scene))).toBe(yield* encodeJson(region(plain)))
      expect(
        Array.map(
          Array.filter(problems, (p) => String.startsWith(p.at, "/layout/") || String.startsWith(p.at, "/look/")),
          (p) => [p.code, p.at]
        )
      )
        .toEqual([
          ["unhonored", "/layout/rules/2"],
          ["unhonored", "/look/rules/0/set/weight"]
        ])
      expect(Array.map(Array.filter(scene.marks, (m) => m.paint?.fill === "#dcfce7"), (m) => m.id)).toEqual([
        "region.clear"
      ])
      const still = yield* draw(
        { ...base, layout: { rules: [{ _tag: "Nudge", targets: [`moves/${move}`], dx: 1 }] } },
        1440
      )
      expect(Array.map(Array.filter(still.problems, (p) => String.startsWith(p.at, "/layout/")), (p) => p.code))
        .toEqual(
          base.moves[0]?.label === undefined ? ["unmet"] : []
        )
    }))
})

import { expect, layer } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import { Ishikawa } from "effect-diagram/types/ishikawa"
import type { Model_ as Model } from "effect-diagram/types/ishikawa"
import { mermaid } from "effect-diagram/types/ishikawa/mermaid"
import * as Effect from "effect/Effect"
import docs from "./corpus/ishikawa-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Ishikawa, mermaid)
const model = (text: string): Model => td.reading().succeed(text).model
const write = td.writing().succeed
const draw = (m: Model, width = 1440) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("Ishikawa", (it) => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Ishikawa)
      expect(results.map((r) => r.law)).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "contrast",
        "layoutHonest",
        "nearStill",
        "groupsCompose",
        "paintOnly",
        "cameraText",
        "reducedCuts"
      ])
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }))

  it.effect("the corpus law holds on Mermaid's example", () => laws.verifyCorpusEffect(docs, "ishikawa", 1))

  it("reads the effect, then causes nested by their indent from the first cause", () => {
    const m = model("%% a comment\nISHIKAWA\n      Late\n  People\n    Too few\n      Hiring\n  People\n  Process")
    expect(m.effect).toBe("Late")
    expect(m.causes).toEqual([
      { id: "People" },
      { id: "Too_few", label: "Too few", parent: "People" },
      { id: "Hiring", parent: "Too_few" },
      { id: "People_2", label: "People" },
      { id: "Process" }
    ])
  })

  it("writes the effect and the causes indented under theirs, and reads them back", () => {
    const m: Model = {
      title: "Delays",
      effect: "Late deliveries",
      causes: [{ id: "People" }, { id: "drivers", label: "Too few drivers", parent: "People" }, { id: "Process" }]
    }
    const { problems, text } = write(m)
    expect(text).toContain("ishikawa-beta\n  Late deliveries\n  People\n    Too few drivers\n  Process\n")
    expect(problems.map((p) => [p.code, p.severity, p.at])).toEqual([["lossy", "info", "/causes/drivers"]])
    expect(model(text)).toEqual({
      ...m,
      causes: [m.causes[0], { ...m.causes[1], id: "Too_few_drivers" }, m.causes[2]]
    })
  })

  it.effect("draws the fish at width, categories alternating above and below, and a list when narrow", () =>
    Effect.gen(function*() {
      const m = model(docs[0] ?? "")
      const wide = (yield* draw(m)).scene
      expect(wide.fit.form).toBe("fish")
      const box = (id: string) => {
        const mark = wide.marks.find((k) => k.id === `causes/${id}#box`)
        return mark?._tag === "Rect" ? mark : undefined
      }
      const spine = wide.marks.find((k) => k.id === "spine")
      const y = spine?._tag === "Path" ? spine.outline.points[1] ?? 0 : 0
      expect(box("Process")?.y).toBeLessThan(y)
      expect(box("User")?.y).toBeGreaterThan(y)
      expect(box("Equipment")?.x).toBeLessThan(box("Process")?.x ?? 0)
      const parts = new Set(wide.marks.map((k) => k.part))
      expect(m.causes.every((c) => parts.has(`causes/${c.id}`))).toBe(true)
      const narrow = (yield* draw(m, 390)).scene
      expect(narrow.fit.form).toBe("list")
      const rows = ["Process", "Out_of_focus", "User"].map((id) => narrow.points[`causes/${id}`]?.y ?? 0)
      rows.slice(1).forEach((r, i) => expect(r).toBeGreaterThan(rows[i] ?? 0))
    }))

  it.effect(
    "honours Nudge in the fish, a cause's words and bone end moved and its bone still on its parent's, and the look's rules",
    () =>
      Effect.gen(function*() {
        // The fish reported every layout rule unhonored and ignored the look's rules silently.
        const bare = model(docs[0] ?? "")
        const m: Model = {
          ...bare,
          layout: {
            rules: [{ _tag: "Nudge", targets: ["Out_of_focus"], dx: 2, dy: -1 }, {
              _tag: "Align",
              targets: ["Process"],
              axis: "y"
            }]
          },
          look: {
            rules: [{
              when: { collection: "causes", ids: ["Process"] },
              set: { fill: "#fde68a", stroke: "#b45309", weight: 700 }
            }]
          }
        }
        const plain = (yield* draw(bare)).scene
        const { problems, scene } = yield* draw(m)
        expect(scene.fit.form).toBe("fish")
        const find = (s: typeof scene, id: string) => s.marks.find((k) => k.id === id)
        const [was, now] = [find(plain, "causes/Out_of_focus#label"), find(scene, "causes/Out_of_focus#label")]
        const em = 14
        // Both scenes are framed round their marks, so compare against a mark that does not move: the spine's head.
        const base = (s: typeof scene): readonly [number, number] => {
          const h = find(s, "spine#head")
          return h?._tag === "Path" ? [h.outline.points[0] ?? 0, h.outline.points[1] ?? 0] : [0, 0]
        }
        const [b0, b1] = [base(plain), base(scene)]
        if (was?._tag !== "Text" || now?._tag !== "Text") throw new Error("no label")
        expect([now.x - b1[0] - (was.x - b0[0]), now.y - b1[1] - (was.y - b0[1])]).toEqual([2 * em, -em])
        const bone = (s: typeof scene) => {
          const k = find(s, "causes/Out_of_focus")
          return k?._tag === "Path" ? Array.from(k.outline.points) : []
        }
        const [p0, p1] = [bone(plain), bone(scene)]
        // Its start stays where it leaves its parent's bone; its end moves with its words.
        expect([(p1[0] ?? 0) - b1[0], (p1[1] ?? 0) - b1[1]]).toEqual([(p0[0] ?? 0) - b0[0], (p0[1] ?? 0) - b0[1]])
        expect([
          (p1.at(-2) ?? 0) - b1[0] - ((p0.at(-2) ?? 0) - b0[0]),
          (p1.at(-1) ?? 0) - b1[1] - ((p0.at(-1) ?? 0) - b0[1])
        ]).toEqual([2 * em, -em])
        expect(
          problems.filter((p) => p.at.startsWith("/layout/") || p.at.startsWith("/look/")).map((p) => [p.code, p.at])
        )
          .toEqual([
            ["unhonored", "/layout/rules/1"],
            ["unhonored", "/look/rules/0/set/weight"]
          ])
        expect(find(scene, "causes/Process#box")?.paint).toMatchObject({ fill: "#fde68a", stroke: "#b45309" })
        expect(scene.marks.filter((k) => k.paint?.fill === "#fde68a").map((k) => k.id)).toEqual(["causes/Process#box"])
        expect(find(scene, "causes/Process")?.paint).toMatchObject({ stroke: "#b45309" })
      })
  )
})

import { expect, layer } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import { Ishikawa } from "effect-diagram/types/ishikawa"
import type { Model_ as Model } from "effect-diagram/types/ishikawa"
import { mermaid } from "effect-diagram/types/ishikawa/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "./corpus/ishikawa-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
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
      expect(Array.map(results, (r) => r.law)).toEqual([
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
      expect(Array.map(Array.filter(results, (r) => !r.ok), (r) => `${r.law}: ${r.message}`)).toEqual([])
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
    expect(Array.map(problems, (p) => p.message)).toEqual([
      "/causes/drivers is not kept",
      "the text adds {\"id\":\"Too_few_drivers\",\"label\":\"Too few drivers\",\"parent\":… at /causes/Process"
    ])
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
        const mark = Option.getOrUndefined(Array.findFirst(wide.marks, (k) => k.id === `causes/${id}#box`))
        return isRect(mark) ? mark : undefined
      }
      const spine = Option.getOrUndefined(Array.findFirst(wide.marks, (k) => k.id === "spine"))
      const y = isPath(spine) ? spine.outline.contours[0]?.points[1] ?? 0 : 0
      expect(box("Process")?.y).toBeLessThan(y)
      expect(box("User")?.y).toBeGreaterThan(y)
      expect(box("Equipment")?.x).toBeLessThan(box("Process")?.x ?? 0)
      const parts = new Set(Array.map(wide.marks, (k) => k.part))
      expect(Array.every(m.causes, (c) => parts.has(`causes/${c.id}`))).toBe(true)
      const narrow = (yield* draw(m, 390)).scene
      expect(narrow.fit.form).toBe("list")
      const rows = Array.map(["Process", "Out_of_focus", "User"], (id) => narrow.points[`causes/${id}`]?.y ?? 0)
      Array.forEach(rows.slice(1), (r, i) => expect(r).toBeGreaterThan(rows[i] ?? 0))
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
        const find = (s: typeof scene, id: string) =>
          Option.getOrUndefined(Array.findFirst(s.marks, (k) => k.id === id))
        const was = find(plain, "causes/Out_of_focus#label")
        const now = find(scene, "causes/Out_of_focus#label")
        const em = 14
        // Both scenes are framed round their marks, so compare against a mark that does not move: the spine's head.
        const base = (s: typeof scene): readonly [number, number] => {
          const h = find(s, "spine#head")
          return isPath(h)
            ? [h.outline.contours[0]?.points[0] ?? 0, h.outline.contours[0]?.points[1] ?? 0]
            : [0, 0]
        }
        const b0 = base(plain)
        const b1 = base(scene)
        if (!isText(was) || !isText(now)) throw new Error("no label")
        expect([now.x - b1[0] - (was.x - b0[0]), now.y - b1[1] - (was.y - b0[1])]).toEqual([2 * em, -em])
        const bone = (s: typeof scene) => {
          const k = find(s, "causes/Out_of_focus")
          return isPath(k) ? globalThis.Array.from(k.outline.contours[0]?.points ?? []) : []
        }
        const p0 = bone(plain)
        const p1 = bone(scene)
        // Its start stays where it leaves its parent's bone; its end moves with its words.
        expect([(p1[0] ?? 0) - b1[0], (p1[1] ?? 0) - b1[1]]).toEqual([(p0[0] ?? 0) - b0[0], (p0[1] ?? 0) - b0[1]])
        expect([
          (p1.at(-2) ?? 0) - b1[0] - ((p0.at(-2) ?? 0) - b0[0]),
          (p1.at(-1) ?? 0) - b1[1] - ((p0.at(-1) ?? 0) - b0[1])
        ]).toEqual([2 * em, -em])
        expect(
          Array.map(
            Array.filter(problems, (p) => String.startsWith(p.at, "/layout/") || String.startsWith(p.at, "/look/")),
            (p) => [p.code, p.at]
          )
        )
          .toEqual([
            ["unhonored", "/layout/rules/1"],
            ["unhonored", "/look/rules/0/set/weight"]
          ])
        expect(find(scene, "causes/Process#box")?.paint).toMatchObject({ fill: "#fde68a", stroke: "#b45309" })
        expect(Array.map(Array.filter(scene.marks, (k) => k.paint?.fill === "#fde68a"), (k) => k.id)).toEqual([
          "causes/Process#box"
        ])
        expect(find(scene, "causes/Process")?.paint).toMatchObject({ stroke: "#b45309" })
      })
  )
})

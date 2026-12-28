import * as Testing from "@effect-diagram/testing/testing/text"
import { Info, VERSION } from "@effect-diagram/types/types/info"
import { mermaid } from "@effect-diagram/types/types/info/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import docs from "../../effect-diagram/test/corpus/info-docs.json" with { type: "json" }
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Info, mermaid)
const reading = td.reading()
const write = td.writing().succeed
const draw = td.drawing().succeedEffect
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("Info", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 2 examples", () => laws.verifyCorpusEffect(docs, "info", 2))

  it("reads showInfo, a title and a description, and writes them back", () => {
    const m = reading.succeed("info\n  showInfo\n  accTitle: About\n  accDescr {\n    Which version\n  }").model
    expect(m).toEqual({ showInfo: true, title: "About", description: "Which version" })
    expect(reading.succeed(write(m).text).model).toEqual(m)
    reading.fail("info\nshowVersion")
  })

  it.effect("draws the version under the title, inside a phone's width", () =>
    Effect.gen(function*() {
      const d = yield* draw({ title: "About" }, { width: 390 })
      expect(Array.map(d.scene.marks, (k) => k.id)).toEqual(["title", "version"])
      expect(Array.map(Array.filter(d.scene.marks, isText), (k) => k.lines)).toEqual([["About"], [
        `effect-diagram v${VERSION}`
      ]])
      expect(d.scene.width).toBeLessThanOrEqual(390)
    }))

  it.effect("says a look rule for it unhonored: it has no parts to set", () =>
    Effect.gen(function*() {
      const look = {
        rules: [
          { when: { type: "info" }, set: { color: "accent" } },
          { when: { type: "pie" }, set: { color: "accent" } }
        ]
      }
      const { problems } = yield* draw({ look }, { width: 768 })
      expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => [p.at, p.severity, p.fix?.[0]]))
        .toEqual([
          ["/look/rules/0", "warning", { op: "remove", path: "/look/rules/0" }]
        ])
    }))
})

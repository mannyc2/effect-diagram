import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { Info, VERSION } from "effect-diagram/types/info"
import type { Model_ as Model } from "effect-diagram/types/info"
import { mermaid } from "effect-diagram/types/info/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import pkg from "../package.json" with { type: "json" }
import docs from "./corpus/info-docs.json" with { type: "json" }

const read = (text: string) => Mermaid.read([mermaid])(text).pipe(Result.getOrThrow)

describe("Info", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Info)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 2 examples", () =>
    Effect.gen(function*() {
      const examples = docs.map((text, i) => ({ name: `info #${i}`, text }))
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 2, total: 2 })
    }))

  it("reads showInfo, a title and a description, and writes them back", () => {
    const m = read("info\n  showInfo\n  accTitle: About\n  accDescr {\n    Which version\n  }").model as Model
    expect(m).toEqual({ showInfo: true, title: "About", description: "Which version" })
    expect(read(Mermaid.write(mermaid)(m).text).model).toEqual(m)
    expect(Result.isFailure(Mermaid.read([mermaid])("info\nshowVersion"))).toBe(true)
  })

  it("draws the version, which is the package's", () => {
    expect(VERSION).toBe(pkg.version)
    const d = Effect.runSync(
      Diagram.draw(Info)({ title: "About" }, { width: 390 }).pipe(Effect.provide(Testing.fixedText()))
    )
    expect(d.scene.marks.map((k) => k.id)).toEqual(["title", "version"])
    expect(d.scene.width).toBeLessThanOrEqual(390)
  })

  it("says a look rule for it unhonored: it has no parts to set", () => {
    const look = {
      rules: [{ when: { type: "info" }, set: { color: "accent" } }, { when: { type: "pie" }, set: { color: "accent" } }]
    }
    const { problems } = Effect.runSync(
      Diagram.draw(Info)({ look }, { width: 768 }).pipe(Effect.provide(Testing.fixedText()))
    )
    expect(problems.filter((p) => p.code === "unhonored").map((p) => [p.at, p.severity, p.fix?.[0]])).toEqual([
      ["/look/rules/0", "warning", { op: "remove", path: "/look/rules/0" }]
    ])
  })
})

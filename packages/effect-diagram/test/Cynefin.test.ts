import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { Cynefin } from "effect-diagram/types/cynefin"
import type { Model_ as Model } from "effect-diagram/types/cynefin"
import { mermaid } from "effect-diagram/types/cynefin/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/cynefin-docs.json" with { type: "json" }

const read = (text: string) => Mermaid.read([mermaid])(text).pipe(Result.getOrThrow)
const model = (text: string) => read(text).model as Model
const draw = (m: Model, width?: number) =>
  Effect.runSync(Diagram.draw(Cynefin)(m, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("Cynefin", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Cynefin)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 3 examples", () =>
    Effect.gen(function*() {
      const examples = docs.map((text, i) => ({ name: `cynefin #${i}`, text }))
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 3, total: 3 })
    }))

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
    const r = read(text)
    const m = r.model as Model
    expect(m).toMatchObject({ title: "Triage", seed: 42, showDescriptions: false })
    expect(m.domains.map((d) => d.id)).toEqual(["complex", "clear", "chaotic"])
    expect(m.items).toEqual([
      { id: "Probe", domain: "complex", text: "Probe" },
      { id: "Sense", domain: "complex", text: "Sense" },
      { id: "Restart", domain: "clear", text: "Restart" }
    ])
    expect(m.moves).toEqual([
      { id: "complex-chaotic", from: "complex", to: "chaotic", label: "Lost control" },
      { id: "clear-chaotic", from: "clear", to: "chaotic" }
    ])
    expect(read(Mermaid.write(mermaid)(m).text).model).toEqual(m)
  })

  it("keeps a later block's items, reported, and refuses what is not a domain", () => {
    const r = read("cynefin-beta\n  clear\n    \"a\"\n  clear\n    \"b\"")
    expect((r.model as Model).items.map((i) => i.text)).toEqual(["b"])
    expect(r.problems.map((p) => p.code)).toEqual(["lossy"])
    for (const bad of ["complex --> simple", "\"an item first\"", "complex \"a\" b"]) {
      expect(Result.isFailure(Mermaid.read([mermaid])(`cynefin-beta\n${bad}`))).toBe(true)
    }
  })

  it("draws the five domains in the room, counting what confusion cannot show", () => {
    const m = model(
      `cynefin-beta\n  confusion\n    "a"\n    "b"\n    "c"\n    "d"\n  complex --> complicated : "Pattern"`
    )
    const d = draw(m, 390)
    expect(d.scene.width).toBeLessThanOrEqual(390)
    expect(d.scene.marks.filter((k) => k.role === "group").length).toBe(5)
    expect(d.scene.marks.some((k) => k.id === "more.confusion")).toBe(true)
    expect(d.problems.map((p) => p.code)).toContain("omitted")
    expect(d.scene.marks.some((k) => k.id === "moves/complex-complicated#label")).toBe(true)
  })
})

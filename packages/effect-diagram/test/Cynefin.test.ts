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
    expect(r.problems.map((p) => [p.code, p.severity])).toEqual([["lossy", "info"]])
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

  it("honours Nudge on items and words, keeps the regions, and applies the look's rules", () => {
    // Cynefin reported every layout rule unhonored and ignored the look's rules silently.
    const base = model(docs[1] ?? "")
    const [item, move] = [base.items[0]?.id ?? "", base.moves[0]?.id ?? ""]
    const rules = [
      { _tag: "Nudge" as const, targets: [item], dx: 1, dy: 1 },
      { _tag: "Nudge" as const, targets: ["complex"], dx: -1 },
      { _tag: "Align" as const, targets: [item], axis: "x" as const }
    ]
    const look = {
      rules: [{ when: { collection: "domains", ids: ["clear"] }, set: { fill: "#dcfce7", weight: 700 as const } }]
    }
    const plain = draw(base, 1440).scene
    const { problems, scene } = draw({ ...base, layout: { rules }, look }, 1440)
    const box = (s: typeof scene, id: string) => {
      const k = s.marks.find((m) => m.id === id)
      return k === undefined
        ? undefined
        : [
          Math.round(k._tag === "Rect" || k._tag === "Text" ? k.x : 0),
          Math.round(k._tag === "Rect" || k._tag === "Text" ? k.y : 0)
        ]
    }
    const shift = (id: string) => {
      const [a, b] = [box(plain, id) ?? [0, 0], box(scene, id) ?? [0, 0]]
      return [(b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0)]
    }
    expect(shift(`items/${item}`)).toEqual([14, 14])
    expect(shift(`items/${item}#text`)).toEqual([14, 14])
    expect(shift("label.complex")).toEqual([-14, 0])
    const region = (s: typeof scene) => s.marks.find((m) => m.id === "region.complex")
    expect(region(scene)?._tag === "Path" && region(plain)?._tag === "Path").toBe(true)
    expect(JSON.stringify(region(scene))).toBe(JSON.stringify(region(plain)))
    expect(problems.filter((p) => p.at.startsWith("/layout/") || p.at.startsWith("/look/")).map((p) => [p.code, p.at]))
      .toEqual([
        ["unhonored", "/layout/rules/2"],
        ["unhonored", "/look/rules/0/set/weight"]
      ])
    expect(scene.marks.filter((m) => m.paint?.fill === "#dcfce7").map((m) => m.id)).toEqual(["region.clear"])
    const still = draw({ ...base, layout: { rules: [{ _tag: "Nudge", targets: [`moves/${move}`], dx: 1 }] } }, 1440)
    expect(still.problems.filter((p) => p.at.startsWith("/layout/")).map((p) => p.code)).toEqual(
      base.moves[0]?.label === undefined ? ["unmet"] : []
    )
  })
})

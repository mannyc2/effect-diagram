import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Packet } from "effect-diagram/types/packet"
import type { Model_ as Model } from "effect-diagram/types/packet"
import { mermaid } from "effect-diagram/types/packet/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/packet-docs.json" with { type: "json" }

const read = (text: string) => Mermaid.read([mermaid])(text).pipe(Result.getOrThrow)
const model = (text: string) => read(text).model as Model
const draw = (m: Model, width?: number) =>
  Effect.runSync(Diagram.draw(Packet)(m, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("Packet", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Packet)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 4 examples", () =>
    Effect.gen(function*() {
      const examples = docs.map((text, i) => ({ name: `packet #${i}`, text }))
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 4, total: 4 })
    }))

  it("reads ranges, single bits, counts and the config, and writes them back", () => {
    const m = model(`---
config:
  packet:
    bitsPerRow: 16
    bitOrder: descending
---
packet-beta
title UDP
0-15: "Source Port"
+8: "Flags"
24: "Last \\"bit\\""
25-31: "Flags"`)
    expect(m).toMatchObject({ title: "UDP", bitsPerRow: 16, bitOrder: "descending" })
    expect(m.fields).toEqual([
      { id: "Source_Port", label: "Source Port", bits: 16 },
      { id: "Flags", label: "Flags", bits: 8 },
      { id: "Last_bit_", label: "Last \"bit\"", bits: 1 },
      { id: "Flags_2", label: "Flags", bits: 7 }
    ])
    expect(read(Mermaid.write(mermaid)(m).text).model).toEqual(m)
  })

  it("refuses a gap, an overlap and a field that ends before it starts", () => {
    for (const bad of ["0-7: \"A\"\n9-15: \"B\"", "0-7: \"A\"\n4-15: \"B\"", "7-0: \"A\""]) {
      expect(Result.isFailure(Mermaid.read([mermaid])(`packet\n${bad}`))).toBe(true)
    }
  })

  it("draws a grid with bit numbers, labels too wide under their row, and a list where the grid does not fit", () => {
    const m = model(docs[0] ?? "")
    const wide = draw(m).scene
    expect(wide.marks.filter((k) => k.role === "node").length).toBe(18)
    expect(wide.marks.some((k) => k.id === "fields/Source_Port#bit-0")).toBe(true)
    const narrow = draw(m, 390)
    expect(narrow.scene.fit.form).toBe("list")
    expect(narrow.scene.width).toBeLessThanOrEqual(390)
    const mid = draw(m, 768)
    expect(mid.scene.fit.form).toBe("grid")
    expect(mid.problems.map((p) => p.code)).toContain("moved-label")
  })

  it("draws every bit number a field starts and ends at: one that would touch the one before goes up a line", () => {
    // TCP's flags (RFC 9293): eight one-bit fields side by side, whose numbers do not fit one line at 768 px.
    const m = model(
      `packet\n0-95: "Ports, sequence and acknowledgment"\n96-99: "Data Offset"\n100-103: "Rsrvd"\n${
        ["CWR", "ECE", "URG", "ACK", "PSH", "RST", "SYN", "FIN"].map((f, i) => `${104 + i}: "${f}"`).join("\n")
      }\n112-127: "Window"`
    )
    for (const width of [640, 700, 768, 1440]) {
      const { scene, problems } = draw(m, width)
      expect(scene.fit.form).toBe("grid")
      expect(problems.map((p) => p.code)).not.toContain("thinned-ticks")
      const bits = scene.marks.filter((k) => k._tag === "Text" && k.id.includes("#bit-"))
      for (let n = 96; n <= 127; n++) {
        const at = n < 104 || n > 111 ? [96, 99, 100, 103, 112, 127] : [n]
        if (at.includes(n)) expect(bits.some((k) => k.id.endsWith(`#bit-${n}`)), `${width}: ${n}`).toBe(true)
      }
      const boxes = bits.map((k) => Scene.bounds([k]))
      const touching = boxes.filter((a, i) =>
        boxes.some((b, j) =>
          j !== i && a.x < b.x + b.width + 4 && b.x < a.x + a.width + 4 && a.y < b.y + b.height && b.y < a.y + a.height
        )
      )
      expect(touching, `${width}`).toEqual([])
    }
  })

  it("paints a field's box and words from a look rule, hides a field, and says what it does not draw", () => {
    const m = model("packet\n0-15: \"Source\"\n16-31: \"Target\"")
    const look = {
      rules: [
        {
          when: { ids: ["Source"] },
          set: { fill: "danger", stroke: "accentLine", color: "accent", shape: "pill" as const }
        },
        { when: { ids: ["Target"] }, set: { hidden: true } }
      ]
    }
    const grid = draw({ ...m, look }, 1440)
    const paint = (s: Scene.Scene, id: string) => s.marks.find((k) => k.id === id)?.paint
    expect(paint(grid.scene, "fields/Source")).toMatchObject({ fill: "danger", stroke: "accentLine" })
    expect(paint(grid.scene, "fields/Source#label")?.fill).toBe("accent")
    expect(grid.scene.marks.some((k) => k.part === "fields/Target")).toBe(false)
    expect(grid.problems.filter((p) => p.code === "unhonored").map((p) => [p.at, p.fix?.[0]])).toEqual([
      ["/look/rules/0/set/shape", { op: "remove", path: "/look/rules/0/set/shape" }]
    ])
    // In the list a field's box is its bar; the box round it stays a press target with no fill.
    const list = draw({ ...m, look }, 200).scene
    expect(list.fit.form).toBe("list")
    expect(paint(list, "fields/Source#bar-1")?.fill).toBe("danger")
    expect(paint(list, "fields/Source")?.fill).toBe("none")
  })

  it("keeps each field at its bits, saying why it honours no Nudge", () => {
    // It said every rule unhonored with no reason, and the declarations said every type honours `Nudge`.
    const m = model(docs[0] ?? "")
    const { problems } = draw({ ...m, layout: { rules: [{ _tag: "Nudge", targets: ["x"], dx: 1 }] } })
    expect(problems.filter((p) => p.at.startsWith("/layout/")).map((p) => [p.code, p.message])).toEqual([
      ["unhonored", "a packet places its parts itself and honours no Nudge rule: its fields sit at their bits"]
    ])
  })
})

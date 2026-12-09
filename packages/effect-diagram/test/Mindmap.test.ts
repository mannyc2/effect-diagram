import { expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Mindmap } from "effect-diagram/types/mindmap"
import type { Model_ as Model } from "effect-diagram/types/mindmap"
import { mermaid } from "effect-diagram/types/mindmap/mermaid"
import * as Effect from "effect/Effect"
import docs from "./corpus/mindmap-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Mindmap, mermaid)
const reading = td.reading()
const read = reading.succeed
const model = (text: string): Model => read(text).model
const write = td.writing().succeed
const draw = (m: Model, width = 1440) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const box = (scene: Scene.Scene, part: string) => {
  const mark = scene.marks.find((m) => m.part === part && m.role === "node")
  return mark?._tag === "Rect" ? mark : undefined
}

layer(Testing.TestTextMetrics.layer())("Mindmap", (it) => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Mindmap)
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

  it.effect("the corpus law holds on Mermaid's 13 examples", () => laws.verifyCorpusEffect(docs, "mindmap", 13))

  it("reads branches by indent, the shapes, icons, classes and markdown strings", () => {
    const m = model(`mindmap
  root((Topic))
    A[Square]
    ::icon(fa fa-book)
      deep
    B(Round)
    :::urgent large
    C)Cloud(
    D))Bang((
    E{{Hex}}
    F(Cloudy(
    Two words
    id1["\`**Bold** and
a second line\`"]`)
    expect(m.nodes.map((n) => [n.id, n.label, n.parent, n.shape])).toEqual([
      ["root", "Topic", undefined, "circle"],
      ["A", "Square", "root", "square"],
      ["deep", undefined, "A", undefined],
      ["B", "Round", "root", "rounded"],
      ["C", "Cloud", "root", "cloud"],
      ["D", "Bang", "root", "bang"],
      ["E", "Hex", "root", "hexagon"],
      ["F", "Cloudy", "root", "cloud"],
      ["Two_words", "Two words", "root", undefined],
      ["id1", "**Bold** and\na second line", "root", "square"]
    ])
    expect(m.nodes[1]?.icon).toBe("fa fa-book")
    expect(m.nodes[3]?.class).toBe("urgent large")
  })

  it("keeps repeated words apart, refuses a second root, and reads maxNodeWidth from front matter", () => {
    expect(model("mindmap\n  a\n    x\n    x\n    x_2").nodes.map((n) => n.id)).toEqual(["a", "x", "x_2", "x_2_2"])
    expect(JSON.stringify(reading.fail("mindmap\n  a\n  b"))).toContain("only one root")
    const front = read("---\nconfig:\n  mindmap:\n    maxNodeWidth: 120\n    padding: 4\n---\nmindmap\n  a")
    expect(front.model.maxNodeWidth).toBe(120)
    expect(front.problems.map((p) => p.code)).toEqual(["lossy"])
  })

  it("writes what Mermaid reads back: words for an unshaped node, id(-words-) when they would not give its id", () => {
    const m: Model = {
      title: "Plan",
      maxNodeWidth: 150,
      nodes: [
        { id: "plan", label: "The plan" },
        { id: "two", label: "Two\nlines", parent: "plan", shape: "square" },
        { id: "q", label: "say \"hi\"", parent: "plan" },
        { id: "words", parent: "plan", icon: "fa fa-x", class: "hot" }
      ]
    }
    const { problems, text } = write(m)
    expect(problems).toEqual([])
    expect(text).toContain("plan(-\"The plan\"-)\n")
    expect(text).toContain("two[\"`Two\nlines`\"]")
    expect(text).toContain("q(-\"say #quot;hi#quot;\"-)")
    expect(text).toContain("    words\n      ::icon(fa fa-x)\n      :::hot\n")
    expect(model(text)).toEqual(m)
  })

  it.effect("draws two-sided at width, the later half of the root's branches on its left, and an outline when narrow", () =>
    Effect.gen(function*() {
      const m = model(docs[0] ?? "")
      const wide = (yield* draw(m)).scene
      const x = (id: string) => wide.points[`nodes/${id}`]?.x ?? NaN
      expect(wide.fit.form).toBe("two-sided")
      expect(x("Origins")).toBeGreaterThan(x("root"))
      expect(x("Research")).toBeGreaterThan(x("root"))
      expect(x("Tools")).toBeLessThan(x("root"))
      expect(x("Mermaid")).toBeLessThan(x("Tools"))
      expect(box(wide, "nodes/Origins")?.radius).toBeGreaterThan(0)
      const narrow = (yield* draw(m, 390)).scene
      expect(narrow.fit.form).toBe("down")
      const rows = ["root", "Origins", "Long_history", "Popularisation"].map((id) =>
        narrow.points[`nodes/${id}`]?.y ?? 0
      )
      rows.slice(1).forEach((y, i) => expect(y).toBeGreaterThan(rows[i] ?? 0))
    }))

  it.effect("meets a branch before the root on the side facing it, its line crossing no label, as a branch after it", () =>
    Effect.gen(function*() {
      // mindmap-owasp-top10 and three more docs examples at 1440: the left half's lines ended at a box's top or bottom
      // centre and crossed their siblings' labels.
      const names = ["Broken access", "Cryptographic failures", "Injection", "Insecure design", "Misconfiguration"]
      const lines = [...names, ...names.map((b) => `${b} too`)].flatMap((b, i) => [
        `    b${i}[${b}]`,
        `      l${i}a(one idea)`,
        `      l${i}b(another)`
      ])
      const m = model(["mindmap", "  root((OWASP Top 10))", ...lines].join("\n"))
      const { scene } = yield* draw(m)
      expect(scene.fit.form).toBe("two-sided")
      const x = (id: string) => scene.points[`nodes/${id}`]?.x ?? NaN
      const before = m.nodes.filter((n) => n.parent === "root" && x(n.id) < x("root")).map((n) => n.id)
      expect(before.length).toBeGreaterThan(2)
      // Each label's box, and points along each line's curve (a start, then control, control, end).
      const labels = scene.marks.flatMap((k) => {
        if (k._tag !== "Text" || k.role !== "label") return []
        const w = Math.max(...k.widths)
        const left = k.anchor === "middle" ? k.x - w / 2 : k.anchor === "end" ? k.x - w : k.x
        return [{ part: k.part, left, top: k.y - k.font.size, w, h: k.lines.length * k.font.size }]
      })
      const along = (p: ReadonlyArray<number>) =>
        Array.from({ length: Math.floor((p.length - 2) / 6) * 17 }, (_, j) => {
          const [i, t] = [6 * Math.floor(j / 17), (j % 17) / 16]
          const at = (k: number) => p[i + k] ?? 0
          const b = (k: number) =>
            (1 - t) ** 3 * at(k) + 3 * (1 - t) ** 2 * t * at(k + 2) + 3 * (1 - t) * t ** 2 * at(k + 4) +
            t ** 3 * at(k + 6)
          return [b(0), b(1)] as const
        })
      for (const n of m.nodes.filter((n) => n.parent !== undefined)) {
        const line = scene.marks.find((k) => k.part === `nodes/${n.id}` && k.role === "edge")
        const p = line?._tag === "Path" ? Array.from(line.outline.points) : []
        const [ex, ey, b] = [p[p.length - 2] ?? NaN, p[p.length - 1] ?? NaN, box(scene, `nodes/${n.id}`)]
        if (b !== undefined && before.includes(n.id)) {
          expect([Math.round(ex), ey >= b.y && ey <= b.y + b.height], n.id).toEqual([Math.round(b.x + b.width), true])
        }
        const crossed = labels.filter((l) =>
          l.part !== `nodes/${n.id}` &&
          along(p).some(([px, py]) =>
            px > l.left + 1 && px < l.left + l.w - 1 && py > l.top + 1 && py < l.top + l.h - 1
          )
        )
        expect(crossed.map((l) => l.part), `${n.id}'s line`).toEqual([])
      }
    }))

  it.effect(
    "passes its two-sided form by unlaid where it can neither fit nor scale, drawing what the full ladder draws",
    () =>
      Effect.gen(function*() {
        const m = model(docs[0] ?? "")
        let laid = 0
        const counted = { ...Mindmap, drawing: (mm: Model, c: Diagram.Context) => (laid++, Mindmap.drawing(mm, c)) }
        const bare = { ...counted, forms: Mindmap.forms.map(({ needs: _, ...f }) => f) }
        for (const width of [390, 816, 1440]) {
          laid = 0
          const told = yield* Diagram.draw(counted)(m, { width })
          const once = laid
          laid = 0
          const all = yield* Diagram.draw(bare)(m, { width })
          expect(told).toEqual(all)
          expect(once).toBe(width === 1440 ? 1 : laid - 1)
        }
      })
  )

  it.effect("puts the root in the accent tint, joins each idea to its parent, and reports icons omitted", () =>
    Effect.gen(function*() {
      const m = model("mindmap\n  root((Topic))\n    a\n    ::icon(fa fa-book)\n    b")
      const { problems, scene } = yield* draw(m)
      const root = scene.marks.find((mark) => mark.part === "nodes/root" && mark.role === "node")
      expect(root?.paint?.fill).toBe("accentTint")
      expect(scene.marks.filter((mark) => mark.role === "edge").map((mark) => mark.part)).toEqual([
        "nodes/a",
        "nodes/b"
      ])
      expect(problems.filter((p) => p.code === "omitted").map((p) => [p.severity, p.at])).toEqual([
        ["warning", "/nodes/a/icon"]
      ])
    }))
})

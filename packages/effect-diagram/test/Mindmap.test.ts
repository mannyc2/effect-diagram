import { expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Mindmap } from "effect-diagram/types/mindmap"
import type { Model_ as Model } from "effect-diagram/types/mindmap"
import { mermaid } from "effect-diagram/types/mindmap/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import docs from "./corpus/mindmap-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Mindmap, mermaid)
const reading = td.reading()
const read = reading.succeed
const model = (text: string): Model => read(text).model
const write = td.writing().succeed
const draw = (m: Model, width = 1440) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const box = (scene: Scene.Scene, part: string) => {
  const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.part === part && m.role === "node"))
  return isRect(mark) ? mark : undefined
}

layer(Testing.TestTextMetrics.layer())("Mindmap", (it) => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Mindmap)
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
    expect(Array.map(m.nodes, (n) => [n.id, n.label, n.parent, n.shape])).toEqual([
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
    expect(Array.map(model("mindmap\n  a\n    x\n    x\n    x_2").nodes, (n) => n.id)).toEqual([
      "a",
      "x",
      "x_2",
      "x_2_2"
    ])
    expect(Formatter.format(reading.fail("mindmap\n  a\n  b"))).toContain("only one root")
    const front = read("---\nconfig:\n  mindmap:\n    maxNodeWidth: 120\n    padding: 4\n---\nmindmap\n  a")
    expect(front.model.maxNodeWidth).toBe(120)
    expect(Array.map(front.problems, (p) => p.code)).toEqual(["lossy"])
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
      const rows = Array.map(
        ["root", "Origins", "Long_history", "Popularisation"],
        (id) => narrow.points[`nodes/${id}`]?.y ?? 0
      )
      Array.forEach(rows.slice(1), (y, i) => expect(y).toBeGreaterThan(rows[i] ?? 0))
    }))

  it.effect("meets a branch before the root on the side facing it, its line crossing no label, as a branch after it", () =>
    Effect.gen(function*() {
      // mindmap-owasp-top10 and three more docs examples at 1440: the left half's lines ended at a box's top or bottom
      // centre and crossed their siblings' labels.
      const names = ["Broken access", "Cryptographic failures", "Injection", "Insecure design", "Misconfiguration"]
      const lines = Array.flatMap([...names, ...Array.map(names, (b) => `${b} too`)], (b: string, i: number) => [
        `    b${i}[${b}]`,
        `      l${i}a(one idea)`,
        `      l${i}b(another)`
      ])
      const m = model(Array.join(["mindmap", "  root((OWASP Top 10))", ...lines], "\n"))
      const { scene } = yield* draw(m)
      expect(scene.fit.form).toBe("two-sided")
      const x = (id: string) => scene.points[`nodes/${id}`]?.x ?? NaN
      const before = Array.map(Array.filter(m.nodes, (n) => n.parent === "root" && x(n.id) < x("root")), (n) => n.id)
      expect(before.length).toBeGreaterThan(2)
      // Each label's box, and points along each line's curve (a start, then control, control, end).
      const labels = Array.flatMap(scene.marks, (k) => {
        if (!isText(k) || k.role !== "label") return []
        const w = Number.ReducerMax.combineAll(k.widths)
        const left = k.anchor === "middle" ? k.x - w / 2 : k.anchor === "end" ? k.x - w : k.x
        return [{ part: k.part, left, top: k.y - k.font.size, w, h: k.lines.length * k.font.size }]
      })
      const along = (p: ReadonlyArray<number>) =>
        globalThis.Array.from({ length: Math.floor((p.length - 2) / 6) * 17 }, (_, j) => {
          const i = 6 * Math.floor(j / 17)
          const t = (j % 17) / 16
          const at = (k: number) => p[i + k] ?? 0
          const b = (k: number) =>
            (1 - t) ** 3 * at(k) + 3 * (1 - t) ** 2 * t * at(k + 2) + 3 * (1 - t) * t ** 2 * at(k + 4) +
            t ** 3 * at(k + 6)
          return [b(0), b(1)] as const
        })
      for (const n of Array.filter(m.nodes, (n) => n.parent !== undefined)) {
        const line = Option.getOrUndefined(
          Array.findFirst(scene.marks, (k) => k.part === `nodes/${n.id}` && k.role === "edge")
        )
        const p = isPath(line) ? globalThis.Array.from(line.outline.contours[0]?.points ?? []) : []
        const ex = p[p.length - 2] ?? NaN
        const ey = p[p.length - 1] ?? NaN
        const b = box(scene, `nodes/${n.id}`)
        if (b !== undefined && before.includes(n.id)) {
          expect([Math.round(ex), Number.between(ey, { minimum: b.y, maximum: b.y + b.height })], n.id).toEqual([
            Math.round(b.x + b.width),
            true
          ])
        }
        const crossed = Array.filter(labels, (l) =>
          l.part !== `nodes/${n.id}` &&
          Array.some(along(p), ([px, py]) =>
            px > l.left + 1 && px < l.left + l.w - 1 && py > l.top + 1 && py < l.top + l.h - 1))
        expect(Array.map(crossed, (l) => l.part), `${n.id}'s line`).toEqual([])
      }
    }))

  it.effect(
    "passes its two-sided form by unlaid where it can neither fit nor scale, drawing what the full ladder draws",
    () =>
      Effect.gen(function*() {
        const m = model(docs[0] ?? "")
        let laid = 0
        const counted = { ...Mindmap, drawing: (mm: Model, c: Diagram.DrawAttempt) => (laid++, Mindmap.drawing(mm, c)) }
        const bare = { ...counted, forms: Array.map(Mindmap.forms, ({ needs: _, ...f }) => f) }
        for (const width of [390, 816, 1440]) {
          laid = 0
          const told = yield* Diagram.draw(counted, m, { width })
          const once = laid
          laid = 0
          const all = yield* Diagram.draw(bare, m, { width })
          expect(told).toEqual(all)
          expect(once).toBe(width === 1440 ? 1 : laid - 1)
        }
      })
  )

  it.effect("puts the root in the accent tint, joins each idea to its parent, and reports icons omitted", () =>
    Effect.gen(function*() {
      const m = model("mindmap\n  root((Topic))\n    a\n    ::icon(fa fa-book)\n    b")
      const { problems, scene } = yield* draw(m)
      const root = Option.getOrUndefined(
        Array.findFirst(scene.marks, (mark) => mark.part === "nodes/root" && mark.role === "node")
      )
      expect(root?.paint?.fill).toBe("accentTint")
      expect(Array.map(Array.filter(scene.marks, (mark) => mark.role === "edge"), (mark) => mark.part)).toEqual([
        "nodes/a",
        "nodes/b"
      ])
      expect(Array.map(Array.filter(problems, (p) => p.code === "omitted"), (p) => [p.severity, p.at])).toEqual([
        ["warning", "/nodes/a/icon"]
      ])
    }))
})

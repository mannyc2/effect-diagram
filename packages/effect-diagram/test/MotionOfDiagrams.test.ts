/** Motion on whole diagrams: a flowchart re-formed, edited and repainted, and the toy built part by part. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Transition from "effect-diagram/Transition"
import { Flowchart, Model as FlowchartModel } from "effect-diagram/types/flowchart"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { isPath, isRect } from "./tags.ts"
import { example, Toy } from "./toy.ts"

const isModel = Schema.is(FlowchartModel)
/** A timeline's reveal step. */
const isReveal = /*#__PURE__*/ Data.taggedEnum<Motion.Step>().$is("Reveal")
const draw = (text: string, width: number): Effect.Effect<Scene.Scene> => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r) || !isModel(r.success.model)) throw new Error("does not read")
  return Effect.map(Effect.orDie(Diagram.draw(Flowchart, r.success.model, { width })), (d) => d.scene).pipe(
    Effect.provide(Testing.fixedText())
  )
}
const CHART = `flowchart LR
  a[Start] --> b{Check}
  b -->|yes| c[Ship it]
  b -->|no| d[Fix]
  d --> b
  c --> e[Deploy to production]
  e --> f[Monitor]
  f --> g[Celebrate the release]
  g --> h[Retro]`
// The same chart re-formed (wide at 1440, a rail at 390), and edited (Fix gone, a node added).
const charts = Effect.all({
  wide: draw(CHART, 1440),
  rail: draw(CHART, 390),
  edited: draw(String.replace(CHART, /\n.*d\[Fix\]\n.*d --> b/, "\n  h --> i[Again]"), 1440)
}, { concurrency: 1 })

const ids = (scene: Scene.Scene) => Array.map(scene.marks, (m) => m.id)
const box = (scene: Scene.Scene, part: string) => Scene.bounds(Scene.ofPart(scene, part))

describe("Motion on whole diagrams", () => {
  it.effect("a settled morph returns its target scene itself, a re-form and an edit alike", () =>
    Effect.gen(function*() {
      const { edited, rail, wide } = yield* charts
      expect(rail.fit.form).toBe("rail")
      expect(wide.fit.form).toBe("wide")
      for (const [from, to] of [[wide, rail], [rail, wide], [wide, edited]] as const) {
        const tr = Transition.between(from, to)
        expect(tr.durationMs).toBe(200)
        expect(tr.at(0)).toBe(from)
        expect(tr.at(200)).toBe(to)
        expect(tr.at(1e9)).toBe(to)
        const mid = tr.at(100)
        expect(new Set(ids(mid)).size).toBe(mid.marks.length)
      }
    }))

  it.effect("an edit moves what stays, fades out what left and fades in what came", () =>
    Effect.gen(function*() {
      const { edited, wide } = yield* charts
      const mid = Transition.between(wide, edited, { curve: "linear" }).at(100)
      const opacity = (id: string) =>
        Option.getOrUndefined(Array.findFirst(mid.marks, (m) => m.id === id))?.paint?.opacity
      expect(opacity("nodes/d")).toBe(0.5)
      expect(opacity("nodes/i")).toBe(0.5)
      const moved = Array.filter(
        Array.map(["a", "b", "c", "e", "f", "g", "h"], (n) => `nodes/${n}`),
        (p) => box(wide, p).x !== box(edited, p).x || box(wide, p).y !== box(edited, p).y
      )
      expect(moved.length).toBeGreaterThan(0)
      for (const p of moved) {
        const from = box(wide, p)
        const to = box(edited, p)
        const now = box(mid, p)
        expect([now.x, now.y]).toEqual(
          Array.map([(from.x + to.x) / 2, (from.y + to.y) / 2], (v) => expect.closeTo(v, 6))
        )
      }
      // A line keeps its segment count when it has the same one in both, and lands on the target's points.
      const edge = (scene: Scene.Scene) =>
        Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === "edges/c->e"))
      const late = edge(Transition.between(wide, edited, { curve: "linear" }).at(199.999))
      const target = edge(edited)
      if (!isPath(late) || !isPath(target)) throw new Error("edges are paths")
      expect(late.outline.contours[0]?.points.length).toBe(target.outline.contours[0]?.points.length)
      Array.forEach(late.outline.contours[0]?.points ?? [], (v, i) =>
        expect(v).toBeCloseTo(target.outline.contours[0]?.points[i] ?? NaN, 1))
    }))

  it.effect("a paint change cross-fades two copies, and a shape of another kind morphs through an outline", () =>
    Effect.gen(function*() {
      const { wide } = yield* charts
      const restyled = {
        ...wide,
        marks: Array.map(wide.marks, (m) => (m.id === "nodes/a" ? { ...m, paint: { fill: "accent" } } : m))
      }
      const mid = Transition.between(wide, restyled, { curve: "linear" }).at(100)
      const copies = Array.filter(mid.marks, (m) => m.part === "nodes/a" && m.role === "node")
      expect(Array.map(copies, (m) => [m.id, m.paint?.fill, m.paint?.opacity])).toEqual([
        ["nodes/a~from", "surface", 0.5],
        ["nodes/a", "accent", 0.5]
      ])
      // A box turning into a diamond (other ids, paired by row): a path with equal segment counts all the way.
      const square: Scene.Mark = { _tag: "Rect", id: "s", role: "node", row: 1, x: 0, y: 0, width: 40, height: 40 }
      const diamond = Option.getOrUndefined(Array.findFirst(wide.marks, (m) => m.id === "nodes/b"))
      if (diamond === undefined) throw new Error("the diamond")
      const tr = Transition.between(Scene.overlay(Scene.empty(100, 100), [square]), {
        ...Scene.empty(100, 100),
        marks: [{ ...diamond, row: 1 }]
      })
      const shape = tr.at(100).marks[0]
      expect(shape?._tag).toBe("Path")
      expect(isPath(shape) && ((shape.outline.contours[0]?.points.length ?? 0) - 2) / 6).toBe(24)
    }))

  it.effect("a build reveals a drawn scene part by part in reading order, lines growing, on its one layout", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Toy, example)
      const tl = Motion.build(scene, { step: 100 })
      expect(tl.steps[0]).toEqual({ _tag: "Show", scene })
      const parts = Array.map(Scene.parts(scene), (p) => p.part)
      // `order` replaces reading order; a part's reveal takes 400 ms by default.
      expect(Motion.build(scene, { order: ["x"] }).steps.slice(1)).toEqual([{
        _tag: "Reveal",
        targets: ["x"],
        duration: 400
      }])
      expect(Array.map(tl.steps.slice(1), (s) => (isReveal(s) ? s.targets : []))).toEqual(
        Array.map(parts, (p) => [p])
      )
      expect(tl.durationMs).toBe(parts.length * 100)
      expect(tl.at(tl.duration)).toBe(scene)
      // Before its turn a part is not drawn; marks of no part (the title) are there from the start.
      const late = parts.length - 1
      const lastPart = parts[late] ?? ""
      expect(Array.some(tl.at(0).marks, (m) => m.part === lastPart)).toBe(false)
      expect(Array.filter(tl.at(0).marks, (m) => m.part === undefined)).toEqual(
        Array.filter(scene.marks, (m) => m.part === undefined)
      )
      // A line grows from its start: half way through its reveal it is half as long.
      const edge = Option.getOrUndefined(
        Array.findFirst(
          scene.marks,
          (m): m is Scene.Path => isPath(m) && m.role === "edge" && !m.outline.contours[0]?.closed
        )
      )
      const at = parts.indexOf(edge?.part ?? "")
      const half = Option.getOrUndefined(Array.findFirst(tl.at(at * 100 + 50).marks, (m) => m.id === edge?.id))
      if (edge === undefined || !isPath(half)) throw new Error("an edge mid-reveal")
      expect(Scene.length(half.outline)).toBeCloseTo(Scene.length(edge.outline) / 2, 6)
      // Laid out once: every frame's marks sit where the whole drawing put them.
      const placed = new Map(Array.map(scene.marks, (m) => [m.id, m]))
      expect(
        Array.every(
          Array.filter(tl.at(at * 100 + 50).marks, isRect),
          (m) => isRect(placed.get(m.id))
        )
      )
        .toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))
})

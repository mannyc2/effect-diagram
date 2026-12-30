/**
 * Text on the toy type's drawings as they are fitted: no smaller than it was before a drawing was scaled to its
 * container, and each overlap of two labels told. The figures print as they are checked.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { isText } from "./tags.ts"
import { example, type Model, Toy } from "./toy.ts"

const ids = ["plan", "draft", "review", "revise", "approve", "publish", "measure", "archive"]
/** A chain of eight steps, three in a group: wide at 1440, tall below. */
const chain: Model = {
  title: "Pipeline",
  nodes: Array.map(ids, (id, i) => ({ id, label: `${id} step`, ...(i > 0 && i < 4 ? { group: "work" } : {}) })),
  edges: Array.map(
    ids.slice(1),
    (id, i) => ({ from: ids[i] ?? "", to: id, ...(i % 2 === 0 ? { label: `then ${i}` } : {}) })
  ),
  groups: [{ id: "work", label: "Writing" }],
  notes: [{ type: "text", id: "n1", text: "Each step hands its work to the next.", on: "plan" }]
}

/** Example and fifty generated models, as the laws sample them. */
const samples = Effect.map(
  Arbitrary.sampleEffect(Testing.arbitrary(Toy), { count: 50, seed: 1, size: 8 }),
  (models): ReadonlyArray<Model> => [example, chain, ...models]
)
const median = (xs: ReadonlyArray<number>) => Array.sort(xs, Number.Order)[Math.floor(xs.length / 2)] ?? NaN

describe("text on a fitted drawing", () => {
  it.effect("keeps text at least as large as today's when a width-less drawing is scaled to its container", () =>
    Effect.gen(function*() {
      const drawn = yield* Effect.forEach(yield* samples, (m) => Diagram.draw(Toy, m), { concurrency: 1 })
      const scenes = Array.filter(Array.map(drawn, (d) => d.scene), (s) => s.fit.smallestText > 0)
      for (const [container, today] of [[390, 5.73], [768, 11.28]] as const) {
        const sizes = Array.map(scenes, (s) => s.fit.smallestText * Math.min(1, container / (s.width * s.fit.scale)))
        // @effect-diagnostics-next-line globalConsoleInEffect:off
        console.log(
          `text scaled to ${container} px: smallest ${Number.ReducerMin.combineAll(sizes).toFixed(2)} px, median ${
            median(sizes).toFixed(2)
          } over ${sizes.length} drawings (today ${today})`
        )
        expect(Number.ReducerMin.combineAll(sizes)).toBeGreaterThanOrEqual(today)
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("reports every label overlap r11 counts on fitted scenes", () =>
    Effect.gen(function*() {
      let pairs = 0
      let unreported = 0
      let drawings = 0
      for (const model of yield* samples) {
        for (let width = 320; width <= 1440; width += 80) {
          const { problems, scene } = yield* Diagram.draw(Toy, model, { width })
          drawings++
          for (const [a, b] of r11(scene)) {
            pairs++
            const said = (x: string, y: string) =>
              Array.some(problems, (p) =>
                p.code === "overlap" && String.startsWith(p.message, x) && p.related?.includes(y) === true)
            if (!said(a, b) && !said(b, a)) {
              unreported++
            }
          }
        }
      }
      // @effect-diagnostics-next-line globalConsoleInEffect:off
      console.log(`r11 label overlaps on ${drawings} fitted scenes: ${pairs}, unreported ${unreported}`)
      expect(unreported).toBe(0)
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

/**
 * r11's overlap count (bench/audit/harness.js), on a scene's geometry: text boxes from above the first baseline to
 * below the last, at the drawn scale, inset 20% vertically; a pair overlaps past 2 px² and 3% of the smaller box.
 */
const r11 = (scene: Scene.Scene): Array<readonly [string, string]> => {
  const k = scene.fit.scale
  const boxes = Array.flatMap(scene.marks, (m) => {
    if (!isText(m) || Array.every(m.lines, (l) => l === "")) return []
    const w = Math.max(0, ...m.widths)
    const x = m.anchor === "start" ? m.x : m.anchor === "middle" ? m.x - w / 2 : m.x - w
    const h = (m.font.lineHeight ?? 1.25) * m.font.size * (m.lines.length - 1) + m.font.size * 1.2
    const top = m.y - m.font.size * 0.95
    return [{ id: m.id, l: x * k, r: (x + w) * k, t: (top + 0.2 * h) * k, b: (top + 0.8 * h) * k }]
  })
  const out: Array<readonly [string, string]> = []
  Array.forEach(boxes, (a, i) =>
    Array.forEach(boxes.slice(i + 1), (b) => {
      const area = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) *
        Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t))
      const small = Math.min((a.r - a.l) * (a.b - a.t), (b.r - b.l) * (b.b - b.t))
      if (area > 2 && area > 0.03 * small) out.push([a.id, b.id])
    }))
  return out
}

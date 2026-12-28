/**
 * A quadrant chart's label on its halo: a dot dragged under another point's label brings the halo up by how far it
 * reaches into the label, never all at once, so a small move of the dot is a small change of the drawing.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { QuadrantChart } from "@effect-diagram/types/types/quadrant"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

/** The plot's width and height in px: 500 less a 32 px margin either side. */
const PLOT = 436
const HALO = "points/still#label#back"

/** A dot `dx` px right of the still one and `dy` px below it. */
const dot = (label: string, dx: number, dy: number, radius: number) => ({
  label,
  x: 0.5 + dx / PLOT,
  y: 0.5 - dy / PLOT,
  radius
})

/** Where the still dot's label is, below it, from the still dot: five glyphs of 6 px, and a px to spare. */
const inLabel = (dx: number, dy: number) => Math.abs(dx) <= 17 && dy > 6 && dy < 26

/** Small dots all round that place, closer than a label is wide or tall, so every other spot for it has one too. */
const around = Array.flatMap(
  Array.makeBy(13, (i) => (i - 6) * 12),
  (dx) =>
    Array.flatMap(
      Array.makeBy(13, (j) => (j - 6) * 8),
      (dy) => inLabel(dx, dy) || (dx === 0 && dy === 0) ? [] : [dot(".", dx, dy, 1)]
    )
)

/** The still dot's label, and how much of its halo shows, with a dot level with it and `px` right of where it starts. */
const haloAt = (px: number) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.draw(QuadrantChart, {
      points: [dot("still", 0, 0, 5), dot("b", px - 30, 16, 5), ...around]
    })
    const label = Array.findFirst(scene.marks, (m) => m.id === "points/still#label")
    const halo = Array.findFirst(scene.marks, (m) => m.id === HALO)
    return { label, shown: Option.match(halo, { onNone: () => 0, onSome: (m) => m.paint?.opacity ?? 1 }) }
  })

describe("quadrantChart: a label's halo", () => {
  it.effect("comes up over the first 8 px a dot reaches under the label, a step at a time, and then holds whole", () =>
    Effect.gen(function*() {
      const steps = yield* Effect.forEach(Array.makeBy(97, (i) => i / 4), haloAt, { concurrency: 1 })
      const shown = Array.map(steps, (s) => s.shown)
      // Clear of the label at first, and wholly under it at the end, the label where it was throughout.
      expect(shown[0]).toBe(0)
      expect(shown[shown.length - 1]).toBe(1)
      expect(Array.every(steps, (s) => JSON.stringify(s.label) === JSON.stringify(steps[0]?.label))).toBe(true)
      // A quarter px of the dot's move shows a thirty-second more of the halo at most: 8 px, two grid units, for the whole.
      for (const [before, after] of Array.zip(shown, Array.drop(shown, 1))) {
        expect(after).toBeGreaterThanOrEqual(before)
        expect(after - before).toBeLessThanOrEqual(1 / 32 + 1e-9)
      }
      expect(Array.some(shown, (o) => o > 0 && o < 1)).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))
})

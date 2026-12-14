// Draw your guess of the last decade of Mauna Loa CO₂, then reveal NOAA's measured curve. On a single-series xychart,
// the type's own drag varies each row's value along the y-axis within y.min..y.max. The page keeps it for the five
// next-decade points (2017–2025), holds the historical years (1995–2015) still, and wraps the 2025 drop with
// `Drag.onDrop` and `Drag.withDropTransition`: dropping 2025 keeps the reader's curve as "Your guess" and reveals
// NOAA's measured series beside it.
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type { Model_ as XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"

export const anchor = "2015"
export const decade: ReadonlyArray<string> = ["2017", "2019", "2021", "2023", "2025"]
export const revealAt = "2025"
export const yours = "Your guess"
export const measured = "Measured at Mauna Loa"

const round2 = (v: number) => Number.round(v, 2)

/** The chart starting flat after 2015, so the reader drags 2017–2025 into place. */
export const unplaced = (truth: XyChart): XyChart => {
  const base = Option.getOrUndefined(Array.findFirst(truth.rows, (r) => r.label === anchor))?.values[0]
  if (base === undefined || base === null) return truth
  return {
    ...truth,
    rows: Array.map(truth.rows, (r) => (decade.includes(r.label) ? { ...r, values: [base] } : r))
  }
}

/** The page's drag: single-series value drags on 2017–2025; dropping 2025 reveals the measured curve. */
export const guess = (truth: XyChart): Diagram.Override<XyChart> => (generated, model, part) => {
  const revealed = model.series.length > 1
  if (part.collection !== "rows" || !decade.includes(part.id) || revealed) return generated.stay
  if (part.id !== revealAt) return generated.all
  const byYear = new Map(Array.map(truth.rows, (r) => [r.label, r.values[0] ?? 0]))
  return generated.all.pipe(
    // The page's map sees the solved value before xychart's inner rounding, so round the 2025 guess here.
    Drag.onDrop((choice): Diagram.Choice => {
      const op = Option.getOrUndefined(Array.findFirst(choice.patch, (o) => o.path === `/rows/${revealAt}/values/0`))
      const fallback = Option.getOrUndefined(Array.findFirst(model.rows, (r) => r.label === revealAt))?.values[0] ?? 0
      const placed = op !== undefined && "value" in op && typeof op.value === "number" ? round2(op.value) : fallback
      const actualEnd = byYear.get(revealAt) ?? placed
      return {
        key: "reveal",
        gesture: "custom",
        label: `${yours} (${revealAt}: ${placed} ppm) against ${measured} (${actualEnd} ppm)`,
        patch: [
          { op: "replace", path: "/series/0/title", value: yours },
          { op: "add", path: "/series/-", value: { id: "measured", kind: "line", title: measured } },
          ...Array.map(model.rows, (r) => {
            const g = r.label === revealAt ? placed : (r.values[0] ?? 0)
            const actual = byYear.get(r.label) ?? g
            return { op: "replace" as const, path: `/rows/${r.label}/values`, value: [g, actual] }
          })
        ],
        layout: []
      }
    }),
    Drag.withDropTransition({ duration: 900, curve: "ease-in-out" })
  )
}

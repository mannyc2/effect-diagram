/**
 * Radar, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached, and how a CSV
 * table reads (`Data.csv`): the header names the axes after its first cell, and each row is a curve, its name first,
 * then a value per axis. A cell that is not a number stays text, so the Schema reports it at its curve.
 *
 * ```ts
 * import { Radar } from "effect-diagram/types/radar"
 * const model = { axes: [{ id: "speed" }, { id: "power" }, { id: "range" }], curves: [{ id: "a", values: [3, 4, 2] }] }
 * const { scene } = yield* Diagram.draw(Radar)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { csvNumber } from "@effect-diagram/core/kit/Model"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"
export type { Radar as Model_ } from "./model.ts"

/** A name as an id: what an id cannot hold becomes `-`. */
const idOf = (name: string, i: number) =>
  String.replace(String.replace(name, /[^\p{L}\p{N}_.-]+/gu, "-"), /^-+/, "") || `c${i + 1}`
const part = (name: string, i: number) => {
  const label = String.trim(name)
  const id = idOf(label, i)
  return id === label ? { id } : { id, label }
}

const table = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): unknown => ({
  axes: Array.map(header.slice(1), part),
  curves: Array.map(
    rows,
    (r, i) => ({ ...part(r[0] ?? "", i), values: Array.map(header.slice(1), (_, k) => csvNumber(r[k + 1])) })
  )
})

export const Radar = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    table,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "radar/empty", severity: "warning", summary: "The radar has no axes and no curves." },
      { code: "radar/axes", severity: "warning", summary: "Curves on fewer than the 3 axes a shape needs." },
      { code: "radar/range", severity: "warning", summary: "A scale whose top is not above its minimum (drawn one unit tall), or a value past the scale (drawn at its end)." }
    ],
    guide: {
      use: "A few things scored on the same handful of measures: products on features, players on skills.",
      avoid: "Many axes or many curves (the shapes blur), or measures with no common scale (an xychart per measure).",
      example: {
        title: "Grades",
        axes: [{ id: "math", label: "Math" }, { id: "science", label: "Science" }, { id: "art", label: "Art" }],
        curves: [{ id: "alice", label: "Alice", values: [85, 90, 70] }, {
          id: "bob",
          label: "Bob",
          values: [70, 75, 90]
        }],
        max: 100
      }
    }
  }))()

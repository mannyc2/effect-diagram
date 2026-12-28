/**
 * A row's values past the chart's series are drawn nowhere, so they change nothing that is drawn: each is said
 * (`xychart/values`), and neither the value axis, an `Order` by value nor a scale shared with siblings reads it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing/text"
import { resolve, XyChart } from "effect-diagram/types/xychart"
import type { Model_ as Model } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

const PAST = [1e9, -1e9, 1e301]
const ROWS = [[20, 30], [null, 45], [72, 60]]

const chart = (
  series: Model["series"],
  orientation: "vertical" | "horizontal",
  y: Model["y"],
  extra: ReadonlyArray<number>
): Model => ({
  orientation,
  series,
  ...(y === undefined ? {} : { y }),
  layout: { rules: [{ _tag: "Order", targets: { collection: "rows" }, by: "value" }] },
  rows: Array.map(ROWS, (v, i) => ({ label: `r${i}`, values: [...Array.take(v, series.length), ...extra] }))
})

const codes = (d: Diagram.Drawn, code: string) => Array.countBy(d.problems, (p) => p.code === code)

describe("xychart: values past the series", () => {
  for (const orientation of ["vertical", "horizontal"] as const) {
    for (const series of [[{ kind: "line" }], [{ kind: "bar" }, { kind: "line" }]] as const) {
      for (const y of [undefined, { min: 0, max: 100 }]) {
        const axis = y === undefined ? "the data's axis" : "an axis written"
        it.effect(`${orientation}, ${series.length} series, ${axis}: drawn as without them, and said`, () =>
          Effect.gen(function*() {
            const plain = yield* Diagram.draw(XyChart, chart(series, orientation, y, []))
            const longer = yield* Diagram.draw(XyChart, chart(series, orientation, y, PAST))
            expect(longer.scene.marks).toEqual(plain.scene.marks)
            expect(longer.scene.width).toBe(plain.scene.width)
            expect(longer.scene.height).toBe(plain.scene.height)
            // One warning a row, and no axis "widened to hold" a value nobody sees.
            expect([codes(plain, "xychart/values"), codes(longer, "xychart/values")]).toEqual([0, 3])
            expect(codes(longer, "xychart/range")).toBe(0)
            const shared = resolve([chart(series, orientation, y, PAST)])
            expect(shared[0]?.y).toEqual(resolve([chart(series, orientation, y, [])])[0]?.y)
          }).pipe(Effect.provide(Testing.fixedText())))
      }
    }
  }

  it("a chart whose only values are past its series shares no axis: it has no data of its own", () => {
    const none: Model = { series: [{ kind: "line" }], rows: [{ label: "a", values: [null, 1e9] }] }
    const filled: Model = { series: [{ kind: "line" }], rows: [{ label: "a", values: [40] }] }
    expect(resolve([none, filled])).toEqual([none, ...resolve([filled])])
  })
})

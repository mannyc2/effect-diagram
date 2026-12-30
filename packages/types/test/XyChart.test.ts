import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Data from "@effect-diagram/doc/Data"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { resolve, XyChart } from "@effect-diagram/types/types/xychart"
import { mermaid } from "@effect-diagram/types/types/xychart/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/xychart-docs.json" with { type: "json" }
import { isEllipse, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(XyChart, mermaid)
const read = td.reading().succeed
const write = td.writing().succeed
const draw = (model: XyChart, width = 768) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()
const { box, codes, mark } = TestDiagram.Asserts
const models = Array.map(docs, (text) => read(text).model)
const months = (n: number, long = false) =>
  globalThis.Array.from(
    { length: n },
    (_, i) => ({ label: long ? `the month called number ${i + 1}` : `m${i + 1}`, values: [i + 1] })
  )

const words = (scene: Scene.Scene, prefix: string) =>
  Array.flatMap(
    scene.marks,
    (k) => (isText(k) && String.startsWith(k.id, prefix) ? [Array.join(k.lines, " ")] : [])
  )

const years = globalThis.Array.from(
  { length: 68 },
  (_, i) => ({ label: globalThis.String(1958 + i), values: [20_000 + 100 * i] })
)

layer(Testing.TestTextMetrics.layer())("XyChart", (it) => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) yield* laws.verifyEffect(options)
    }))

  it.effect("the corpus law holds on Mermaid's eight examples", () => laws.verifyCorpusEffect(docs, "xychart", 8))

  it("reads both headers, the orientation, axes, series with titles and point labels, and gaps", () => {
    const { model, problems } = read(
      "xychart-beta horizontal\n  title \"Sales\"\n  x-axis \"Month\" [jan, \"feb 2\", mar]\n  y-axis \"Revenue\" 0 --> 10\n" +
        "  bar \"rev\" [1, 2.5, 3]\n  line [4 \"peak\", 5]"
    )
    expect(problems).toEqual([])
    expect(model).toEqual({
      orientation: "horizontal",
      title: "Sales",
      x: { title: "Month" },
      y: { title: "Revenue", min: 0, max: 10 },
      series: [{ kind: "bar", title: "rev" }, { kind: "line" }],
      rows: [
        { label: "jan", values: [1, 4], notes: ["", "peak"] },
        { label: "feb 2", values: [2.5, 5], notes: ["", ""] },
        { label: "mar", values: [3, null], notes: ["", ""] }
      ]
    })
    expect(Array.map(read("xychart\n  x-axis 0 --> 10\n  line [1, 2, 3]").model.rows, (r) => r.label)).toEqual([
      "0",
      "5",
      "10"
    ])
  })

  it("reports values past the last category and front matter it cannot hold", () => {
    const { model, problems } = read(
      "---\nconfig:\n  xyChart:\n    showLegend: false\n  themeVariables:\n    xyChart:\n      plotColorPalette: '#000'\n---\n" +
        "xychart\n  x-axis [a, b]\n  bar [1, 2, 3]"
    )
    expect(model.legend).toBe(false)
    expect(Array.map(model.rows, (r) => r.values)).toEqual([[1], [2]])
    expect(Array.map(problems, (p) => [p.code, p.severity])).toEqual([["lossy", "info"], ["lossy", "info"]])
  })

  it("writes what the model holds back as Mermaid and config", () => {
    const model: XyChart = {
      orientation: "vertical",
      title: "A \"quoted\" title",
      showValues: false,
      legend: true,
      width: 500,
      series: [{ kind: "bar" }],
      rows: [{ label: "a b", values: [1] }, { label: "c", values: [2e21] }]
    }
    const { text } = write(model)
    expect(text).toContain("showLegend: true")
    expect(read(text).model).toEqual(model)
  })

  it.effect("checks values and notes against the series, and axes, each with a fix", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        x: { min: 3, max: 1 },
        y: { min: 0 },
        series: [{ kind: "bar" }],
        rows: [{ label: "a", values: [1, 2], notes: [] }, { label: "b", values: [] }]
      })
      expect(Array.map(
        Array.filter(problems, (p) => String.startsWith(p.code, "xychart/")),
        (p) => [p.code, p.at, p.fix !== undefined]
      ))
        .toEqual([
          ["xychart/values", "/rows/a/values", true],
          ["xychart/notes", "/rows/a/notes", true],
          ["xychart/values", "/rows/b/values", true],
          ["xychart/axis", "/x", true],
          ["xychart/axis", "/y", false]
        ])
      const twice = Diagram.problems(XyChart, {
        series: [],
        rows: [{ label: "a", values: [] }, { label: "a", values: [] }]
      })
      expect(Array.map(twice, (p) => [p.code, p.at])).toEqual([["duplicate-id", "/rows/1"]])
    }))

  it.effect("reads CSV: the first column names the rows, a `line:` header makes a line, an empty cell is a gap", () =>
    Effect.gen(function*() {
      const read = yield* Data.csv(XyChart)("month,revenue,line: target\njan,\"1,000\",900\nfeb,,950\n")
      expect(read).toEqual({
        x: { title: "month" },
        series: [{ kind: "bar", title: "revenue" }, { kind: "line", title: "target" }],
        rows: [{ label: "jan", values: [1000, 900] }, { label: "feb", values: [null, 950] }]
      })
    }))

  it.effect("draws every input at 390, 768 and 1440 inside the room, every category labelled, nothing overlapping", () =>
    Effect.gen(function*() {
      for (const model of models) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
          expect(codes(problems)).not.toContain("scrolls")
          if (model.x?.min === undefined) { for (const row of model.rows) mark(scene, `rows/${row.label}#label`) }
        }
      }
    }))

  it.effect("tries the compact rows form before the full rows form, keeping every label", () =>
    Effect.gen(function*() {
      const short = { series: [{ kind: "bar" as const }], rows: months(24) }
      expect((yield* draw(short, 1440)).scene.fit.form).toBe("columns")
      const compact = yield* draw(short, 390)
      expect(compact.scene.fit.form).toBe("compact")
      expect(codes(compact.problems)).toContain("form-changed")
      const long = { series: [{ kind: "bar" as const }], rows: months(6, true) }
      const rows = yield* draw(long, 320)
      expect(rows.scene.fit.form).toBe("rows")
      for (const row of long.rows) expect(mark(rows.scene, `rows/${row.label}#label`)._tag).toBe("Text")
    }))

  it.effect("lists a point label with no room by its point under the chart, and says so", () =>
    Effect.gen(function*() {
      const model: XyChart = {
        series: [{ kind: "line" }],
        rows: Array.map(
          months(12),
          (r, i) => ({ ...r, values: [5], notes: [i % 2 === 0 ? "a rather long note here" : ""] })
        )
      }
      const { problems, scene } = yield* draw(model, 390)
      expect(codes(problems)).toContain("moved-label")
      expect(Array.filter(scene.marks, (m) => m.role === "note").length).toBeGreaterThan(0)
    }))

  it.effect("sizes the plot and bars, sets gaps, orders rows and nudges with layout rules", () =>
    Effect.gen(function*() {
      const base = { series: [{ kind: "bar" as const }], rows: months(3) }
      const rules = (...r: NonNullable<NonNullable<XyChart["layout"]>["rules"]>) =>
        draw({ ...base, layout: { rules: r } })
      const bar = (s: Scene.Scene, row: string) => box(s, `rows/${row}#0`)
      expect(bar((yield* rules({ _tag: "Size", targets: ["m2"], width: 10 })).scene, "m2").width).toBeCloseTo(10, 6)
      const ordered = (yield* rules({ _tag: "Order", targets: ["rows/m3", "rows/m1", "rows/m2"] })).scene
      expect(bar(ordered, "m3").x).toBeLessThan(bar(ordered, "m1").x)
      const plain = (yield* draw(base)).scene
      const gapped = (yield* rules({ _tag: "Gap", from: "m1", to: "m2", axis: "x", min: 40 })).scene
      expect(bar(gapped, "m2").x - bar(gapped, "m1").x).toBeGreaterThan(bar(plain, "m2").x - bar(plain, "m1").x)
      const nudged = (yield* rules({ _tag: "Nudge", targets: ["m1"], dy: 1 })).scene
      expect(bar(nudged, "m1").y - bar(plain, "m1").y).toBeCloseTo(14, 6)
    }))

  it.effect("reports a rule it does not honour and an engine that is not its own", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        series: [{ kind: "bar" }],
        rows: months(2),
        layout: { engine: "layered", rules: [{ _tag: "Pin", part: "rows/m1", x: 0, y: 0 }] }
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["unknown-engine", "/layout/engine"],
        ["unhonored", "/layout/rules/0"]
      ])
    }))

  it.effect("writes integer ticks under 10,000 without a separator, years among them", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ x: { min: 1958, max: 2025 }, series: [{ kind: "line" }], rows: years })
      const ticks = words(scene, "axis.")
      expect(Array.filter(ticks, (t) => /^19|^20[0-2]\d$/.test(t)).length).toBeGreaterThan(3)
      expect(Array.some(ticks, (t) => /^1,9|^2,0\d\d$/.test(t))).toBe(false)
      expect(Array.some(ticks, (t) => /^2\d,\d{3}$/.test(t))).toBe(true)
    }))

  it.effect("starts a bar chart's value axis at 0 and lays a line chart's axis line on the plot's bottom edge", () =>
    Effect.gen(function*() {
      const lowest = (scene: Scene.Scene) =>
        Number.ReducerMax.combineAll(
          Array.map(Array.filter(scene.marks, (k) => String.startsWith(k.id, "grid.")), (k) => Scene.bounds([k]).y)
        )
      const baseY = (scene: Scene.Scene) => box(scene, "axis.base").y
      for (const values of [[4.1, 30, 70], [312.5, 380, 431]]) {
        const lines = yield* draw({
          series: [{ kind: "line" }],
          rows: Array.map(values, (v, i) => ({ label: `w${i}`, values: [v] }))
        })
        expect(baseY(lines.scene)).toBeCloseTo(lowest(lines.scene), 6)
      }
      const bars = yield* draw({
        series: [{ kind: "bar" }],
        rows: [{ label: "a", values: [312] }, { label: "b", values: [431] }]
      })
      expect(words(bars.scene, "axis.")).toContain("0")
      expect(baseY(bars.scene)).toBeCloseTo(lowest(bars.scene), 6)
    }))
})

layer(Testing.TestTextMetrics.layer())("XyChart", (it) => {
  it.effect("reads an axis written high first low first, draws a one-value range from 0, and resolves no data to nothing", () =>
    Effect.gen(function*() {
      const rows = [{ label: "a", values: [10] }, { label: "b", values: [50] }, { label: "c", values: [90] }]
      const turned = yield* draw({ y: { min: 100, max: 0 }, series: [{ kind: "bar" }], rows })
      // 0 to 100, as xychart/axis's fix writes it, so no value is past it (it was 10 to 90, each value "outside").
      expect(codes(turned.problems)).toEqual(["xychart/axis"])
      const ends = (ticks: ReadonlyArray<string>) => [ticks[0], ticks[ticks.length - 1], new Set(ticks).size]
      expect(ends(words(turned.scene, "axis."))).toEqual(["0", "100", words(turned.scene, "axis.").length])
      // Bars from 0 to 10, 50 and 90: b's five times a's, c's nine times.
      const h = (r: string) => box(turned.scene, `rows/${r}#0`).height
      expect([h("b") / h("a"), h("c") / h("a")]).toEqual([expect.closeTo(5, 6), expect.closeTo(9, 6)])
      // A range of one value runs from 0 to it, at 0 from 0 to 1 as with no values: no label written twice.
      const one = [
        [{ series: [{ kind: "line" }], rows: [{ label: "p", values: [3] }] }, undefined],
        [{ series: [{ kind: "bar" }], rows: [{ label: "p", values: [0] }, { label: "q", values: [0] }] }, "1"],
        [{ y: { min: 5, max: 5 }, series: [{ kind: "bar" }], rows: [{ label: "p", values: [5] }] }, "5"]
      ] as const
      for (const [model, last] of one) {
        const ticks = words((yield* draw(model)).scene, "axis.")
        expect(ends(ticks)).toEqual(["0", last ?? ticks[ticks.length - 1], ticks.length])
      }
      // A numeric axis across written 10 to 0 runs 0 to 10 (it was six ticks all "10").
      const across = yield* draw({ x: { min: 10, max: 0 }, series: [{ kind: "line" }], rows: months(3) })
      expect(ends(words(across.scene, "axis.category."))).toEqual([
        "0",
        "10",
        words(across.scene, "axis.category.").length
      ])
      // Siblings: one with no values and no range shares nothing; a numeric axis across written 10 to 0 shares 0 to 10.
      const line = (values: ReadonlyArray<number>, x?: XyChart["x"]): XyChart => ({
        ...(x === undefined ? {} : { x }),
        series: [{ kind: "line" }],
        rows: Array.map(values, (v, i) => ({ label: `r${i}`, values: [v] }))
      })
      const filled = line([40, 170])
      expect(resolve([line([]), filled])).toEqual([line([]), ...resolve([filled])])
      const xs = Array.map(resolve([line([1, 2], { min: 10, max: 0 }), line([1, 2], { min: 5, max: 20 })]), (c) => c.x)
      expect(xs).toEqual([{ min: 0, max: 20 }, { min: 0, max: 20 }])
    }))

  it.effect("draws a line's dots only where its points sit a press target apart; closer, each is a bare part and target", () =>
    Effect.gen(function*() {
      const rows = (n: number) =>
        globalThis.Array.from({ length: n }, (_, i) => ({ label: `p${i}`, values: [Math.sin(i)] }))
      const dense = yield* draw({ x: { min: 0, max: 119 }, series: [{ kind: "line" }], rows: rows(120) }, 390)
      const dots = Array.filter(dense.scene.marks, isEllipse)
      expect(dots.length).toBe(120)
      expect(Array.every(dots, (k) => k.paint?.fill === "none" && k.paint.stroke === undefined)).toBe(true)
      expect(new Set(Array.map(dots, (k) => k.part)).size).toBe(120)
      expect(codes(dense.problems)).not.toContain("omitted")
      const sparse = Array.filter(
        (yield* draw({ series: [{ kind: "line" }], rows: rows(6) }, 768)).scene.marks,
        isEllipse
      )
      expect(sparse.length).toBe(6)
      expect(Array.every(sparse, (k) => k.paint?.fill !== "none")).toBe(true)
    }))

  it.effect("keeps each bar's value clear of its neighbours', taking a narrower form where the columns leave no room", () =>
    Effect.gen(function*() {
      const values = [[1200, 1250, 1180], [1300, 1280, 1310], [1400, 1410, 1390], [1500, 1490, 1520]]
      const model: XyChart = {
        showValues: true,
        series: [{ kind: "bar" }, { kind: "bar" }, { kind: "bar" }],
        rows: Array.map(values, (v, i) => ({ label: `Q${i + 1}`, values: v }))
      }
      for (const width of [390, 768, 1440]) {
        const { scene, problems } = yield* draw(model, width)
        expect(codes(problems), `${width}`).not.toContain("overlap")
        const boxes = Array.map(
          Array.filter(scene.marks, (k) => k.role === "series" || String.endsWith(k.id, "#value")),
          (k) => ({
            id: k.id,
            b: Scene.bounds([k])
          })
        )
        const meets = Array.flatMap(
          boxes,
          (a) =>
            Array.map(
              Array.filter(boxes, (c) =>
                a.id < c.id && String.endsWith(a.id, "#value") && a.b.x < c.b.x + c.b.width - 0.5 &&
                c.b.x < a.b.x + a.b.width - 0.5 &&
                a.b.y < c.b.y + c.b.height - 0.5 && c.b.y < a.b.y + a.b.height - 0.5 &&
                !String.startsWith(c.id, String.slice(a.id, 0, -6))),
              (c) =>
                `${a.id} on ${c.id}`
            )
        )
        expect(meets, `${width}`).toEqual([])
      }
      expect((yield* draw(model, 1440)).scene.fit.form).toBe("columns")
    }))

  it("writes to Mermaid only what it holds, says what it drops, and never writes a gap as a value", () => {
    const model: XyChart = {
      series: [{ id: "annual", kind: "line", title: "Annual" }, { id: "decade", kind: "line" }, { kind: "bar" }, {
        kind: "line"
      }],
      rows: [
        { label: "a", values: [1, null, 5, 7], notes: ["", "", "five", ""] },
        { label: "b", values: [2, 3, null, null] },
        { label: "c", values: [null, 4, 6, 8] }
      ]
    }
    const { text, problems } = write(model)
    expect(text).not.toMatch(/\[[^\]]*\b0\b/)
    const back = read(text).model
    // Every value written is the model's own: a series up to its first gap, none for a series that starts with one.
    expect(Array.map(back.rows, (r) => r.values)).toEqual([[1, 5, 7], [2, null, null], [null, null, null]])
    expect(Array.map(Array.filter(problems, (p) => p.code === "lossy"), (p) => [p.severity, p.at])).toEqual([
      ["info", "/series/annual"],
      ["info", "/series/decade"],
      ["info", "/series/#0"],
      ["info", "/series/#1"],
      ["info", "/series/#2/kind"],
      ["info", "/series/#3"],
      ["info", "/rows/a/notes"],
      ["info", "/rows/a/values"],
      ["info", "/rows/b/values"],
      ["info", "/rows/c/values"]
    ])
  })

  it.effect("drags a single-series bar or line point along the value axis, keeping multi-series rows untouched", () =>
    Effect.gen(function*() {
      /** A row's mark pressed at its middle and moved by (dx, dy) in twelve steps, every render landed after each. */
      const dragRow = (model: XyChart, row: string, dx: number, dy: number) =>
        Effect.scoped(Effect.gen(function*() {
          const { scene } = yield* draw(model, 768)
          const b = box(scene, `rows/${row}#0`)
          const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
          const session = yield* Drag.start(DragTarget.make(XyChart), {
            state: model,
            scene,
            part: `rows/${row}`,
            pointer: Drag.sample(at, 0, 0)
          })
          for (let k = 1; k <= 12; k++) {
            yield* session.move(Drag.sample({ x: at.x + (dx * k) / 12, y: at.y + (dy * k) / 12 }, k, 16 * k))
            yield* session.awaitSettled
          }
          return { reach: Array.map(Drag.reach(yield* session.spec), (c) => c.key), drop: yield* session.drop }
        }))
      const valOf = (drop: Option.Option<Diagram.Choice>, path: string) => {
        const patch = Option.match(drop, { onNone: () => [], onSome: (c) => c.patch })
        const op = Option.getOrUndefined(Array.findFirst(patch, (o) => o.path === path))
        return op !== undefined && "value" in op && typeof op.value === "number" ? op.value : globalThis.Number.NaN
      }
      const gesture = (drop: Option.Option<Diagram.Choice>) => Option.map(drop, (c) => c.gesture)
      // Single-series bar on a fixed axis: pulling up raises the value; pulling far past stops at y.max.
      const bars: XyChart = {
        y: { min: 0, max: 100 },
        series: [{ kind: "bar" }],
        rows: [{ label: "Q1", values: [25] }, { label: "Q2", values: [50] }, { label: "Q3", values: [75] }]
      }
      const up = yield* dragRow(bars, "Q1", 0, -60)
      expect(up.reach).toEqual(["value:20", "value:30"])
      expect(gesture(up.drop)).toEqual(Option.some("value"))
      expect(valOf(up.drop, "/rows/Q1/values/0")).toBeGreaterThan(40)
      const capped = yield* dragRow(bars, "Q1", 0, -600)
      expect(valOf(capped.drop, "/rows/Q1/values/0")).toBe(100)
      // Single-series dense line (bare dots): pulling up raises that point's value.
      const line: XyChart = {
        x: { min: 0, max: 49 },
        series: [{ kind: "line" }],
        rows: globalThis.Array.from({ length: 50 }, (_, i) => ({ label: globalThis.String(i), values: [315 + i * 2] }))
      }
      const pulled = yield* dragRow(line, "25", 0, -40)
      expect(gesture(pulled.drop)).toEqual(Option.some("value"))
      expect(valOf(pulled.drop, "/rows/25/values/0")).toBeGreaterThan(365)
      // Multi-series chart: a row holds one value per series, so no single-value drag is offered: the row's drags reach
      // only where it is (C2's generated `stay`), and a drop changes nothing.
      const multi: XyChart = {
        series: [{ kind: "bar" }, { kind: "line" }],
        rows: [{ label: "Q1", values: [25, 30] }, { label: "Q2", values: [45, 40] }]
      }
      const kept = yield* dragRow(multi, "Q1", 0, -60)
      expect([kept.reach, kept.drop]).toEqual([["stay"], Option.none()])
    }))
})

layer(Testing.TestTextMetrics.layer())("XyChart: a gap or an axis label as wide as the chart", (it) => {
  it.effect("leaves the columns in order, each with a width", () =>
    Effect.gen(function*() {
      const series: XyChart["series"] = [{ kind: "bar" }, { kind: "line" }]
      const rows = [{ label: "a", values: [1, 2] }, { label: "b", values: [2, 1] }, { label: "c", values: [3, 3] }]
      const gap: XyChart = {
        series,
        rows,
        layout: { engine: "columns", rules: [{ _tag: "Gap", from: "b", to: "c", axis: "x", min: 900 }] }
      }
      // The label of -10⁹⁰, written out, is 730 px wide: more than the chart had left for its plot.
      const label: XyChart = {
        series,
        rows: [{ label: "a", values: [-1e90, 1] }, { label: "b", values: [1, 1] }, { label: "c", values: [1, 1] }],
        layout: { engine: "columns" }
      }
      for (const [model, apart] of [[gap, 900], [label, 0]] as const) {
        const { scene } = yield* draw(model)
        const bars = Array.map(["a", "b", "c"], (row) => box(scene, `rows/${row}#0`))
        const [a = 0, b = 0, c = 0] = Array.map(bars, (bar) => bar.x + bar.width / 2)
        // They were of what was left, less than nothing: 47 px wide to the left, each before the one it follows.
        for (const bar of bars) expect(bar.width).toBeGreaterThan(2)
        expect(b).toBeGreaterThan(a)
        expect(c - b - (b - a)).toBeCloseTo(apart)
        for (const bar of bars) expect(bar.x + bar.width).toBeLessThan(scene.width)
      }
    }))
})

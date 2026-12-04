import { describe, expect, it } from "@effect/vitest"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import type { Model_ as Model } from "effect-diagram/types/quadrant"
import { mermaid } from "effect-diagram/types/quadrant/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Engine from "../src/internal/dragStart.ts"
import docs from "./corpus/quadrant-docs.json" with { type: "json" }

const read = (text: string) => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  return { model: r.success.model as Model, problems: r.success.problems }
}
const examples = docs.map((text, i) => ({ name: `quadrantChart #${i}`, text }))
const models = examples.map((e) => read(e.text).model)
const draw = (model: Model, width = 768) =>
  Effect.runSync(Diagram.draw(QuadrantChart)(model, { width }).pipe(Effect.provide(Testing.fixedText())))
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const mark = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return m
}
const box = (scene: Scene.Scene, id: string) => Scene.bounds([mark(scene, id)])
const two: Model = { points: [{ label: "a", x: 0.25, y: 0.75 }, { label: "b", x: 0.75, y: 0.25 }] }

describe("QuadrantChart", () => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) {
        const results = yield* Testing.laws(QuadrantChart, options)
        expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's three examples", () =>
    Effect.gen(function*() {
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 3, total: 3 })
    }))

  it("reads axes, quadrants, points with classes and styles, and classDef", () => {
    const { model, problems } = read(
      "quadrantChart\n  title Bets\n  accDescr: four bets\n  x-axis Low effort --> \"High: effort\"\n  y-axis Low -->\n" +
        "  quadrant-1 Big bets\n  quadrant-3 \"Fill-ins\"\n  A: [0.3, 0.6]\n  \"B: two\":::hot: [1, 0] radius: 12, color: f00\n" +
        "  C: [0.05, .5] stroke-color: #00ff0f, stroke-width: 5px\n  classDef hot color: #109060, radius : 10"
    )
    expect(problems).toEqual([])
    expect(model).toEqual({
      title: "Bets",
      description: "four bets",
      xAxis: { low: "Low effort", high: "High: effort" },
      yAxis: { low: "Low →" },
      quadrants: { topRight: "Big bets", bottomLeft: "Fill-ins" },
      points: [
        { label: "A", x: 0.3, y: 0.6 },
        { label: "B: two", x: 1, y: 0, class: "hot", radius: 12, color: "#f00" },
        { label: "C", x: 0.05, y: 0.5, strokeColor: "#00ff0f", strokeWidth: 5 }
      ],
      classes: { hot: { color: "#109060", radius: 10 } }
    })
  })

  it("refuses what Mermaid refuses, and says what it cannot hold", () => {
    const fails = (text: string) => Result.isFailure(Mermaid.read([mermaid])(`quadrantChart\n  ${text}`))
    expect(
      ["A: [1.5, 0.2]", "A: [0.2]", "A: [0.1, 0.2] size: 3", "A: [0.1, 0.2] color: red", "classDef hot"].map(fails)
    )
      .toEqual([true, true, true, true, true])
    const { model, problems } = read(
      "---\nconfig:\n  quadrantChart:\n    chartWidth: 400\n    pointRadius: 9\n  themeVariables:\n    quadrant1Fill: \"#f00\"\n" +
        "---\nquadrantChart\n  A: [0.1, 0.2]"
    )
    expect([model.width, codes(problems)]).toEqual([400, ["lossy", "lossy"]])
  })

  it("writes what the model holds back as Mermaid and config, and refuses what Mermaid cannot read", () => {
    const model: Model = {
      ...models[2]!,
      title: "A \"quoted\" title",
      xAxis: { low: "title is a keyword", high: "x" },
      quadrants: { topLeft: "Re-evaluate", bottomRight: "can't: wait" },
      width: 400,
      height: 300
    }
    const { text, problems } = Mermaid.write(mermaid)(model)
    expect([problems, text.includes("chartWidth: 400"), text.includes("\"title is a keyword\"")]).toEqual([
      [],
      true,
      true
    ])
    expect(read(text).model).toEqual(model)
    const refused = Mermaid.write(mermaid)({
      points: [{ label: "say \"hi\"", x: 0.5, y: 0.5, radius: 2.5, color: "red" }],
      yAxis: { high: "up" },
      classes: { "a-b": {} }
    })
    expect(refused.problems.map((p) => [p.code, p.severity])).toContainEqual(["unsupported", "error"])
    expect(refused.problems.map((p) => p.message.replace(/^Mermaid's quadrant chart reads no /, "").slice(0, 22)))
      .toEqual([
        "y-axis with a high end",
        "class name a-b; a poin",
        "class a-b with no styl",
        "radius 2.5; it takes w",
        "colour red; it takes #",
        "\"say \\\"hi\\\"\"",
        "Mermaid would not read",
        "Mermaid would not read"
      ])
  })

  it("checks for nothing to draw, a class not defined (with the nearest as a fix) and colours", () => {
    const at = (m: Model) =>
      draw(m).problems.filter((p) => p.code.startsWith("quadrantChart/")).map((p) => [p.code, p.at, p.fix?.[0]])
    expect(at({ points: [] })).toEqual([["quadrantChart/empty", "/points", undefined]])
    expect(at({ quadrants: { topLeft: "Do" }, points: [] })).toEqual([])
    const classes = { hot: { color: "#f00" }, cold: { strokeColor: "blue-ish" } }
    expect(at({ points: [{ label: "a/b", x: 0, y: 1, class: "hott", color: "nope" }], classes })).toEqual([
      ["quadrantChart/class", "/points/a~1b/class", { op: "replace", path: "/points/a~1b/class", value: "hot" }],
      ["quadrantChart/color", "/points/a~1b/color", undefined],
      ["quadrantChart/color", "/classes/cold/strokeColor", undefined]
    ])
    const twice = Diagram.problems(QuadrantChart)({ points: [{ label: "a", x: 0, y: 0 }, { label: "a", x: 1, y: 1 }] })
    expect(twice.map((p) => [p.code, p.at])).toEqual([["duplicate-id", "/points/1"]])
  })

  it("reads CSV as its points, by header", () => {
    const ok = Data.csv(QuadrantChart)("label,x,y\nDocs,0.2,0.8\nRewrite,0.85,0.7\n")
    expect(Result.isSuccess(ok) && ok.success).toEqual({
      points: [{ label: "Docs", x: 0.2, y: 0.8 }, { label: "Rewrite", x: 0.85, y: 0.7 }]
    })
  })

  it("draws every input at 390, 768 and 1440 inside the room, every point and its label, nothing overlapping", () => {
    for (const model of models) {
      for (const width of [390, 768, 1440]) {
        const { problems, scene } = draw(model, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
        expect(codes(problems)).not.toContain("scrolls")
        for (const p of model.points) {
          expect([mark(scene, `points/${p.label}`)._tag, mark(scene, `points/${p.label}.label`)._tag])
            .toEqual(["Ellipse", "Text"])
        }
      }
    }
  })

  it("moves a name down its tile where points crowd its top, so no label or dot covers a name at 390 or 1440", () => {
    // The docs' types by lines and documented examples: at 390 px the names wrap to two lines, and with every name at
    // its tile's top, Flowchart's label (a point on the top edge) and Git graph's met them.
    const docs: Model = {
      title: "Lines of code against documented examples",
      xAxis: { low: "Fewer lines", high: "More lines" },
      yAxis: { low: "Fewer examples", high: "More examples" },
      quadrants: {
        topRight: "Big, often shown",
        topLeft: "Small, often shown",
        bottomLeft: "Small, rarely shown",
        bottomRight: "Big, rarely shown"
      },
      points: [
        { label: "Sequence", x: 1, y: 0.33 },
        { label: "XY chart", x: 0.51, y: 0.07 },
        { label: "Gantt", x: 0.5, y: 0.1 },
        { label: "Flowchart", x: 0.43, y: 1 },
        { label: "Class", x: 0.27, y: 0.33 },
        { label: "Git graph", x: 0.29, y: 0.31 }
      ]
    }
    // The twelve most populous countries by GDP per head and life expectancy (quadrant-life-gdp): the bottom-left
    // tile has Nigeria on its bottom edge and India, Pakistan and Ethiopia near its top, so its name takes the middle.
    const countries: Model = {
      title: "Life expectancy and GDP per head, 2022",
      xAxis: { low: "Lower GDP per head", high: "Higher" },
      yAxis: { low: "Shorter lives", high: "Longer lives" },
      quadrants: {
        topRight: "Richer, longer lives",
        topLeft: "Poorer, longer lives",
        bottomLeft: "Poorer, shorter lives",
        bottomRight: "Richer, shorter lives"
      },
      points: [
        ["India", 0.35, 0.44],
        ["China", 0.61, 0.6],
        ["United States", 0.93, 0.59],
        ["Indonesia", 0.5, 0.42],
        ["Pakistan", 0.25, 0.33],
        ["Nigeria", 0.23, 0],
        ["Brazil", 0.53, 0.52],
        ["Bangladesh", 0.22, 0.5],
        ["Russia", 0.69, 0.46],
        ["Mexico", 0.56, 0.49],
        ["Ethiopia", 0, 0.32],
        ["Japan", 0.81, 0.74]
      ].map(([label, x, y]) => ({ label: String(label), x: Number(x), y: Number(y) }))
    }
    const names = ["topRight", "topLeft", "bottomLeft", "bottomRight"]
    const meets = (a: Scene.Box, b: Scene.Box) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    // Where each name sits in its tile: at its top, its bottom or its middle.
    const where = (scene: Scene.Scene, q: string) => {
      const [tile, name] = [box(scene, `quadrant.${q}`), box(scene, `quadrant.${q}.name`)]
      const mid = name.y + name.height / 2 - (tile.y + tile.height / 2)
      return Math.abs(mid) < 2 ? "middle" : mid < 0 ? "top" : "bottom"
    }
    // The docs' model in the fixed metrics, the countries' in the builtin ones the docs draw with (in the fixed ones,
    // wider, Nigeria's label still meets that name at 390 px, and the overlap is said). No label covers a name; in the
    // docs' model no dot does either, and in the countries' the middle leaves only Pakistan's dot at its name's edge,
    // the best of the places (a dot on a word counts half what a word on a word does).
    const builtin = (model: Model, width: number) =>
      Effect.runSync(
        Diagram.draw(QuadrantChart)(model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
      )
    const cases = [
      [docs, draw, ["top", "bottom", "bottom", "top"], [".label", ""]],
      [countries, builtin, ["top", "top", "middle", "bottom"], [".label"]]
    ] as const
    for (const [model, drawn, at390, parts] of cases) {
      for (const width of [390, 1440]) {
        const { problems, scene } = drawn(model, width)
        expect([codes(problems), Scene.lint(scene).map((p) => p.code)], `${width}`).toEqual([[], []])
        const covers = model.points.flatMap((p) => parts.map((part) => box(scene, `points/${p.label}${part}`)))
        for (const q of names) expect(covers.some((c) => meets(c, box(scene, `quadrant.${q}.name`))), q).toBe(false)
        if (width === 390) expect(names.map((q) => where(scene, q))).toEqual(at390)
      }
    }
    expect(names.map((q) => where(draw(docs, 1440).scene, q))).toEqual(names.map(() => "top"))
  })

  it("puts the x axis's ends above and the names in the middle when there are no points", () => {
    const { scene } = draw(models[1]!)
    expect(box(scene, "xAxis.low").y).toBeLessThan(box(scene, "quadrant.topLeft").y)
    const [tile, name] = [box(scene, "quadrant.topLeft"), box(scene, "quadrant.topLeft.name")]
    expect(Math.abs(name.y + name.height / 2 - (tile.y + tile.height / 2))).toBeLessThan(4)
    const full = draw(models[0]!).scene
    expect(box(full, "xAxis.low").y).toBeGreaterThan(box(full, "quadrant.bottomLeft").y)
  })

  it("sizes the chart and nudges a point with layout rules", () => {
    const rules = (...r: NonNullable<NonNullable<Model["layout"]>["rules"]>) => draw({ ...two, layout: { rules: r } })
    const sized = rules({ _tag: "Size", targets: ["quadrantChart"], width: 300, height: 200 }).scene
    expect([sized.width, sized.height]).toEqual([300, 200])
    const plain = draw(two).scene
    const nudged = rules({ _tag: "Nudge", targets: ["points/a"], dx: 1 }).scene
    expect(box(nudged, "points/a").x - box(plain, "points/a").x).toBeCloseTo(14, 6)
    expect(box(nudged, "points/a.label").x - box(plain, "points/a.label").x).toBeCloseTo(14, 6)
    const { problems } = rules({ _tag: "Size", targets: ["a"], width: 300 })
    expect(codes(problems)).toContain("unmet")
  })

  it("reports a rule it does not honour and an engine that is not its own", () => {
    const { problems } = draw({ ...two, layout: { engine: "layered", rules: [{ _tag: "Order", targets: ["a"] }] } })
    expect(problems.map((p) => [p.code, p.at])).toEqual([
      ["unknown-engine", "/layout/engine"],
      ["unhonored", "/layout/rules/0"]
    ])
  })

  it.effect("drags a point in x and y at once, solved under the pointer and kept inside the chart", () =>
    Effect.scoped(Effect.gen(function*() {
      const settle = (n: number) =>
        Effect.gen(function*() {
          for (let i = 0; i < n; i++) yield* Effect.yieldNow
        })
      const model: Model = { points: [{ label: "a", x: 0.3, y: 0.4 }, { label: "b", x: 0.7, y: 0.6 }] }
      const { scene } = yield* Diagram.draw(QuadrantChart)(model, { width: 768 })
      const part = { collection: "points", id: "a" }
      const dot = Scene.bounds([scene.marks.find((k) => k.id === "points/a")!])
      const at = { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 }
      const session = yield* Engine.start(QuadrantChart, model, scene, part, at)
      expect(Drag.reach(session.spec).map((c) => c.key)).toEqual([
        "value:0.25,0.4",
        "value:0.35,0.4",
        "value:0.3,0.35",
        "value:0.3,0.45"
      ])
      // Right and up by a fifth of the plot: the point follows, about 0.2 more on each axis.
      const plot = Scene.bounds([scene.marks.find((k) => k.id === "points/b")!])
      const step = (plot.x - dot.x) / 0.4 / 50
      for (let k = 1; k <= 10; k++) {
        yield* session.move({ x: at.x + step * k, y: at.y - step * k })
        yield* settle(60)
      }
      const dropped = yield* session.drop
      const of = (field: string) => {
        const op = dropped?.patch.find((o) => o.path === `/points/a/${field}`)
        return op !== undefined && "value" in op && typeof op.value === "number" ? op.value : Number.NaN
      }
      expect(dropped?.gesture).toBe("value")
      expect(of("x")).toBeCloseTo(0.5, 1)
      expect(of("y")).toBeGreaterThan(0.45)
      // The drop is in thousandths, though the renders on the way drew the solved numbers whole.
      expect([of("x"), of("y")].every((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-9)).toBe(true)
      // Far past the corner, it stops at the edge.
      const far = yield* Engine.start(QuadrantChart, model, scene, part, at)
      for (let k = 1; k <= 20; k++) {
        yield* far.move({ x: at.x + 100 * k, y: at.y - 100 * k })
        yield* settle(60)
      }
      const corner = (yield* far.drop)?.patch.map((o) => ("value" in o ? o.value : undefined))
      expect(corner).toEqual([1, 1])
      // A point at the corner reads its slopes nudged back into the chart, not past its edge where nothing moves.
      const edged: Model = { points: [{ label: "a", x: 1, y: 1 }, { label: "b", x: 0.5, y: 0.5 }] }
      const edgedScene = (yield* Diagram.draw(QuadrantChart)(edged, { width: 768 })).scene
      const [ea, eb] = ["points/a", "points/b"].map((id) => Scene.bounds([edgedScene.marks.find((k) => k.id === id)!]))
      const from = { x: ea!.x + ea!.width / 2, y: ea!.y + ea!.height / 2 }
      const [w, h] = [(ea!.x - eb!.x) / 0.5, (eb!.y - ea!.y) / 0.5]
      const back = yield* Engine.start(QuadrantChart, edged, edgedScene, part, from)
      for (let k = 1; k <= 10; k++) {
        yield* back.move({ x: from.x - (w / 40) * k, y: from.y + (h / 40) * k })
        yield* settle(60)
      }
      const inside = (yield* back.drop)?.patch.map((o) => ("value" in o ? Number(o.value) : NaN)) ?? []
      expect(inside.map((v) => Math.abs(v - 0.75) < 0.01), `${inside}`).toEqual([true, true])
    })).pipe(Effect.provide(Testing.fixedText())))
})

import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { QuadrantChart } from "@effect-diagram/types/types/quadrant"
import { mermaid } from "@effect-diagram/types/types/quadrant/mermaid"
import { expect, layer } from "@effect/vitest"
import { assertDefined } from "@effect/vitest/utils"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/quadrant-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(QuadrantChart, mermaid)
const read = td.reading().succeed
const write = td.writing().succeed
const draw = (model: QuadrantChart, width = 768) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()
const { box, codes, mark } = TestDiagram.Asserts
const models = Array.map(docs, (text) => read(text).model)
const two: QuadrantChart = { points: [{ label: "a", x: 0.25, y: 0.75 }, { label: "b", x: 0.75, y: 0.25 }] }

layer(Testing.TestTextMetrics.layer())("QuadrantChart", (it) => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) yield* laws.verifyEffect(options)
    }))

  it.effect("the corpus law holds on Mermaid's three examples", () => laws.verifyCorpusEffect(docs, "quadrantChart", 3))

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
      Array.map(
        ["A: [1.5, 0.2]", "A: [0.2]", "A: [0.1, 0.2] size: 3", "A: [0.1, 0.2] color: red", "classDef hot"],
        fails
      )
    )
      .toEqual([true, true, true, true, true])
    const { model, problems } = read(
      "---\nconfig:\n  quadrantChart:\n    chartWidth: 400\n    pointRadius: 9\n  themeVariables:\n    quadrant1Fill: \"#f00\"\n" +
        "---\nquadrantChart\n  A: [0.1, 0.2]"
    )
    expect([model.width, codes(problems)]).toEqual([400, ["lossy", "lossy"]])
  })

  it("writes what the model holds back as Mermaid and config, and refuses what Mermaid cannot read", () => {
    const second = models[2]
    assertDefined(second)
    const model: QuadrantChart = {
      ...second,
      title: "A \"quoted\" title",
      xAxis: { low: "title is a keyword", high: "x" },
      quadrants: { topLeft: "Re-evaluate", bottomRight: "can't: wait" },
      width: 400,
      height: 300
    }
    const { text, problems } = write(model)
    expect([problems, String.includes(text, "chartWidth: 400"), String.includes(text, "\"title is a keyword\"")])
      .toEqual([
        [],
        true,
        true
      ])
    expect(read(text).model).toEqual(model)
    const refused = write({
      points: [{ label: "say \"hi\"", x: 0.5, y: 0.5, radius: 2.5, color: "red" }],
      yAxis: { high: "up" },
      classes: { "a-b": {} }
    })
    expect(Array.map(refused.problems, (p) => [p.code, p.severity])).toContainEqual(["unsupported", "error"])
    expect(
      Array.map(
        refused.problems,
        (p) => String.slice(String.replace(p.message, /^Mermaid would not read this back: /, ""), 0, 40)
      )
    )
      .toEqual([
        "Mermaid reads no y-axis with a high end ",
        "Mermaid reads no name \"say \\\"hi\\\"\"",
        "line 3: does not read: classDef a-b; exp",
        "line 4: not a style: radius: 2.5"
      ])
  })

  it.effect("checks for nothing to draw, a class not defined (with the nearest as a fix) and colours", () =>
    Effect.gen(function*() {
      const at = (m: QuadrantChart) =>
        draw(m).pipe(
          Effect.map((d) =>
            Array.map(
              Array.filter(d.problems, (p) => String.startsWith(p.code, "quadrantChart/")),
              (p) => [p.code, p.at, p.fix?.[0]]
            )
          )
        )
      expect(yield* at({ points: [] })).toEqual([["quadrantChart/empty", "/points", undefined]])
      expect(yield* at({ quadrants: { topLeft: "Do" }, points: [] })).toEqual([])
      const classes = { hot: { color: "#f00" }, cold: { strokeColor: "blue-ish" } }
      expect(yield* at({ points: [{ label: "a/b", x: 0, y: 1, class: "hott", color: "nope" }], classes })).toEqual([
        ["quadrantChart/class", "/points/a~1b/class", { op: "replace", path: "/points/a~1b/class", value: "hot" }],
        ["quadrantChart/color", "/points/a~1b/color", undefined],
        ["quadrantChart/color", "/classes/cold/strokeColor", undefined]
      ])
      const twice = Diagram.problems(QuadrantChart, {
        points: [{ label: "a", x: 0, y: 0 }, { label: "a", x: 1, y: 1 }]
      })
      expect(Array.map(twice, (p) => [p.code, p.at])).toEqual([["duplicate-id", "/points/1"]])
    }))

  it.effect("reads CSV as its points, by header", () =>
    Effect.gen(function*() {
      const read = yield* Data.csv(QuadrantChart)("label,x,y\nDocs,0.2,0.8\nRewrite,0.85,0.7\n")
      expect(read).toEqual({
        points: [{ label: "Docs", x: 0.2, y: 0.8 }, { label: "Rewrite", x: 0.85, y: 0.7 }]
      })
    }))

  it.effect("draws every input at 390, 768 and 1440 inside the room, every point and its label, nothing overlapping", () =>
    Effect.gen(function*() {
      for (const model of models) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
          expect(codes(problems)).not.toContain("scrolls")
          for (const p of model.points) {
            expect([mark(scene, `points/${p.label}`)._tag, mark(scene, `points/${p.label}#label`)._tag])
              .toEqual(["Ellipse", "Text"])
          }
        }
      }
    }))
})

layer(Testing.TestTextMetrics.layer())("QuadrantChart", (it) => {
  it.effect("moves a name down its tile where points crowd its top, so no label or dot covers a name at 390 or 1440", () =>
    Effect.gen(function*() {
      // The docs' types by lines and documented examples: at 390 px the names wrap to two lines, and with every name at
      // its tile's top, Flowchart's label (a point on the top edge) and Git graph's met them.
      const docs: QuadrantChart = {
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
      const countries: QuadrantChart = {
        title: "Life expectancy and GDP per head, 2022",
        xAxis: { low: "Lower GDP per head", high: "Higher" },
        yAxis: { low: "Shorter lives", high: "Longer lives" },
        quadrants: {
          topRight: "Richer, longer lives",
          topLeft: "Poorer, longer lives",
          bottomLeft: "Poorer, shorter lives",
          bottomRight: "Richer, shorter lives"
        },
        points: Array.map([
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
        ], ([label, x, y]) => ({ label: globalThis.String(label), x: Number(x), y: Number(y) }))
      }
      const names = ["topRight", "topLeft", "bottomLeft", "bottomRight"]
      const meets = (a: Scene.Box, b: Scene.Box) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      // Where each name sits in its tile: at its top, its bottom or its middle.
      const where = (scene: Scene.Scene, q: string) => {
        const tile = box(scene, `quadrant.${q}`)
        const name = box(scene, `quadrant.${q}.name`)
        const mid = name.y + name.height / 2 - (tile.y + tile.height / 2)
        return Math.abs(mid) < 2 ? "middle" : mid < 0 ? "top" : "bottom"
      }
      // The docs' model in the fixed metrics, the countries' in the builtin ones the docs draw with (in the fixed ones,
      // wider, Nigeria's label still meets that name at 390 px, and the overlap is said). No label covers a name; in the
      // docs' model no dot does either, and in the countries' the middle leaves only Pakistan's dot at its name's edge,
      // the best of the places (a dot on a word counts half what a word on a word does).
      const builtin = (model: QuadrantChart, width: number) =>
        draw(model, width).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
      const cases = [
        [docs, draw, ["top", "bottom", "bottom", "top"], ["#label", ""]],
        [countries, builtin, ["top", "top", "middle", "bottom"], ["#label"]]
      ] as const
      for (const [model, drawn, at390, parts] of cases) {
        for (const width of [390, 1440]) {
          const { problems, scene } = yield* drawn(model, width)
          expect([codes(problems), Array.map(Scene.lint(scene), (p) => p.code)], `${width}`).toEqual([[], []])
          const covers = Array.flatMap(
            model.points,
            (p) => Array.map(parts, (part) => box(scene, `points/${p.label}${part}`))
          )
          for (const q of names) {
            expect(Array.some(covers, (c) => meets(c, box(scene, `quadrant.${q}.name`))), q).toBe(false)
          }
          if (width === 390) expect(Array.map(names, (q) => where(scene, q))).toEqual(at390)
        }
      }
      const docsWide = (yield* draw(docs, 1440)).scene
      expect(Array.map(names, (q) => where(docsWide, q))).toEqual(Array.map(names, () => "top"))
    }))

  it.effect("puts the x axis's ends above and the names in the middle when there are no points", () =>
    Effect.gen(function*() {
      const first = models[0]
      const empty = models[1]
      assertDefined(first)
      assertDefined(empty)
      const { scene } = yield* draw(empty)
      expect(box(scene, "xAxis.low").y).toBeLessThan(box(scene, "quadrant.topLeft").y)
      const tile = box(scene, "quadrant.topLeft")
      const name = box(scene, "quadrant.topLeft.name")
      expect(Math.abs(name.y + name.height / 2 - (tile.y + tile.height / 2))).toBeLessThan(4)
      const full = (yield* draw(first)).scene
      expect(box(full, "xAxis.low").y).toBeGreaterThan(box(full, "quadrant.bottomLeft").y)
    }))

  it.effect("sizes the chart and nudges a point with layout rules", () =>
    Effect.gen(function*() {
      const rules = (...r: NonNullable<NonNullable<QuadrantChart["layout"]>["rules"]>) =>
        draw({ ...two, layout: { rules: r } })
      const sized = (yield* rules({ _tag: "Size", targets: ["quadrantChart"], width: 300, height: 200 })).scene
      expect([sized.width, sized.height]).toEqual([300, 200])
      // A rule for each side is one rule for both.
      const sides = (yield* rules(
        { _tag: "Size", targets: ["quadrantChart"], width: 300 },
        { _tag: "Size", targets: ["quadrantChart"], height: 200 }
      )).scene
      expect([sides.width, sides.height]).toEqual([300, 200])
      const plain = (yield* draw(two)).scene
      const nudged = (yield* rules({ _tag: "Nudge", targets: ["points/a"], dx: 1 })).scene
      expect(box(nudged, "points/a").x - box(plain, "points/a").x).toBeCloseTo(14, 6)
      expect(box(nudged, "points/a#label").x - box(plain, "points/a#label").x).toBeCloseTo(14, 6)
      const { problems } = yield* rules({ _tag: "Size", targets: ["a"], width: 300 })
      expect(codes(problems)).toContain("unmet")
    }))

  it.effect("reads several sizes in turn, as the engines do, and says one out of bounds of the rule that asks it", () =>
    Effect.gen(function*() {
      const sized = (...sizes: ReadonlyArray<Partial<Record<"aspect" | "height" | "minWidth" | "width", number>>>) => {
        const rules = Array.map(sizes, (asks) => ({ _tag: "Size", targets: ["quadrantChart"], ...asks }) as const)
        return Effect.map(draw({ ...two, layout: { rules } }), ({ problems, scene }) => ({
          size: [scene.width, scene.height],
          said: Array.map(Array.filter(problems, (p) => String.startsWith(p.at, "/layout")), (p) => [p.at, p.message])
        }))
      }
      // The chart is 500 by 500 by itself. A later width drops the least one before it, and the height keeps the shape.
      expect(yield* sized({ minWidth: 300 }, { width: 200 })).toEqual({ size: [200, 200], said: [] })
      // A later aspect makes the height anew, 300 / 2; an earlier one made it 500 / 2, which a later width leaves.
      expect(yield* sized({ width: 300, height: 200 }, { aspect: 2 })).toEqual({ size: [300, 150], said: [] })
      expect(yield* sized({ aspect: 2 }, { width: 300 })).toEqual({ size: [300, 250], said: [] })
      // No side is over 4,000 px. The rule beside it holds, and is not the one to mend.
      const said = [["/layout/rules/0", "the Size rule is not met: 99999 is held to 4000"]]
      expect(yield* sized({ height: 99_999 }, { width: 300 })).toEqual({ size: [300, 4000], said })
      expect((yield* sized({ width: 99_999 }, { height: 200 })).said).toEqual(said)
    }))

  it.effect("reports a rule it does not honour and an engine that is not its own", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        ...two,
        layout: { engine: "layered", rules: [{ _tag: "Order", targets: ["a"] }] }
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["unknown-engine", "/layout/engine"],
        ["unhonored", "/layout/rules/0"]
      ])
    }))

  it.effect("drags a point in x and y at once, solved under the pointer and kept inside the chart", () =>
    Effect.gen(function*() {
      /**
       * A drag of point a pressed at `from` on `model` drawn as `scene`, moved by `step` `n` times, every render
       * landed: the keys its spec reaches, and the numbers a drop sets, in the patch's order.
       */
      const dragged = (model: QuadrantChart, scene: Scene.Scene, from: Scene.Point, step: Scene.Point, n: number) =>
        Effect.scoped(Effect.gen(function*() {
          const session = yield* Drag.start(DragTarget.make(QuadrantChart), {
            state: model,
            scene,
            part: "points/a",
            pointer: Drag.sample(from, 0, 0)
          })
          const keys = Array.map(Drag.reach(yield* session.spec), (c) => c.key)
          for (let k = 1; k <= n; k++) {
            yield* session.move(Drag.sample({ x: from.x + step.x * k, y: from.y + step.y * k }, k, 16 * k))
            yield* session.awaitSettled
          }
          const dropped = yield* session.drop
          const of = (field: string) => {
            const patch = Option.match(dropped, { onNone: () => [], onSome: (c) => c.patch })
            const op = Option.getOrUndefined(Array.findFirst(patch, (o) => o.path === `/points/a/${field}`))
            return op !== undefined && "value" in op && typeof op.value === "number" ? op.value : Number.NaN
          }
          return { keys, gesture: Option.map(dropped, (c) => c.gesture), x: of("x"), y: of("y") }
        }))
      const model: QuadrantChart = { points: [{ label: "a", x: 0.3, y: 0.4 }, { label: "b", x: 0.7, y: 0.6 }] }
      const { scene } = yield* draw(model, 768)
      const dot = box(scene, "points/a")
      const at = { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 }
      // Right and up by a fifth of the plot and a little more (0.20246 on each axis, between thousandths): the point
      // follows, about 0.2 more on each axis.
      const plot = box(scene, "points/b")
      const step = ((plot.x - dot.x) / 0.4 / 50) * 1.0123
      const moved = yield* dragged(model, scene, at, { x: step, y: -step }, 10)
      expect(moved.keys).toEqual(["value:0.25,0.4", "value:0.35,0.4", "value:0.3,0.35", "value:0.3,0.45"])
      expect(moved.gesture).toEqual(Option.some("value"))
      expect(moved.x).toBeCloseTo(0.5, 1)
      expect(moved.y).toBeGreaterThan(0.45)
      // The drop is in thousandths, though the renders on the way drew the solved numbers whole.
      expect(Array.every([moved.x, moved.y], (v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-9)).toBe(true)
      // Far past the corner, it stops at the edge.
      const far = yield* dragged(model, scene, at, { x: 100, y: -100 }, 20)
      expect([far.x, far.y]).toEqual([1, 1])
      // A point at the corner reads its slopes nudged back into the chart, not past its edge where nothing moves.
      const edged: QuadrantChart = { points: [{ label: "a", x: 1, y: 1 }, { label: "b", x: 0.5, y: 0.5 }] }
      const edgedScene = (yield* draw(edged, 768)).scene
      const ea = box(edgedScene, "points/a")
      const eb = box(edgedScene, "points/b")
      const from = { x: ea.x + ea.width / 2, y: ea.y + ea.height / 2 }
      const w = (ea.x - eb.x) / 0.5
      const h = (eb.y - ea.y) / 0.5
      const back = yield* dragged(edged, edgedScene, from, { x: -w / 40, y: h / 40 }, 10)
      const inside = [back.x, back.y]
      expect(Array.map(inside, (v) => Math.abs(v - 0.75) < 0.01), Formatter.format(inside)).toEqual([true, true])
    }))
})

/** Text on an author's colours, in every type's drawing: the paint picks a colour that reads, or says the author's. */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { all as types } from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as Palettes from "../../scene/src/internal/look/palettes.ts"
import * as Presets from "../../scene/src/internal/look/presets.ts"
import * as Lints from "../../scene/src/internal/scene/legible.ts"
import * as Scenes from "../../scene/src/internal/scene/scene.ts"
import venn from "./corpus/venn-docs.json" with { type: "json" }
import { isText } from "./tags.ts"

const all: ReadonlyArray<Diagram.Any> = Array.map(types, (codec) => codec.diagram)
const draw = (text: string, width?: number) => {
  const read = Mermaid.read(types)(text)
  const diagram = Result.isSuccess(read)
    ? Option.getOrUndefined(Array.findFirst(all, (d) => d.name === read.success.type))
    : undefined
  if (diagram === undefined || Result.isFailure(read)) throw new Error(`not read: ${text}`)
  return Effect.provideService(
    Diagram.drawUnknown(diagram, read.success.model, { width }),
    Text.TextMetrics,
    Text.metricsBuiltin
  )
}
/** What `Scene.lint` finds under 4.5:1, in light and dark. */
const low = (scene: Scene.Scene) =>
  Array.map(Array.filter(Scene.lint(scene), (p) => p.code === "low-contrast"), (p) => p.message)
/** A label's colour: its swatch when it names one, else itself. */
const ink = (scene: Scene.Scene, id: string) => {
  const fill = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))?.paint?.fill ?? "text"
  return scene.palette[fill] ?? fill
}
const said = (problems: ReadonlyArray<{ readonly code: string; readonly at: string; readonly message: string }>) =>
  Array.map(Array.filter(problems, (p) => p.code === "low-contrast"), (p) => `${p.at}: ${p.message}`)

describe("legible", () => {
  it.effect("a fill the author sets alone: each type's label takes a colour that reads 4.5:1, in light and dark", () =>
    Effect.gen(function*() {
      const inputs = {
        block: "block-beta\n  a[\"Red\"] b[\"Navy\"]\n  style a fill:#ff0000\n  style b fill:#000080\n",
        c4: "C4Context\n  Person(a, \"Red\")\n  UpdateElementStyle(a, $bgColor=\"#ff0000\")\n",
        class: "classDiagram\n  class A\n  style A fill:#ff0000\n",
        er: "erDiagram\n  CAR ||--o{ DRIVER : has\n  style CAR fill:#ff0000\n",
        flowchart: "flowchart TD\n  a[Red] --> b\n  style a fill:#ff0000\n",
        state: "stateDiagram-v2\n  A --> B\n  classDef red fill:#ff0000\n  class A red\n"
      }
      for (const [type, text] of Record.toEntries(inputs)) {
        expect([type, low((yield* draw(text)).scene)]).toEqual([type, []])
      }
      // flowchart-110's #ff0000: the look's text reads 4.1:1 on it, black 5.25:1; in dark the look's own dark ink.
      expect(ink((yield* draw(inputs.flowchart)).scene, "nodes/a#label")).toEqual({ light: "#000000", dark: "#03060d" })
      expect(ink((yield* draw(inputs.block)).scene, "blocks/b#label")).toEqual({ light: "#ffffff", dark: "#eceff2" })
    }))

  it.effect("a fill the author names from the palette: the label reads on that token's colour in each scheme", () =>
    Effect.gen(function*() {
      // The tokens' own colours, light and dark: the look's text reads on muted in both, on accent in neither.
      const named = (fill: string) => ({
        flowchart: `flowchart TD\n  a[Named] --> b\n  style a fill:${fill}\n`,
        treemap: `treemap-beta\n"Agencies"\n  "Defense": 800:::named\n  "Health": 1700\nclassDef named fill:${fill}\n`
      })
      const drawings = Array.flatMap(
        ["muted", "accent", "danger", "accentTint"],
        (fill) =>
          Array.flatMap(
            Record.toEntries(named(fill)),
            ([type, text]) => Array.map([undefined, 390], (width) => ({ fill, type, text, width }))
          )
      )
      const found = Array.flatten(
        yield* Effect.forEach(
          drawings,
          ({ fill, text, type, width }) =>
            Effect.map(draw(text, width), ({ scene }) => Array.map(low(scene), (l) => `${type}, ${fill}: ${l}`)),
          { concurrency: 1 }
        )
      )
      expect(found).toEqual([])
      expect(ink((yield* draw(named("accent").flowchart)).scene, "nodes/a#label")).toEqual({
        light: "#ffffff",
        dark: "#03060d"
      })
      expect(ink((yield* draw(named("muted").treemap)).scene, "nodes/Defense#label")).toEqual({
        light: "#1a2028",
        dark: "#eceff2"
      })
    }))

  it.effect("a fill and a text colour the author sets: kept, and said low-contrast with the part and the ratio", () =>
    Effect.gen(function*() {
      const both = yield* draw("flowchart TD\n  a[Pink] --> b\n  style a fill:#ff0000,color:#ff8888\n")
      expect(ink(both.scene, "nodes/a#label")).toBe("#ff8888")
      expect(said(both.problems)).toEqual([
        "/nodes/a: nodes/a#label (#ff8888) on #ff0000 in light is 1.74:1, under 4.5:1"
      ])
      // Venn says its own: once a part, not again by the paint.
      const own = said((yield* draw(venn[7] ?? "")).problems)
      expect(own).toEqual([...new Set(own)])
      expect(own.length).toBeGreaterThan(0)
    }))

  it.effect("a transparent fill shows its parent's: the label reads on the two composited", () =>
    Effect.gen(function*() {
      const clear =
        "flowchart TD\n  subgraph g[Gold]\n    a[Clear]\n  end\n  style g fill:#ffd700\n  style a fill:transparent"
      expect(low((yield* draw(clear)).scene)).toEqual([])
      expect(said((yield* draw(`${clear},color:#ffffff`)).problems)).toEqual([
        "/nodes/a: nodes/a#label (#ffffff) on #ffd700 in light is 1.40:1, under 4.5:1"
      ])
    }))

  it("takes no shape for a label's ground where its clip, or its group's, cuts it away", () => {
    // Words at x 150 on a navy shape as wide as the drawing. Cut to its left half, it leaves them on the canvas.
    const palette = Record.fromEntries(
      Array.map(["canvas", "text", "textOnAccent"], (t) => [t, Palettes.swatchOf(Presets.standard, t)!])
    )
    const half: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 100, height: 100 }
    const on = (cut: Pick<Scene.Rect, "clip" | "group">, groups: ReadonlyArray<Scene.Group> = []): Scene.Scene => ({
      ...Scenes.empty(200, 100),
      palette,
      groups,
      marks: [
        {
          _tag: "Rect",
          id: "navy",
          role: "node",
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          paint: { fill: "#000080" },
          ...cut
        },
        {
          _tag: "Text",
          id: "words",
          role: "label",
          x: 150,
          y: 50,
          lines: ["Hello"],
          widths: [35],
          font: { family: "sans-serif", size: 14 },
          anchor: "middle",
          paint: { fill: "text" }
        }
      ]
    })
    const inkOn = (s: Scene.Scene) => ink(Lints.legible(s, Presets.standard)[0], "words")
    expect(low(on({}))).toHaveLength(1)
    expect(inkOn(on({}))).not.toEqual(palette["text"])
    for (const s of [on({ clip: half }), on({ group: "g" }, [{ id: "g", clip: half }])]) {
      expect(low(s)).toEqual([])
      expect(inkOn(s)).toEqual(palette["text"])
    }
  })

  it("a shape hides a line from the words over both only where its own clip leaves it", () => {
    // The line runs through the words, under a navy shape as wide as the drawing. Cut to its left half, it shows it.
    const over = (cut: Pick<Scene.Rect, "clip">) =>
      Array.map(
        Scene.overlaps({
          ...Scenes.empty(200, 100),
          marks: [
            {
              _tag: "Path",
              id: "rule",
              role: "edge",
              outline: Scene.polyline([{ x: 0, y: 48 }, { x: 200, y: 48 }]),
              paint: { stroke: "edge" }
            },
            {
              _tag: "Rect",
              id: "navy",
              role: "node",
              x: 0,
              y: 0,
              width: 200,
              height: 100,
              paint: { fill: "#000080" },
              ...cut
            },
            {
              _tag: "Text",
              id: "words",
              role: "label",
              x: 150,
              y: 50,
              lines: ["Hello"],
              widths: [35],
              font: { family: "sans-serif", size: 14 },
              anchor: "middle"
            }
          ]
        }),
        (p) => p.message
      )
    expect(over({})).toEqual([])
    expect(over({ clip: { _tag: "Rect", x: 0, y: 0, width: 100, height: 100 } })).toEqual([
      "words lies over the line rule"
    ])
  })

  it.effect("the rail form draws no fill behind its label: the look's text, not the author's white on white", () =>
    Effect.gen(function*() {
      const fan = globalThis.Array.from(
        { length: 8 },
        (_, i) => `  hub["the hub of it all"] --> j${i}["job ${i}: what it does here"]`
      )
      const narrow = yield* draw(
        Array.join(["flowchart TD", ...fan, "  style hub fill:#005ea2,color:#ffffff"], "\n"),
        390
      )
      expect(Option.getOrUndefined(Array.findFirst(narrow.scene.marks, (m) => m.id === "nodes/hub"))?._tag).toBe(
        "Ellipse"
      )
      expect([ink(narrow.scene, "nodes/hub#label"), low(narrow.scene)]).toEqual([
        ink(narrow.scene, "nodes/j0#label"),
        []
      ])
    }))
})

/** A mark's stroke as a swatch: its palette entry when it names one, else the colour itself in both schemes. */
const stroke = (scene: Scene.Scene, id: string) => {
  const s = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))?.paint?.stroke ?? ""
  return scene.palette[s] ?? { light: s, dark: s }
}

describe("legible lines", () => {
  // The audit's open looks rows (lane fixes-e): class-033, class-034 and er-021's compartment rules drew the look's
  // border on the author's #f96 at 1.73:1, and block-025's cylinder lid and er-023's rule the author's own stroke.
  it.effect("a line the look paints on an author's fill takes the look's stroke that reads 3:1 in each scheme", () =>
    Effect.gen(function*() {
      const inputs = {
        "classes/Animal#rule0": "classDiagram\n  class Animal:::someclass\n  classDef someclass fill:#f96\n",
        "entities/CAR#rule0": "erDiagram\n  CAR:::someclass {\n    string make\n  }\n  classDef someclass fill:#f96\n"
      }
      for (const [id, text] of Record.toEntries(inputs)) {
        const drawn = yield* draw(text)
        // The look's edge reads 3.12:1 on #ff9966 in light; in dark no line of the look does, and its dark ink does.
        expect([id, stroke(drawn.scene, id)]).toEqual([id, { light: "#565e69", dark: "#03060d" }])
        expect(Array.filter(drawn.problems, (p) => p.code === "low-contrast")).toEqual([])
      }
      const rule = stroke((yield* draw(inputs["classes/Animal#rule0"])).scene, "classes/Animal#rule0")
      for (const c of [rule.light, rule.dark ?? ""]) {
        expect(Option.getOrElse(Color.ratio(c, "#ff9966"), () => 0)).toBeGreaterThanOrEqual(3)
      }
    }))

  it.effect("a stroke the author set is kept and said low-contrast, naming the part and the ratio", () =>
    Effect.gen(function*() {
      const lid = yield* draw(
        "block\n  columns 1\n  Database[(\"Database\")]\n  classDef back fill:#969,stroke:#333;\n  class Database back\n"
      )
      expect(said(lid.problems)).toEqual([
        "/blocks/Database: blocks/Database#1 (#333) on #969 in light is 2.84:1, under 3:1"
      ])
      const rule = yield* draw(
        "erDiagram\n  PERSON:::foo {\n    string name\n  }\n  classDef default fill:#f9f\n  classDef foo stroke:#f00\n"
      )
      expect(stroke(rule.scene, "entities/PERSON#rule0").light).toBe("#f00")
      expect(said(rule.problems)).toEqual([
        "/entities/PERSON: entities/PERSON#rule0 (#f00) on #f9f in light is 2.14:1, under 3:1"
      ])
    }))

  it("gridlines and casings keep their paint; a line's head takes the stroke its line takes", () => {
    const at = (id: string, role: Scene.Role, paint: Scene.Paint, points: Array<number>): Scene.Mark => ({
      _tag: "Path",
      id,
      role,
      part: String.replace(id, /[.#].*/, ""),
      paint,
      outline: Scene.cubicOutline([{ points, closed: points.length > 8 }])
    })
    const across = [10, 50, 40, 50, 70, 50, 100, 50]
    const scene: Scene.Scene = {
      ...Scenes.empty(120, 100),
      palette: Record.fromEntries(
        Array.map(["canvas", "edge", "grid", "border", "text"], (t) => [t, Palettes.swatchOf(Presets.standard, t)!])
      ),
      marks: [
        {
          _tag: "Rect",
          id: "box",
          role: "node",
          part: "box",
          x: 0,
          y: 0,
          width: 120,
          height: 100,
          paint: { fill: "#f96" }
        },
        at("grid.1", "grid", { stroke: "grid", fill: "none" }, across),
        at("line.casing", "series", { stroke: "canvas", fill: "none", strokeWidth: 4 }, across),
        at("line", "edge", { stroke: "border", fill: "none" }, across),
        at("line#head0", "edge", { fill: "border" }, [100, 46, 100, 46, 104, 50, 104, 50, 104, 50, 100, 54, 100, 54])
      ]
    }
    const [out, problems] = Lints.legible(scene, Presets.standard)
    const paint = (id: string) => Option.getOrUndefined(Array.findFirst(out.marks, (m) => m.id === id))?.paint
    expect([paint("grid.1")?.stroke, paint("line.casing")?.stroke]).toEqual(["grid", "canvas"])
    expect(paint("line")?.stroke).toBe("ink-565e6903060d")
    expect(paint("line#head0")?.fill).toBe("ink-565e6903060d")
    expect(out.palette["ink-565e6903060d"]).toEqual({ light: "#565e69", dark: "#03060d" })
    expect(problems).toEqual([])
  })
})

describe("legible words", () => {
  it("words of fill 'ink' read on the look's own fill too, when the palette has a colour of that name", () => {
    const palette = {
      canvas: { light: "#ffffff" },
      text: { light: "#111111" },
      textOnAccent: { light: "#ffffff" },
      accent: { light: "#1d2b8f" },
      ink: { light: "#111111" }
    }
    const box = (id: string, x: number, fill: string): Scene.Rect => ({
      _tag: "Rect",
      id,
      role: "node",
      x,
      y: 0,
      width: 60,
      height: 40,
      paint: { fill }
    })
    const words: Scene.Text = {
      _tag: "Text",
      id: "words",
      role: "label",
      x: 30,
      y: 20,
      lines: ["Words"],
      widths: [30],
      font: { family: "sans-serif", size: 12 },
      anchor: "middle",
      paint: { fill: "ink" }
    }
    // The pass runs where an author chose a colour: here on a box with no words. The text's #111111 reads 1.6:1 on the
    // accent, and white 11.7:1.
    const marks = [box("accent", 0, "accent"), words, box("own", 70, "#ffee00")]
    const [scene, problems] = Lints.legible({ ...Scenes.empty(130, 40), palette, marks }, Presets.standard)
    expect([ink(scene, "words"), problems]).toEqual([{ light: "#ffffff" }, []])
  })

  it("never leaks the fill: 'ink' sentinel over gradients, patterns, images or empty text", () => {
    const palette = Record.fromEntries(
      Array.map(["canvas", "text", "textOnAccent", "edge"], (t) => [t, Palettes.swatchOf(Presets.standard, t)!])
    )
    const textMark = (id: string, lines: ReadonlyArray<string>): Scene.Text => ({
      _tag: "Text",
      id,
      role: "label",
      x: 50,
      y: 50,
      lines,
      widths: Array.map(lines, (l) => l.length * 7),
      font: { family: "sans-serif", size: 14 },
      anchor: "middle",
      paint: { fill: "ink" }
    })
    const cases: ReadonlyArray<Scene.Scene> = [
      {
        ...Scenes.empty(120, 100),
        palette,
        defs: { fills: { grad: { _tag: "LinearGradient", angle: 0, stops: [{ offset: 0, color: "#000000" }] } } },
        marks: [
          { _tag: "Rect", id: "bg", role: "node", x: 0, y: 0, width: 120, height: 100, paint: { fill: "grad" } },
          textMark("t-grad", ["Hello"])
        ]
      },
      {
        ...Scenes.empty(120, 100),
        palette,
        defs: { fills: { pat: { _tag: "Pattern", kind: "dots", size: 8, color: "text" } } },
        marks: [
          { _tag: "Rect", id: "bg", role: "node", x: 0, y: 0, width: 120, height: 100, paint: { fill: "pat" } },
          textMark("t-pat", ["Hello"])
        ]
      },
      {
        ...Scenes.empty(120, 100),
        palette,
        marks: [
          {
            _tag: "Image",
            id: "pic",
            role: "node",
            x: 0,
            y: 0,
            width: 120,
            height: 100,
            href: "data:image/png;base64,AA=="
          },
          textMark("t-img", ["Hello"])
        ]
      },
      {
        ...Scenes.empty(120, 100),
        palette,
        marks: [
          { _tag: "Rect", id: "bg", role: "node", x: 0, y: 0, width: 120, height: 100, paint: { fill: "#112233" } },
          textMark("t-empty", [""]),
          textMark("t-none", [])
        ]
      }
    ]
    for (const s of cases) {
      const [out] = Lints.legible(s, Presets.standard)
      for (const m of out.marks) {
        if (isText(m)) expect(m.paint?.fill).toBe("text")
      }
      const svg = Svg.write(out)
      expect(svg).not.toContain("fill=\"ink\"")
      expect(svg).not.toContain("fill:ink")
      expect(svg).not.toContain("var(--ed-ink)")
    }
  })

  it("keeps a ground unreadable when only a translucent shape lies over an invalid fill", () => {
    const palette = Record.fromEntries(
      Array.map(["canvas", "edge", "strong", "text", "textOnAccent", "categorical.1"], (t) => [
        t,
        Palettes.swatchOf(Presets.standard, t)!
      ])
    )
    const scene: Scene.Scene = {
      ...Scenes.empty(120, 100),
      palette,
      marks: [
        {
          _tag: "Rect",
          id: "bad",
          role: "node",
          x: 0,
          y: 0,
          width: 120,
          height: 100,
          paint: { fill: "", opacity: 0.14 }
        },
        {
          _tag: "Rect",
          id: "wash",
          role: "node",
          x: 0,
          y: 0,
          width: 120,
          height: 100,
          paint: { fill: "categorical.1", opacity: 0.14 }
        },
        {
          _tag: "Path",
          id: "line",
          role: "decoration",
          paint: { fill: "none", stroke: "edge" },
          outline: Scene.cubicOutline([{ points: [10, 50, 40, 50, 70, 50, 100, 50], closed: false }])
        }
      ]
    }
    const [out] = Lints.legible(scene, Presets.standard)
    const line = Option.getOrUndefined(Array.findFirst(out.marks, (m) => m.id === "line"))
    expect(line?.paint?.stroke).toBe("edge")
  })
})

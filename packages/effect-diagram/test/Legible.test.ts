/** Text on an author's colours, in every type's drawing: the paint picks a colour that reads, or says the author's. */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { all as types } from "effect-diagram/Types"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Palettes from "../src/internal/look/palettes.ts"
import * as Presets from "../src/internal/look/presets.ts"
import * as Lints from "../src/internal/scene/lint.ts"
import * as Scenes from "../src/internal/scene/scene.ts"
import venn from "./corpus/venn-docs.json" with { type: "json" }

const all: ReadonlyArray<Diagram.Any> = types.map((codec) => codec.diagram)
const draw = (text: string, width?: number) => {
  const read = Mermaid.read(types)(text)
  const diagram = Result.isSuccess(read) ? all.find((d) => d.name === read.success.type) : undefined
  if (diagram === undefined || Result.isFailure(read)) throw new Error(`not read: ${text}`)
  const drawn = Diagram.drawUnknown(diagram)(read.success.model, { width })
  return Effect.runSync(Effect.provideService(drawn, Text.TextMetrics, Text.metricsBuiltin))
}
/** What `Scene.lint` finds under 4.5:1, in light and dark. */
const low = (scene: Scene.Scene) => Scene.lint(scene).filter((p) => p.code === "low-contrast").map((p) => p.message)
/** A label's colour: its swatch when it names one, else itself. */
const ink = (scene: Scene.Scene, id: string) => {
  const fill = scene.marks.find((m) => m.id === id)?.paint?.fill ?? "text"
  return scene.palette[fill] ?? fill
}
const said = (problems: ReadonlyArray<{ readonly code: string; readonly at: string; readonly message: string }>) =>
  problems.filter((p) => p.code === "low-contrast").map((p) => `${p.at}: ${p.message}`)

describe("legible", () => {
  it("a fill the author sets alone: each type's label takes a colour that reads 4.5:1, in light and dark", () => {
    const inputs = {
      block: "block-beta\n  a[\"Red\"] b[\"Navy\"]\n  style a fill:#ff0000\n  style b fill:#000080\n",
      c4: "C4Context\n  Person(a, \"Red\")\n  UpdateElementStyle(a, $bgColor=\"#ff0000\")\n",
      class: "classDiagram\n  class A\n  style A fill:#ff0000\n",
      er: "erDiagram\n  CAR ||--o{ DRIVER : has\n  style CAR fill:#ff0000\n",
      flowchart: "flowchart TD\n  a[Red] --> b\n  style a fill:#ff0000\n",
      state: "stateDiagram-v2\n  A --> B\n  classDef red fill:#ff0000\n  class A red\n"
    }
    for (const [type, text] of Object.entries(inputs)) expect([type, low(draw(text).scene)]).toEqual([type, []])
    // flowchart-110's #ff0000: the look's text reads 4.1:1 on it, black 5.25:1; in dark the look's own dark ink.
    expect(ink(draw(inputs.flowchart).scene, "nodes/a#label")).toEqual({ light: "#000000", dark: "#03060d" })
    expect(ink(draw(inputs.block).scene, "blocks/b#label")).toEqual({ light: "#ffffff", dark: "#eceff2" })
  })

  it("a fill the author names from the palette: the label reads on that token's colour in each scheme", () => {
    // The tokens' own colours, light and dark: the look's text reads on muted in both, on accent in neither.
    const named = (fill: string) => ({
      flowchart: `flowchart TD\n  a[Named] --> b\n  style a fill:${fill}\n`,
      treemap: `treemap-beta\n"Agencies"\n  "Defense": 800:::named\n  "Health": 1700\nclassDef named fill:${fill}\n`
    })
    const found = ["muted", "accent", "danger", "accentTint"].flatMap((fill) =>
      Object.entries(named(fill)).flatMap(([type, text]) =>
        [undefined, 390].flatMap((width) => low(draw(text, width).scene).map((l) => `${type}, ${fill}: ${l}`))
      )
    )
    expect(found).toEqual([])
    expect(ink(draw(named("accent").flowchart).scene, "nodes/a#label")).toEqual({ light: "#ffffff", dark: "#03060d" })
    expect(ink(draw(named("muted").treemap).scene, "nodes/Defense#label")).toEqual({
      light: "#1a2028",
      dark: "#eceff2"
    })
  })

  it("a fill and a text colour the author sets: kept, and said low-contrast with the part and the ratio", () => {
    const both = draw("flowchart TD\n  a[Pink] --> b\n  style a fill:#ff0000,color:#ff8888\n")
    expect(ink(both.scene, "nodes/a#label")).toBe("#ff8888")
    expect(said(both.problems)).toEqual([
      "/nodes/a: nodes/a#label (#ff8888) on #ff0000 in light is 1.74:1, under 4.5:1"
    ])
    // Venn says its own: once a part, not again by the paint.
    const own = said(draw(venn[7] ?? "").problems)
    expect(own).toEqual([...new Set(own)])
    expect(own.length).toBeGreaterThan(0)
  })

  it("a transparent fill shows its parent's: the label reads on the two composited", () => {
    const clear =
      "flowchart TD\n  subgraph g[Gold]\n    a[Clear]\n  end\n  style g fill:#ffd700\n  style a fill:transparent"
    expect(low(draw(clear).scene)).toEqual([])
    expect(said(draw(`${clear},color:#ffffff`).problems)).toEqual([
      "/nodes/a: nodes/a#label (#ffffff) on #ffd700 in light is 1.40:1, under 4.5:1"
    ])
  })

  it("the rail form draws no fill behind its label: the look's text, not the author's white on white", () => {
    const fan = Array.from(
      { length: 8 },
      (_, i) => `  hub["the hub of it all"] --> j${i}["job ${i}: what it does here"]`
    )
    const narrow = draw(["flowchart TD", ...fan, "  style hub fill:#005ea2,color:#ffffff"].join("\n"), 390)
    expect(narrow.scene.marks.find((m) => m.id === "nodes/hub")?._tag).toBe("Ellipse")
    expect([ink(narrow.scene, "nodes/hub#label"), low(narrow.scene)]).toEqual([ink(narrow.scene, "nodes/j0#label"), []])
  })
})

/** A mark's stroke as a swatch: its palette entry when it names one, else the colour itself in both schemes. */
const stroke = (scene: Scene.Scene, id: string) => {
  const s = scene.marks.find((m) => m.id === id)?.paint?.stroke ?? ""
  return scene.palette[s] ?? { light: s, dark: s }
}

describe("legible lines", () => {
  // The audit's open looks rows (lane fixes-e): class-033, class-034 and er-021's compartment rules drew the look's
  // border on the author's #f96 at 1.73:1, and block-025's cylinder lid and er-023's rule the author's own stroke.
  it("a line the look paints on an author's fill takes the look's stroke that reads 3:1 in each scheme", () => {
    const inputs = {
      "classes/Animal#rule0": "classDiagram\n  class Animal:::someclass\n  classDef someclass fill:#f96\n",
      "entities/CAR#rule0": "erDiagram\n  CAR:::someclass {\n    string make\n  }\n  classDef someclass fill:#f96\n"
    }
    for (const [id, text] of Object.entries(inputs)) {
      const drawn = draw(text)
      // The look's edge reads 3.12:1 on #ff9966 in light; in dark no line of the look does, and its dark ink does.
      expect([id, stroke(drawn.scene, id)]).toEqual([id, { light: "#565e69", dark: "#03060d" }])
      expect(drawn.problems.filter((p) => p.code === "low-contrast")).toEqual([])
    }
    const rule = stroke(draw(inputs["classes/Animal#rule0"]).scene, "classes/Animal#rule0")
    for (const c of [rule.light, rule.dark ?? ""]) {
      expect(Option.getOrElse(Color.ratio(c, "#ff9966"), () => 0)).toBeGreaterThanOrEqual(3)
    }
  })

  it("a stroke the author set is kept and said low-contrast, naming the part and the ratio", () => {
    const lid = draw(
      "block\n  columns 1\n  Database[(\"Database\")]\n  classDef back fill:#969,stroke:#333;\n  class Database back\n"
    )
    expect(said(lid.problems)).toEqual([
      "/blocks/Database: blocks/Database#1 (#333) on #969 in light is 2.84:1, under 3:1"
    ])
    const rule = draw(
      "erDiagram\n  PERSON:::foo {\n    string name\n  }\n  classDef default fill:#f9f\n  classDef foo stroke:#f00\n"
    )
    expect(stroke(rule.scene, "entities/PERSON#rule0").light).toBe("#f00")
    expect(said(rule.problems)).toEqual([
      "/entities/PERSON: entities/PERSON#rule0 (#f00) on #f9f in light is 2.14:1, under 3:1"
    ])
  })

  it("gridlines and casings keep their paint; a line's head takes the stroke its line takes", () => {
    const at = (id: string, role: Scene.Role, paint: Scene.Paint, points: Array<number>): Scene.Mark => ({
      _tag: "Path",
      id,
      role,
      part: id.replace(/[.#].*/, ""),
      paint,
      outline: { points, closed: points.length > 8 }
    })
    const across = [10, 50, 40, 50, 70, 50, 100, 50]
    const scene: Scene.Scene = {
      ...Scenes.empty(120, 100),
      palette: Object.fromEntries(
        ["canvas", "edge", "grid", "border", "text"].map((t) => [t, Palettes.swatchOf(Presets.standard, t)!])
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
    const paint = (id: string) => out.marks.find((m) => m.id === id)?.paint
    expect([paint("grid.1")?.stroke, paint("line.casing")?.stroke]).toEqual(["grid", "canvas"])
    expect(paint("line")?.stroke).toBe("ink-565e6903060d")
    expect(paint("line#head0")?.fill).toBe("ink-565e6903060d")
    expect(out.palette["ink-565e6903060d"]).toEqual({ light: "#565e69", dark: "#03060d" })
    expect(problems).toEqual([])
  })
})

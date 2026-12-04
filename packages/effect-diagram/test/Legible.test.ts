/** Text on an author's colours, in every type's drawing: the paint picks a colour that reads, or says the author's. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { types } from "../bin/types.ts"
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

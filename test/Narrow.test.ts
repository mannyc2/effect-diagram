// The ways a type takes a narrow room today, which step 5's forms by room replace (REWRITE.md at f57f40e5a, steps 1 and 5): forms on
// a Type, which the flowchart, the four stacks, the six turned types, the three listed ones, the four charts, the
// sankey chart and the wardley map give, the flowchart's rail under 600 among them, where a narrow slot was, and the
// pie's and the radar's legend below, where the chart kit's frame moved it; a stack, drawn only in a form of its own,
// in four types; and each type's own rule, inside its draw, wherever it reads the room it's given, but the pie's and
// the xy chart's, which the chart kit's frames read (src/internal/kit/Chart.ts and Axis.ts).
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Type } from "effect-diagram"
import * as Types from "effect-diagram/types"
import { renderMermaid } from "../bench/mermaid.ts"

const SRC = join(import.meta.dirname, "..", "src")

/** The type modules' files, in src/types and src/internal/types, by their names, sorted. */
const files = ["types", "internal/types"].flatMap((folder) =>
  readdirSync(join(SRC, folder))
    .filter((name) => name.endsWith(".ts") && name !== "index.ts")
    .map((name) => ({ name: name.slice(0, -3), text: readFileSync(join(SRC, folder, name), "utf8") }))
)

/** Every type the library draws, by its name. */
const types = Object.values(Types).flatMap((value) => (typeof value === "object" && value !== null && "type" in value && typeof value.type === "object" && value.type !== null && "draw" in value.type ? [value.type as Type.Any] : []))

describe("a type's narrow forms today", () => {
  it("has forms on the Type, which 20 types give, the flowchart, the four stacks, the six turned types, the three listed, the four charts, the sankey chart and the wardley map, the flowchart's six with its rail under 600 first, which a reader reads", () => {
    expect(new Set(types.map((type) => type.name)).size).toBe(33)
    expect(types.filter((type) => type.forms !== undefined).map((type) => type.name).sort()).toEqual([
      "architecture", "c4", "eventmodeling", "flowchart", "gantt", "gitGraph", "ishikawa", "journey", "mindmap", "pie", "quadrantChart", "radar",
      "railroad", "sankey", "sequence", "state", "swimlane", "timeline", "wardley", "xychart"
    ])
    const forms = Types.Flowchart.forms({ title: "Flow", nodes: [{ id: "a", label: "A" }], edges: [] })
    expect([forms.length, forms[0]?.name, forms[0]?.when, forms[0]?.reader]).toEqual([6, "rail", { below: 600 }, true])
  })

  it("draws a stack in four types, each only in its form named stack: none of their examples draws one as written, so none inside draw", () => {
    expect(files.filter((file) => file.text.includes("Stack.draw(")).map((file) => file.name).sort()).toEqual(["Architecture", "C4", "State", "Swimlane"])
    const stacked = ["architecture", "c4", "state", "swimlane"].flatMap((name) => {
      const texts: ReadonlyArray<string> = JSON.parse(readFileSync(join(import.meta.dirname, "..", "test", "corpus", `${name}-docs.json`), "utf8"))
      return texts.flatMap((text, at) => {
        const read = renderMermaid(text)
        if (Result.isFailure(read)) return []
        const { type, model } = read.success
        expect(type.forms?.(model).some((form) => form.name === "stack"), `${name} ${at}`).toBe(true)
        const marks = (form: Type.Drawing) => JSON.stringify(type.draw(model, { room: 100, ...form }).marks)
        return marks({ forms: [] }) === marks({ form: "stack" }) ? [`${name} ${at}`] : []
      })
    })
    expect(stacked).toEqual([])
  })

  it("reads the room inside the drawing of 24 types and two shared drawers, each by a rule of its own", () => {
    expect(files.filter((file) => /\.room\b/.test(file.text)).map((file) => file.name).sort()).toEqual([
      "Architecture", "Block", "C4", "Cynefin", "EventModeling", "Flowchart", "Gantt", "GitGraph", "GraphDraw", "Ishikawa", "Journey", "Kanban",
      "Mindmap", "Packet", "Quadrant", "Radar", "Railroad", "Sankey", "SequenceDraw", "State", "Swimlane", "Timeline", "TreeView", "Treemap",
      "Venn", "Wardley"
    ])
  })
})

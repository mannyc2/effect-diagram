/**
 * Every type's guide example in looks whose numbers are extreme but decode: strokes of ±Number.MAX_VALUE and 1.6e227
 * px, dashes as long, opacity far past 0 and 1, the title size with every metric at its ceiling. Every part is drawn
 * or reported `omitted` (`fitSound`), and no mark holds a number that is not finite: the pipeline leaves such a mark
 * out and reports each part it drew. A look's shape that draws nothing is drawn as a box, reported (the tenth look).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Testing from "effect-diagram/testing"
import { AgentFlow } from "effect-diagram/types/agentflow"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import { BlockDiagram } from "effect-diagram/types/block"
import { C4Diagram } from "effect-diagram/types/c4"
import { ClassDiagram } from "effect-diagram/types/class"
import { Cynefin } from "effect-diagram/types/cynefin"
import { ErDiagram } from "effect-diagram/types/er"
import { EventModeling } from "effect-diagram/types/eventmodeling"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Gantt } from "effect-diagram/types/gantt"
import { GitGraph } from "effect-diagram/types/gitgraph"
import { Info } from "effect-diagram/types/info"
import { Ishikawa } from "effect-diagram/types/ishikawa"
import { Journey } from "effect-diagram/types/journey"
import { Kanban } from "effect-diagram/types/kanban"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Packet } from "effect-diagram/types/packet"
import { Pie } from "effect-diagram/types/pie"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { Radar } from "effect-diagram/types/radar"
import { Railroad } from "effect-diagram/types/railroad"
import { RequirementDiagram } from "effect-diagram/types/requirement"
import { Sankey } from "effect-diagram/types/sankey"
import { Sequence } from "effect-diagram/types/sequence"
import { StateDiagram } from "effect-diagram/types/state"
import { Swimlane } from "effect-diagram/types/swimlane"
import { Timeline } from "effect-diagram/types/timeline"
import { Treemap } from "effect-diagram/types/treemap"
import { TreeView } from "effect-diagram/types/treeview"
import { UseCaseDiagram } from "effect-diagram/types/usecase"
import { Venn } from "effect-diagram/types/venn"
import { Wardley } from "effect-diagram/types/wardley"
import { XyChart } from "effect-diagram/types/xychart"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const TYPES: ReadonlyArray<Diagram.Any> = [
  AgentFlow,
  ArchitectureDiagram,
  BlockDiagram,
  C4Diagram,
  ClassDiagram,
  Cynefin,
  ErDiagram,
  EventModeling,
  Flowchart,
  Gantt,
  GitGraph,
  Info,
  Ishikawa,
  Journey,
  Kanban,
  Mindmap,
  Packet,
  Pie,
  QuadrantChart,
  Radar,
  Railroad,
  RequirementDiagram,
  Sankey,
  Sequence,
  StateDiagram,
  Swimlane,
  Timeline,
  Treemap,
  TreeView,
  UseCaseDiagram,
  Venn,
  Wardley,
  XyChart
]

const M = Number.MAX_VALUE
const step = { size: 48, line: 96, weight: 900 }
/** Every metric at the top of the range a look decodes. */
const ceilings: Look.Override["metrics"] = {
  font: { size: 48, lineHeight: 2.5, weight: 900 },
  mono: { size: 48, lineHeight: 2.5 },
  type: { caption: step, body: step, label: step, heading: step, title: step },
  space: { grid: 16, nodePadding: [64, 64], groupPadding: 64, margin: { wide: 64, narrow: 64 } },
  stroke: { grid: 8, border: 8, edge: 8, emphasis: 8 },
  radius: { node: 64, group: 64, bar: 64 },
  arrowhead: { lengthPerStroke: 16, halfWidthPerStroke: 8 },
  label: { wrap: 80, maxLines: 20 },
  minText: 32
}
const set = (style: Look.Style): Look.Override => ({ rules: [{ when: {}, set: style }] })
const LOOKS: Record<string, Look.Override> = {
  "a stroke of Number.MAX_VALUE px": set({ strokeWidth: M }),
  "a stroke of -Number.MAX_VALUE px": set({ strokeWidth: -M }),
  "a stroke of 1.6e227 px": set({ strokeWidth: 1.6e227 }),
  "dashes of Number.MAX_VALUE": set({ dash: [M, M] }),
  "a dash of -Number.MAX_VALUE": set({ dash: [-M, 1] }),
  "an opacity of Number.MAX_VALUE": set({ opacity: M }),
  "an opacity of -Number.MAX_VALUE": set({ opacity: -M }),
  "the title size, every metric at its ceiling": { metrics: ceilings, ...set({ size: "title", weight: 700 }) },
  "all at once": { metrics: ceilings, ...set({ strokeWidth: M, dash: [M, M], opacity: M, size: "title" }) },
  "every shape drawing nothing": {
    shapes: Object.fromEntries(Object.keys(Look.standard.shapes).map((k) => [k, { path: "9" }]))
  }
}

/** Whether every number in a value is finite, however deep. */
const finite = (u: unknown): boolean =>
  typeof u === "number" ? Number.isFinite(u) : typeof u !== "object" || u === null || Object.values(u).every(finite)
/** A type's guide example in a look of its own. */
const styled = (type: Diagram.Any, look: Look.Override) => ({ ...(type.guide.example as object), look })
const draw = (type: Diagram.Any, model: unknown, width = 390) =>
  Effect.runSync(Diagram.draw(type)(model, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("extreme looks", () => {
  it("decode, alone and in each type's model", () => {
    for (const look of Object.values(LOOKS)) {
      expect(Schema.decodeUnknownSync(Look.override)(look)).toEqual(look)
      for (const type of TYPES) expect(Schema.is(type)(styled(type, look)), type.name).toBe(true)
    }
  })

  it.effect("every type draws each part or reports it omitted, and no mark holds a number that is not finite", () =>
    Effect.gen(function*() {
      for (const type of TYPES) {
        for (const [name, look] of Object.entries(LOOKS)) {
          const model = styled(type, look)
          const law = yield* Testing.fitSound(type, { models: [model], widths: [390, 768, 1440] })
          expect(law, `${type.name} in ${name}`).toEqual({ law: "fitSound", ok: true })
          for (const width of [390, 1440]) {
            const { scene } = yield* Diagram.draw(type)(model, { width })
            expect(scene.marks.filter((m) => !finite(m)).map((m) => m.id), `${type.name} in ${name}`).toEqual([])
          }
        }
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it("leave out each mark whose numbers overflow and report it at its part, naming the field", () => {
    // A stroke of Number.MAX_VALUE px sizes each arrowhead past it, and pulls its line's end back as far.
    const { problems, scene } = draw(Flowchart, styled(Flowchart, set({ strokeWidth: M })))
    const said = (key: string, mark: string) => ({
      code: "omitted",
      severity: "warning",
      at: `/edges/${key}`,
      message: `edges/${key}${mark} is not drawn: its outline is not finite`
    })
    expect(problems.filter((p) => p.code === "omitted")).toEqual([
      said("write->check", ""),
      said("write->check", "#head0"),
      said("check->draw", ""),
      said("check->draw", "#head0")
    ])
    const ids = scene.marks.map((m) => m.id)
    expect(ids).not.toContain("edges/write->check")
    expect(ids).toEqual(expect.arrayContaining(["nodes/write", "nodes/check", "nodes/draw", "edges/check->draw#label"]))
  })

  it("draw a node whose look's shape draws nothing as a box, reported", () => {
    const shaped = (shape: string, path: string): Look.Override => ({ shapes: { [shape]: { path } } })
    const flow = draw(Flowchart, styled(Flowchart, shaped("diamond", "9")))
    expect(flow.scene.marks.filter((m) => m.part === "nodes/check").map((m) => m._tag)).toEqual(["Rect", "Text"])
    expect(flow.problems).toContainEqual({
      code: "unknown-shape",
      severity: "warning",
      at: "/nodes/check",
      message: "the shape diamond draws nothing; check is drawn as a box"
    })
    // A part with no words is its shape alone (an unlabelled service, a junction, a fork): it had no mark.
    for (const path of ["9", "", "M0 0"]) {
      const alone: ReadonlyArray<readonly [Diagram.Any, unknown, string, string]> = [
        [
          ArchitectureDiagram,
          { services: [{ id: "a", icon: "x" }], edges: [], look: shaped("x", path) },
          "services/a",
          "x"
        ],
        [
          ArchitectureDiagram,
          { services: [], junctions: [{ id: "j" }], edges: [], look: shaped("icon-dot", path) },
          "junctions/j",
          "icon-dot"
        ],
        [
          StateDiagram,
          { states: [{ id: "f", kind: "fork" }], transitions: [], look: shaped("fork", path) },
          "states/f",
          "fork"
        ]
      ]
      for (const [type, model, part, shape] of alone) {
        const { problems, scene } = draw(type, model)
        expect(scene.marks.filter((m) => m.part === part).length, `${part} in ${path}`).toBe(1)
        expect(problems, `${part} in ${path}`).toContainEqual({
          code: "unknown-shape",
          severity: "warning",
          at: `/${part}`,
          message: `the shape ${shape} draws nothing; ${part.split("/")[1]} is drawn as a box`
        })
      }
    }
  })
})

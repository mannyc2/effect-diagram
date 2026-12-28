/**
 * Every type's guide example in looks whose numbers are extreme but decode: strokes of ±Number.MAX_VALUE and 1.6e227
 * px, dashes as long, opacity far past 0 and 1, the title size with every metric at its ceiling. Every part is drawn
 * or reported `omitted` (`fitSound`), and every number in the scene is within SVG's range, single precision's
 * ±3.4028235e38: the pipeline leaves out a mark holding one past it and reports each part it drew, drops such a named
 * point, and takes a size past it from the marks kept. A look's shape that draws nothing is drawn as a box, reported
 * (the tenth look).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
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
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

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
    shapes: Record.fromEntries(Array.map(Record.keys(Look.standard.shapes), (k) => [k, { path: "9" }]))
  }
}

/** Whether every number in a value, however deep, is within SVG's range (NaN and the infinities are not). */
const holds = (u: unknown): boolean =>
  typeof u === "number"
    ? Math.abs(u) <= 3.4028235e38
    : typeof u !== "object" || u === null || Array.every(Record.values(u), holds)
/** Each number in a value, by its path. */
const numbers = (u: unknown, path: ReadonlyArray<string> = []): Array<ReadonlyArray<string>> => {
  if (typeof u === "number") return [path]
  return typeof u === "object" && u !== null
    ? Array.flatMap(Record.toEntries(u), ([k, v]) => numbers(v, [...path, k]))
    : []
}
/** A copy of a value with the number at a path set to `n`. */
const setAt = (u: unknown, [k, ...rest]: ReadonlyArray<string>, n: number): unknown => {
  if (k === undefined) return n
  if (Array.isArray(u)) return Array.map(u, (v, i) => (globalThis.String(i) === k ? setAt(v, rest, n) : v))
  return { ...(u as object), [k]: setAt((u as Record<string, unknown>)[k], rest, n) }
}
/** A type's guide example in a look of its own. */
const styled = (type: Diagram.Any, look: Look.Override) => ({ ...(type.guide.example as object), look })
const draw = (type: Diagram.Any | Diagram.Drawable<unknown>, model: unknown, width = 390) =>
  Diagram.draw(type, model, { width }).pipe(Effect.provide(Testing.fixedText()))
/** A drawing of a 20 by 20 px scene with given marks and named points, or another size. */
const given = (marks: ReadonlyArray<unknown>, more: Partial<Scene.Scene> = {}): Diagram.Drawable<unknown> => ({
  name: "given",
  drawing: () => Effect.succeed({ ...Scene.empty(20, 20), marks: marks as ReadonlyArray<Scene.Mark>, ...more }),
  forms: [],
  engines: []
})

const decodeOverride = Schema.decodeEffect(Look.OverrideSchema)

describe("extreme looks", () => {
  it.effect("decode, alone and in each type's model", () =>
    Effect.gen(function*() {
      for (const look of Record.values(LOOKS)) {
        expect(yield* decodeOverride(look)).toEqual(look)
        for (const type of TYPES) expect(Schema.is(type.schema)(styled(type, look)), type.name).toBe(true)
      }
    }))

  it.effect("every type draws each part or reports it omitted, and every number in its scene is within SVG's range", () =>
    Effect.gen(function*() {
      for (const type of TYPES) {
        for (const [name, look] of Record.toEntries(LOOKS)) {
          const model = styled(type, look)
          yield* Testing.fitSound(type, { models: [model], widths: [390, 768, 1440] }).pipe(
            Effect.mapError((e) => `${type.name} in ${name}: ${e.message}`)
          )
          for (const width of [390, 1440]) {
            const { scene } = yield* Diagram.draw(type, model, { width })
            const at = `${type.name} in ${name} at ${width} px`
            expect(Array.map(Array.filter(scene.marks, (m) => !holds(m)), (m) => m.id), at).toEqual([])
            expect(holds([scene.width, scene.height, scene.points]), at).toBe(true)
          }
        }
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  const said = (part: string, mark: string, field: string) => ({
    code: "omitted",
    severity: "warning",
    at: `/${part}`,
    message: `${part}${mark} is not drawn: its ${field} is out of SVG's range`
  })

  it.effect("leave out each mark holding a number past SVG's range and report it at its part, naming the field", () =>
    Effect.gen(function*() {
      // A stroke of Number.MAX_VALUE px is past the range, and sizes each arrowhead past it.
      const { problems, scene } = yield* draw(Flowchart, styled(Flowchart, set({ strokeWidth: M })))
      expect(Array.filter(problems, (p) => p.code === "omitted")).toEqual([
        said("edges/write->check", "", "stroke width"),
        said("edges/write->check", "#head0", "outline"),
        said("edges/check->draw", "", "stroke width"),
        said("edges/check->draw", "#head0", "outline"),
        said("nodes/write", "", "stroke width"),
        said("nodes/check", "", "stroke width"),
        said("nodes/draw", "", "stroke width")
      ])
      expect(Array.map(scene.marks, (m) => m.id)).toEqual([
        "nodes/write#label",
        "nodes/check#label",
        "nodes/draw#label",
        "edges/check->draw#back",
        "edges/check->draw#label"
      ])
      expect([scene.width, scene.height]).toEqual([374, 72])
    }))

  it.effect("under a stroke of 1.6e227 px, whose layout lies past the range, draw nothing and report every part", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw(Flowchart, styled(Flowchart, set({ strokeWidth: 1.6e227 })))
      expect([scene.marks, scene.width, scene.height, scene.points]).toEqual([[], 0, 0, {}])
      const parts = ["/edges/write->check", "/edges/check->draw", "/nodes/write", "/nodes/check", "/nodes/draw"]
      expect(new Set(Array.flatMap(problems, (p) => (p.code === "omitted" ? [p.at] : [])))).toEqual(new Set(parts))
    }))

  it.effect("leave out a mark of each kind when any one of its numbers is past the range, naming the field", () =>
    Effect.gen(function*() {
      const common = { id: "nodes/a", role: "node", part: "nodes/a", row: 0, transform: [1, 0, 0, 1, 0, 0] }
      const paint = { strokeWidth: 1, opacity: 1, dash: [2, 2] }
      const font = { family: "Inter", size: 12, weight: 400, lineHeight: 1.2 }
      const marks = [
        { ...common, paint, _tag: "Rect", x: 1, y: 1, width: 10, height: 10, radius: 2 },
        { ...common, paint, _tag: "Ellipse", cx: 5, cy: 5, rx: 4, ry: 4 },
        {
          ...common,
          paint,
          _tag: "Path",
          outline: Scene.cubicOutline([{ points: [0, 0, 1, 1, 2, 2, 3, 3], closed: false }])
        },
        { ...common, paint, _tag: "Text", x: 1, y: 10, lines: ["a"], widths: [8], font, anchor: "start" },
        { ...common, paint, _tag: "Icon", x: 1, y: 1, size: 10, name: "x" }
      ]
      // The message's name for a field, where it is not the field's key (an index in a list is dropped).
      const names: Record<string, string> = {
        "paint.strokeWidth": "stroke width",
        "paint.opacity": "opacity",
        "paint.dash": "dash",
        "outline.contours.points": "outline",
        widths: "text width",
        "font.size": "font size",
        "font.weight": "font weight",
        "font.lineHeight": "line height"
      }
      for (const mark of marks) {
        expect((yield* draw(given([mark]), undefined)).scene.marks, mark._tag).toEqual([mark])
        for (const path of numbers(mark)) {
          const key = Array.join(Array.filter(path, (k) => !/^\d+$/.test(k)), ".")
          for (const n of [3.5e38, -3.5e38, Number.NaN, Infinity, -Infinity]) {
            const { problems, scene } = yield* draw(given([setAt(mark, path, n)]), undefined)
            const at = `${mark._tag} ${Array.join(path, ".")} ${n}`
            expect(scene.marks, at).toEqual([])
            expect(problems, at).toContainEqual(said("nodes/a", "", names[key] ?? key))
          }
          for (const n of [3.4028235e38, -3.4028235e38]) {
            const bound = yield* draw(given([setAt(mark, path, n)]), undefined)
            expect(bound.scene.marks.length, `${mark._tag} ${Array.join(path, ".")} at ${n}`).toBe(1)
          }
        }
      }
    }))

  it.effect("keep a path with no segment, which draws nothing, and report it at its part", () =>
    Effect.gen(function*() {
      const path = (outline: Scene.Outline) => ({ _tag: "Path", id: "nodes/a", role: "node", part: "nodes/a", outline })
      const omitted = (outline: Scene.Outline, more?: { readonly paint: Scene.Paint }) =>
        Effect.map(draw(given([{ ...path(outline), ...more }]), undefined), ({ problems, scene }) => {
          expect(scene.marks).toEqual([{ ...path(outline), ...more }])
          return Array.filter(problems, (p) => p.code === "omitted")
        })
      // A line's two ends are a start and a third of a segment.
      expect(yield* omitted(Scene.cubicOutline([{ points: [0, 0, 10, 0], closed: false }]))).toEqual([{
        code: "omitted",
        severity: "warning",
        at: "/nodes/a",
        message: "nodes/a is not drawn: its outline has no segment; Scene.polyline makes one through points"
      }])
      expect(yield* omitted(Scene.polyline([{ x: 0, y: 0 }, { x: 10, y: 0 }]))).toEqual([])
      // SVG draws a closed point as a dot under a round or square cap, and not under a flat one.
      const dot = Scene.polyline([{ x: 5, y: 5 }], { closed: true })
      expect(yield* omitted(dot, { paint: { stroke: "ink", cap: "round" } })).toEqual([])
      expect((yield* omitted(dot, { paint: { stroke: "ink" } })).length).toBe(1)
    }))

  it.effect("keep the scene's own numbers within the range: a size past it is the marks kept's, a point past it dropped", () =>
    Effect.gen(function*() {
      const box = { _tag: "Rect", id: "nodes/b", role: "node", part: "nodes/b", x: 1, y: 2, width: 10, height: 20 }
      const far = { ...box, id: "nodes/c", part: "nodes/c", x: 3.5e38 }
      const points = { b: { x: 6, y: 12 }, c: { x: 3.5e38, y: 12 }, d: { x: 0, y: Number.NaN } }
      const wide = yield* draw(given([box, far], { width: 3.5e38, height: 30, points }), undefined)
      expect([wide.scene.marks.length, wide.scene.width, wide.scene.height]).toEqual([1, 11, 30])
      expect(wide.scene.points).toEqual({ b: { x: 6, y: 12 } })
      expect(wide.problems).toContainEqual(said("nodes/c", "", "x"))
      const lost = yield* draw(given([far], { width: Infinity, height: Number.NaN }), undefined)
      expect([lost.scene.marks, lost.scene.width, lost.scene.height]).toEqual([[], 0, 0])
    }))

  it.effect("draw a node whose look's shape draws nothing as a box, reported", () =>
    Effect.gen(function*() {
      const shaped = (shape: string, path: string): Look.Override => ({ shapes: { [shape]: { path } } })
      const flow = yield* draw(Flowchart, styled(Flowchart, shaped("diamond", "9")))
      expect(Array.map(Array.filter(flow.scene.marks, (m) => m.part === "nodes/check"), (m) => m._tag)).toEqual([
        "Rect",
        "Text"
      ])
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
          const { problems, scene } = yield* draw(type, model)
          expect(Array.filter(scene.marks, (m) => m.part === part).length, `${part} in ${path}`).toBe(1)
          expect(problems, `${part} in ${path}`).toContainEqual({
            code: "unknown-shape",
            severity: "warning",
            at: `/${part}`,
            message: `the shape ${shape} draws nothing; ${String.split(part, "/")[1]} is drawn as a box`
          })
        }
      }
    }))

  it.effect("clamps extreme Size rules and terminates detours on huge Pin coordinates without hanging", () =>
    Effect.gen(function*() {
      const t0 = performance.now()
      const model = {
        ...(AgentFlow.guide.example as object),
        layout: {
          engine: "manual" as const,
          rules: [
            { _tag: "Size" as const, targets: { collection: "steps" }, height: M, width: M },
            { _tag: "Pin" as const, part: "plan", x: 1e12, y: 1e12 }
          ]
        }
      }
      const { scene } = yield* draw(AgentFlow, model, 768)
      expect(performance.now() - t0).toBeLessThan(1000)
      expect(holds([scene.width, scene.height, scene.points])).toBe(true)
      expect(Array.every(scene.marks, holds)).toBe(true)
    }))
})

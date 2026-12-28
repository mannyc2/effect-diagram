// A type of your own: a line of stops, like a transit line's strip map. `Part.collection` marks each list of parts,
// `Part.ref` each field that names a part; the library's checks and fixes follow from those two marks. A hop's ends
// say which end they are, so a hop with no id is known by them (`hops/check->measure`).
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const Stop = Schema.Struct({ id: Part.Id, name: Schema.String })
const Hop = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  from: Part.ref("stops", { end: "from" }),
  to: Part.ref("stops", { end: "to" })
})

const Model = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  stops: Part.collection(Stop, { role: "node", label: "name", order: true }),
  hops: Part.collection(Hop, { role: "edge" })
})
/** A line's model. The type and its model go by one name, as the built-in ones do. */
export type Line = typeof Model.Type

const drawing: Diagram.Drawing<Line> = (model, cx) => {
  const gap = 110
  const y = 24
  const r = 7
  const x = new Map(Array.map(model.stops, (s, i) => [s.id, 50 + i * gap]))
  const marks: Array<Scene.Mark> = []
  for (const hop of model.hops) {
    const a = x.get(hop.from)
    const b = x.get(hop.to)
    // A hop to a stop that isn't there is skipped, never thrown: drawing is total.
    if (a === undefined || b === undefined) continue
    const part = `hops/${hop.id ?? `${hop.from}->${hop.to}`}`
    marks.push({
      _tag: "Path",
      id: part,
      part,
      role: "edge",
      outline: Scene.polyline([{ x: a, y }, { x: b, y }]),
      paint: { stroke: "accent", strokeWidth: 4 }
    })
  }
  for (const stop of model.stops) {
    const at = x.get(stop.id) ?? 0
    const part = `stops/${stop.id}`
    const label = cx.measure({ text: stop.name, font: cx.look.metrics.font })
    marks.push({
      _tag: "Ellipse",
      id: part,
      part,
      role: "node",
      cx: at,
      cy: y,
      rx: r,
      ry: r,
      paint: { fill: "canvas", stroke: "accent", strokeWidth: 3 }
    })
    marks.push({
      _tag: "Text",
      id: `${part}:name`,
      part,
      role: "label",
      x: at,
      y: y + 30,
      lines: label.lines,
      widths: label.widths,
      font: cx.look.metrics.font,
      anchor: "middle"
    })
  }
  const width = 100 + Math.max(0, model.stops.length - 1) * gap
  return Effect.succeed({ ...Scene.empty(width, 70), marks })
}

export const Line = Diagram.make(Model, {
  name: "line",
  drawing,
  guide: {
    use: "Stops in order along one line.",
    avoid: "Networks with branches: a flowchart draws those.",
    // The spans `Diagram.drawUnknown` runs, in order (packages/core/src/Diagram.ts).
    example: {
      title: "The spans of one drawUnknown",
      stops: [{ id: "check", name: "check" }, { id: "measure", name: "measure" }, { id: "layout", name: "layout" }, {
        id: "paint",
        name: "paint"
      }],
      hops: [{ from: "check", to: "measure" }, { from: "measure", to: "layout" }, { from: "layout", to: "paint" }]
    }
  }
})

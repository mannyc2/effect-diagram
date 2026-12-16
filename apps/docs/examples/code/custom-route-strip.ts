// A transit line as a strip of stops: a type the library doesn't have, made here from a Schema and a drawing.
// `Part.collection` marks the stops and the hops between them, and `Part.ref` each hop's two ends, so the library
// checks a model of it (a hop to a stop that isn't there is a `dangling-ref`) before it has a drawing at all.
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"

const Stop = Schema.Struct({
  id: Part.Id,
  name: Schema.String,
  /** The other lines that call here. */
  transfers: Schema.optionalKey(Schema.Array(Schema.String))
})
const Hop = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  from: Part.ref("stops", { end: "from" }),
  to: Part.ref("stops", { end: "to" })
})

export const Model = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  stops: Part.collection(Stop, { role: "node", label: "name", order: true }),
  hops: Part.collection(Hop, { role: "edge" })
})
export type Model = typeof Model.Type

const example: Model = {
  title: "Three stops",
  stops: [{ id: "a", name: "First" }, { id: "b", name: "Second", transfers: ["Blue"] }, { id: "c", name: "Third" }],
  hops: [{ from: "a", to: "b" }, { from: "b", to: "c" }]
}

// Before it has a drawing of its own, `Diagram.network` draws a model from the Schema's parts alone: each stop a
// box, each hop a line between the stops it names.
export const RouteNetwork = Diagram.make(Model, {
  name: "route",
  drawing: Diagram.network(Part.catalog(Model)),
  guide: { use: "Stops in order along one line.", avoid: "Networks with branches.", example }
})

// Its own drawing: the stops on one line, across when the names fit side by side, else down the page.
const drawing: Diagram.Drawing<Model> = (model, cx) => {
  const font = cx.look.metrics.font
  const small = { ...font, size: cx.look.metrics.type.caption.size, weight: cx.look.metrics.type.caption.weight }
  const across = cx.settings.direction !== "TB"
  const margin = cx.look.metrics.space.margin.narrow
  const r = 6
  const gap = 14
  const n = model.stops.length
  // Across: a slot per stop, its name wrapped to two slots and set above or below the line in turn. Down: a row each.
  const slot = across ? Math.max(48, ((cx.width ?? 1440) - 2 * margin) / Math.max(1, n)) : 30
  const wrap = across ? slot * 2 - 8 : undefined
  const labels = Array.map(model.stops, (stop) => {
    const hub = (stop.transfers?.length ?? 0) > 0
    const name = cx.measure({ text: stop.name, font, maxWidth: wrap })
    const also = hub
      ? cx.measure({ text: `also ${Array.join(stop.transfers!, ", ")}`, font: small, maxWidth: wrap })
      : undefined
    return { stop, hub, name, also, height: name.height + (also?.height ?? 0) }
  })
  const top = Math.max(0, ...Array.map(Array.filter(labels, (_, i) => i % 2 === 0), (l) => l.height))
  const axis = across ? margin + top + gap : margin + r + 2
  const at = new Map(Array.map(model.stops, (s, i) => [s.id, margin + slot / 2 + i * slot]))
  const marks: Array<Scene.Mark> = []
  for (const hop of model.hops) {
    const a = at.get(hop.from)
    const b = at.get(hop.to)
    // A hop to a stop that isn't there is skipped, never thrown: drawing is total.
    if (a === undefined || b === undefined) continue
    const part = `hops/${hop.id ?? `${hop.from}->${hop.to}`}`
    marks.push({
      _tag: "Path",
      id: part,
      part,
      role: "edge",
      outline: Scene.cubicOutline([{ points: across ? [a, axis, b, axis] : [axis, a, axis, b], closed: false }]),
      paint: { stroke: "accent", strokeWidth: 6 }
    })
  }
  let extent = 0
  Array.forEach(labels, ({ also, height, hub, name, stop }, i) => {
    const c = at.get(stop.id) ?? 0
    const part = `stops/${stop.id}`
    marks.push({
      _tag: "Ellipse",
      id: part,
      part,
      role: "node",
      cx: across ? c : axis,
      cy: across ? axis : c,
      rx: hub ? r + 2 : r,
      ry: hub ? r + 2 : r,
      paint: { fill: "canvas", stroke: hub ? "strong" : "accent", strokeWidth: 3 }
    })
    const x = across ? c : axis + r + 12
    const y = across ? (i % 2 === 0 ? axis - gap - height : axis + gap) : c - name.height / 2
    marks.push({
      _tag: "Text",
      id: `${part}:name`,
      part,
      role: "label",
      x,
      y: y + name.ascent,
      lines: name.lines,
      widths: name.widths,
      font,
      anchor: across ? "middle" : "start"
    })
    if (also !== undefined) {
      marks.push({
        _tag: "Text",
        id: `${part}:also`,
        part,
        role: "label",
        x: across ? c : x + name.width + 8,
        y: across ? y + name.height + also.ascent : y + name.ascent,
        lines: also.lines,
        widths: also.widths,
        font: small,
        anchor: across ? "middle" : "start",
        paint: { fill: "text2" }
      })
    }
    extent = Math.max(extent, across ? y + height : x + name.width + (also === undefined ? 0 : also.width + 8))
  })
  const length = margin * 2 + n * slot
  const [width, height] = across ? [length, extent + margin] : [extent + margin, length]
  return Kernel.done({ ...Scene.empty(width, height), type: "route", title: model.title ?? "", marks })
}

export const Route = Diagram.make(Model, {
  name: "route",
  drawing,
  forms: [{ name: "across", settings: () => ({ direction: "LR" }) }, {
    name: "down",
    settings: () => ({ direction: "TB" })
  }],
  guide: { use: "Stops in order along one line.", avoid: "Networks with branches: a flowchart draws those.", example }
})

/**
 * A small type for the agent's own tests: boxes 40 by 20 in rows, 100 px from one to the next and 50 from row to row, as
 * many in a row as the room has place for; lines between their middles; a frame of 80 by 40 for each group, under them.
 * A box with a photo is drawn as that picture. A box no line touches is a warning (`boxes/alone`), and it has a reader
 * of its own for a text Mermaid's way (`boxes: a > b`). Its text is 8 px a character, 20 a line, so a label's place is
 * counted: 19.2 px high from 15.2 over the line it stands on, it is inside its box.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as M from "@effect-diagram/core/kit/Model"
import type * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const Node = M.struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  in: Schema.optionalKey(Part.ref("groups", { parent: true })),
  photo: Schema.optionalKey(Schema.String)
}, "Box")
const Link = M.struct({ from: Part.ref("nodes", { end: "from" }), to: Part.ref("nodes", { end: "to" }) }, "Link")

export const Model = M.model({
  nodes: Part.collection(Node, { role: "node", label: "label" }),
  links: Schema.optionalKey(Part.collection(Link, { role: "edge" })),
  groups: Schema.optionalKey(Part.collection(M.struct({ id: Part.Id }, "Frame"), { role: "group" }))
}, { identifier: "Boxes", title: "Boxes" })
export type Model = typeof Model.Type

/** The font everything is written in: 8 px a character, 20 a line. */
const font: Text.Font = { family: "half", size: 16 }

export const drawing = (model: Model, { measure, width = Infinity }: Diagram.DrawAttempt): Scene.Scene => {
  const columns = Math.max(1, Math.floor((width + 60) / 100))
  const place = (i: number) => ({ x: 100 * (i % columns), y: 50 * Math.floor(i / columns), width: 40, height: 20 })
  const middle = (id: string) => {
    const { x, y } = place(Option.getOrElse(Array.findFirstIndex(model.nodes, (n) => n.id === id), () => 0))
    return [x + 20, y + 10] as const
  }
  const nodes = Array.flatMap(model.nodes, ({ id, label, photo }, i): Array<Scene.Mark> => {
    const part = `nodes/${id}`
    const box = place(i)
    const own = { id: part, part, role: "node", ...box } as const
    const mark: Scene.Mark = photo === undefined
      ? { _tag: "Rect", ...own, paint: { fill: "surface" } }
      : { _tag: "Image", ...own, href: photo }
    if (label === undefined) return [mark]
    const { lines, widths } = measure({ text: label, font })
    const at = { x: box.x + 20, y: box.y + 15.5 }
    return [mark, {
      _tag: "Text",
      id: `${part}#label`,
      part,
      role: "label",
      ...at,
      lines,
      widths,
      font,
      anchor: "middle"
    }]
  })
  const links = Array.map(model.links ?? [], ({ from, to }): Scene.Mark => {
    const part = `links/${from}->${to}`
    const [x, y] = middle(from)
    const [u, v] = middle(to)
    const outline = Scene.cubicOutline([{ points: [x, y, x, y, u, v, u, v], closed: false }])
    return { _tag: "Path", id: part, part, role: "edge", outline, paint: { fill: "none", stroke: "edge" } }
  })
  const rows = 50 * Math.ceil(model.nodes.length / columns)
  const groups = Array.map(model.groups ?? [], ({ id }, i): Scene.Mark => {
    const part = `groups/${id}`
    return {
      _tag: "Rect",
      id: part,
      part,
      role: "group",
      x: 100 * i,
      y: rows,
      width: 80,
      height: 40,
      paint: { fill: "none" }
    }
  })
  const { height, width: wide } = Scene.boundsOf({ ...Scene.empty(0, 0), marks: [...groups, ...nodes] })
  return { ...Scene.empty(wide, height), marks: [...groups, ...links, ...nodes] }
}

/** The guide's example: two boxes with a line between them. Drawn, it is 140 by 20. */
export const example: Model = { nodes: [{ id: "a", label: "Hi" }, { id: "b" }], links: [{ from: "a", to: "b" }] }
/** The example in the line form. */
export const LINES = "boxes\na \"Hi\"\nb\na -> b\n"

const alone: Diagram.Lint<Model> = ({ links = [], nodes }) =>
  Array.flatMap(nodes, ({ id }) =>
    Array.some(links, (l) => l.from === id || l.to === id) ? [] : [{
      code: "boxes/alone",
      severity: "warning",
      at: `/nodes/${id}`,
      message: `no line touches ${id}`
    }])

export const options: Diagram.Options<Model> = {
  name: "boxes",
  drawing: (model, attempt) => Effect.sync(() => drawing(model, attempt)),
  lint: [alone],
  codes: [{ code: "boxes/alone", severity: "warning", summary: "A box no line touches." }],
  guide: { use: "Boxes and the lines between them.", avoid: "Shares of a whole.", example }
}
export const Boxes = Diagram.make(Model, options)

/** The same type under another name, told of by other words. */
export const named = (name: string, use = "Else.", avoid = "Else.") =>
  Diagram.make(Model, { ...options, name, guide: { use, avoid, example } })

/** `boxes: a > b > c`, a line from each box to the next; a box named twice is refused, one named `odd` is a warning. */
const readChain = (text: string): Result.Result<Mermaid.Read<Model>, Problem.DiagramError> => {
  const ids = Array.map(String.split(String.replace(text, /^\s*boxes:?/, ""), ">"), String.trim)
  const twice = Array.findFirst(ids, (id, i) => Array.contains(Array.take(ids, i), id))
  if (Option.isSome(twice)) {
    const problem = Problem.make("syntax", "", `${twice.value} is there twice`, { severity: "error" })
    return Result.fail(new Problem.DiagramError({ reason: new Problem.Unreadable({ problems: [problem] }) }))
  }
  return Result.succeed({
    type: "boxes",
    diagram: Boxes,
    model: {
      nodes: Array.map(ids, (id) => ({ id })),
      links: Array.map(Array.drop(ids, 1), (to, i) => ({ from: ids[i] ?? to, to }))
    },
    problems: Array.contains(ids, "odd")
      ? [Problem.make("syntax", "/nodes/odd", "odd is odd", { severity: "warning" })]
      : []
  })
}
export const chain: Mermaid.Codec<Model> = {
  _tag: "MermaidCodec",
  keyword: "boxes",
  keywords: ["boxes"],
  ignoreCase: false,
  codec: Schema.fromJsonString(Model),
  diagram: Boxes,
  parseBody: readChain,
  printBody: ({ nodes }) => ({ text: `boxes: ${Array.join(Array.map(nodes, (n) => n.id), " > ")}`, problems: [] })
}

/** A table of half the font's size a character, with no kerning. */
const half: Text.Table = { unitsPerEm: 2, ascent: 2, descent: 0, advance: () => 1, kern: () => 0 }
/** The marks an SVG draws, by id, as they are named in the drawing: an attribute writes `>` as `&#62;`. */
export const marksOf = (svg: string): ReadonlyArray<string> =>
  Array.map(
    [...String.matchAll(svg, /data-mark="([^"]*)"/g)],
    ([, id = ""]) => String.replaceAll(id, "&#62;", ">")
  )

/** The measure of `half`, whatever the font. */
export const metrics = Layer.succeed(
  Text.TextMetrics,
  Text.TextMetrics.of({ prepare: () => Effect.succeed(Text.fromTables(new Map([["half", half]]))) })
)
/** A font file that is no more than its address. */
export const fonts = Layer.succeed(
  Text.Fonts,
  Text.Fonts.of({
    table: () => Effect.succeed(half),
    inline: (font) => Effect.succeed({ ...font, src: "data:font/woff2;base64,AAAA" })
  })
)
/** What the verbs are served by: a store of refs, the text and the types, with no rasterizer and no pictures. */
export const host = (types: Parameters<typeof Diagram.register>[0] = [chain]) =>
  Layer.mergeAll(Agent.refs({ nonce: "test" }), metrics, fonts, Diagram.register(types))

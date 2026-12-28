/**
 * A small type whose drawing is a table: every part stands where these numbers say, so where a drag ends is counted by
 * hand. Nodes stand at `AT` (in the middle of their group, when they have one), steps follow one another along `way` in
 * the model's order, each as long as its `size`, and a bar is as tall as its value. `form` is its Mermaid form.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kit from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"

const text = Schema.optionalKey(Schema.String)

const Node = Schema.Struct({
  id: Part.Id,
  label: text,
  group: Schema.optionalKey(Part.ref("groups", { parent: true })),
  class: text
})
const Group = Schema.Struct({
  id: Part.Id,
  label: text,
  parent: Schema.optionalKey(Part.ref("groups", { parent: true })),
  class: text
})
const Line = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  from: Part.ref(["nodes", "groups"], { end: "from" }),
  to: Part.ref(["nodes", "groups"], { end: "to" }),
  label: text
})
/** A step in an order: held by another (`in`), a line between two nodes where it has ends. */
const Step = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  name: text,
  size: Schema.optionalKey(Schema.Finite),
  in: Schema.optionalKey(Part.ref("steps", { parent: true })),
  from: Schema.optionalKey(Part.ref("nodes", { end: "from" })),
  to: Schema.optionalKey(Part.ref("nodes", { end: "to" }))
})
const Bar = Schema.Struct({
  id: Part.Id,
  name: text,
  value: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
})
const Spot = Schema.Struct({ id: Part.Id, x: Schema.optionalKey(Schema.Finite), y: Schema.optionalKey(Schema.Finite) })
const Row = Schema.Struct({ name: Schema.String, values: Schema.Array(Schema.Finite) })

const list = <S extends Schema.Top>(item: S, options: Parameters<typeof Part.collection>[1]) =>
  Schema.optionalKey(Part.collection(item, options))

const Model = Schema.Struct({
  title: text,
  description: text,
  nodes: list(Node, { role: "node", label: "label" }),
  groups: list(Group, { role: "group", label: "label" }),
  lines: list(Line, { role: "edge", label: "label" }),
  steps: list(Step, { role: "item", label: "name", order: true }),
  bars: list(Bar, { role: "item", label: "name", value: "value" }),
  spots: list(Spot, { role: "item", value: ["x", "y"] }),
  rows: list(Row, { role: "item", id: "name", label: "name", value: "values/0" }),
  cap: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 }))),
  mood: Schema.optionalKey(Schema.Literals(["calm", "loud"])),
  wide: Schema.optionalKey(Schema.Boolean),
  layout: Schema.optionalKey(Layout.Settings),
  look: Schema.optionalKey(Look.OverrideSchema)
})
export type Model = typeof Model.Type

/** Which way the steps follow one another. */
export type Way = "down" | "up" | "right" | "left"

const box = (x: number, y: number, width: number, height: number): Scene.Box => ({ x, y, width, height })
/** Where the nodes and the groups stand. Of each two no width, height or gap is the other's. */
export const AT = {
  a: box(200, 20, 40, 30),
  b: box(300, 20, 60, 30),
  c: box(200, 120, 50, 20),
  d: box(400, 120, 30, 20),
  e: box(430, 10, 24, 30),
  g: box(500, 200, 120, 90),
  h: box(700, 200, 80, 60),
  k: box(520, 215, 70, 36),
  u: box(540, 280, 30, 14)
}
export const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const TABLE: Readonly<Record<string, Scene.Box>> = AT
/** Where a part stands by its id: nowhere, for one the table has not. */
const placeOf = (id: string): Scene.Box => Record.get(TABLE, id).pipe(Option.getOrElse(() => box(0, 0, 0, 0)))

/** Where the drawing puts each part of a model. */
const placesOf = (model: Model, way: Way) => {
  const pins = Array.flatMap(
    model.layout?.rules ?? [],
    (r) => ("part" in r ? [{ part: r.part, x: r.x ?? 0, y: r.y ?? 0 }] : [])
  )
  const nodes = Array.map(model.nodes ?? [], (n) => {
    const own = placeOf(n.id)
    const pin = Array.findFirst(pins, (p) => p.part === n.id)
    const at = Option.getOrElse(pin, () => middle(n.group === undefined ? own : placeOf(n.group)))
    return { id: n.id, box: { ...own, x: at.x - own.width / 2, y: at.y - own.height / 2 } }
  })
  let at = 10
  const steps = Array.map(model.steps ?? [], (s) => {
    const { size = 20 } = s
    const from = way === "down" || way === "right" ? at : 600 - at - size
    at += size + 10
    return { step: s, box: way === "down" || way === "up" ? box(20, from, 60, size) : box(from, 30, size, 44) }
  })
  return { nodes, steps }
}

const rect = (part: string, role: Scene.Role, box: Scene.Box): Scene.Mark => ({
  _tag: "Rect",
  id: part,
  part,
  role,
  ...box
})
/** A straight line from `a` to `b`. */
const stroke = (part: string, a: Scene.Point, b: Scene.Point): Scene.Mark => ({
  _tag: "Path",
  id: part,
  part,
  role: "edge",
  outline: Scene.cubicOutline([{
    points: [a.x, a.y, (2 * a.x + b.x) / 3, (2 * a.y + b.y) / 3, (a.x + 2 * b.x) / 3, (a.y + 2 * b.y) / 3, b.x, b.y],
    closed: false
  }])
})

const keyings = Part.keyings(Part.catalog(Model))
const keysOf = (model: Model, collection: string) =>
  Option.match(Array.findFirst(keyings, (k) => k.key === collection), {
    onNone: () => [],
    onSome: (k) => Part.keysOf(Part.elementsOf(model, collection), k)
  })

/** The drawing: marks from the table, and nothing measured. */
export const picture = (model: Model, way: Way = "down"): Scene.Scene => {
  const { nodes, steps } = placesOf(model, way)
  const at = (id: string) =>
    middle(Option.match(Array.findFirst(nodes, (n) => n.id === id), {
      onNone: () => placeOf(id),
      onSome: (n) => n.box
    }))
  const keys = { lines: keysOf(model, "lines"), steps: keysOf(model, "steps") }
  return {
    ...Scene.empty(900, 700),
    type: "parts",
    marks: [
      ...Array.map(model.groups ?? [], (g) => rect(`groups/${g.id}`, "group", placeOf(g.id))),
      ...Array.map(model.lines ?? [], (l, i) => stroke(`lines/${keys.lines[i]}`, at(l.from), at(l.to))),
      ...Array.map(nodes, (n) => rect(`nodes/${n.id}`, "node", n.box)),
      ...Array.map(steps, ({ box, step: { from, to } }, i) => {
        const part = `steps/${keys.steps[i]}`
        const { y } = middle(box)
        return from === undefined || to === undefined
          ? rect(part, "node", box)
          : stroke(part, { x: at(from).x, y }, { x: at(to).x, y })
      }),
      ...Array.map(
        model.bars ?? [],
        (b, i) => rect(`bars/${b.id}`, "node", box(300 + 30 * i, 600 - b.value, 20, b.value))
      ),
      ...Array.map(
        model.spots ?? [],
        (s) => rect(`spots/${s.id}`, "node", box(500 + 10 * (s.x ?? 0), 500 - 5 * (s.y ?? 0), 8, 6))
      ),
      ...Array.map(
        model.rows ?? [],
        (r, i) => rect(`rows/${r.name}`, "node", box(20, 400 + 20 * i, r.values[0] ?? 0, 12))
      )
    ]
  }
}

/** The type, its steps along `way`, with whatever else a test gives it. */
export const partsWith = (more: Partial<Diagram.Options<Model>> = {}, way: Way = "down") =>
  Diagram.make(Model, {
    name: "parts",
    drawing: (model) => Effect.succeed(picture(model, way)),
    guide: { use: "Parts to drag.", avoid: "Anything else.", example: { nodes: [{ id: "a" }] } },
    ...more
  })
export const Parts = partsWith()

// ── Its Mermaid form ──────────────────────────────────────────────────────────

const parts = Grammar.of(Parts)
/** A name, quoted when it starts with a digit, as a type whose grammar has numbers must. */
export const NAME: Grammar.Names = {
  re: "\"[^\"]*\"|[\\p{L}\\p{N}_][\\p{L}\\p{N}_.-]*",
  read: (raw) => ({ id: Kit.unquote(raw) }),
  write: (id) => (/^\d/.test(id) ? `"${id}"` : id)
}
export const styled: Kit.Styled = { colls: ["nodes", "groups"], names: NAME }

/** `group g "Label"` to `end`, `node n "Label"`, `a --> b : words` and `bar b = 12`, with what `kit/Mermaid` shares. */
export const statements: ReadonlyArray<Grammar.Statement> = [
  Kit.meta("line"),
  Kit.direction("groups"),
  Kit.styles(styled),
  Kit.skip("click\\s+(\\S+)(?:\\s.*)?", "the click on "),
  parts.group("groups", Grammar.line`group ${Grammar.name(NAME)}${Grammar.opt` ${Grammar.text("label", Kit.LABEL)}`}`, {
    close: "end"
  }),
  parts.part(
    "nodes",
    Grammar.line`node ${Grammar.name(NAME)}${Grammar.opt`${Kit.classes}`}${Grammar.opt` ${
      Grammar.text("label", Kit.LABEL)
    }`}`
  ),
  parts.add(
    "lines",
    Grammar.line`${Grammar.ref("from", NAME)} --> ${Grammar.ref("to", NAME)}${Grammar.opt` : ${
      Grammar.text("label", Kit.QUOTED)
    }`}`
  ),
  parts.add(
    "bars",
    Grammar.line`bar ${Grammar.name(NAME)} = ${Grammar.num("value", "a bar's value")}${Grammar.opt` ${
      Grammar.text("name", Kit.LABEL)
    }`}`
  )
]

export const form: Kit.Form = {
  keyword: "parts",
  aliases: ["parts-beta"],
  expects: "a group, a node, a line a --> b or a bar",
  lines: Kit.lines,
  titled: true,
  directed: true,
  styled,
  statements,
  config: {
    section: "parts",
    also: "pieces",
    keys: {
      cap: { field: "cap", scale: 10 },
      mood: { field: "mood", of: [["quiet", "calm"], ["shouting", "loud"], ["none"]] },
      wide: { field: "wide", unless: false },
      routes: "layout.routes"
    },
    top: { spread: { field: "layout.spacing.node" } }
  }
}
export const mermaid = Mermaid.make(Parts, form)

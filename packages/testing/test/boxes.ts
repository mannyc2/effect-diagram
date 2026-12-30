/**
 * A small type for the laws' own tests: boxes in a row, lines between them and frames round them, each where the model
 * says, so where everything is drawn is worked out in one's head. A box that says no more than its id is 40 by 20, the
 * first at (0, 0), the next 100 px to its right. It lays out none of the layout rules it is given and says so of each.
 *
 * `faulty` is the same type with a fault in its drawing: a law's subject that breaks just it.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import { TestTextMetrics } from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"

const px = (minimum: number, maximum: number) =>
  Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum, maximum })))

const Node = M.struct({
  id: Part.Id,
  label: Schema.optionalKey(Schema.String),
  in: Schema.optionalKey(Part.ref("groups", { parent: true })),
  x: px(0, 500),
  y: px(0, 500),
  width: px(10, 200),
  height: px(10, 200)
}, "Box")

const Link = M.struct({ from: Part.ref("nodes", { end: "from" }), to: Part.ref("nodes", { end: "to" }) }, "Link")

export const fields = {
  nodes: Part.collection(Node, { role: "node", label: "label", order: true }),
  links: Schema.optionalKey(Part.collection(Link, { role: "edge" })),
  groups: Schema.optionalKey(Part.collection(M.struct({ id: Part.Id }, "Frame"), { role: "group" }))
}

export const Model = M.model(fields, { identifier: "Boxes", title: "Boxes" })
export type Model = typeof Model.Type
type Box = Scene.Box

/** A node's box as the model says, else its place in the row. */
export const boxOf = (node: Model["nodes"][number], i: number): Box => ({
  x: node.x ?? 100 * i,
  y: node.y ?? 0,
  width: node.width ?? 40,
  height: node.height ?? 20
})

const omitted = (part: string, message: string): Problem.Problem => ({
  code: "omitted",
  severity: "warning",
  at: `/${part}`,
  message
})

export const drawing = (model: Model, attempt: Diagram.DrawAttempt): Scene.Scene => {
  const lost: Array<Problem.Problem> = []
  const placed = new Map(Array.map(model.nodes, (node, i) => [node.id, boxOf(node, i)] as const))
  const { font } = attempt.look.metrics
  const nodes = Array.flatMap(model.nodes, (node, i): Array<Scene.Mark> => {
    const part = `nodes/${node.id}`
    const box = boxOf(node, i)
    const rect: Scene.Mark = { _tag: "Rect", id: part, role: "node", part, ...box, paint: { fill: "surface" } }
    if (node.label === undefined) return [rect]
    const { lines, widths } = attempt.measure({ text: node.label, font })
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    return [rect, {
      _tag: "Text",
      id: `${part}#label`,
      role: "label",
      part,
      ...at,
      lines,
      widths,
      font,
      anchor: "middle"
    }]
  })
  const links = Array.flatMap(
    Part.keyed(model, { key: "links", id: "id", ends: ["from", "to"] }),
    ([key], i): Array<Scene.Mark> => {
      const part = `links/${key}`
      const a = placed.get(model.links?.[i]?.from ?? "")
      const b = placed.get(model.links?.[i]?.to ?? "")
      if (a === undefined || b === undefined) {
        lost.push(omitted(part, `${key} has no end`))
        return []
      }
      const x = a.x + a.width / 2
      const y = a.y + a.height / 2
      const u = b.x + b.width / 2
      const v = b.y + b.height / 2
      const outline = Scene.cubicOutline([{ points: [x, y, x, y, u, v, u, v], closed: false }])
      return [{ _tag: "Path", id: part, role: "edge", part, outline, paint: { fill: "none", stroke: "edge" } }]
    }
  )
  const groups = Array.flatMap(model.groups ?? [], ({ id }): Array<Scene.Mark> => {
    const part = `groups/${id}`
    const own = Array.flatMap(model.nodes, (node, i) => (node.in === id ? [boxOf(node, i)] : []))
    if (!Array.isReadonlyArrayNonEmpty(own)) {
      lost.push(omitted(part, `${id} holds nothing`))
      return []
    }
    const x = Array.min(Array.map(own, (b) => b.x), Order.Number)
    const y = Array.min(Array.map(own, (b) => b.y), Order.Number)
    const width = Array.max(Array.map(own, (b) => b.x + b.width), Order.Number) - x
    const height = Array.max(Array.map(own, (b) => b.y + b.height), Order.Number) - y
    return [{ _tag: "Rect", id: part, role: "group", part, x, y, width, height, paint: { fill: "subtle" } }]
  })
  const ends = [...placed.values()]
  const base = Scene.empty(
    Array.reduce(ends, 0, (far, b) => Math.max(far, b.x + b.width)),
    Array.reduce(ends, 0, (far, b) => Math.max(far, b.y + b.height))
  )
  return {
    ...base,
    marks: [...groups, ...links, ...nodes],
    layout: Array.map(attempt.settings.rules ?? [], (rule, i): Problem.Problem => ({
      code: "unhonored",
      severity: "warning",
      at: Layout.pointerOf(rule, i),
      message: `boxes lay out no ${rule._tag}`
    })),
    fit: { ...base.fit, problems: lost }
  }
}

/** What a drawing with a fault makes of the scene the type draws. */
export type Fault = (scene: Scene.Scene, model: Model, attempt: Diagram.DrawAttempt) => Scene.Scene

/** The guide example: two boxes, the second larger and lower, and a line from the first to it. */
export const example: Model = {
  nodes: [{ id: "a", label: "Hi" }, { id: "b", y: 30, width: 60, height: 50 }],
  links: [{ from: "a", to: "b" }]
}

export const options = {
  name: "boxes",
  drawing: (model: Model, attempt: Diagram.DrawAttempt) => Effect.sync(() => drawing(model, attempt)),
  guide: { use: "Boxes.", avoid: "Else.", example }
}

export const Boxes = Diagram.make(Model, options)

/** The type with a fault in its drawing, and what else a test changes of it. */
export const faulty = (fault: Fault, more?: Partial<Diagram.Options<Model>>) =>
  Diagram.make(Model, {
    ...options,
    drawing: (model, attempt) => Effect.sync(() => fault(drawing(model, attempt), model, attempt)),
    ...more
  })

/** A scene with each mark made another, or left out. */
export const eachMark = (scene: Scene.Scene, change: (mark: Scene.Mark) => Scene.Mark | undefined): Scene.Scene => ({
  ...scene,
  marks: Array.flatMap(scene.marks, (m) => {
    const next = change(m)
    return next === undefined ? [] : [next]
  })
})

/** A scene with the boxes of one part moved, or changed in another way. */
export const boxesOf = (scene: Scene.Scene, part: string, change: (b: Scene.Rect) => Partial<Box>): Scene.Scene =>
  eachMark(scene, (m) => (m.part === part && Scene.isRect(m) ? { ...m, ...change(m) } : m))

/** Text a character of which is half as wide as its size. */
export const measured = Effect.provideService(Text.TextMetrics, TestTextMetrics.make())

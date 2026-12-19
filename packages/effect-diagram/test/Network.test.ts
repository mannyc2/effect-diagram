/**
 * Step 2: `Diagram.network`, any model drawn from its catalog alone by the graph kit. Node parts are boxes, edge parts
 * lines and parents nesting; what it leaves out is `omitted`, and its scene says what `describe` says of a type named
 * `network`. Every built-in type's guide example draws through it with no part dropped silently, and a type that is a
 * Schema and nothing else draws with it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Layout from "effect-diagram/Layout"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Sequence } from "effect-diagram/types/sequence"
import { StateDiagram } from "effect-diagram/types/state"
import { Swimlane } from "effect-diagram/types/swimlane"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Keys from "../../doc/src/internal/model/keys.ts"
import { isRect, isText } from "./tags.ts"
import { example, Model, type Model as ToyModel, options, Toy } from "./toy.ts"

/** The toy drawn by `network` alone. */
const Network = Diagram.make(Model, { ...options, name: "network", drawing: Diagram.network(Toy.catalog) })

/** A type of the reader's own: a Schema with collections and refs, and no drawing but `network`. */
const Person = Schema.Struct({
  id: Part.Id,
  name: Schema.String,
  team: Schema.optionalKey(Part.ref("teams", { parent: true }))
})
const Team = Schema.Struct({ id: Part.Id, name: Schema.String })
const Reports = Schema.Struct({
  id: Schema.optionalKey(Part.Id),
  from: Part.ref("people", { end: "from" }),
  to: Part.ref("people", { end: "to" }),
  label: Schema.optionalKey(Schema.String)
})
const OrgModel = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  people: Part.collection(Person, { role: "node", label: "name" }),
  teams: Schema.optionalKey(Part.collection(Team, { role: "group", label: "name" })),
  reports: Part.collection(Reports, { role: "edge", label: "label" })
})
const org: typeof OrgModel.Type = {
  title: "Platform",
  people: [
    { id: "ana", name: "Ana Lima", team: "core" },
    { id: "bo", name: "Bo Chen", team: "core" },
    { id: "cy", name: "Cy Okafor", team: "web" },
    { id: "di", name: "Di Novak" }
  ],
  teams: [{ id: "core", name: "Core" }, { id: "web", name: "Web" }],
  reports: [{ from: "bo", to: "ana", label: "reports to" }, { from: "ana", to: "di" }, { from: "cy", to: "di" }]
}
const Org = Diagram.make(OrgModel, {
  name: "org",
  drawing: Diagram.network(Part.catalog(OrgModel)),
  guide: { use: "Who reports to whom, by team.", avoid: "Anything else.", example: org }
})

const box = (scene: Scene.Scene, id: string) =>
  Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id && isRect(m)))
const inside = (a: Scene.Mark | undefined, b: Scene.Mark | undefined) =>
  isRect(a) && isRect(b) && a.x > b.x && a.y > b.y && a.x + a.width < b.x + b.width &&
  a.y + a.height < b.y + b.height

describe("Diagram.network", () => {
  it.effect("draws node parts as boxes, edge parts as lines, parents as nesting, each with its label", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* Diagram.draw(Network, example)
      const main = (tag: Scene.Mark["_tag"]) =>
        Array.map(
          Array.filter(scene.marks, (m) => Predicate.isTagged(m, tag) && !String.includes(m.id, "#")),
          (m) => `${m.id} ${m.role}`
        )
      expect(main("Rect")).toEqual([
        "groups/work group",
        "nodes/draft node",
        "nodes/review node",
        "nodes/done node",
        "notes/n1 node"
      ])
      expect(main("Path")).toEqual(["edges/draft->review edge", "edges/ship edge"])
      expect(inside(box(scene, "nodes/draft"), box(scene, "groups/work"))).toBe(true)
      expect(inside(box(scene, "nodes/review"), box(scene, "groups/work"))).toBe(true)
      expect(inside(box(scene, "nodes/done"), box(scene, "groups/work"))).toBe(false)
      const words = Array.flatMap(
        scene.marks,
        (m) => (isText(m) ? [`${m.part} ${Array.join(m.lines, " ")}`] : [])
      )
      expect(words).toEqual(
        expect.arrayContaining(["groups/work Work", "nodes/done done", "edges/draft->review submit"])
      )
      expect([scene.type, scene.title, scene.description]).toEqual([
        "network",
        "Review",
        Diagram.describe(Network, example)
      ])
      expect(Array.filter(problems, (p) => p.code === "omitted")).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("says what it leaves out: a line to no part, a parent that is none or holds itself", () =>
    Effect.gen(function*() {
      const model: ToyModel = {
        nodes: [{ id: "a", group: "nowhere" }, { id: "b", group: "g1" }],
        edges: [{ from: "a", to: "b" }, { from: "a", to: "ghost" }],
        groups: [{ id: "g1", parent: "g2" }, { id: "g2", parent: "g1" }, { id: "g3", parent: "g3" }]
      }
      const { problems, scene } = yield* Diagram.draw(Network, model)
      expect(Array.map(Array.filter(problems, (p) => p.code === "omitted"), (p) => `${p.code} ${p.at}`))
        .toEqual([
          "omitted /nodes/a/group",
          "omitted /groups/g2/parent",
          "omitted /groups/g3/parent",
          "omitted /edges/a->ghost"
        ])
      // Each part is still drawn: g2 holds g1, which holds b; a and g3 sit outside.
      expect(inside(box(scene, "nodes/b"), box(scene, "groups/g1"))).toBe(true)
      expect(inside(box(scene, "groups/g1"), box(scene, "groups/g2"))).toBe(true)
      expect([box(scene, "nodes/a")?.role, box(scene, "groups/g3")?.role]).toEqual(["node", "node"])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("draws any type's model with every part a mark or omitted, and its engine named in the settings", () =>
    Effect.gen(function*() {
      for (const type of [Flowchart, Kanban, Mindmap, Sequence, StateDiagram, Swimlane]) {
        const drawable = { name: "network", drawing: Diagram.network(type.catalog), forms: [], engines: [] }
        const { problems, scene } = yield* Diagram.draw(drawable, type.guide.example)
        const drawn = new Set([
          ...Array.map(scene.marks, (m) => m.part),
          ...Array.map(problems, (p) => String.slice(p.at, 1))
        ])
        const colls = Keys.collsOf(type.catalog)
        const parts = Array.flatMap(colls, (c) => {
          const elements = Keys.elementsOf(type.guide.example, c.key)
          return Array.map(Keys.keysOf(elements, c), (id) => `${c.key}/${id}`)
        })
        expect(parts.length, type.name).toBeGreaterThan(2)
        expect(Array.filter(parts, (p) => !drawn.has(p)), type.name).toEqual([])
        expect(scene.engine, type.name).toBe("layered")
      }
      const settings = { engine: "grid" }
      const { problems, scene } = yield* Diagram.draw(
        {
          name: "network",
          drawing: Diagram.network(Toy.catalog),
          forms: [],
          engines: [Layout.layered, Layout.grid]
        },
        example,
        { layout: settings }
      )
      expect([scene.engine, Array.filter(problems, (p) => p.code === "unknown-engine")]).toEqual(["grid", []])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("draws a type that is a Schema alone: every word of its model drawn, and every law, drawTotal first", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* Diagram.draw(Org, org)
      const drawn = Array.flatMap(scene.marks, (m) => (isText(m) ? [Array.join(m.lines, " ")] : []))
      const words = ["Platform", "Ana Lima", "Bo Chen", "Cy Okafor", "Di Novak", "Core", "Web", "reports to"]
      expect(Array.filter(words, (w) => !drawn.includes(w))).toEqual([])
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      expect(yield* Testing.drawTotal(Org)).toEqual({ law: "drawTotal", ok: true })
      const results = yield* Testing.laws(Org)
      expect(Array.map(Array.filter(results, (r) => !r.ok), (r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))
})

/**
 * Step 2: `Diagram.network`, any model drawn from its catalog alone. Node parts are boxes, edge parts lines and parents
 * nesting; what it leaves out is `omitted`, each layout rule `unhonored`, and its scene says what `describe` says of a
 * type named `network`. Every built-in type's guide example draws through it with no part dropped silently.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Layout from "effect-diagram/Layout"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Sequence } from "effect-diagram/types/sequence"
import { StateDiagram } from "effect-diagram/types/state"
import { Swimlane } from "effect-diagram/types/swimlane"
import * as Effect from "effect/Effect"
import * as Keys from "../src/internal/keys.ts"
import { example, Model, type Model as ToyModel, options, Toy } from "./toy.ts"

/** The toy drawn by `network` alone. */
const Network = Diagram.make(Model, { ...options, name: "network", drawing: Diagram.network(Toy.catalog) })

const box = (scene: Scene.Scene, id: string) => scene.marks.find((m) => m.id === id && m._tag === "Rect")
const inside = (a: Scene.Mark | undefined, b: Scene.Mark | undefined) =>
  a?._tag === "Rect" && b?._tag === "Rect" && a.x > b.x && a.y > b.y && a.x + a.width < b.x + b.width &&
  a.y + a.height < b.y + b.height

describe("Diagram.network", () => {
  it.effect("draws node parts as boxes, edge parts as lines, parents as nesting, each with its label", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* Diagram.draw(Network)(example)
      const main = (tag: Scene.Mark["_tag"]) =>
        scene.marks.filter((m) => m._tag === tag && !m.id.includes("#")).map((m) => `${m.id} ${m.role}`)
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
      const words = scene.marks.flatMap((m) => (m._tag === "Text" ? [`${m.part} ${m.lines.join(" ")}`] : []))
      expect(words).toEqual(
        expect.arrayContaining(["groups/work Work", "nodes/done done", "edges/draft->review submit"])
      )
      expect([scene.type, scene.title, scene.description]).toEqual([
        "network",
        "Review",
        Diagram.describe(Network)(example)
      ])
      expect(problems.filter((p) => p.code === "omitted")).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("says what it leaves out: a line to no part, a parent that is none or holds itself, each rule", () =>
    Effect.gen(function*() {
      const model: ToyModel = {
        nodes: [{ id: "a", group: "nowhere" }, { id: "b", group: "g1" }],
        edges: [{ from: "a", to: "b" }, { from: "a", to: "ghost" }],
        groups: [{ id: "g1", parent: "g2" }, { id: "g2", parent: "g1" }, { id: "g3", parent: "g3" }]
      }
      const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Pin", part: "a", x: 0 }]
      const { problems, scene } = yield* Diagram.draw(Network)(model, { layout: { rules } })
      expect(problems.filter((p) => p.code === "omitted" || p.code === "unhonored").map((p) => `${p.code} ${p.at}`))
        .toEqual([
          "unhonored /layout/rules/0",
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
        const { problems, scene } = yield* Diagram.draw(drawable)(type.guide.example)
        const drawn = new Set([...scene.marks.map((m) => m.part), ...problems.map((p) => p.at.slice(1))])
        const colls = Keys.collsOf(type.catalog)
        const parts = colls.flatMap((c) => {
          const elements = Keys.elementsOf(type.guide.example, c.key)
          return Keys.keysOf(elements, c).map((id) => `${c.key}/${id}`)
        })
        expect(parts.length, type.name).toBeGreaterThan(2)
        expect(parts.filter((p) => !drawn.has(p)), type.name).toEqual([])
        expect(scene.engine, type.name).toBe("layered")
      }
      const settings = { engine: "grid" }
      const { problems, scene } = yield* Diagram.draw({
        name: "network",
        drawing: Diagram.network(Toy.catalog),
        forms: [],
        engines: [Layout.layered, Layout.grid]
      })(example, { layout: settings })
      expect([scene.engine, problems.filter((p) => p.code === "unknown-engine")]).toEqual(["grid", []])
    }).pipe(Effect.provide(Testing.fixedText())))
})

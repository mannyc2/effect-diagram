/**
 * kit/Graph's pictures, in a type of the reader's own drawn with the kit: a node's picture sits above its label, before
 * it, filling the node or as a badge on its corner, and the node is one scene group, its marks in one run. A node a
 * picture cannot sit inside (one with compartments) takes it as a badge, said. And its groups: those of a draft that
 * are in each other are drawn, in every type whose groups nest.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kit from "effect-diagram/kit/Graph"
import * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing/text"
import { AgentFlow } from "effect-diagram/types/agentflow"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import { C4Diagram } from "effect-diagram/types/c4"
import { ClassDiagram } from "effect-diagram/types/class"
import { ErDiagram } from "effect-diagram/types/er"
import { Flowchart } from "effect-diagram/types/flowchart"
import { StateDiagram } from "effect-diagram/types/state"
import { Swimlane } from "effect-diagram/types/swimlane"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { isImage, isRect } from "./tags.ts"

/** People and their photos: a node each, with its roles as one compartment when it has any. */
interface Album {
  readonly people: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly photo?: Kit.ImageSpec
    readonly roles?: ReadonlyArray<string>
  }>
}

const Album: Diagram.Drawable<Album> = {
  name: "album",
  drawing: (album, context) =>
    Kit.draw({
      type: "album",
      title: undefined,
      description: "People and their photos.",
      nodes: Array.map(album.people, (p) => ({
        key: `people/${p.id}`,
        id: p.id,
        element: p,
        label: p.name,
        shape: "box",
        image: p.photo,
        sections: p.roles === undefined ? undefined : [Array.map(p.roles, (r) => [r])]
      })),
      edges: [],
      groups: []
    }, context),
  forms: Kit.forms,
  engines: [Layout.layered],
  draws: Kit.DRAWS
}

const href = "https://example.test/ada.png"
const draw = (people: Album["people"]) => Diagram.draw(Album, { people }).pipe(Effect.provide(Testing.fixedText()))

const byId = (scene: Scene.Scene, id: string) => {
  const found = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
  if (found === undefined) throw new Error(`no mark ${id}`)
  return found
}
const rectOf = (scene: Scene.Scene, id: string) => {
  const m = byId(scene, id)
  if (!isRect(m)) throw new Error(`${id} is a ${m._tag}`)
  return m
}
const imageOf = (scene: Scene.Scene, id: string) => {
  const m = byId(scene, `people/${id}#image`)
  if (!isImage(m)) throw new Error(`${id}'s picture is a ${m._tag}`)
  return m
}
const label = (scene: Scene.Scene, id: string) => Scene.bounds([byId(scene, `people/${id}#label`)])

describe("kit/Graph: a node's picture", () => {
  it.effect("above the label it adds its height and a grid unit; before it, its width and two; a badge adds none", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([
        { id: "plain", name: "Ada" },
        { id: "top", name: "Ada", photo: { href } },
        { id: "left", name: "Ada", photo: { href, position: "left" } },
        { id: "badge", name: "Ada", photo: { href, position: "badge" } }
      ])
      const [plain, top, left, badge] = Array.map(
        ["plain", "top", "left", "badge"],
        (id) => rectOf(scene, `people/${id}`)
      )
      // The look's grid unit is 4 px; a picture is 48 px unless given, 20 as a badge.
      expect(top?.height).toBe((plain?.height ?? 0) + 48 + 4)
      expect(left?.width).toBe((plain?.width ?? 0) + 48 + 8)
      expect([badge?.width, badge?.height]).toEqual([plain?.width, plain?.height])
      expect([imageOf(scene, "top").width, imageOf(scene, "badge").height]).toEqual([48, 20])
    }))

  it.effect("sits centred with the label above or before it, fills the node inside its border, or rides its corner", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([
        { id: "top", name: "Ada", photo: { href, alt: "Ada at the lake" } },
        { id: "left", name: "Ada", photo: { href, position: "left", width: 32 } },
        { id: "fill", name: "Ada", photo: { href, position: "fill", width: 120, height: 80 } },
        { id: "badge", name: "Ada", photo: { href, position: "badge" } }
      ])
      const node = (id: string) => rectOf(scene, `people/${id}`)
      const middle = (b: { readonly x: number; readonly width: number }) => b.x + b.width / 2

      const top = imageOf(scene, "top")
      expect(middle(top)).toBeCloseTo(middle(node("top")))
      expect(label(scene, "top").y).toBeGreaterThanOrEqual(top.y + top.height)
      expect(top.alt).toBe("Ada at the lake")

      const left = imageOf(scene, "left")
      expect([left.width, left.height]).toEqual([32, 32])
      expect(label(scene, "left").x).toBeCloseTo(left.x + 32 + 8)
      expect((left.x + label(scene, "left").x + label(scene, "left").width) / 2).toBeCloseTo(middle(node("left")))

      const fill = imageOf(scene, "fill")
      const box = node("fill")
      const border = box.paint?.strokeWidth ?? 0
      expect([box.width, box.height]).toEqual([120, 80])
      expect([fill.x, fill.y, fill.width, fill.height]).toEqual([
        box.x + border / 2,
        box.y + border / 2,
        box.width - border,
        box.height - border
      ])
      expect(fill.radius).toBe(Math.max(0, (box.radius ?? 0) - border / 2))
      expect(byId(scene, "people/fill#back")._tag).toBe("Rect")

      const badge = imageOf(scene, "badge")
      expect([badge.x + 10, badge.y + 10]).toEqual([node("badge").x + node("badge").width, node("badge").y])
    }))

  it.effect("makes its node one group, its marks in one run, drawn as one element", () =>
    Effect.gen(function*() {
      const drawn = yield* draw([
        { id: "plain", name: "Ada" },
        { id: "top", name: "Ada", photo: { href } },
        { id: "fill", name: "Ada", photo: { href, position: "fill" } }
      ])
      const { scene } = drawn
      expect(Array.map(scene.groups ?? [], (g) => g.id)).toEqual(["people/top", "people/fill"])
      for (const key of ["people/top", "people/fill"]) {
        const at = Array.flatMap(scene.marks, (m, i) => (m.part === key ? [i] : []))
        expect(at.length).toBeGreaterThan(2)
        expect(at.at(-1)! - at[0]!).toBe(at.length - 1)
        expect(Array.every(at, (i) => scene.marks[i]?.group === key)).toBe(true)
      }
      expect(Array.every(Array.filter(scene.marks, (m) => m.part === "people/plain"), (m) => m.group === undefined))
        .toBe(true)
      expect(Array.filter(drawn.problems, (p) => p.code === "split-group")).toEqual([])
      const svg = Svg.write(scene)
      expect(String.split(svg, `data-group="people/top"`)).toHaveLength(2)
      expect(String.split(svg, "<image")).toHaveLength(3)
    }))

  it.effect("in a node with compartments is a badge on its corner, said", () =>
    Effect.gen(function*() {
      const drawn = yield* draw([{ id: "rex", name: "Rex", photo: { href }, roles: ["guard", "friend"] }])
      const node = rectOf(drawn.scene, "people/rex")
      const badge = imageOf(drawn.scene, "rex")
      expect([badge.width, badge.x + 10, badge.y + 10]).toEqual([20, node.x + node.width, node.y])
      expect(Array.map(Array.filter(drawn.problems, (p) => p.code === "unhonored"), (p) => [p.at, p.message])).toEqual([
        [
          "/people/rex",
          "album draws rex with compartments, so its picture is a badge on its corner, not above its label"
        ]
      ])
    }))
})

/** Whether a box is inside another, their edges at most touching. */
const isIn = (b: Scene.Box, o: Scene.Box) =>
  b.x >= o.x && b.y >= o.y && b.x + b.width <= o.x + o.width && b.y + b.height <= o.y + o.height

/** What a model draws, its checks not asked. */
const drawOf = <M>(type: Diagram.Drawable<M>, model: NoInfer<M>) =>
  Effect.map(Diagram.draw(type, model), ({ problems, scene }) => ({ problems, scene })).pipe(
    Effect.provide(Testing.fixedText())
  )

describe("kit/Graph: groups in each other", () => {
  it.effect("draw as the first of them round the other, in every type whose groups nest", () =>
    Effect.gen(function*() {
      // `out` says that it is in `in`, which is in `out`: the Schemas refuse it, and a draft may have it.
      const ring = [{ id: "out", parent: "in" }, { id: "in", parent: "out" }]
      const boundaries = [{ id: "out", boundary: "in" }, { id: "in", boundary: "out" }]
      const types = [
        ["flows", "steps/a", drawOf(AgentFlow, { flows: ring, steps: [{ id: "a", flow: "in" }], lines: [] })],
        [
          "groups",
          "services/a",
          drawOf(ArchitectureDiagram, {
            groups: ring,
            services: [{ id: "a", group: "in" }],
            edges: []
          })
        ],
        [
          "boundaries",
          "elements/a",
          drawOf(C4Diagram, {
            boundaries,
            elements: [{ id: "a", kind: "system", boundary: "in" }],
            relations: []
          })
        ],
        [
          "namespaces",
          "classes/a",
          drawOf(ClassDiagram, {
            namespaces: ring,
            classes: [{ id: "a", namespace: "in" }],
            relations: []
          })
        ],
        [
          "frames",
          "entities/a",
          drawOf(ErDiagram, {
            frames: ring,
            entities: [{ id: "a", frame: "in" }],
            relationships: []
          })
        ],
        ["groups", "nodes/a", drawOf(Flowchart, { groups: ring, nodes: [{ id: "a", group: "in" }], edges: [] })],
        ["groups", "nodes/a", drawOf(Swimlane, { groups: ring, nodes: [{ id: "a", group: "in" }], edges: [] })],
        ["states", "states/a", drawOf(StateDiagram, { states: [...ring, { id: "a", parent: "in" }], transitions: [] })]
      ] as const
      for (const [groups, node, draws] of types) {
        const { problems, scene } = yield* draws
        const inner = rectOf(scene, `${groups}/in`)
        const outer = rectOf(scene, `${groups}/out`)
        const a = scene.points[node] ?? { x: NaN, y: NaN }
        expect(problems, node).toEqual([])
        expect([isIn(inner, outer), isIn({ ...a, width: 0, height: 0 }, inner)], node).toEqual([true, true])
      }
    }))
})

/**
 * kit/Graph's pictures, in a type of the reader's own drawn with the kit: a node's picture sits above its label, before
 * it, filling the node or as a badge on its corner, and the node is one scene group, its marks in one run. A node a
 * picture cannot sit inside (one with compartments) takes it as a badge, said.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kit from "effect-diagram/kit/Graph"
import * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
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

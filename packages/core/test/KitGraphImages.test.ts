/**
 * The boxes of a node's picture in `kit/Graph`, worked out from its label: how large it makes the node, and where it and
 * the label are in it. A character is 7 wide and a line 20 high, so `abc` is 21 by 20; a node has 14 at each side and 10
 * above and below, and the look's grid is 4. Every node has its middle at 200, 150 of the engine's, whose 0, 0 is drawn at
 * 20, 60 (`graphs.ts`). `KitGraphPicture.test.ts` has the rest: a picture's group, and its places one beside the other.
 */
import * as Draw from "@effect-diagram/core/kit/Draw"
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isImage, isText } from "./fixtures.ts"
import { type Asks, drawn, edge, node, rounded, X, Y } from "./graphs.ts"
import { boxOf, drawnBy, topOf } from "./sheets.ts"

const KEY = "nodes/a"
const href = "https://example.test/a.png"
type Image = Omit<Kit.ImageSpec, "href">

const draw = (image: Image, own: Partial<Kit.NodeSpec> = {}, asks?: Asks) =>
  drawn({ nodes: [node("a", { label: "abc", ...own, image: { href, ...image } })] }, { nodes: { a: [200, 150] } }, asks)
const imageOf = (scene: Scene.Scene): Scene.Image => {
  const [image] = Array.filter(drawnBy(scene, KEY, "decoration"), isImage)
  if (image === undefined) throw new Error("there is no picture")
  return image
}
/** A box from the node's middle. */
const fromMiddle = ({ height, width, x, y }: Scene.Box) => rounded([x - X - 200, y - Y - 150, width, height])
/** How large a node is, its picture's box, and its label's middle and top, both from the node's middle. */
const laid = (scene: Scene.Scene) => {
  const box = boxOf(scene, KEY)
  const words = Array.filter(drawnBy(scene, KEY, "label"), isText)
  return {
    size: [box.width, box.height],
    picture: fromMiddle(imageOf(scene)),
    words: Array.map(words, (w) => rounded([w.x - X - 200, topOf(w) - Y - 150]))
  }
}

describe("a node with a picture above its label", () => {
  const cases: ReadonlyArray<
    readonly [
      string,
      Image,
      Partial<Kit.NodeSpec>,
      size: ReadonlyArray<number>,
      picture: ReadonlyArray<number>,
      top: number
    ]
  > = [
    // The picture, 4 and the line are 72 high: from 36 over the middle to 36 under it.
    ["is 48 by 48 unless told", {}, {}, [48 + 28, 72 + 20], [-24, -36, 48, 48], 16],
    ["is as high as it is wide when only that is told", { width: 30 }, {}, [58, 74], [-15, -27, 30, 30], 7],
    ["is as wide as it is high when only that is told", { height: 40 }, {}, [68, 84], [-20, -32, 40, 40], 12],
    ["is as large as it is told", { width: 60, height: 16 }, {}, [88, 60], [-30, -20, 60, 16], 0],
    ["is in the middle of a longer label", {}, { label: "abcdefghij" }, [70 + 28, 92], [-24, -36, 48, 48], 16]
  ]
  for (const [name, image, own, size, picture, top] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(laid(yield* draw(image, own))).toEqual({ size, picture, words: [[0, top]] })
      }))
  }

  it.effect("keeps no room for a label it has not", () =>
    Effect.gen(function*() {
      expect(laid(yield* draw({ width: 30, height: 16 }, { label: "" }))).toEqual({
        size: [58, 36],
        picture: [-15, -8, 30, 16],
        words: []
      })
    }))
})

describe("a node with a picture before its label", () => {
  const position = "left"

  it.effect("has them side by side, 8 between, the whole in the middle", () =>
    Effect.gen(function*() {
      // 30, 8 and 21 are 59 wide: from 29.5 left of the middle; the words' middle is 48.5 further.
      expect(laid(yield* draw({ position, width: 30, height: 16 }))).toEqual({
        size: [59 + 28, 20 + 20],
        picture: [-29.5, -8, 30, 16],
        words: [[19, -10]]
      })
    }))

  it.effect("is as high as the higher of the two, each in the middle of that", () =>
    Effect.gen(function*() {
      expect(laid(yield* draw({ position })).size).toEqual([48 + 8 + 21 + 28, 48 + 20])
      const { picture, size, words } = laid(yield* draw({ position }, { label: "a\nb\nc" }))
      // 48, 8 and 7 wide; three lines are 60 high.
      expect([size, picture, words]).toEqual([[63 + 28, 80], [-31.5, -24, 48, 48], [[28, -30]]])
    }))

  it.effect("keeps no room for a label it has not", () =>
    Effect.gen(function*() {
      expect(laid(yield* draw({ position, width: 30, height: 50 }, { label: "" }))).toEqual({
        size: [58, 70],
        picture: [-15, -25, 30, 50],
        words: []
      })
    }))
})

describe("a node a picture fills", () => {
  const position = "fill"

  it.effect("is as large as its label needs, or the picture, each way", () =>
    Effect.gen(function*() {
      const sizeOf = (image: Image) => Effect.map(draw({ position, ...image }), (scene) => laid(scene).size)
      expect([yield* sizeOf({}), yield* sizeOf({ width: 90 }), yield* sizeOf({ width: 30, height: 70 })]).toEqual([
        [49, 40],
        [90, 90],
        [49, 70]
      ])
    }))

  it.effect("has it inside its border, cut to the corners there, unless told", () =>
    Effect.gen(function*() {
      // The border is 2 wide, 1 of it inside; a round box's corners are 12, and a box's 3.
      const of = (shape: string, image: Image = {}, set: Look.Style = {}) =>
        Effect.map(draw({ position, ...image }, { shape }, { rules: [Look.rule({ ids: ["a"] }, set)] }), (scene) => {
          const picture = imageOf(scene)
          return [...fromMiddle(picture), picture.radius]
        })
      expect(yield* of("round")).toEqual([-23.5, -19, 47, 38, 11])
      expect(yield* of("box")).toEqual([-23.5, -19, 47, 38, 2])
      expect(yield* of("round", { radius: 5 })).toEqual([-23.5, -19, 47, 38, 5])
      // A stadium of 69 by 40, its ends half circles.
      expect(yield* of("stadium")).toEqual([-33.5, -19, 67, 38, 19])
      // A border of 4, all but a px of the corner.
      expect(yield* of("box", {}, { strokeWidth: 4 })).toEqual([-22.5, -18, 45, 36, 1])
      expect(yield* of("box", {}, { strokeWidth: 8 })).toEqual([-20.5, -16, 41, 32, 0])
      // Bare words have no border.
      expect(yield* of("text")).toEqual([-24.5, -20, 49, 40, 0])
    }))

  it.effect("has it in the box its shape is drawn round, not cut unless told", () =>
    Effect.gen(function*() {
      // 42 by 40 in a circle of 58.
      const scene = yield* draw({ position }, { label: "ab", shape: "circle" })
      expect([fromMiddle(imageOf(scene)), imageOf(scene).radius]).toEqual([[-21, -20, 42, 40], undefined])
      expect(imageOf(yield* draw({ position, radius: 9 }, { shape: "circle" })).radius).toBe(9)
    }))

  it.effect("has its fill behind the words, 4 past them at each side and 2 above and below", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ position, width: 90, height: 70 })
      const back = boxOf(scene, KEY, "label")
      expect([fromMiddle(back), back.radius, back.paint]).toEqual([[-14.5, -12, 29, 24], 3, { fill: "surface" }])
      // Drawn in turn: the shape, the picture, what is behind the words, and the words.
      expect(Array.map(Array.filter(scene.marks, (m) => m.part === KEY), (m) => m.role)).toEqual([
        "node",
        "decoration",
        "label",
        "label"
      ])
      expect(drawnBy(yield* draw({}), KEY, "label")).toHaveLength(1)
    }))
})

describe("a picture on a node's corner", () => {
  const position = "badge"

  it.effect("is about the top right corner, 20 by 20 unless told, and leaves the node as it is", () =>
    Effect.gen(function*() {
      const of = (image: Image) => Effect.map(draw({ position, ...image }), laid)
      // The corner is 24.5 right of the middle and 20 over it.
      expect(yield* of({})).toEqual({ size: [49, 40], picture: [14.5, -30, 20, 20], words: [[0, -10]] })
      expect((yield* of({ width: 30 })).picture).toEqual([9.5, -35, 30, 30])
      expect((yield* of({ height: 12 })).picture).toEqual([18.5, -26, 12, 12])
      expect((yield* of({ width: 30, height: 12 })).picture).toEqual([9.5, -26, 30, 12])
    }))

  it.effect("is what a line's words keep clear of", () =>
    Effect.gen(function*() {
      // A badge about 217.5, 130 is from 207.5 and 120; a label of 15 by 24 about 212 and 107 meets it by 1.
      const at = (y: number, image?: Kit.ImageSpec) =>
        Effect.map(
          drawn({ nodes: [node("a", { image }), node("b")], edges: [edge("a", "b", { label: "x" })] }, {
            nodes: { a: [200, 150], b: [300, 280] },
            lines: { "a-b": Draw.poly([200, 250, 300, 250]) },
            labels: { "a-b": [212, y] }
          }),
          (scene) => {
            const { height, y: top } = boxOf(scene, "edges/a-b", "label")
            return top + height / 2 - Y
          }
        )
      const badge = { href, position } as const
      expect([yield* at(108, badge), yield* at(109, badge), yield* at(109)]).toEqual([108, 250, 109])
    }))

  const nots: ReadonlyArray<readonly [string, Partial<Kit.NodeSpec>, Asks, says: string]> = [
    ["a figure's", { figure: [30, 50] }, {}, "as a figure"],
    ["a dot's", { shape: "sm-circ" }, {}, "as a dot"],
    ["a node's in the rail form", {}, { settings: { engine: "rail" } }, "in the rail form"],
    ["a node's with compartments", { sections: [[]] }, {}, "with compartments"]
  ]
  for (const [name, own, asks, says] of nots) {
    it.effect(`is where ${name} is, whatever is asked, said`, () =>
      Effect.gen(function*() {
        const saidOf = (at: Image["position"]) =>
          Effect.map(draw({ position: at }, own, asks), (scene) => {
            expect(imageOf(scene).width, at).toBe(20)
            return Array.map(scene.fit.problems, (p) => [p.code, p.at, p.message])
          })
        const said = (where: string) => [
          ["unhonored", "/nodes/a", `toy draws a ${says}, so its picture is a badge on its corner, not ${where}`]
        ]
        expect(yield* saidOf("top")).toEqual(said("above its label"))
        expect(yield* saidOf("left")).toEqual(said("before its label"))
        expect(yield* saidOf("fill")).toEqual(said("behind its label"))
        expect(yield* saidOf("badge")).toEqual([])
      }))
  }
})

describe("a node's picture as a mark", () => {
  it.effect("is what it is told: its address, its fit, what it shows, and the node's link", () =>
    Effect.gen(function*() {
      expect(imageOf(yield* draw({ fit: "contain", alt: "a lake" }, { link: "#there" }))).toMatchObject({
        href,
        fit: "contain",
        alt: "a lake",
        link: "#there",
        part: KEY
      })
      expect("link" in imageOf(yield* draw({}))).toBe(false)
    }))

  it.effect("stays in the middle, its size its own, in a node made larger", () =>
    Effect.gen(function*() {
      const scene = yield* draw({}, {}, {
        settings: { rules: [{ _tag: "Size", targets: ["a"], width: 200, height: 160 }] }
      })
      expect(laid(scene)).toEqual({ size: [200, 160], picture: [-24, -36, 48, 48], words: [[0, 16]] })
    }))
})

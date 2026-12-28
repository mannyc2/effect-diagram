/** What a draw leaves out of a scene because no SVG viewer draws it: the numbers past single precision that `Diagram.Drawn`
 * speaks of, and outlines with nothing between their points. Each is said at its part. */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { box, sceneOf, still, word } from "./drawables.ts"
import { font, measured } from "./fixtures.ts"

/** The largest number of single precision, and one past it. */
const LARGEST = 3.4028235e38
const PAST = 3.5e38

const drawn = (scene: Scene.Scene) => Effect.provide(Diagram.draw(still(scene), {}), measured)

const base = { id: "mark", part: "nodes/a", role: "node" } as const
const image = (own: Partial<Scene.Image>): Scene.Image => ({
  ...base,
  _tag: "Image",
  href: "a.png",
  x: 1,
  y: 2,
  width: 3,
  height: 4,
  ...own
})
const ellipse = (own: Partial<Scene.Ellipse>): Scene.Ellipse => ({
  ...base,
  _tag: "Ellipse",
  cx: 10,
  cy: 20,
  rx: 3,
  ry: 4,
  ...own
})
const icon = (own: Partial<Scene.Icon>): Scene.Icon => ({
  ...base,
  _tag: "Icon",
  name: "star",
  x: 1,
  y: 2,
  size: 9,
  ...own
})
const path = (points: ReadonlyArray<number>, own: Partial<Scene.Path> = {}, closed = false): Scene.Path => ({
  ...base,
  _tag: "Path",
  outline: { contours: [{ points, closed }], fillRule: "nonzero" },
  ...own
})

describe("a mark holding a number SVG does not draw", () => {
  const a = "nodes/a"
  const lost: ReadonlyArray<readonly [string, Scene.Mark, field: string]> = [
    ["a box with no left edge", box(a, { x: NaN }), "x"],
    ["a box with an endless top", box(a, { y: -Infinity }), "y"],
    ["a box too wide", box(a, { width: PAST }), "width"],
    ["a box too far under nothing high", box(a, { height: -PAST }), "height"],
    ["a box with no roundness", box(a, { radius: NaN }), "radius"],
    ["an image with no left edge", image({ x: NaN }), "x"],
    ["an image too wide", image({ width: PAST }), "width"],
    ["an ellipse with no middle across", ellipse({ cx: NaN }), "cx"],
    ["an ellipse with no middle down", ellipse({ cy: NaN }), "cy"],
    ["an ellipse too wide", ellipse({ rx: PAST }), "rx"],
    ["an ellipse too high", ellipse({ ry: PAST }), "ry"],
    ["a line through no place", path([0, 0, 1, 1, 2, NaN, 3, 3]), "outline"],
    ["a word with no foot", word(a, { y: NaN }), "y"],
    ["a word of a line with no width", word(a, { lines: ["one", "two"], widths: [30, NaN] }), "text width"],
    ["a word of no size", word(a, { font: { ...font, size: NaN } }), "font size"],
    ["a word of no weight", word(a, { font: { ...font, weight: NaN } }), "font weight"],
    ["a word of endless lines", word(a, { font: { ...font, lineHeight: Infinity } }), "line height"],
    ["an icon with no top", icon({ y: NaN }), "y"],
    ["an icon of no size", icon({ size: NaN }), "size"],
    ["a box with a border of no width", box(a, { paint: { strokeWidth: NaN } }), "stroke width"],
    ["a box as clear as no number", box(a, { paint: { opacity: NaN } }), "opacity"],
    ["a box with a dash of no length", box(a, { paint: { dash: [4, NaN] } }), "dash"],
    ["a box moved to no place", box(a, { transform: [1, 0, 0, 1, NaN, 0] }), "transform"],
    ["a box of no row", box(a, { row: NaN }), "row"]
  ]
  for (const [name, mark, field] of lost) {
    it.effect(`is left out, and said by its field: ${name}`, () =>
      Effect.gen(function*() {
        const kept = box("nodes/kept", { x: 90 })
        const { problems, scene } = yield* drawn(sceneOf(mark, kept))
        expect(Array.map(scene.marks, (m) => m.id)).toEqual([kept.id])
        expect(problems).toMatchObject([
          { code: "omitted", at: "/nodes/a", message: `${mark.id} is not drawn: its ${field} is out of SVG's range` }
        ])
      }))
  }

  it.effect("is one past single precision's largest, either way; that itself is drawn", () =>
    Effect.gen(function*() {
      const marks = Array.map([LARGEST, -LARGEST, PAST, -PAST], (x) => box(`nodes/${x}`, { x }))
      const { scene } = yield* drawn(sceneOf(...marks))
      expect(Array.map(scene.marks, (m) => m.part)).toEqual([`nodes/${LARGEST}`, `nodes/${-LARGEST}`])
    }))

  it.effect("is said at each part it draws or shows, its id one step of the path, and at the whole where it has none", () =>
    Effect.gen(function*() {
      const shared = box("series/s", { x: NaN, parts: ["points/1", "points/2"] })
      const { part: _, ...loose } = box("chrome", { x: NaN })
      const { problems } = yield* drawn(sceneOf(shared, box("nodes/a/b~c", { y: NaN }), loose))
      expect(Array.map(problems, (p) => p.at))
        .toEqual(["/series/s", "/points/1", "/points/2", "/nodes/a~1b~0c", ""])
    }))
})

describe("a scene holding a number SVG does not draw", () => {
  it.effect("loses the named points that hold one, and no other", () =>
    Effect.gen(function*() {
      const points = { here: { x: 1, y: 2 }, across: { x: NaN, y: 2 }, down: { x: 1, y: PAST } }
      const { problems, scene } = yield* drawn({ ...sceneOf(box("nodes/a")), points })
      expect([scene.points, scene.marks.length, problems]).toEqual([{ here: { x: 1, y: 2 } }, 1, []])
    }))

  const sizes: ReadonlyArray<readonly [string, ReadonlyArray<Scene.Mark>, readonly [number, number], object]> = [
    ["the marks reach, where it has neither", [box("nodes/a"), box("nodes/b", { x: 70 })], [NaN, Infinity], {
      width: 100,
      height: 60
    }],
    ["it says, for the side that is a number", [box("nodes/a")], [NaN, 500], { width: 40, height: 500 }],
    ["the marks kept reach, not one left out", [box("nodes/a"), box("nodes/b", { x: 70, y: NaN })], [PAST, 500], {
      width: 40,
      height: 500
    }],
    ["nothing where its marks end before its corner", [box("nodes/a", { x: -90 })], [NaN, 500], {
      width: 0,
      height: 500
    }],
    ["nothing where it has no marks", [], [NaN, NaN], { width: 0, height: 0 }]
  ]
  for (const [name, marks, [width, height], expected] of sizes) {
    it.effect(`is as large as ${name}`, () =>
      Effect.map(drawn({ ...sceneOf(...marks), width, height }), ({ scene }) => expect(scene).toMatchObject(expected)))
  }
})

describe("an outline with nothing between its points", () => {
  const round = { paint: { cap: "round" } } as const
  const outlines: ReadonlyArray<readonly [string, Scene.Path, said: boolean]> = [
    ["a start alone", path([5, 5]), true],
    ["a line's two ends, which are no curve", path([5, 5, 9, 9]), true],
    ["a start, two handles and an end, which are one", path([5, 5, 6, 6, 8, 8, 9, 9]), false],
    ["a point closed on itself", path([5, 5], {}, true), true],
    ["a point closed on itself under a round cap, which is a dot", path([5, 5], round, true), false],
    ["a point under a round cap that is not closed", path([5, 5], round), true]
  ]
  for (const [name, mark, said] of outlines) {
    it.effect(`is ${said ? "said" : "none"}: ${name}`, () =>
      Effect.gen(function*() {
        const { problems } = yield* drawn(sceneOf(mark))
        const message = "mark is not drawn: its outline has no segment; Scene.polyline makes one through points"
        expect(Array.map(problems, (p) => [p.code, p.at, p.message]))
          .toEqual(said ? [["omitted", "/nodes/a", message]] : [])
      }))
  }
})

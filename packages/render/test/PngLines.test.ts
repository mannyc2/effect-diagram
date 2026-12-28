/**
 * Lines that keep their width (`strokeScaling: "fixed"`), as `Png` hands them to resvg, which reads no
 * `vector-effect`: however a line is mapped, it is drawn as wide as its paint says, in the drawing's px.
 */
import * as Png from "@effect-diagram/render/Png"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { colourOf, drawn, every, holding, type Node, read, rect, sceneOf, text } from "./svgText.ts"

type Matrix = Scene.Matrix

const PAINT: Scene.Paint = { stroke: "#102030", strokeWidth: 3, strokeScaling: "fixed", dash: [8, 5], dashOffset: 2 }

const root = (scene: Scene.Scene): Node => read(Png.literalSvg(scene, { scale: 1 }, () => undefined))

/** The numbers of an attribute. */
const numbers = (n: Node, name: string): ReadonlyArray<number> =>
  Array.map(
    [...String.matchAll(n.attributes[name] ?? "", /-?\d+(?:\.\d+)?(?:e-?\d+)?/g)],
    (m) => globalThis.Number(m[0])
  )

/** `a` after `b`. */
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5]
]

/** The map an element is drawn through: its own and those of all that hold it. */
const mapOf = (all: Node, n: Node): Matrix => {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = numbers(n, "transform")
  const own: Matrix = [a, b, c, d, e, f]
  return n === all ? own : times(mapOf(all, holding(all, n)), own)
}

/** How a line is drawn: its width, dashes and where they start, each in px of the drawing across an even map. */
const lineOf = (scene: Scene.Scene) => {
  const all = root(scene)
  const line = drawn(all, "box")
  const map = mapOf(all, line)
  const scale = Math.hypot(map[0], map[1])
  const px = (name: string) => Array.map(numbers(line, name), (v) => v * scale)
  return { line, map, px }
}

const turned = (degrees: number, by: number): Matrix => {
  const c = by * Math.cos(degrees * Math.PI / 180)
  const s = by * Math.sin(degrees * Math.PI / 180)
  return [c, s, -s, c, 0, 0]
}

describe("a line that keeps its width", () => {
  const even: ReadonlyArray<readonly [string, Partial<Scene.Scene>, Partial<Scene.Rect>]> = [
    ["its own map", {}, { transform: [2, 0, 0, 2, 7, 9] }],
    ["its pose", {}, { pose: { scale: 0.5 } }],
    ["its group's map", { groups: [{ id: "g", transform: [4, 0, 0, 4, 1, 2] }] }, { group: "g" }],
    ["the camera", { camera: [2.5, 0, 0, 2.5, -10, 4] }, {}],
    ["a turn", {}, { transform: turned(30, 2) }],
    ["a flip", {}, { transform: [-2, 0, 0, 2, 0, 0] }],
    ["all of them", { camera: [2, 0, 0, 2, 0, 0], groups: [{ id: "g", transform: turned(20, 1.5) }] }, {
      group: "g",
      transform: [0.8, 0, 0, 0.8, 0, 0]
    }]
  ]
  it.each(even)("is as wide and dashed as its paint says through %s, still a box", (_, over, own) => {
    const { line, px } = lineOf(sceneOf([rect({ paint: PAINT, ...own })], over))
    expect(line.name).toBe("rect")
    expect(px("stroke-width")[0]).toBeCloseTo(3, 1)
    const [on = 0, off = 0] = px("stroke-dasharray")
    // Numbers are written to a few places, so a tenth of a px is as near as they come under several maps.
    expect(on).toBeCloseTo(8, 1)
    expect(off).toBeCloseTo(5, 1)
    expect(px("stroke-dashoffset")[0]).toBeCloseTo(2, 1)
  })

  it("is 1 px wide where its paint gives no width, and has no dashes where it gives none", () => {
    const { line, px } = lineOf(
      sceneOf([rect({ paint: { stroke: "#102030", strokeScaling: "fixed" }, transform: [4, 0, 0, 4, 0, 0] })])
    )
    expect(px("stroke-width")[0]).toBeCloseTo(1, 2)
    expect(line.attributes["stroke-dasharray"]).toBeUndefined()
    expect(line.attributes["stroke-dashoffset"]).toBeUndefined()
  })

  it("is drawn in a drawing fitted to a smaller size as wide as in one that is not", () => {
    // The root's viewBox shrinks what it holds to a quarter, so the line is written four times as wide.
    const fitted = sceneOf([rect({ paint: PAINT })], { fit: { ...Scene.empty(1, 1).fit, scale: 0.25 } })
    expect(numbers(drawn(root(fitted), "box"), "stroke-width")).toEqual([12])
  })

  const uneven: ReadonlyArray<readonly [string, Partial<Scene.Scene>, Partial<Scene.Rect>, Matrix]> = [
    ["stretched by its own map", {}, { transform: [3, 0, 0, 1, 5, 6] }, [3, 0, 0, 1, 5, 6]],
    ["pressed flat, but not quite", {}, { transform: [1, 0, 0, 0.01, 0, 0] }, [1, 0, 0, 0.01, 0, 0]],
    ["skewed", {}, { transform: [1, 0, 1, 1, 0, 0] }, [1, 0, 1, 1, 0, 0]],
    ["skewed, its two sides as long", {}, { transform: [1, 0, 0.6, 0.8, 0, 0] }, [1, 0, 0.6, 0.8, 0, 0]],
    [
      "stretched by its group and moved by the camera",
      { camera: [1, 0, 0, 1, 10, 20], groups: [{ id: "g", transform: [1, 0, 0, 2, 0, 0] }] },
      { group: "g" },
      [1, 0, 0, 2, 10, 20]
    ],
    [
      "stretched by its group, after a map of its own",
      { groups: [{ id: "g", transform: [2, 0, 0, 1, 0, 0] }] },
      { group: "g", transform: [1, 0, 0, 1, 7, 3] },
      [2, 0, 0, 1, 14, 3]
    ]
  ]
  it.each(uneven)("is drawn along the mapped outline, through no map at all: %s", (_, over, own, world) => {
    const all = root(sceneOf([rect({ paint: PAINT, ...own })], over))
    const line = drawn(all, "box")
    expect(line.name).toBe("path")
    for (const [i, v] of mapOf(all, line).entries()) expect(v).toBeCloseTo([1, 0, 0, 1, 0, 0][i] ?? 0, 1)
    expect(numbers(line, "stroke-width")).toEqual([3])
    // The box from (11, 23) to (71, 63), each corner through the world map.
    const corners = Array.map(
      [[11, 23], [71, 23], [71, 63], [11, 63]] as const,
      ([x, y]) => [world[0] * x + world[2] * y + world[4], world[1] * x + world[3] * y + world[5]] as const
    )
    const at = numbers(line, "d")
    const ends = (all: ReadonlyArray<number>) => [Number.ReducerMin.combineAll(all), Number.ReducerMax.combineAll(all)]
    const wanted = [...ends(Array.map(corners, (c) => c[0])), ...ends(Array.map(corners, (c) => c[1]))]
    const found = [...ends(Array.filter(at, (_, i) => i % 2 === 0)), ...ends(Array.filter(at, (_, i) => i % 2 === 1))]
    for (const [i, v] of found.entries()) expect(v).toBeCloseTo(wanted[i] ?? NaN, 1)
  })

  it("is drawn along the mapped outline under a map that can only just be undone", () => {
    const flat = rect({ paint: PAINT, transform: [1e-6, 0, 0, 1e-5, 0, 0] })
    expect(drawn(root(sceneOf([flat])), "box").name).toBe("path")
  })

  it.each<readonly [string, Partial<Scene.Rect>]>([
    ["whose width may scale", { transform: [2, 0, 0, 2, 0, 0], paint: { ...PAINT, strokeScaling: undefined } }],
    ["scaled to nothing, as a pop-in starts", { pose: { scale: 0 }, paint: PAINT }],
    ["under a map too flat to undo", { transform: [1e-7, 0, 0, 1e-6, 0, 0], paint: PAINT }],
    ["under a map that is no map", { transform: [NaN, 0, 0, 1, 0, 0], paint: PAINT }],
    ["under a map that flattens the plane", { transform: [1, 1, 1, 1, 0, 0], paint: PAINT }],
    ["cut by a clip", {
      transform: [2, 0, 0, 2, 0, 0],
      paint: PAINT,
      clip: { _tag: "Rect", x: 0, y: 0, width: 90, height: 90 }
    }],
    ["under no map", { paint: PAINT }]
  ])("is left as given for a line %s", (_, own) => {
    const line = drawn(root(sceneOf([rect(own)])), "box")
    expect([line.name, numbers(line, "stroke-width"), numbers(line, "stroke-dasharray")]).toEqual(["rect", [3], [8, 5]])
  })

  it("is left as given where there is no line, or the mark is words", () => {
    const own = { transform: [2, 0, 0, 2, 0, 0] as const }
    const all = root(sceneOf([
      rect({ ...own, paint: { fill: "#fff", strokeScaling: "fixed", strokeWidth: 3 } }),
      text({ ...own, paint: { stroke: "#102030", strokeScaling: "fixed", strokeWidth: 3 } })
    ]))
    expect(colourOf(all, drawn(all, "box"), "stroke")).toBeUndefined()
    expect(Array.map(Array.filter(every(all), (n) => n.attributes["stroke-width"] !== undefined), (n) => [
      n.name,
      numbers(n, "stroke-width")
    ])).toEqual([["text", [3]]])
  })
})

/**
 * `Scene.legible`: words at 4.5:1 and lines at 3:1 on what an author's fill puts under them. A look's colour that does
 * not read there gives way to the first of the look's that does, an author's own is kept and said. On light the standard
 * look's words are #1a2028, its edges #565e69, and what it writes on its accent is white; each contrast named here is
 * WCAG 2's by its own formula (colourFormulas.ts).
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Record from "effect/Record"
import { contrast } from "./colourFormulas.ts"
import { box, line, sceneOf, words } from "./paintedMarks.ts"

const TOKENS = ["canvas", "surface", "text", "text2", "border", "edge", "strong", "accent"] as const
const paletteOf = (swatch: (token: (typeof TOKENS)[number]) => Scene.Swatch) =>
  Record.fromEntries(Array.map(TOKENS, (t): [string, Scene.Swatch] => [t, swatch(t)]))
const lightOnly = paletteOf((t) => ({ light: Look.standard.light[t] }))
const both = paletteOf((t) => ({ light: Look.standard.light[t], dark: Look.standard.dark?.[t] }))

/** Marks as they read after: on light alone unless a palette is given. */
const legible = (marks: ReadonlyArray<Scene.Mark>, more?: Partial<Scene.Scene>) => {
  const [scene, problems] = Scene.legible(sceneOf(marks, { palette: lightOnly, ...more }), Look.standard)
  return { scene, paints: Array.map(scene.marks, (m) => m.paint), said: Array.map(problems, (p) => [p.at, p.message]) }
}
/** What is said of a colour that does not read. */
const said = (id: string, name: string, css: string, on: string, floor: number, scheme = "light") =>
  `${id} (${name}) on ${on} in ${scheme} is ${contrast(css, on).toFixed(2)}:1, under ${floor}:1`

/** An author's fill over the left half of the scene, and words with their middle at a point. */
const filled = (fill: string, more?: Partial<Scene.Rect>) => box("fill", [0, 0, 100, 100], { paint: { fill }, ...more })
const wordsAt = (x: number, y: number, paint: Scene.Paint = { fill: "text" }, more?: Partial<Scene.Text>) =>
  words("w", [x - 8, y + 5.6], "ab", { part: "nodes/w", paint, ...more })
const edge = line("e", [10, 50], [90, 50], { part: "edges/e", paint: { stroke: "edge" } })
const EDGE = Look.standard.light.edge

describe("words on an author's fill", () => {
  const cases: ReadonlyArray<readonly [name: string, under: string, own: string, after: string]> = [
    ["keep a colour of the look's that reads", "#ffee88", "text", "text"],
    ["go white where the look writes in white on its accent", "#000000", "text", "textOnAccent"],
    // On #777777 the look's words are 3.7:1, white 4.48:1 and black 4.69:1.
    ["go black where neither of the look's reads", "#777777", "text", "#000000"],
    ["take the look's words first when any that reads will do", "#ffee88", "ink", "text"],
    ["take the next that reads when any will do", "#000000", "ink", "textOnAccent"]
  ]
  for (const [name, under, own, after] of cases) {
    it(name, () => {
      const { paints, said } = legible([filled(under), wordsAt(50, 50, { fill: own })])
      expect(paints).toEqual([{ fill: under }, { fill: after }])
      expect(said).toEqual([])
    })
  }

  it("go white last, where the look has no white of its own", () => {
    const look = Look.merge(Look.standard, { light: { textOnAccent: "#333333" } })
    const [scene, problems] = Scene.legible(
      sceneOf([filled("#000000"), wordsAt(50, 50)], { palette: lightOnly }),
      look
    )
    expect(scene.marks[1]?.paint).toEqual({ fill: "#ffffff" })
    expect(problems).toEqual([])
  })

  it("keep an author's own colour, and are said when it does not read", () => {
    const { paints, said: told } = legible([filled("#ffffff"), wordsAt(50, 50, { fill: "#cccccc" })])
    expect(paints[1]).toEqual({ fill: "#cccccc" })
    expect(told).toEqual([["/nodes/w", said("w", "#cccccc", "#cccccc", "#ffffff", 4.5)]])
    expect(legible([wordsAt(50, 50, { fill: "#767676" })]).said).toEqual([])
    expect(legible([wordsAt(50, 50, { fill: "#777777" })]).said.length).toBe(1)
  })

  it("are read on their own part's fill up to its edge, though a line there is its edge", () => {
    // Their middle is 1 px inside it.
    const own = filled("#000000", { part: "nodes/w" })
    expect(legible([own, wordsAt(99, 50)]).paints[1]).toEqual({ fill: "textOnAccent" })
  })

  it("of no letters ask nothing", () => {
    expect(legible([wordsAt(50, 50, { fill: "#ffffff" }, { lines: ["", ""], widths: [0, 0] })]).said).toEqual([])
  })
})

describe("what an author's fill does not lie under", () => {
  it("is left as it is: a scene in the look's own colours is the same scene", () => {
    const scene = sceneOf([box("b", [0, 0, 9, 9], { paint: { fill: "surface", stroke: "border" } }), wordsAt(5, 5)], {
      palette: lightOnly
    })
    const [after, problems] = Scene.legible(scene, Look.standard)
    expect(after).toBe(scene)
    expect(problems).toEqual([])
    expect(pipe(scene, Scene.legible(Look.standard))[0]).toBe(scene)
  })

  it("keeps a colour of the look's that reads on none of the look's own fills, and says nothing", () => {
    const marks = [filled("#000000"), box("b", [100, 0, 90, 90], { paint: { fill: "surface" } })]
    const faint = wordsAt(150, 50, { fill: "surface" })
    const { scene, said } = legible([...marks, faint])
    expect(scene.marks[2]).toBe(faint)
    expect(said).toEqual([])
  })

  const shapes: ReadonlyArray<readonly [name: string, shape: Scene.Mark, on: Scene.Point, off: Scene.Point]> = [
    // A circle of radius 20: its box's corner is 17 √2 = 24 from its middle.
    ["round corners", filled("#000000", { width: 40, height: 40, radius: 20 }), { x: 6, y: 20 }, { x: 3, y: 3 }],
    [
      "an ellipse's",
      { _tag: "Ellipse", id: "o", role: "node", cx: 50, cy: 50, rx: 40, ry: 10, paint: { fill: "#000000" } },
      { x: 85, y: 50 },
      { x: 50, y: 65 }
    ],
    ["a clip's", filled("#000000", { clip: { _tag: "Rect", x: 0, y: 0, width: 50, height: 100 } }), { x: 40, y: 50 }, {
      x: 60,
      y: 50
    }],
    // Moved right by 100, so it covers the right half.
    ["a moved shape's", filled("#000000", { transform: [1, 0, 0, 1, 100, 0] }), { x: 150, y: 50 }, { x: 50, y: 50 }]
  ]
  for (const [name, shape, on, off] of shapes) {
    it(`is told by ${name} outline, not by its box`, () => {
      expect(legible([shape, wordsAt(on.x, on.y)]).paints[1], "on it").toEqual({ fill: "textOnAccent" })
      expect(legible([shape, wordsAt(off.x, off.y)]).paints[1], "off it").toEqual({ fill: "text" })
    })
  }

  it("is told by the order marks are drawn in", () => {
    expect(legible([wordsAt(50, 50), filled("#000000")]).paints[0]).toEqual({ fill: "text" })
    // The last fill over the words' middle is the one they are on.
    const over = box("over", [40, 40, 20, 20], { paint: { fill: "#ffffff" } })
    expect(legible([filled("#000000"), over, wordsAt(50, 50)]).paints[2]).toEqual({ fill: "text" })
  })
})

describe("colours seen through", () => {
  it("are laid over what is below: a fill at half its strength is a grey", () => {
    // Black at half over white is #808080: the look's words are 4.2:1 on it, white 3.9:1, black 5.3:1.
    const fills: ReadonlyArray<Scene.Paint> = [{ fill: "#000000", opacity: 0.5 }, { fill: "rgb(0 0 0 / 0.5)" }]
    for (const paint of fills) {
      expect(legible([filled("", { paint }), wordsAt(50, 50)]).paints[1], JSON.stringify(paint)).toEqual({
        fill: "#000000"
      })
    }
  })

  it("are said as they are drawn", () => {
    // Black at 0.4 on white: 255 × 0.6 = 153, #999999.
    const { said: told } = legible([wordsAt(50, 50, { fill: "#000000", opacity: 0.4 })])
    expect(told).toEqual([["/nodes/w", said("w", "#000000", "#999999", "#ffffff", 4.5)]])
  })
})

describe("a ground of no one colour", () => {
  const image: Scene.Image = { _tag: "Image", id: "i", role: "node", x: 0, y: 0, width: 100, height: 100, href: "i" }
  const defs: Scene.Defs = { fills: { dots: { _tag: "Pattern", kind: "dots", size: 8, color: "edge" } } }
  const low = wordsAt(50, 50, { fill: "#fefefe" })

  for (const [name, under] of [["a picture", image], ["a pattern", filled("dots")]] as const) {
    it(`asks nothing of words over ${name}, until an opaque fill lies between them`, () => {
      const at = (...between: ReadonlyArray<Scene.Mark>) => legible([under, ...between, low], { defs }).said.length
      expect(at()).toBe(0)
      expect(at(filled("#ffffff"))).toBe(1)
      expect(at(filled("#ffffff", { paint: { fill: "#ffffff", opacity: 0.9 } }))).toBe(0)
      expect(at(filled("#ffffff", { x: 60 })), "a fill beside the words").toBe(0)
    })
  }

  it("asks words beside the picture as ever", () => {
    expect(legible([image, wordsAt(150, 50, { fill: "#fefefe" })]).said.length).toBe(1)
  })
})

describe("lines on an author's fill", () => {
  it("take the look's first colour at 3:1, and their heads with them", () => {
    // On #333333 the look's edges are 1.9:1 and its strong lines less.
    const head = (id: string, paint: Scene.Paint, part = "edges/e") =>
      box(id, [90, 45, 6, 6], { role: "edge", part, paint })
    const marks = [
      filled("#333333"),
      edge,
      head("head", { fill: "edge", stroke: "edge" }),
      head("hollow", { fill: "canvas" }),
      words("label", [120, 50], "ab", { part: "edges/e", paint: { fill: "edge" } }),
      head("another's", { fill: "edge" }, "edges/f")
    ]
    const { paints, said } = legible(marks)
    expect(paints).toEqual([
      { fill: "#333333" },
      { stroke: "textOnAccent" },
      { fill: "textOnAccent", stroke: "textOnAccent" },
      { fill: "canvas" },
      { fill: "edge" },
      { fill: "edge" }
    ])
    expect(said).toEqual([])
  })

  it("must read on all they cross, else keep the colour that comes closest and are said", () => {
    // From white into #333333: no colour of the look's is at 3:1 on both, its edges come closest.
    const across = {
      ...edge,
      outline: Scene.polyline([Scene.point(50, 50), Scene.point(90, 50), Scene.point(150, 50), Scene.point(190, 50)])
    }
    const { paints, said: told } = legible([filled("#333333"), across])
    expect(paints[1]).toEqual({ stroke: "edge" })
    expect(told).toEqual([["/edges/e", said("e", "edge", EDGE, "#333333", 3)]])
  })

  it("in an author's own colour are kept, and said under 3:1", () => {
    const own = (stroke: string) => legible([{ ...edge, paint: { stroke } }])
    expect(own("#949494").said).toEqual([])
    expect(own("#959595").said).toEqual([["/edges/e", said("e", "#959595", "#959595", "#ffffff", 3)]])
    expect(own("#959595").paints).toEqual([{ stroke: "#959595" }])
  })

  it("drawn along their own part's shape are its edge, not on it; another part's are on it", () => {
    const shape = filled("#333333", { part: "edges/e" })
    const top = line("e", [10, 0], [90, 0], { part: "edges/e", paint: { stroke: "edge" } })
    expect(legible([shape, top]).paints[1]).toEqual({ stroke: "edge" })
    expect(legible([shape, edge]).paints[1]).toEqual({ stroke: "textOnAccent" })
    expect(legible([{ ...shape, part: "nodes/a" }, top]).paints[1]).toEqual({ stroke: "textOnAccent" })
  })
})

describe("a border on an author's fill", () => {
  const inner = (paint: Scene.Paint) => box("inner", [20, 20, 60, 60], { part: "nodes/inner", paint })

  it("takes a colour that reads where neither it nor the fill inside it does", () => {
    // On #999999 the look's borders are 1.3:1, its edges 2.3:1, its strong lines 5.3:1; the fill inside 1.2:1.
    expect(legible([filled("#999999"), inner({ fill: "#888888", stroke: "border" })]).paints[1]).toEqual({
      fill: "#888888",
      stroke: "strong"
    })
  })

  it("is asked on what lies under the shape, not on the shape's own fill", () => {
    // The look's borders are 3.6:1 on white, where this fill is 4.9:1; on the fill itself they would be 1.4:1.
    const own = { fill: "#707070", stroke: "border" }
    expect(legible([inner(own)]).paints).toEqual([own])
    expect(legible([filled("#ffffff"), inner(own)]).paints[1]).toEqual(own)
  })

  it("is kept where the fill inside it reads", () => {
    expect(legible([filled("#999999"), inner({ fill: "#222222", stroke: "border" })]).paints[1]).toEqual({
      fill: "#222222",
      stroke: "border"
    })
  })

  const exempt: ReadonlyArray<readonly [name: string, mark: Scene.Mark]> = [
    ["a grid line", { ...edge, role: "grid" }],
    ["a line of no width", { ...edge, paint: { stroke: "edge", strokeWidth: 0 } }],
    ["a line of a width that is no number", { ...edge, paint: { stroke: "edge", strokeWidth: NaN } }],
    ["a gap in the canvas's colour", { ...edge, paint: { stroke: "canvas" } }],
    ["a line that is not drawn", { ...edge, paint: { stroke: "none" } }],
    ["an outline in its fill's colour", inner({ fill: "edge", stroke: "edge" })],
    ["an icon", { _tag: "Icon", id: "i", role: "node", x: 50, y: 50, size: 9, name: "a:b", paint: { stroke: "edge" } }]
  ]
  for (const [name, mark] of exempt) {
    it(`is not asked of ${name}`, () => {
      // The fill is the colour of the look's edges, so nothing in it would read there; white is the canvas's.
      for (const fill of [EDGE, "#ffffff"]) {
        const { scene, said } = legible([filled(fill), mark])
        expect(scene.marks[1], fill).toBe(mark)
        expect(said, fill).toEqual([])
      }
    })
  }
})

describe("light and dark", () => {
  it("are both asked, and a colour for each is one token of the scene's palette", () => {
    // On black the look's own words read on dark (#eceff2) and not on light, where they go white.
    const { paints, scene } = legible([filled("#000000"), wordsAt(50, 50)], { palette: both })
    expect(paints[1]).toEqual({ fill: "ink-ffffffeceff2" })
    expect(scene.palette).toEqual({ ...both, "ink-ffffffeceff2": { light: "#ffffff", dark: "#eceff2" } })
  })

  it("take one name where they take one colour, added to the palette with the look's swatch", () => {
    const { scene } = legible([filled("#000000"), wordsAt(50, 50)])
    expect(scene.palette).toEqual({
      ...lightOnly,
      textOnAccent: { light: "#ffffff", dark: Look.standard.dark?.textOnAccent }
    })
    expect(legible([filled("#777777"), wordsAt(50, 50)]).scene.palette).toEqual(lightOnly)
  })

  it("are said by the scheme that fails, dark only when the palette has a dark", () => {
    const night = Look.standard.dark?.canvas ?? ""
    const { said: told } = legible([wordsAt(50, 50, { fill: "#202020" })], { palette: both })
    expect(told).toEqual([["/nodes/w", said("w", "#202020", "#202020", night, 4.5, "dark")]])
    expect(legible([wordsAt(50, 50, { fill: "#202020" })]).said).toEqual([])
  })
})

describe("what is said", () => {
  it("is said once a part for its words and once for its lines", () => {
    const paint = { fill: "#eeeeee", stroke: "none" }
    const faint = (id: string, part?: string) =>
      words(id, [120, 50], "ab", { paint, ...(part !== undefined && { part }) })
    const lines = (id: string) => line(id, [120, 20], [180, 20], { part: "nodes/a", paint: { stroke: "#eeeeee" } })
    const { said: told } = legible([
      faint("one", "nodes/a"),
      faint("two", "nodes/a"),
      lines("three"),
      lines("four"),
      faint("five", "nodes/b"),
      faint("six")
    ])
    expect(told).toEqual([
      ["/nodes/a", said("one", "#eeeeee", "#eeeeee", "#ffffff", 4.5)],
      ["/nodes/a", said("three", "#eeeeee", "#eeeeee", "#ffffff", 3)],
      ["/nodes/b", said("five", "#eeeeee", "#eeeeee", "#ffffff", 4.5)],
      ["", said("six", "#eeeeee", "#eeeeee", "#ffffff", 4.5)]
    ])
  })
})

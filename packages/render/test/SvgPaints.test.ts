/** The colours, gradients and patterns `Svg.write` paints with: a class or a value each, and each definition once. */
import type * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { Node } from "./svgText.ts"
import { colourOf, drawn, inside, named, path, rect, sceneOf, tagged, words, written, writtenMark } from "./svgText.ts"

const stops: ReadonlyArray<Scene.Stop> = [{ offset: 0.1, color: "ink" }, {
  offset: 0.75,
  color: "#abcdef",
  opacity: 0.4
}]

/** What a box filled with `def` is filled with: the drawing's root, and the definition. */
const filled = (def: Scene.FillDef): { readonly root: Node; readonly def: Node } => {
  const { own, root } = writtenMark(rect({ paint: { fill: "f" } }), { defs: { fills: { f: def } } })
  return { root, def: named(root, own, "fill") ?? root }
}

/** An element's attributes but the names it goes by. */
const plain = ({ attributes }: Node) => {
  const { class: _class, id: _id, ...rest } = attributes
  return rest
}

describe("a colour", () => {
  const fillOf = (fill: string, options?: Svg.Options) => {
    const { own, root } = writtenMark(rect({ paint: { fill } }), {}, options)
    return colourOf(root, own, "fill")
  }

  it("is the palette's variable for a token, the value itself for any other", () => {
    expect(fillOf("ink")).toBe("var(--ed-ink)")
    expect(fillOf("rgb(1 2 3 / 0.5)")).toBe("rgb(1 2 3 / 0.5)")
    expect(fillOf("teal")).toBe("teal")
    expect(fillOf("none")).toBe("none")
  })

  it("is not written where it could leave its place", () => {
    for (const fill of ["red;stroke:blue", "url(#x)", "red}", "\"", "rgb(1", "(red", "a)(b"]) {
      expect([fill, fillOf(fill)]).toEqual([fill, undefined])
      expect([fill, fillOf(fill, { colorMode: "literal" })]).toEqual([fill, undefined])
    }
  })

  it("is the scheme's own value when written as a literal, the light one where a token has no dark", () => {
    const literal = (fill: string, scheme?: "light" | "dark" | "attribute") =>
      fillOf(fill, { colorMode: "literal", scheme })
    expect([literal("ink"), literal("ink", "dark"), literal("ink", "attribute")]).toEqual([
      "#101112",
      "#e1e2e3",
      "#101112"
    ])
    expect([literal("paper"), literal("paper", "dark")]).toEqual(["#fafbfc", "#fafbfc"])
    expect(literal("teal", "dark")).toBe("teal")
  })

  it("is left out as a literal where the palette's own value could leave its place", () => {
    const palette = { bad: { light: "red\" onload=\"x", dark: "url(//evil.test)" } }
    const { own, root } = writtenMark(rect({ paint: { fill: "bad" } }), { palette }, { colorMode: "literal" })
    expect(colourOf(root, own, "fill")).toBeUndefined()
  })

  it("tells the line from the inside, both on one mark", () => {
    const paint = { fill: "paper", stroke: "ink" }
    for (
      const [mode, fill, stroke] of [["variables", "var(--ed-paper)", "var(--ed-ink)"], [
        "literal",
        "#fafbfc",
        "#101112"
      ]] as const
    ) {
      const { own, root } = writtenMark(rect({ paint }), {}, { colorMode: mode })
      expect([colourOf(root, own, "fill"), colourOf(root, own, "stroke")]).toEqual([fill, stroke])
    }
  })

  it("has one rule in the drawing, however many marks take it", () => {
    const root = written(sceneOf(Array.map(["a", "b", "c"], (id) => rect({ id, paint: { fill: "ink" } }))))
    const style = words(tagged(root, "style")[0] ?? root)
    expect(String.split(style, "fill:var(--ed-ink)")).toHaveLength(2)
    expect(new Set(Array.map(["a", "b", "c"], (id) => drawn(root, id).attributes["class"])).size).toBe(1)
  })
})

describe("a gradient along a line", () => {
  // It runs through the box's middle and ends where the farthest corner meets it square on. At 30°, the line's way is
  // (cos 30°, sin 30°) = (0.8660, 0.5), and the corner (0.5, 0.5) from the middle lies 0.6830 along it: 0.5915 and 0.3415.
  const ends: ReadonlyArray<readonly [number, ReadonlyArray<string>]> = [
    [0, ["0", "0.5", "1", "0.5"]],
    [90, ["0.5", "0", "0.5", "1"]],
    [45, ["0", "0", "1", "1"]],
    [180, ["1", "0.5", "0", "0.5"]],
    [135, ["1", "0", "0", "1"]],
    [30, ["-0.0915", "0.1585", "1.0915", "0.8415"]]
  ]
  for (const [angle, expected] of ends) {
    it(`ends where the box does at ${angle}°`, () => {
      const { attributes, name } = filled({ _tag: "LinearGradient", angle, stops }).def
      expect(name).toBe("linearGradient")
      expect(Array.map(["x1", "y1", "x2", "y2"], (k) => attributes[k])).toEqual(expected)
    })
  }

  it("has its colours in order, each where it stands and as clear as it is", () => {
    const { def, root } = filled({ _tag: "LinearGradient", angle: 0, stops })
    expect(Array.map(inside(def), (s) => [s.name, plain(s), colourOf(root, s, "stop-color")])).toEqual([
      ["stop", { offset: "0.1" }, "var(--ed-ink)"],
      ["stop", { offset: "0.75", "stop-opacity": "0.4" }, "#abcdef"]
    ])
  })
})

describe("a gradient out from a point", () => {
  it("says its centre and radius where they are not half the box", () => {
    const { attributes, name } = filled({ _tag: "RadialGradient", cx: 0.2, cy: 0.3, r: 0.9, stops }).def
    expect([name, attributes["cx"], attributes["cy"], attributes["r"]]).toEqual(["radialGradient", "0.2", "0.3", "0.9"])
    const middle = filled({ _tag: "RadialGradient", cx: 0.5, stops }).def.attributes
    expect([middle["cx"], middle["cy"], middle["r"]]).toEqual([undefined, undefined, undefined])
  })
})

describe("a pattern", () => {
  const pattern = (over: Partial<Extract<Scene.FillDef, { readonly _tag: "Pattern" }>> = {}): Scene.FillDef => ({
    _tag: "Pattern",
    kind: "hatch",
    size: 12,
    color: "ink",
    ...over
  })

  it("is tiled in px, as large each way as its size", () => {
    expect(filled(pattern({ kind: "dots" })).def.attributes).toMatchObject({
      patternUnits: "userSpaceOnUse",
      width: "12",
      height: "12"
    })
  })

  // A tile 12 px square: its middle is at 6.
  const tiles: ReadonlyArray<readonly [Scene.PatternKind, string, Record<string, string>, "fill" | "stroke"]> = [
    ["grid", "path", { d: "M6 0V12M0 6H12", fill: "none", "stroke-width": "1" }, "stroke"],
    ["cross", "path", { d: "M6 0V12M0 6H12", fill: "none", "stroke-width": "1" }, "stroke"],
    ["hatch", "path", { d: "M0 6H12", fill: "none", "stroke-width": "1" }, "stroke"],
    ["stripes", "rect", { width: "12", height: "6" }, "fill"],
    ["custom", "path", { d: "M1 2L3 4" }, "fill"]
  ]
  for (const [kind, tag, attributes, property] of tiles) {
    it(`draws one tile of ${kind}, in its colour`, () => {
      const { def, root } = filled(pattern({ kind, path: "M1 2L3 4" }))
      const [tile, ...more] = inside(def)
      expect([tile?.name, tile && plain(tile), more]).toEqual([tag, attributes, []])
      expect(tile && colourOf(root, tile, property)).toBe("var(--ed-ink)")
    })
  }

  it("draws a dot in the middle of its tile, smaller than the tile", () => {
    const { def, root } = filled(pattern({ kind: "dots" }))
    const [dot] = inside(def)
    expect([dot?.name, dot?.attributes["cx"], dot?.attributes["cy"]]).toEqual(["circle", "6", "6"])
    const r = Number(dot?.attributes["r"])
    expect(r > 0 && r < 6).toBe(true)
    expect(dot && colourOf(root, dot, "fill")).toBe("var(--ed-ink)")
  })

  it("draws its ground first, and its lines as wide and as clear as given", () => {
    const { def, root } = filled(pattern({ background: "paper", strokeWidth: 3, opacity: 0.6 }))
    const [ground, lines] = inside(def)
    expect([ground?.name, ground && plain(ground), ground && colourOf(root, ground, "fill")]).toEqual(
      ["rect", { width: "12", height: "12" }, "var(--ed-paper)"]
    )
    expect([lines?.attributes["stroke-width"], lines?.attributes["opacity"]]).toEqual(["3", "0.6"])
  })

  const turns: ReadonlyArray<readonly [string, Scene.PatternKind, number | undefined, string | undefined]> = [
    ["leans a hatch 45°", "hatch", undefined, "rotate(45)"],
    ["leans a cross 45°", "cross", undefined, "rotate(45)"],
    ["leans stripes 45°", "stripes", undefined, "rotate(45)"],
    ["stands a grid upright", "grid", undefined, undefined],
    ["stands dots upright", "dots", undefined, undefined],
    ["stands a path of one's own upright", "custom", undefined, undefined],
    ["turns a grid as given", "grid", 20, "rotate(20)"],
    ["stands a hatch upright where it is told to", "hatch", 0, undefined],
    ["turns nothing for a whole turn", "hatch", 360, undefined]
  ]
  for (const [what, kind, angle, expected] of turns) {
    it(what, () => {
      expect(filled(pattern({ kind, angle })).def.attributes["patternTransform"]).toBe(expected)
    })
  }
})

describe("a gradient on a line", () => {
  const sweep: Scene.FillDef = { _tag: "LinearGradient", angle: 0, stops }
  const burst: Scene.FillDef = { _tag: "RadialGradient", cy: 0.25, stops }
  const along = (points: ReadonlyArray<number>, strokeWidth: number | undefined, def: Scene.FillDef = sweep) => {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = points
    const outline = Scene.cubicOutline([{ points: [x0, y0, x0, y0, x1, y1, x1, y1], closed: false }])
    const { own, root } = writtenMark(
      path(outline, { paint: { stroke: "f", strokeWidth }, transform: [3, 0, 0, 3, 0, 0] }),
      {
        defs: { fills: { f: def } }
      }
    )
    return { own, def: named(root, own, "stroke")?.attributes ?? {} }
  }

  it("spans the line's box, as a fill's does", () => {
    const { def, own } = along([10, 20, 110, 80], 4)
    expect([def["x1"], def["x2"], def["gradientUnits"], def["gradientTransform"]]).toEqual([
      "0",
      "1",
      undefined,
      undefined
    ])
    expect(own.attributes["stroke-width"]).toBe("4")
  })

  it("spans the line and its width where the line is level or upright, as its box is nothing", () => {
    // Level: 100 px along from x = 10, and 4 px across it, from 48 to 52.
    expect(along([10, 50, 110, 50], 4).def).toMatchObject({
      gradientUnits: "userSpaceOnUse",
      gradientTransform: "matrix(100 0 0 4 10 48)",
      x1: "0",
      x2: "1"
    })
    // Upright: 60 px down from y = 20, and 6 px across it, from 27 to 33.
    expect(along([30, 20, 30, 80], 6).def["gradientTransform"]).toBe("matrix(6 0 0 60 27 20)")
    // A line 1 px wide, as none is given.
    expect(along([30, 20, 30, 80], undefined).def["gradientTransform"]).toBe("matrix(1 0 0 60 29.5 20)")
  })

  it("spans the line's box where that is narrow but not nothing", () => {
    expect(along([30, 20, 30.5, 80], 6).def["gradientUnits"]).toBeUndefined()
    expect(along([10, 50, 110, 50.5], 6).def["gradientUnits"]).toBeUndefined()
  })

  it("says all of a centre there, as a share left out would be one of the whole drawing", () => {
    expect(along([10, 50, 110, 50], 4, burst).def).toMatchObject({ cx: "0.5", cy: "0.25", r: "0.5" })
  })

  it("leaves a pattern as it is: its tiles are px already", () => {
    const hatch = along([10, 50, 110, 50], 4, { _tag: "Pattern", kind: "hatch", size: 5, color: "ink" }).def
    expect([hatch["patternUnits"], hatch["gradientTransform"]]).toEqual(["userSpaceOnUse", undefined])
  })
})

describe("a drawing's definitions", () => {
  const sky: Scene.FillDef = { _tag: "LinearGradient", angle: 0, stops }
  const fills = { sky, dusk: { ...sky, angle: 90 }, heaven: sky }
  const drawing = (names: ReadonlyArray<string>) =>
    written(sceneOf(Array.map(names, (fill, i) => rect({ id: `r${i}`, paint: { fill } })), { defs: { fills } }), {
      idPrefix: "p-"
    })

  it("are those its marks name, each once, two of one look one of them", () => {
    const root = drawing(["sky", "dusk", "sky", "heaven"])
    const [defs, ...more] = tagged(root, "defs")
    const angles = Array.map(defs === undefined ? [] : inside(defs), (n) => n.attributes["x1"])
    expect([angles, more]).toEqual([["0", "0.5"], []])
    const fillsOf = Array.map([0, 1, 2, 3], (i) => drawn(root, `r${i}`).attributes["fill"])
    expect([fillsOf[2], fillsOf[3], fillsOf[1] === fillsOf[0]]).toEqual([fillsOf[0], fillsOf[0], false])
  })

  it("are named after the drawing, apart from any mark", () => {
    const [def] = tagged(drawing(["sky"]), "linearGradient")
    expect(def?.attributes["id"]).toMatch(/^p-:/)
  })

  it("are none where no mark names one", () => {
    expect(tagged(drawing(["ink"]), "defs")).toEqual([])
  })
})

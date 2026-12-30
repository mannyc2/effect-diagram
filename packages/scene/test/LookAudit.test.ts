/**
 * What `Look.audit` says of a look, one thing wrong at a time: where, what was asked for, and a fix that holds by
 * WCAG 2's own formula (colourFormulas.ts). On white #767676 is the lightest grey at 4.5:1 and #949494 at 3:1.
 */
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import { apart, contrast, labOf, lchOf, shares } from "./colourFormulas.ts"

/** What the standard look with an override over it is told. */
const told = (override: Look.Override) => Look.audit(Look.merge(Look.standard, override))
const places = (override: Look.Override) => Array.map(told(override), (p) => [p.code, p.at])
/** The one thing it is told at a place. */
const toldAt = (at: string, override: Look.Override) => {
  const found = Array.filter(told(override), (p) => p.at === at)
  expect(found.length, at).toBe(1)
  return found[0]
}

/** All of a scheme's grounds one colour, so one of them says what the others would; the accent a grey at 3:1 on white. */
const flat = (color: string) => ({
  canvas: color,
  surface: color,
  subtle: color,
  muted: color,
  accentTint: color,
  accent: "#949494",
  textOnAccent: "#000000"
})
const lchOfHex = (hex: string) => lchOf(labOf(shares(hex)))

describe("contrast", () => {
  const pairs: ReadonlyArray<readonly [string, keyof Look.Palette, passes: string, fails: string, least: number]> = [
    ["words", "text", "#767676", "#777777", 4.5],
    ["secondary words", "text2", "#767676", "#777777", 4.5],
    ["the accent as words", "accentText", "#767676", "#777777", 4.5],
    ["borders", "border", "#949494", "#959595", 3],
    ["edges", "edge", "#949494", "#959595", 3],
    ["the accent as a line", "accentLine", "#949494", "#959595", 3],
    ["lines that stand out", "strong", "#949494", "#959595", 3],
    ["the accent as a mark", "accent", "#949494", "#959595", 3]
  ]
  for (const [name, token, passes, fails, least] of pairs) {
    it(`asks ${least}:1 of ${name} on white, and no less will do`, () => {
      expect(contrast(passes, "#ffffff")).toBeGreaterThanOrEqual(least)
      expect(contrast(fails, "#ffffff")).toBeLessThan(least)
      expect(told({ light: { ...flat("#ffffff"), [token]: passes } })).toEqual([])
      const [problem, ...more] = told({ light: { ...flat("#ffffff"), [token]: fails } })
      expect(more).toEqual([])
      expect(problem).toMatchObject({ code: "low-contrast", at: `/light/${token}`, expected: least })
    })
  }

  it("asks 4.5:1 of the words on the accent, in the dark palette as well", () => {
    const [problem, ...more] = told({ dark: { accent: "#808080", textOnAccent: "#ffffff" } })
    expect(more).toEqual([])
    expect(problem).toMatchObject({ code: "low-contrast", at: "/dark/textOnAccent", related: ["/dark/accent"] })
  })

  it("names every ground a colour fails on, and only those", () => {
    // #777777 on white is 4.48:1; on the standard's #f5f7f9 and #edf0f5 it is less, on black it is 4.69:1.
    const light = { ...flat("#ffffff"), subtle: "#000000", muted: "#edf0f5", text2: "#777777" }
    const problem = toldAt("/light/text2", { light })
    expect(problem?.related).toEqual(["/light/canvas", "/light/surface", "/light/muted", "/light/accentTint"])
    expect(problem?.message).toBe(
      "text2 #777777 on canvas #ffffff, surface #ffffff, muted #edf0f5, accentTint #ffffff in light is under 4.5:1"
    )
  })

  /** The colour words are fixed to on a dark palette's ground. */
  const fixed = (ground: string, text: string): string => {
    const [op, ...ops] = toldAt("/dark/text", { dark: { ...flat(ground), text } })?.fix ?? []
    expect(ops).toEqual([])
    expect(op).toMatchObject({ op: "replace", path: "/dark/text" })
    return op !== undefined && "value" in op && Predicate.isString(op.value) ? op.value : "none"
  }

  // White on #808080 is 3.9:1, so only darker is left; #767676 has room for 4.5:1 both ways.
  const fixes: ReadonlyArray<readonly [string, ground: string, color: string, darker: boolean]> = [
    ["darker on a light ground", "#ffffff", "#9aa0ff", true],
    ["lighter on a dark ground", "#101010", "#333366", false],
    ["darker from the darker side, where both ways have room", "#767676", "#555577", true],
    ["lighter from the lighter side, where both ways have room", "#767676", "#9999bb", false],
    ["darker from the lighter side, where that has no room", "#808080", "#9999bb", true]
  ]
  for (const [name, ground, color, darker] of fixes) {
    it(`is fixed ${name}`, () => {
      const value = fixed(ground, color)
      expect(contrast(value, ground)).toBeGreaterThanOrEqual(4.5)
      expect(lchOfHex(value)[0] < lchOfHex(color)[0]).toBe(darker)
    })
  }

  it("is fixed in its own hue, and no further than it takes", () => {
    for (const [ground, color] of [["#ffffff", "#9aa0ff"], ["#101010", "#333366"]] as const) {
      const value = fixed(ground, color)
      expect(Math.abs(lchOfHex(value)[2] - lchOfHex(color)[2]), color).toBeLessThan(5)
      // A step is 0.02 of lightness, about a twentieth of the contrast here.
      expect(contrast(value, ground), color).toBeLessThan(4.5 * 1.1)
    }
  })

  it("has no fix where no lightness is enough", () => {
    // On #777777 only near black would do (4.7:1, white 4.48:1), and on black it does not.
    const problem = toldAt("/light/text", { light: { ...flat("#000000"), muted: "#777777", text: "#808080" } })
    expect(problem).toMatchObject({ code: "low-contrast", related: expect.arrayContaining(["/light/muted"]) })
    expect(problem?.fix).toBeUndefined()
  })
})

describe("the series", () => {
  it("are too close under 0.05 apart in OKLab, the later one told of the earlier", () => {
    const close = told({ light: { categorical: ["#cc0000", "#0000cc", "#d00505"] } })
    expect(close.length).toBe(1)
    expect(close[0]).toMatchObject({
      code: "series-too-close",
      at: "/light/categorical/2",
      related: ["/light/categorical/0"],
      expected: 0.05
    })
    expect(told({ light: { categorical: [] } })).toEqual([])
  })

  it("may be 0.05 apart, and no closer", () => {
    const grey = labOf(shares("#808080"))
    expect(apart(grey, labOf(shares("#8f8f8f")))).toBeGreaterThanOrEqual(0.05)
    expect(apart(grey, labOf(shares("#8e8e8e")))).toBeLessThan(0.05)
    expect(told({ light: { categorical: ["#808080", "#8f8f8f"] } })).toEqual([])
    expect(places({ light: { categorical: ["#808080", "#8e8e8e"] } })).toEqual([
      ["series-too-close", "/light/categorical/1"]
    ])
  })
})

describe("text sizes", () => {
  it("are told under the look's floor, each at its place", () => {
    const { type } = Look.standard.metrics
    const metrics = {
      font: { size: 12 },
      mono: { size: 11.9 },
      type: { ...type, caption: { ...type.caption, size: 11 } }
    }
    expect(Array.map(told({ metrics }), (p) => [p.code, p.at, p.expected])).toEqual([
      ["small-text", "/metrics/mono/size", 12],
      ["small-text", "/metrics/type/caption/size", 12]
    ])
  })

  it("are told against 11 px where the floor is lower still, and the floor with them", () => {
    const { type } = Look.standard.metrics
    const metrics = { minText: 10, type: { ...type, caption: { ...type.caption, size: 10.5 } } }
    expect(Array.map(told({ metrics }), (p) => [p.at, p.expected])).toEqual([
      ["/metrics/minText", undefined],
      ["/metrics/type/caption/size", 11]
    ])
    expect(told({ metrics: { minText: 11 } })).toEqual([])
  })
})

describe("names and colours", () => {
  const defs: NonNullable<Look.Override["defs"]> = {
    fills: { hatch: { _tag: "Pattern", kind: "hatch", size: 8, color: "edge" } },
    effects: { soft: { _tag: "Glow", blur: 2, color: "accent" } }
  }
  const node = (set: Look.Style): Look.Override => ({ defs, rules: [Look.rule({ role: "node" }, set)] })

  it("are taken when the look, CSS or the drawing itself knows them", () => {
    const known: ReadonlyArray<Look.Style> = [
      { fill: "categorical.3", stroke: "red", color: "#123" },
      { fill: "hatch" },
      { effect: "soft" },
      { effect: ["soft", "shadow-sm"] },
      { shape: "diamond", head: "arrow", tail: "none" },
      { shape: "stadium" }
    ]
    for (const set of known) expect(told(node(set)), JSON.stringify(set)).toEqual([])
  })

  const unknown: ReadonlyArray<readonly [name: string, set: Look.Style, code: string, field: string]> = [
    ["a stroke that is a def's fill", { stroke: "hatch" }, "wrong-value", "stroke"],
    ["a text colour that is a def's fill", { color: "hatch" }, "wrong-value", "color"],
    ["a list of colours without a place in it", { fill: "categorical" }, "wrong-value", "fill"],
    ["a shape", { shape: "blob" }, "unknown-shape", "shape"],
    ["a head", { head: "fork" }, "unknown-marker", "head"],
    ["a tail", { tail: "box" }, "unknown-marker", "tail"],
    ["one effect of two", { effect: ["soft", "blurry"] }, "unknown-effect", "effect"]
  ]
  for (const [name, set, code, field] of unknown) {
    it(`are told when nothing knows them: ${name}`, () => {
      expect(places(node(set))).toEqual([[code, `/rules/0/set/${field}`]])
    })
  }

  it("come with every name there is", () => {
    const expected = (set: Look.Style) => told(node(set))[0]?.expected
    expect(expected({ shape: "blob" })).toEqual(
      expect.arrayContaining([...Record.keys(Look.standard.shapes), ...Look.NATIVE_SHAPES])
    )
    expect(expected({ head: "blob" })).toEqual(["arrow", "circle", "cross", "none"])
    expect(expected({ effect: "blob" })).toEqual(expect.arrayContaining(["soft", "shadow-sm", "grain-paper"]))
  })

  it("of the look's defs are told at the def that has them", () => {
    const wrong: NonNullable<Look.Override["defs"]> = {
      fills: {
        dots: { _tag: "Pattern", kind: "dots", size: 8, color: "nope", background: "nor" },
        fade: {
          _tag: "LinearGradient",
          angle: 0,
          stops: [{ offset: 0, color: "accent" }, { offset: 1, color: "nope" }]
        }
      },
      effects: {
        shade: { _tag: "Shadow", dx: 0, dy: 1, blur: 1, color: "nope" },
        paper: { _tag: "Grain", amount: 0.1, color: "nope" },
        cut: { _tag: "Sticker", width: 2, color: "nope", shadow: { dx: 0, dy: 1, blur: 1, color: "nor" } }
      }
    }
    const at = Array.map(places({ defs: wrong }), ([code, place]) => `${code} ${place}`)
    expect(Array.sort(at, Order.String)).toEqual([
      "wrong-value /defs/effects/cut/color",
      "wrong-value /defs/effects/cut/shadow/color",
      "wrong-value /defs/effects/paper/color",
      "wrong-value /defs/effects/shade/color",
      "wrong-value /defs/fills/dots/background",
      "wrong-value /defs/fills/dots/color",
      "wrong-value /defs/fills/fade/stops/1/color"
    ])
  })
})

describe("a type's refinements", () => {
  it("are told at the type, their rules counted from its own first, and what the base has is told once", () => {
    const found = places({
      metrics: { minText: 9 },
      rules: [Look.rule({ role: "node" }, { shape: "blob" }), Look.rule({ role: "node" }, { shape: "box" })],
      types: {
        gantt: {
          rules: [Look.rule({ role: "node" }, { shape: "box" }), Look.rule({ role: "edge" }, { head: "fork" })]
        },
        pie: { name: "nothing wrong" }
      }
    })
    expect(found).toEqual([
      ["small-text", "/metrics/minText"],
      ["unknown-shape", "/rules/0/set/shape"],
      ["unknown-marker", "/types/gantt/rules/1/set/head"]
    ])
  })
})

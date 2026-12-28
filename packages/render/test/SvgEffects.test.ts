/**
 * What a mark's or a group's effects draw: each filter read back as what it computes, from the words `source` (what is
 * drawn) outwards, whatever its steps are called; and how far past the drawn box each may draw.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { Node } from "./svgText.ts"
import {
  colourOf,
  drawn,
  holding,
  inside,
  named,
  path,
  rect,
  sceneOf,
  tagged,
  written,
  writtenMark
} from "./svgText.ts"

/** What a filter computes, as nested calls: the last step's result, each input written out in its place. */
const computed = (root: Node, filter: Node): string => {
  const steps = inside(filter)
  const at = (i: number, name: string | undefined): string => {
    if (name === "SourceGraphic" || (name === undefined && i === 0)) return "source"
    // An input goes by the latest step before this one with its name; one with no name is the step before.
    const before = Array.take(steps, i)
    const from = name === undefined
      ? Option.some(i - 1)
      : Array.findLastIndex(before, (s) => s.attributes["result"] === name)
    return Option.match(from, { onNone: () => `missing ${name}`, onSome: step })
  }
  const step = (i: number): string => {
    const s = steps[i]
    if (s === undefined) return "nothing"
    const a = s.attributes
    const from = at(i, a["in"])
    const [func] = inside(s)
    const f = func?.attributes ?? {}
    const calls: Record<string, () => string> = {
      feMerge: () => `over(${Array.join(Array.map(inside(s), (n) => at(i, n.attributes["in"])), ", ")})`,
      feComposite: () => `${a["operator"]}(${from}, ${at(i, a["in2"])})`,
      feBlend: () => `${a["mode"]}(${from}, ${at(i, a["in2"])})`,
      feFlood: () =>
        `flood ${String.replace(colourOf(root, s, "flood-color") ?? "", /^var\(--ed-(.*)\)$/, "$1")} ${
          a["flood-opacity"] ?? 1
        }`,
      feMorphology: () => `${a["operator"]} ${a["radius"]}(${from})`,
      feGaussianBlur: () => `blur ${a["stdDeviation"]}(${from})`,
      feOffset: () => `move ${a["dx"]} ${a["dy"]}(${from})`,
      feColorMatrix: () => `${a["type"]} ${a["values"]}(${from})`,
      feComponentTransfer: () => `${func?.name} ${f["tableValues"] ?? `${f["slope"]}x+${f["intercept"]}`}(${from})`,
      feTurbulence: () => `noise ${a["baseFrequency"]} ${a["seed"] ?? "-"}`
    }
    return calls[s.name]?.() ?? `unknown ${s.name}`
  }
  return step(steps.length - 1)
}

/** The filter around a box 60 × 40 with these effects, and what it computes; none when nothing filters it. */
const filterOf = (effects: ReadonlyArray<Scene.EffectDef>, mark: Scene.Mark = rect()) => {
  const names = Array.map(effects, (_, i) => `e${i}`)
  const { own, root } = writtenMark({ ...mark, paint: { ...mark.paint, effect: names } }, {
    defs: { effects: Record.fromEntries(Array.map(effects, (e, i) => [`e${i}`, e])) }
  })
  const [filter] = tagged(root, "filter")
  if (filter === undefined) return undefined
  expect(named(root, holding(root, own), "filter")).toBe(filter)
  return { computed: computed(root, filter), attributes: filter.attributes }
}

const shadow: Scene.Shadow = { _tag: "Shadow", dx: 2, dy: -6, blur: 3, color: "ink" }

describe("what an effect draws", () => {
  const cases: ReadonlyArray<readonly [string, Scene.EffectDef, string]> = [
    [
      "a shadow, moved and blurred under what casts it",
      shadow,
      "over(in(flood ink 1, move 2 -6(blur 3(source))), source)"
    ],
    [
      "a shadow grown before it is blurred, as clear as given",
      { ...shadow, spread: 0.5, opacity: 0.4 },
      "over(in(flood ink 0.4, move 2 -6(blur 3(dilate 0.5(source)))), source)"
    ],
    ["a crisp shadow", { ...shadow, blur: 0, dx: 0 }, "over(in(flood ink 1, move 0 -6(source)), source)"],
    ["a shadow only to the side", { ...shadow, blur: 0, dy: 0 }, "over(in(flood ink 1, move 2 0(source)), source)"],
    ["a shadow straight under", { ...shadow, dx: 0, dy: 0 }, "over(in(flood ink 1, blur 3(source)), source)"],
    [
      "a sticker's outline under what it is cut around",
      { _tag: "Sticker", width: 4, color: "paper" },
      "over(in(flood paper 1, dilate 4(source)), source)"
    ],
    [
      "a sticker's outline of less than a px",
      { _tag: "Sticker", width: 0.5, color: "paper" },
      "over(in(flood paper 1, dilate 0.5(source)), source)"
    ],
    [
      "a sticker with the shadow its outline casts, lowest",
      { _tag: "Sticker", width: 4, color: "paper", shadow: { dx: 1, dy: 2, blur: 0, color: "ink", opacity: 0.3 } },
      "over(in(flood ink 0.3, move 1 2(in(flood paper 1, dilate 4(source)))), in(flood paper 1, dilate 4(source)), source)"
    ],
    [
      "a sticker with no outline but a shadow, which what is drawn casts",
      { _tag: "Sticker", width: 0, color: "paper", shadow: { dx: 1, dy: 2, blur: 0, color: "ink" } },
      "over(in(flood ink 1, move 1 2(source)), source)"
    ],
    [
      "a glow around it",
      { _tag: "Glow", blur: 5, color: "ink", opacity: 0.7 },
      "over(in(flood ink 0.7, blur 5(source)), source)"
    ],
    [
      "a glow of less than a px",
      { _tag: "Glow", blur: 0.5, color: "ink" },
      "over(in(flood ink 1, blur 0.5(source)), source)"
    ],
    ["a glow with no spread", { _tag: "Glow", blur: 0, color: "ink" }, "over(in(flood ink 1, source), source)"],
    [
      "a glow inside its edge: what it is not, blurred in, and over it",
      { _tag: "Glow", blur: 5, color: "ink", inner: true },
      "over(source, in(flood ink 1, in(blur 5(feFuncA 1 0(source)), source)))"
    ],
    ["a blur", { _tag: "Blur", radius: 2.5 }, "blur 2.5(source)"],
    // 0.65 of a speck a px at size 1.
    [
      "specks of a colour, where the noise runs high",
      { _tag: "Grain", amount: 0.3, color: "ink", size: 2, seed: 7 },
      "over(source, in(in(flood ink 1, feFuncA 0 0 0.3(noise 0.325 7)), source))"
    ],
    [
      "film's grain, mixed over it as soft light",
      { _tag: "Grain", amount: 0.3 },
      "soft-light(in(feFuncA 0x+0.3(noise 0.65 -), source), source)"
    ],
    [
      "film's grain in grey",
      { _tag: "Grain", amount: 0.3, monochrome: true },
      "soft-light(in(feFuncA 0x+0.3(saturate 0(noise 0.65 -)), source), source)"
    ],
    [
      "specks of a colour, which grey does not change",
      { _tag: "Grain", amount: 0.3, monochrome: true, color: "ink" },
      "over(source, in(in(flood ink 1, feFuncA 0 0 0.3(noise 0.65 -)), source))"
    ]
  ]
  for (const [what, effect, expected] of cases) {
    it(`is ${what}`, () => {
      expect(filterOf([effect])?.computed).toBe(expected)
    })
  }

  const nothing: ReadonlyArray<readonly [string, Scene.EffectDef]> = [
    ["a blur of no radius", { _tag: "Blur", radius: 0 }],
    ["grain of no strength", { _tag: "Grain", amount: 0 }],
    ["a sticker with neither outline nor shadow", { _tag: "Sticker", width: 0, color: "ink" }]
  ]
  for (const [what, effect] of nothing) {
    it(`is nothing for ${what}, and no filter`, () => {
      expect(filterOf([effect])).toBeUndefined()
    })
  }

  it("is drawn by the next effect in its turn", () => {
    const soft: Scene.EffectDef = { _tag: "Blur", radius: 2 }
    const hard: Scene.EffectDef = { ...shadow, blur: 0 }
    expect(filterOf([soft, hard])?.computed).toBe("over(in(flood ink 1, move 2 -6(blur 2(source))), blur 2(source))")
    expect(filterOf([hard, soft])?.computed).toBe("blur 2(over(in(flood ink 1, move 2 -6(source)), source))")
    // One that draws nothing hands on what it was given.
    expect(filterOf([soft, { _tag: "Blur", radius: 0 }, hard])?.computed).toBe(filterOf([soft, hard])?.computed)
  })

  it("leaves out an effect the drawing does not define", () => {
    const { root } = writtenMark(rect({ paint: { effect: ["gone", "toString"] } }), {
      defs: { effects: { soft: { _tag: "Blur", radius: 1 } } }
    })
    expect(tagged(root, "filter")).toEqual([])
  })

  it("is mixed in the colours it is given in, not in linear light", () => {
    expect(filterOf([shadow])?.attributes["color-interpolation-filters"]).toBe("sRGB")
  })
})

describe("how far an effect may draw", () => {
  // In shares of the box, 60 × 40, each rounded up to a hundredth: the effects' own reach, half the line and a px more.
  const cases: ReadonlyArray<readonly [string, ReadonlyArray<Scene.EffectDef>, number | undefined, number]> = [
    ["a blur: three of its sigmas", [{ _tag: "Blur", radius: 3 }], undefined, 10],
    ["a blur of a mark with a line 4 px wide", [{ _tag: "Blur", radius: 3 }], 4, 12],
    ["a shadow: its blur, its spread and the farther of its moves", [{ ...shadow, spread: 1 }], undefined, 17],
    ["a shadow far to the left", [{ ...shadow, dx: -20 }], undefined, 30],
    ["a glow", [{ _tag: "Glow", blur: 5, color: "ink" }], undefined, 16],
    ["a sticker", [{ _tag: "Sticker", width: 4, color: "ink" }], undefined, 5],
    ["a sticker and the shadow of its outline", [{ _tag: "Sticker", width: 4, color: "ink", shadow }], undefined, 20],
    ["grain: no farther", [{ _tag: "Grain", amount: 0.5 }], undefined, 1],
    ["two in a row: both", [{ _tag: "Blur", radius: 3 }, { _tag: "Blur", radius: 2 }], undefined, 16]
  ]
  const up = (share: number) => Math.ceil(share * 100) / 100
  for (const [what, effects, strokeWidth, px] of cases) {
    it(`is that of ${what}`, () => {
      const mark = rect({ paint: strokeWidth === undefined ? {} : { stroke: "ink", strokeWidth } })
      const { height, width, x, y } = filterOf(effects, mark)?.attributes ?? {}
      const across = up(px / 60)
      const down = up(px / 40)
      expect([Number(x), Number(y)]).toEqual([-across, -down])
      expect(Number(width)).toBeCloseTo(1 + 2 * across, 6)
      expect(Number(height)).toBeCloseTo(1 + 2 * down, 6)
    })
  }

  it("is told in px for a line with no width, where a share of its box is nothing", () => {
    const upright = path(Scene.cubicOutline([{ points: [10, 20, 10, 40, 10, 60, 10, 80], closed: false }]), {
      paint: { stroke: "ink", strokeWidth: 4 }
    })
    // Three px of blur, two of the line, one more: 6 px around (10, 20)–(10, 80).
    expect(filterOf([{ _tag: "Blur", radius: 1 }], upright)?.attributes).toMatchObject({
      filterUnits: "userSpaceOnUse",
      x: "4",
      y: "14",
      width: "12",
      height: "72"
    })
  })

  it("is half a px more for a line of no width given, which is one px wide", () => {
    // Nine px of blur, half a px of line, one more: 10.5 of 60 is 0.175, and of 40 is 0.2625.
    const { x, y } = filterOf([{ _tag: "Blur", radius: 3 }], rect({ paint: { stroke: "ink" } }))?.attributes ?? {}
    expect([x, y]).toEqual(["-0.18", "-0.27"])
  })

  it("is told in shares of a box down to a px high, and in px for one lower", () => {
    const blurred = (height: number) => filterOf([{ _tag: "Blur", radius: 3 }], rect({ height }))?.attributes ?? {}
    // Ten px of a box one px high are ten times all of it.
    expect([blurred(1)["filterUnits"], blurred(1)["y"], blurred(1)["height"]]).toEqual([undefined, "-10", "21"])
    expect(blurred(0.5)).toMatchObject({ filterUnits: "userSpaceOnUse", x: "1", y: "13", width: "80", height: "20.5" })
  })

  it("is measured in a group through the group's map and the mark's own", () => {
    // Twice as wide by its group and three times as high by itself: 120 × 120.
    const mark = rect({ group: "g", transform: [1, 0, 0, 3, 0, 0] })
    const root = written(sceneOf([mark], {
      groups: [{ id: "g", effect: "soft", transform: [2, 0, 0, 1, 0, 0] }],
      defs: { effects: { soft: { _tag: "Blur", radius: 3 } } }
    }))
    const { x, y } = tagged(root, "filter")[0]?.attributes ?? {}
    // 10 px of 120 is 0.0833.
    expect([x, y]).toEqual(["-0.09", "-0.09"])
  })

  it("is measured on the mark as it is drawn, through its map", () => {
    // Three times as wide and twice as high, a box 180 × 80; 10 px of it.
    const mark = rect({ transform: [3, 0, 0, 2, 0, 0] })
    const { x, y } = filterOf([{ _tag: "Blur", radius: 3 }], mark)?.attributes ?? {}
    expect([x, y]).toEqual(["-0.06", "-0.13"])
  })
})

describe("effects and what they fall on", () => {
  const effects = { soft: { _tag: "Blur", radius: 3 } } as const

  it("share one filter between marks of one size, wherever these are", () => {
    const paint = { effect: "soft" }
    const marks = [rect({ paint }), rect({ id: "far", x: 90, y: 70, paint }), rect({ id: "wide", width: 80, paint })]
    const root = written(sceneOf(marks, { defs: { effects } }))
    const filters = Array.map(["box", "far", "wide"], (id) => holding(root, drawn(root, id)).attributes["filter"])
    expect([tagged(root, "filter").length, filters[0] === filters[1], filters[0] === filters[2]]).toEqual([
      2,
      true,
      false
    ])
  })

  it("fall on what a mark's clip leaves, and its blend with them", () => {
    const clip: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 30, height: 30 }
    const { own, root } = writtenMark(rect({ clip, paint: { effect: "soft", blend: "screen" } }), { defs: { effects } })
    const cut = holding(root, own)
    const outer = holding(root, cut)
    expect(cut.attributes["clip-path"]).toBeDefined()
    expect([outer.attributes["style"], named(root, outer, "filter")?.name]).toEqual(["mix-blend-mode:screen", "filter"])
  })

  it("fall on all a group draws at once, outside its map and its fade", () => {
    const marks = [rect({ group: "g" }), rect({ id: "low", x: 51, y: 83, group: "g" })]
    const groups: ReadonlyArray<Scene.Group> = [{
      id: "g",
      opacity: 0.5,
      effect: "soft",
      blend: "overlay",
      transform: [2, 0, 0, 1, 0, 0]
    }]
    const root = written(sceneOf(marks, { groups, defs: { effects } }))
    const group = holding(root, drawn(root, "low"))
    const outer = holding(root, group)
    expect([group.attributes["opacity"], outer.attributes["style"]]).toEqual(["0.5", "mix-blend-mode:overlay"])
    // Both boxes, from (11, 23) to (111, 123), twice as wide: 200 × 100. Ten px of it: 0.05 and 0.1.
    expect(named(root, outer, "filter")?.attributes).toMatchObject({
      x: "-0.05",
      y: "-0.1",
      width: "1.1",
      height: "1.2"
    })
  })
})

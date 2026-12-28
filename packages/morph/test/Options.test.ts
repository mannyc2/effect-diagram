/**
 * What the options of a transition promise (`Transition.TransitionOptions`, `Morph.MorphOptions`): which marks pair,
 * how a pair moves, and how marks leave; and what is drawn twice because no blend makes it.
 */
import * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { isRect, isText, markOf, rect, resolveRgb, scene, slopeAt0, text, turnDeg } from "./fixtures.ts"

const linear = { duration: 100, curve: "linear" } as const

/** Where a scene's boxes begin, in drawing order. */
const placesOf = (s: Scene.Scene) => Array.map(s.marks, (m) => (isRect(m) ? m.x : NaN))

describe("which marks a transition pairs", () => {
  type Named = Partial<Pick<Scene.Rect, "part" | "key" | "row">> & { readonly id: string }
  const boxes = (names: ReadonlyArray<Named>, places: ReadonlyArray<number>) =>
    scene(Array.map(Array.zip(names, places), ([{ id, ...more }, x]) => rect(id, { ...more, x })))

  // By the first name each box goes to the one drawn first there, by the second to the other.
  const orders: ReadonlyArray<readonly [string, ReadonlyArray<Named>, ReadonlyArray<Named>]> = [
    [
      "its id before its part",
      [{ id: "a", part: "p" }, { id: "b", part: "q" }],
      [{ id: "a", part: "q" }, { id: "b", part: "p" }]
    ],
    [
      "its part before its key",
      [{ id: "a", part: "p", key: "k" }, { id: "b", part: "q", key: "l" }],
      [{ id: "c", part: "p", key: "l" }, { id: "d", part: "q", key: "k" }]
    ],
    [
      "its key before its row",
      [{ id: "a", key: "k", row: 1 }, { id: "b", key: "l", row: 2 }],
      [{ id: "c", key: "k", row: 2 }, { id: "d", key: "l", row: 1 }]
    ]
  ]
  for (const [name, from, to] of orders) {
    it(`goes by ${name}, unless told otherwise`, () => {
      const tr = Transition.between(boxes(from, [0, 100]), boxes(to, [200, 300]), linear)
      expect(placesOf(tr.sample(25))).toEqual([50, 150])
    })
  }

  it("goes by the row of a mark that has nothing else in common", () => {
    const tr = Transition.between(boxes([{ id: "a", row: 1 }], [0]), boxes([{ id: "b", row: 1 }], [100]), linear)
    expect(placesOf(tr.sample(50))).toEqual([50])
  })

  it("goes by the key a function gives, wherever the mark is drawn", () => {
    const tr = Transition.between(
      boxes([{ id: "old-1" }, { id: "old-2" }], [0, 100]),
      boxes([{ id: "new-2" }, { id: "new-1" }], [200, 300]),
      { ...linear, match: (m) => String.takeRight(m.id, 1) }
    )
    expect(placesOf(tr.sample(25))).toEqual([125, 75])
  })

  it("splits a whole into its pieces, each named by its part", () => {
    const tr = Transition.between(
      boxes([{ id: "a", part: "card" }], [0]),
      boxes([{ id: "b", part: "left" }, { id: "c", part: "right" }], [10, 60]),
      { ...linear, splits: [{ whole: "card", pieces: ["left", "right"] }] }
    )
    expect(placesOf(tr.sample(50))).toEqual([5, 30])
  })

  it("brings each of several pieces from its own place into their whole", () => {
    const tr = Transition.between(
      boxes([{ id: "left" }, { id: "right" }], [0, 80]),
      boxes([{ id: "card" }], [40]),
      { ...linear, splits: [{ whole: "card", pieces: ["left", "right"] }] }
    )
    expect(placesOf(tr.sample(50))).toEqual([20, 60])
  })
})

describe("how a pair moves", () => {
  const small = scene([rect("r", { x: 0, width: 20, height: 20 })], { width: 100, height: 80 })
  const large = scene([rect("r", { x: 100, width: 60, height: 40 })], { width: 200, height: 160 })

  it("draws a mark with what its ends say of it and nothing more", () => {
    const { marks } = Transition.between(small, large, linear).sample(50)
    expect(marks).toStrictEqual([rect("r", { x: 50, width: 40, height: 30 })])
  })

  it("grows the canvas with its marks", () => {
    const { height, width } = Transition.between(small, large, linear).sample(25)
    expect([width, height]).toEqual([125, 100])
  })

  it("starts at the speed its spring is given", () => {
    const spring = { frequency: 2, damping: 0.5, velocity: 3 }
    const tr = Transition.between(small, large, { duration: 400, spring })
    // Three times the way, 100 px, in a second.
    const placeAt = (ms: number) => placesOf(tr.sample(ms))[0] ?? NaN
    expect(slopeAt0(placeAt, 0.01)).toBeCloseTo(0.3, 6)
  })

  const c10 = Math.cos(Math.PI / 18)
  const ways: ReadonlyArray<readonly [string, Transition.TransitionOptions, Scene.Matrix]> = [
    ["the short way round unless told otherwise", {}, [-1, 0, 0, -1, 0, 0]],
    // As a matrix reads, 190° is −170°, so the angle half way is none.
    ["by its angles as they are read when literal", { rotation: "literal" }, [1, 0, 0, 1, 0, 0]],
    ["entry by entry as a matrix", { transform: "matrix" }, [-c10, 0, 0, -c10, 0, 0]]
  ]
  for (const [name, options, want] of ways) {
    it(`turns a mark from 170° to 190° ${name}`, () => {
      const turned = (degrees: number) => scene([rect("r", { transform: turnDeg(degrees) })])
      const mid = Transition.between(turned(170), turned(190), { ...linear, ...options }).sample(50)
      expect(markOf(mid, "r")?.transform).toEqual(Array.map(want, (entry) => expect.closeTo(entry, 6)))
    })
  }

  const halfWay = (space: "oklch-shorter" | "oklch-longer") => {
    const filled = (fill: string) => scene([rect("r", { paint: { fill } })])
    const mid = Transition.between(filled("#ff0000"), filled("#0000ff"), { ...linear, space }).sample(50)
    return resolveRgb(mid, markOf(mid, "r")?.paint?.fill) ?? [0, 0, 0]
  }

  it("takes a colour from red to blue the shorter way, through magenta", () => {
    const [red, green, blue] = halfWay("oklch-shorter")
    expect(Math.min(red, blue)).toBeGreaterThan(green)
  })

  it("takes a colour from red to blue the longer way, through green", () => {
    const [red, green, blue] = halfWay("oklch-longer")
    expect(green).toBeGreaterThan(Math.max(red, blue))
  })
})

describe("marks that no blend turns into one another are drawn as two", () => {
  const defs: NonNullable<Scene.Scene["defs"]> = {
    fills: {
      across: {
        _tag: "LinearGradient",
        angle: 90,
        stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }]
      }
    },
    effects: { glow: { _tag: "Shadow", dx: 0, dy: 1, blur: 2, color: "#000000" } }
  }
  const quarter = (from: Scene.Mark, to: Scene.Mark) =>
    Transition.between(scene([from], { defs }), scene([to], { defs }), linear).sample(25).marks

  it("a colour and a gradient", () => {
    const marks = quarter(rect("r", { paint: { fill: "#ff0000" } }), rect("r", { paint: { fill: "across" } }))
    expect(Array.map(marks, (m) => m.paint)).toEqual([
      { fill: "#ff0000", opacity: 0.75 },
      { fill: "across", opacity: 0.25 }
    ])
  })

  it("one clip and another, each cut to its own", () => {
    const square: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 50, height: 50 }
    const round: Scene.ClipShape = { _tag: "Ellipse", cx: 25, cy: 25, rx: 25, ry: 25 }
    const marks = quarter(rect("r", { clip: square }), rect("r", { clip: round }))
    expect(Array.map(marks, (m) => [m.clip, m.paint?.opacity])).toEqual([[square, 0.75], [round, 0.25]])
  })

  it("one text and another that has an effect as well, each in its own colour", () => {
    const marks = quarter(
      text("t", ["Ready"], { paint: { fill: "#111111" } }),
      text("t", ["Done"], { paint: { fill: "#eeeeee", effect: "glow" } })
    )
    expect(Array.map(marks, (m) => [isText(m) ? m.lines : [], m.paint])).toEqual([
      [["Ready"], { fill: "#111111", opacity: 0.75 }],
      [["Done"], { fill: "#eeeeee", effect: "glow", opacity: 0.25 }]
    ])
  })
})

it("marks leave together, however those that enter are staggered", () => {
  const three = scene([rect("a"), rect("b"), rect("c")])
  const { marks } = Transition.between(three, scene([]), { duration: 200, curve: "linear", stagger: 50 }).sample(50)
  expect(Array.map(marks, (m) => m.paint?.opacity)).toEqual([0.75, 0.75, 0.75])
})

it("groups that sit in one another are drawn as they are given", () => {
  const looped = (x: number) =>
    scene([rect("r", { x, group: "a" })], { groups: [{ id: "a", parent: "b" }, { id: "b", parent: "a" }] })
  const tr = Transition.between(looped(0), looped(40), linear)
  expect(placesOf(tr.sample(50))).toEqual([20])
  for (const frame of [tr.sample(50), Transition.reduced(tr).sample(50)]) {
    expect(Array.map(frame.groups ?? [], (g) => [g.id, g.parent])).toEqual([["a", "b"], ["b", "a"]])
  }
})

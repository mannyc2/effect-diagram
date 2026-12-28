/**
 * What each of `Visual`'s leaves draws, and how large it is: shapes, lines, words, pictures, icons, a mark for each datum
 * and scenes brought in. Words are 8 px a character on lines 16 px high.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { font, isPath, isText, measure } from "./fixtures.ts"
import { bends, box, boxes, corners, draw, tidy } from "./visuals.ts"

/** The one mark a leaf draws, and the drawing's size. */
const drawn = (v: Visual.Visual, limits?: { readonly width?: number; readonly height?: number }) =>
  Effect.map(draw(v, limits), (scene) => {
    expect(scene.marks.length).toBe(1)
    return { mark: Array.getUnsafe(scene.marks, 0), size: [tidy(scene.width), tidy(scene.height)] }
  })

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]

type Shape = readonly [name: string, make: (options: Visual.ShapePaintOptions) => Visual.Visual]
const closed: ReadonlyArray<Shape> = [
  ["a rectangle", (o) => Visual.rect({ ...o, width: 20, height: 10 })],
  ["a circle", (o) => Visual.circle({ ...o, radius: 5 })],
  ["an ellipse", (o) => Visual.ellipse({ ...o, rx: 10, ry: 5 })],
  ["a path", (o) => Visual.path(Scene.polyline(square, { closed: true }), o)],
  ["a polygon", (o) => Visual.polygon(square, o)]
]
const line: Shape = ["a line", (o) => Visual.line({ x: 0, y: 0 }, { x: 10, y: 0 }, o)]

describe("a shape's paint", () => {
  const paint = {
    fill: "accent",
    stroke: "strong",
    strokeWidth: 3,
    strokeScaling: "fixed",
    dash: [4, 2],
    opacity: 0.5,
    effect: "shadow-sm",
    blend: "multiply"
  } as const

  for (const [name, make] of closed) {
    it.effect(`${name} told neither fill nor stroke is a node on the look's surface with its border`, () =>
      Effect.gen(function*() {
        const { mark } = yield* drawn(make({}))
        expect([mark.role, mark.paint]).toEqual(["node", { fill: "surface", stroke: "border", strokeWidth: 2 }])
      }))

    it.effect(`${name} told one of them has that alone`, () =>
      Effect.gen(function*() {
        expect((yield* drawn(make({ fill: "accent" }))).mark.paint).toEqual({ fill: "accent" })
        expect((yield* drawn(make({ stroke: "accent" }))).mark.paint).toEqual({ stroke: "accent" })
      }))
  }

  for (const [name, make] of [...closed, line]) {
    it.effect(`${name} keeps every paint it is told, its role and its words for who can't see it`, () =>
      Effect.gen(function*() {
        const { mark } = yield* drawn(make({ ...paint, role: "decoration", ariaLabel: "a shape" }))
        expect([mark.paint, mark.role, mark.label]).toEqual([paint, "decoration", "a shape"])
      }))
  }

  it.effect("a line told nothing is an edge in the look's line", () =>
    Effect.gen(function*() {
      const { mark } = yield* drawn(line[1]({}))
      expect([mark.role, mark.paint]).toEqual(["edge", { stroke: "edge", strokeWidth: 1 }])
    }))
})

describe("a shape's size", () => {
  it.effect("a rectangle is as large as it is told, its corners square unless told", () =>
    Effect.gen(function*() {
      const plain = yield* drawn(Visual.rect({ width: 20, height: 10 }))
      expect([plain.size, plain.mark]).toMatchObject([[20, 10], { x: 0, y: 0, width: 20, height: 10, radius: 0 }])
      expect((yield* drawn(Visual.rect({ width: 20, height: 10, radius: 4 }))).mark).toMatchObject({ radius: 4 })
    }))

  it.effect("a rectangle told only its least size has that, and one told nothing none", () =>
    Effect.gen(function*() {
      expect((yield* drawn(Visual.rect({ minWidth: 12, minHeight: 7 }))).size).toEqual([12, 7])
      expect((yield* drawn(Visual.rect({}))).size).toEqual([0, 0])
    }))

  it.effect("a circle is two radii across, an ellipse two of each", () =>
    Effect.gen(function*() {
      const circle = yield* drawn(Visual.circle({ radius: 5 }))
      expect([circle.size, circle.mark]).toMatchObject([[10, 10], { cx: 5, cy: 5, rx: 5, ry: 5 }])
      const ellipse = yield* drawn(Visual.ellipse({ rx: 10, ry: 4 }))
      expect([ellipse.size, ellipse.mark]).toMatchObject([[20, 8], { cx: 10, cy: 4, rx: 10, ry: 4 }])
    }))

  it.effect("a radius under nothing is none", () =>
    Effect.gen(function*() {
      expect((yield* drawn(Visual.circle({ radius: -5 }))).size).toEqual([0, 0])
      expect((yield* drawn(Visual.ellipse({ rx: -5, ry: 3 }))).size).toEqual([0, 6])
    }))

  const outlines: ReadonlyArray<readonly [string, Visual.Visual, ReadonlyArray<number>, ReadonlyArray<object>]> = [
    // From (30, 20) up to (50, 5): 20 wide and 15 high, its box starting at (30, 5).
    ["a line", Visual.line({ x: 30, y: 20 }, { x: 50, y: 5 }), [20, 15], [[0, 15], [20, 0]]],
    ["a line drawn backwards", Visual.line({ x: 50, y: 5 }, { x: 30, y: 20 }), [20, 15], [[20, 0], [0, 15]]],
    ["a level line", Visual.line({ x: 0, y: 7 }, { x: 10, y: 7 }), [10, 0], [[0, 0], [10, 0]]],
    ["a path", Visual.path(Scene.polyline([{ x: -5, y: 2 }, { x: 5, y: 12 }])), [10, 10], [[0, 0], [10, 10]]],
    [
      "a polygon",
      Visual.polygon([{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 20 }]),
      [20, 10],
      [[0, 0], [20, 0], [20, 10]]
    ]
  ]
  for (const [name, visual, size, at] of outlines) {
    it.effect(`${name} is as large as its points span, and is drawn from the corner of that`, () =>
      Effect.gen(function*() {
        const one = yield* drawn(visual)
        expect([one.size, bends(one.mark)]).toEqual([size, at])
      }))
  }

  it.effect("a polygon runs back to its start, and a line doesn't", () =>
    Effect.gen(function*() {
      const runs = (v: Visual.Visual) =>
        Effect.map(drawn(v), ({ mark }) => (isPath(mark) ? Array.map(mark.outline.contours, (c) => c.closed) : []))
      expect(yield* runs(Visual.polygon(square))).toEqual([true])
      expect(yield* runs(Visual.line({ x: 0, y: 0 }, { x: 10, y: 0 }))).toEqual([false])
    }))

  it.effect("a polygon of no points has no size", () =>
    Effect.gen(function*() {
      expect((yield* drawn(Visual.polygon([]))).size).toEqual([0, 0])
    }))

  it.effect("nothing draws no mark at no size", () =>
    Effect.gen(function*() {
      const scene = yield* draw(Visual.empty)
      expect([scene.width, scene.height, scene.marks]).toEqual([0, 0, []])
    }))

  it.effect("a leaf wider or higher than the drawing may be is cut to that", () =>
    Effect.gen(function*() {
      const limits = { width: 30, height: 20 }
      expect((yield* drawn(Visual.rect({ width: 50, height: 10 }), limits)).size).toEqual([30, 10])
      expect((yield* drawn(Visual.image("a.png", { width: 10, height: 50 }), limits)).size).toEqual([10, 20])
      expect((yield* drawn(Visual.icon("star", { size: 25 }), limits)).mark).toMatchObject({ size: 20 })
    }))
})

describe("words", () => {
  it.effect("are 8 px a character and 16 px a line, standing on the line's foot", () =>
    Effect.gen(function*() {
      const { mark, size } = yield* drawn(Visual.text("abc"))
      expect(size).toEqual([24, 16])
      expect(mark).toMatchObject({
        role: "label",
        x: 0,
        y: 16,
        lines: ["abc"],
        widths: [24],
        anchor: "start",
        paint: { fill: "text" }
      })
    }))

  it.effect("keep the paint and the role they are told", () =>
    Effect.gen(function*() {
      const { mark } = yield* drawn(Visual.text("abc", { fill: "accent", opacity: 0.5, role: "title" }))
      expect([mark.role, mark.paint]).toEqual(["title", { fill: "accent", opacity: 0.5 }])
    }))

  // Wrapped at 32 they are two lines, 32 and 16 wide.
  const ends = [["start", 0], ["middle", 16], ["end", 32]] as const
  for (const [align, x] of ends) {
    it.effect(`hang from the ${align} of their box when told so`, () =>
      Effect.gen(function*() {
        const one = yield* drawn(Visual.text("aaaa bb", { maxWidth: 32, align }))
        expect([one.size, one.mark]).toMatchObject([[32, 32], { x, y: 16, anchor: align, lines: ["aaaa", "bb"] }])
      }))
  }

  const linesOf = (v: Visual.Visual, width: number) =>
    Effect.map(draw(v, { width }), (scene) => Array.flatMap(scene.marks, (m) => (isText(m) ? m.lines : [])))

  it.effect("wrap at the width the drawing may be, less the room around them", () =>
    Effect.gen(function*() {
      // Five characters are 40 px wide, and four 32.
      expect(yield* linesOf(Visual.text("aa bb"), 40)).toEqual(["aa bb"])
      expect(yield* linesOf(Visual.text("aa bb"), 39)).toEqual(["aa", "bb"])
      expect(yield* linesOf(Visual.pad(Visual.text("aa bb"), { left: 10, right: 5 }), 55)).toEqual(["aa bb"])
      expect(yield* linesOf(Visual.pad(Visual.text("aa bb"), { left: 10, right: 5 }), 54)).toEqual(["aa", "bb"])
    }))

  it.effect("wrap at the width of the row, column or canvas they are in", () =>
    Effect.gen(function*() {
      const words = Visual.text("aa bb")
      for (const width of [40, 39]) {
        const lines = width === 40 ? ["aa bb"] : ["aa", "bb"]
        expect(yield* linesOf(Visual.row([words], { width }), 200), "a row").toEqual(lines)
        expect(yield* linesOf(Visual.column([words], { width }), 200), "a column").toEqual(lines)
        expect(yield* linesOf(Visual.canvas([words], { width }), 200), "a canvas").toEqual(lines)
      }
    }))

  it.effect("are cut after the most lines they may take", () =>
    Effect.gen(function*() {
      const { mark, size } = yield* drawn(Visual.text("aaaa bbbb cccc", { maxWidth: 40, maxLines: 2 }))
      expect(size[1]).toBe(32)
      const lines = isText(mark) ? mark.lines : []
      expect([lines.length, lines[0], String.endsWith("…")(lines[1] ?? "")]).toEqual([2, "aaaa", true])
    }))
})

describe("the font words are set in", () => {
  const { metrics } = Look.standard
  /** The font a text is set in, in the standard look, and the height of its line. */
  const setIn = (options: Visual.TextOptions) =>
    Effect.map(Visual.compile(Visual.text("a", options), { measure, look: Look.standard }), (scene) => ({
      font: Array.flatMap(scene.marks, (m) => (isText(m) ? [m.font] : []))[0],
      height: tidy(scene.height)
    }))

  for (const step of ["caption", "body", "label", "heading", "title"] as const) {
    it.effect(`is the look's for a ${step}: its size, its weight and its line`, () =>
      Effect.gen(function*() {
        const { line, size, weight } = metrics.type[step]
        const set = yield* setIn({ size: step })
        expect([set.font, set.height]).toMatchObject([{ family: metrics.font.family, size, weight }, line])
      }))
  }

  it.effect("is the body's unless told", () =>
    Effect.gen(function*() {
      expect(yield* setIn({})).toEqual(yield* setIn({ size: "body" }))
    }))

  it.effect("takes a size in px, its line as high for it as the body's", () =>
    Effect.gen(function*() {
      const set = yield* setIn({ size: 28 })
      // The body is 14 px on a line of 20.
      expect([set.font, set.height]).toMatchObject([{ size: 28 }, 40])
    }))

  it.effect("takes a weight over the step's", () =>
    Effect.gen(function*() {
      expect((yield* setIn({ size: "title", weight: 700 })).font).toMatchObject({ size: 20, weight: 700 })
    }))

  it.effect("is the look's monospace face when told so", () =>
    Effect.gen(function*() {
      expect((yield* setIn({ font: "mono" })).font).toMatchObject({ family: metrics.mono.family, size: 14 })
    }))

  it.effect("is one of the caller's own, whole", () =>
    Effect.gen(function*() {
      const own = { ...font, weight: 600, lineHeight: 1.5 }
      expect(yield* setIn({ font: own })).toEqual({ font: own, height: 24 })
      expect((yield* setIn({ font: own, size: 20, weight: 700 })).font).toEqual({ ...own, size: 20, weight: 700 })
    }))
})

describe("a picture and an icon", () => {
  it.effect("a picture keeps what it is told, and nothing it isn't", () =>
    Effect.gen(function*() {
      const options = { alt: "a cat", fit: "cover", focus: [0.2, 0.8], radius: 4 } as const
      const full = yield* drawn(Visual.image("cat.png", { width: 40, height: 30, ...options, opacity: 0.5 }))
      expect(full.size).toEqual([40, 30])
      const plain = { _tag: "Image", role: "node", href: "cat.png", x: 0, y: 0, width: 40, height: 30 }
      expect({ ...full.mark, id: "" }).toEqual({ ...plain, id: "", ...options, paint: { opacity: 0.5 } })
      const bare = yield* drawn(Visual.image("cat.png", { width: 40, height: 30 }))
      expect({ ...bare.mark, id: "" }).toEqual({ ...plain, id: "" })
    }))

  it.effect("an icon is 20 px in the text's colour, or as told", () =>
    Effect.gen(function*() {
      const plain = yield* drawn(Visual.icon("star"))
      expect([plain.size, plain.mark]).toMatchObject([[20, 20], { name: "star", size: 20, paint: { fill: "text" } }])
      const own = yield* drawn(Visual.icon("star", { size: 12, color: "accent", opacity: 0.5 }))
      expect([own.size, own.mark]).toMatchObject([[12, 12], { size: 12, paint: { fill: "accent", opacity: 0.5 } }])
    }))
})

describe("a mark for each datum", () => {
  it.effect("is made from the datum and its place, and the leaf is as large as it is told", () =>
    Effect.gen(function*() {
      const bars = Visual.marks({
        key: "bars",
        version: 1,
        size: { width: 50, height: 40 },
        data: [7, 9],
        encode: (height, i): Scene.Mark => ({
          _tag: "Rect",
          id: `b${i}`,
          role: "node",
          x: i * 10,
          y: 0,
          width: 5,
          height
        })
      })
      // After a box 10 wide, the leaf starts at 10, and the next box at 60.
      expect(yield* boxes(Visual.row([box("a", 10, 20), bars, box("z", 10, 20)]))).toEqual({
        size: [70, 40],
        a: [0, 0, 10, 20],
        b0: [10, 0, 5, 7],
        b1: [20, 0, 5, 9],
        z: [60, 0, 10, 20]
      })
    }))
})

describe("a scene brought in", () => {
  const scene: Scene.Scene = {
    ...Scene.empty(30, 20),
    marks: [{ _tag: "Rect", id: "m", role: "node", x: 5, y: 6, width: 10, height: 10 }]
  }

  it.effect("alone is drawn as the same scene", () =>
    Effect.gen(function*() {
      expect(yield* draw(Visual.fromScene(scene))).toBe(scene)
    }))

  it.effect("draws its very marks where nothing moves them, named or not", () =>
    Effect.gen(function*() {
      const { marks } = yield* draw(Visual.zStack([Visual.fromScene(scene), box("z", 10, 10)]))
      expect(marks[0]).toBe(scene.marks[0])
      const named = yield* draw(Visual.zStack([Visual.fromScene(scene).pipe(Visual.bind(Visual.ref("s")))]))
      expect(named.marks[0]).toBe(scene.marks[0])
    }))

  it.effect("takes its size's room, its marks moved with it", () =>
    Effect.gen(function*() {
      expect(yield* corners(Visual.row([box("a", 10, 10), Visual.fromScene(scene), box("z", 10, 10)]))).toEqual({
        size: [50, 20],
        a: [0, 0],
        m: [15, 6],
        z: [40, 0]
      })
    }))

  const moved: ReadonlyArray<readonly [string, Visual.Visual, Partial<Scene.Group>]> = [
    ["an opacity", Visual.withOpacity(Visual.fromScene(scene), 0.5), { opacity: 0.5 }],
    ["an id", Visual.fromScene(scene, { id: "x" }), { id: "x" }],
    ["a pose", Visual.withPose(Visual.fromScene(scene), { rotate: 90 }), {
      pose: { rotate: 90, origin: { x: 15, y: 10 } }
    }]
  ]
  for (const [name, visual, group] of moved) {
    it.effect(`given ${name} is drawn in a group that has it`, () =>
      Effect.gen(function*() {
        const out = yield* draw(visual)
        expect(out.groups).toMatchObject([group])
        expect(Array.map(out.marks, (m) => m.group)).toEqual([out.groups?.[0]?.id])
      }))
  }
})

/** `snapshot`: a scene as text, each line of it written here by hand from what the scene's fields say. */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"

const PALETTE = {
  text: { light: "#111111", dark: "#eeeeee" },
  edge: { light: "#555555" },
  canvas: { light: "#ffffff", dark: "#000000" },
  accent: { light: "#3764cd" }
}
const font = { family: "Geist", size: 14 }

const sceneOf = (marks: ReadonlyArray<Scene.Mark>, more: Partial<Scene.Scene> = {}): Scene.Scene => ({
  ...Scene.empty(120.26, 40),
  type: "boxes",
  palette: PALETTE,
  marks,
  ...more
})
const lines = (scene: Scene.Scene) => String.split(Testing.snapshot(scene), "\n")
const BOX = { _tag: "Rect", id: "box", role: "node", x: 1.04, y: 2.06, width: 40, height: 20 } as const

describe("a scene of three marks", () => {
  const three: ReadonlyArray<Scene.Mark> = [
    { ...BOX, paint: { fill: "none", stroke: "edge", strokeWidth: 1.5 } },
    { _tag: "Text", id: "word", role: "label", x: 21, y: 15, lines: ["Hi"], widths: [14], font, anchor: "middle" },
    { _tag: "Ellipse", id: "dot", role: "node", cx: 100, cy: 20, rx: 8, ry: 5, paint: { fill: "#ff0000" } }
  ]

  it("is its type and size, the colours it uses by name, then a line a mark in the order drawn", () => {
    expect(lines(sceneOf(three))).toEqual([
      "boxes 120.3x40",
      "canvas #ffffff #000000",
      "edge #555555",
      "text #111111 #eeeeee",
      "box Rect 1 2.1 40 20 fill=none stroke=edge strokeWidth=1.5",
      "word Text 21 15 middle \"Hi\" widths=14 font=14/400 \"Geist\" fill=text",
      "dot Ellipse 100 20 8 5 fill=#ff0000"
    ])
  })

  it("says the scale it is drawn at where that is not 1", () => {
    const { fit } = Scene.empty(1, 1)
    expect(lines(sceneOf([], { fit: { ...fit, scale: 0.756 } }))[0]).toBe("boxes 120.3x40 scale 0.76")
  })

  it("is the same where only what no one sees differs", () => {
    const quiet = Array.map(three, (m): Scene.Mark => ({
      ...m,
      part: "nodes/a",
      row: 3,
      key: "k",
      class: "c",
      layer: "over",
      label: "a box",
      paint: { ...m.paint, opacity: 1, blend: "normal", head: "arrow" }
    }))
    const more = {
      title: "T",
      description: "D",
      points: { a: { x: 1, y: 1 } },
      engine: "e",
      look: "l",
      provisional: true
    }
    expect(Testing.snapshot(sceneOf(quiet, more))).toBe(Testing.snapshot(sceneOf(three)))
  })

  it("is another where two marks are drawn the other way round", () => {
    const [a, b, c] = three
    if (a === undefined || b === undefined || c === undefined) throw new Error("three marks")
    expect(Array.drop(lines(sceneOf([c, a, b])), 4)).toEqual(
      Array.map([6, 4, 5], (i) => lines(sceneOf(three))[i])
    )
  })
})

/** The last line of a scene of one mark. */
const lineOf = (mark: Scene.Mark, more?: Partial<Scene.Scene>) => lines(sceneOf([mark], more)).at(-1)

describe("a mark's line", () => {
  const contour = (closed: boolean) => ({ points: [0, 0.5, 1, 0, 2, 0, 3, 4.25], closed })
  const path = (fillRule: "nonzero" | "evenodd", ...contours: ReadonlyArray<Scene.Contour>): Scene.Mark => ({
    _tag: "Path",
    id: "p",
    role: "edge",
    outline: { contours, fillRule }
  })
  const image = (more: Partial<Scene.Image>): Scene.Mark => ({
    _tag: "Image",
    id: "i",
    role: "node",
    x: 1,
    y: 2,
    width: 30,
    height: 10,
    href: "a.png",
    ...more
  })
  const text = (more: Partial<Scene.Text>): Scene.Mark => ({
    _tag: "Text",
    id: "t",
    role: "label",
    x: 1,
    y: 2,
    lines: ["a"],
    widths: [7],
    font,
    anchor: "start",
    ...more
  })
  // An address over 64 characters is cut to its first 48, and says how long it is: here "0123456789" seven times.
  const long = String.repeat(7)("0123456789")
  const start = "012345678901234567890123456789012345678901234567"
  const marks: ReadonlyArray<readonly [string, Scene.Mark, string]> = [
    ["a rounded box", { ...BOX, radius: 4.26 }, "box Rect 1 2.1 40 20 r4.3 fill=none"],
    ["a box rounder than its height allows", { ...BOX, radius: 90 }, "box Rect 1 2.1 40 20 r10 fill=none"],
    ["a box rounder than its width allows", { ...BOX, width: 6, radius: 90 }, "box Rect 1 2.1 6 20 r3 fill=none"],
    ["a box with square corners", { ...BOX, radius: 0 }, "box Rect 1 2.1 40 20 fill=none"],
    ["an open line", path("nonzero", contour(false)), "p Path 0 0.5 1 0 2 0 3 4.3 fill=none"],
    [
      "a shape of two contours",
      path("evenodd", contour(true), contour(false)),
      "p Path 0 0.5 1 0 2 0 3 4.3 z 0 0.5 1 0 2 0 3 4.3 evenodd fill=none"
    ],
    [
      "an icon, with no colour where the scene names none for small words",
      { _tag: "Icon", id: "c", role: "decoration", x: 3, y: 4, size: 16, name: "db" },
      "c Icon 3 4 16 db"
    ],
    ["a picture", image({}), "i Image 1 2 30 10 cover \"a.png\" fill=none"],
    [
      "a picture with corners, a fit and a middle",
      image({ radius: 3, fit: "contain", focus: [0.257, 1] }),
      "i Image 1 2 30 10 r3 contain focus=0.26 1 \"a.png\" fill=none"
    ],
    ["a picture's long address", image({ href: long }), `i Image 1 2 30 10 cover "${start}…70" fill=none`],
    [
      "a picture's address of 64 characters",
      image({ href: String.slice(0, 64)(long) }),
      `i Image 1 2 30 10 cover "${String.slice(0, 64)(long)}" fill=none`
    ],
    [
      "words of two lines, with what must be escaped in them",
      text({ lines: ["a \"b\"", "c\\d"], widths: [21, -1], font: { ...font, lineHeight: 1.5 } }),
      "t Text 1 2 start \"a \\\"b\\\"\\nc\\\\d\" widths=21 0 font=14/400 leading=21 \"Geist\" fill=text"
    ],
    [
      "words with no width, bold and slanted",
      text({ widths: [0], anchor: "end", font: { ...font, weight: 600, style: "italic" } }),
      "t Text 1 2 end \"a\" font=14/600/italic \"Geist\" fill=text"
    ]
  ]
  for (const [name, mark, line] of marks) {
    it(`says ${name}`, () => {
      expect(lineOf(mark)).toBe(line)
    })
  }

  it("says an icon in the colour of small words where the scene has it", () => {
    const icon: Scene.Mark = { _tag: "Icon", id: "c", role: "decoration", x: 3, y: 4, size: 16, name: "db" }
    const palette = { ...PALETTE, text2: { light: "#777777" } }
    expect(Array.drop(lines(sceneOf([icon], { palette })), 1)).toEqual([
      "canvas #ffffff #000000",
      "text2 #777777",
      "c Icon 3 4 16 db fill=text2"
    ])
  })

  const paints: ReadonlyArray<readonly [string, Partial<Scene.Rect>, string]> = [
    [
      "a line is 1 px wide unless it says otherwise",
      { paint: { stroke: "edge" } },
      "fill=none stroke=edge strokeWidth=1"
    ],
    ["a line of no colour is no line", { paint: { stroke: "none", strokeWidth: 3 } }, "fill=none"],
    [
      "a dash, where it starts and its ends",
      { paint: { stroke: "edge", dash: [5, 4.126], dashOffset: 2, cap: "round" } },
      "fill=none stroke=edge strokeWidth=1 dash=5 4.13 dashOffset=2 cap=round"
    ],
    ["no dash is none", { paint: { fill: "accent", dash: [] } }, "fill=accent"],
    ["how much of it shows", { paint: { fill: "accent", opacity: 0.255 } }, "fill=accent opacity=0.26"],
    ["its map", { transform: [1, 0, 0, 2, 5.126, 0] }, "fill=none transform=1 0 0 2 5.13 0"],
    [
      "a rounded box it is cut to",
      { clip: { _tag: "Rect", x: 1, y: 2, width: 3, height: 4, radius: 1.5 } },
      "fill=none clip=rect 1 2 3 4 r1.5"
    ],
    ["a box it is cut to", { clip: { _tag: "Rect", x: 1, y: 2, width: 3, height: 4 } }, "fill=none clip=rect 1 2 3 4"],
    [
      "an ellipse it is cut to",
      { clip: { _tag: "Ellipse", cx: 1, cy: 2, rx: 3, ry: 4 } },
      "fill=none clip=ellipse 1 2 3 4"
    ],
    [
      "a shape it is cut to",
      { clip: { _tag: "Outline", outline: { contours: [contour(true), contour(false)], fillRule: "evenodd" } } },
      "fill=none clip=outline 0 0.5 1 0 2 0 3 4.3 z 0 0.5 1 0 2 0 3 4.3 evenodd"
    ],
    [
      "its effects, how it mixes, its group and its link",
      { paint: { effect: ["lift", "soft"], blend: "multiply" }, group: "g", link: "https://a.b" },
      "fill=none effect=lift,soft blend=multiply group=g link=https://a.b"
    ]
  ]
  for (const [name, more, rest] of paints) {
    it(`says ${name}`, () => {
      expect(lineOf({ ...BOX, ...more })).toBe(`box Rect 1 2.1 40 20 ${rest}`)
    })
  }

  it("leaves out a default colour the scene has not", () => {
    expect(lineOf(text({}), { palette: {} })).toBe("t Text 1 2 start \"a\" widths=7 font=14/400 \"Geist\"")
  })
})

describe("what stands before the marks", () => {
  const shade = { _tag: "Shadow", dx: 0, dy: 4, blur: 8.126, color: "accent" } as const
  const defs: Scene.Defs = {
    fills: {
      sky: { _tag: "LinearGradient", angle: 90, stops: [{ offset: 0, color: "edge" }, { offset: 1, color: "#fff" }] },
      dots: { _tag: "Pattern", kind: "dots", size: 8, color: "text", background: "a, b" },
      unused: { _tag: "Pattern", kind: "grid", size: 8, color: "accent" }
    },
    effects: { soft: { _tag: "Blur", radius: 2 }, lift: shade, idle: { _tag: "Blur", radius: 3 } }
  }

  it("is each fill and effect a mark or a group names, by name, with the colours they name", () => {
    const marks = [{ ...BOX, paint: { fill: "sky", stroke: "dots", effect: "soft" } }]
    expect(lines(sceneOf(marks, { defs, groups: [{ id: "g", effect: ["lift"] }] }))).toEqual([
      "boxes 120.3x40",
      "accent #3764cd",
      "canvas #ffffff #000000",
      "edge #555555",
      "text #111111 #eeeeee",
      "def fill dots Pattern background=\"a, b\" color=text kind=dots size=8",
      "def fill sky LinearGradient angle=90 stops=(color=edge offset=0),(color=#fff offset=1)",
      "def effect lift Shadow blur=8.13 color=accent dx=0 dy=4",
      "def effect soft Blur radius=2",
      "group g effect=lift",
      "box Rect 1 2.1 40 20 fill=sky stroke=dots strokeWidth=1 effect=soft"
    ])
  })

  it("is a fill rather than the colour it takes the name of", () => {
    const marks = [{ ...BOX, paint: { fill: "edge" } }]
    const fills = { edge: { _tag: "Pattern", kind: "hatch", size: 4, color: "#abc" } } as const
    expect(lines(sceneOf(marks, { defs: { fills } }))).toEqual([
      "boxes 120.3x40",
      "canvas #ffffff #000000",
      "def fill edge Pattern color=#abc kind=hatch size=4",
      "box Rect 1 2.1 40 20 fill=edge"
    ])
  })

  it("is the camera, then each group with how it is held, shown and cut", () => {
    const groups: ReadonlyArray<Scene.Group> = [
      { id: "root", space: "viewport", parallax: 0.257, opacity: 1 },
      {
        id: "leaf",
        parent: "root",
        space: "world",
        pose: { rotate: 30, scale: [1, 2], origin: "top-left" },
        transform: [1, 0, 0, 1, 5, 0],
        opacity: 0.5,
        clip: { _tag: "Rect", x: 0, y: 0, width: 9, height: 8 },
        blend: "screen"
      }
    ]
    expect(Array.drop(lines(sceneOf([], { groups, camera: [2, 0, 0, 2, 0, 7.126] })), 2)).toEqual([
      "camera 2 0 0 2 0 7.13",
      "group root space=viewport parallax=0.26",
      "group leaf parent=root pose=(origin=top-left rotate=30 scale=1,2) transform=1 0 0 1 5 0 opacity=0.5 clip=rect 0 0 9 8 blend=screen"
    ])
  })
})

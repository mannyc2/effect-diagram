/**
 * What counts as no change: a card dragged out by a number and back lands nothing when nothing one sees differs from the
 * start's scene (`Drag.vary`): no box, corner or path point half a screen px off, no other words, no opacity or colour
 * moved half a px of a whole fade. A whole fade is the scene's diagonal, 500 px here (400 × 300), so half a px is 0.001 of
 * an opacity.
 *
 * Each case is a mark beside the card at the start, and the same mark once the number is back: the card itself is
 * exactly where it was, so the mark alone decides.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { box, CARD, drawn, HELD, HOME, moved } from "./places.ts"

/** The scene around a mark: its palette, its named fills and its groups. */
type Around = Partial<Pick<Scene.Scene, "palette" | "defs" | "groups">>

const withMark = (x: number, mark: Scene.Mark | undefined, around: Around): Scene.Scene => {
  const scene = drawn({ ...HOME, x })
  return { ...scene, ...around, marks: mark === undefined ? scene.marks : Array.append(scene.marks, mark) }
}

/** Whether a drag out and back lands an edit, the mark drawn as `now` wherever the card is but at the press. */
const lands = (
  was: Scene.Mark | undefined,
  now: Scene.Mark | undefined,
  options?: { readonly zoom?: number; readonly was?: Around; readonly now?: Around }
) =>
  Effect.scoped(Effect.gen(function*() {
    const zoom = options?.zoom ?? 1
    const on = (x: number) => ({ x: x * zoom, y: HELD.y * zoom })
    const target = Drag.target<number>({
      render: (x) => withMark(x, now, options?.now ?? options?.was ?? {}),
      specAt: () =>
        Drag.vary<number>({ params: [HOME.x], action: ([x = 0]) => x, guess: ([x = 0]) => ({ x: x + 6, y: HELD.y }) })
    })
    const s = yield* Drag.start(target, {
      state: HOME.x,
      scene: withMark(HOME.x, was, options?.was ?? {}),
      part: CARD,
      pointer: Drag.sample(on(HELD.x), 0, 0),
      camera: Camera.make({ zoom })
    })
    yield* moved(s, on(HELD.x + 30))
    expect(Option.isSome((yield* s.latest).choice)).toBe(true)
    yield* moved(s, on(HELD.x), 2)
    return Option.isSome(yield* s.drop)
  }))

type Case = readonly [
  name: string,
  was: Scene.Mark | undefined,
  now: Scene.Mark | undefined,
  lands: boolean,
  options?: Parameters<typeof lands>[2]
]
const each = (cases: ReadonlyArray<Case>) => {
  for (const [name, was, now, edit, options] of cases) {
    it.effect(`${edit ? "lands" : "lands nothing for"} ${name}`, () =>
      Effect.map(lands(was, now, options), (got) => expect(got, name).toBe(edit)))
  }
}

const plate = (more?: Partial<Scene.Rect>): Scene.Rect => box("plate", { x: 200, y: 150, width: 60, height: 20 }, more)
const painted = (paint: Scene.Paint) => plate({ paint: { fill: "#336699", stroke: "#000000", ...paint } })

describe("a mark's box and corners", () => {
  each([
    ["the same mark", plate(), plate(), false],
    ["a box 0.4 px to the right", plate(), plate({ x: 200.4 }), false],
    ["a box 0.6 px to the right", plate(), plate({ x: 200.6 }), true],
    ["a box 0.6 px down", plate(), plate({ y: 150.6 }), true],
    ["a box 0.6 px wider", plate(), plate({ width: 60.6 }), true],
    ["a box 0.6 px higher", plate(), plate({ height: 20.6 }), true],
    ["a box 0.4 px off seen at twice its size", plate(), plate({ x: 200.4 }), true, { zoom: 2 }],
    ["a box 0.9 px off seen at half its size", plate(), plate({ x: 200.9 }), false, { zoom: 0.5 }],
    ["a corner 0.4 px rounder", plate({ radius: 4 }), plate({ radius: 4.4 }), false],
    ["a corner 0.6 px rounder", plate({ radius: 4 }), plate({ radius: 4.6 }), true],
    ["a corner where there was none", plate(), plate({ radius: 3 }), true],
    // Upside down about its middle, (230, 160): its box is the same, its corners are not.
    ["a box turned upside down", plate(), plate({ transform: [-1, 0, 0, -1, 460, 320] }), true],
    [
      "a corner 0.3 px rounder on a mark drawn twice as large",
      plate({ radius: 4, transform: [2, 0, 0, 2, 0, 0] }),
      plate({ radius: 4.3, transform: [2, 0, 0, 2, 0, 0] }),
      true
    ]
  ])
})

describe("a mark that comes, goes or is another", () => {
  const ellipse: Scene.Mark = {
    _tag: "Ellipse",
    id: "plate",
    role: "node",
    part: "plate",
    cx: 230,
    cy: 160,
    rx: 30,
    ry: 10
  }
  each([
    ["a mark that wasn't there", undefined, plate(), true],
    ["a mark that is gone", plate(), undefined, true],
    ["one that wasn't there and hardly shows", undefined, plate({ paint: { opacity: 0.0009 } }), false],
    ["one that is gone and hardly showed", plate({ paint: { opacity: 0.0009 } }), undefined, false],
    ["one that is gone and showed by half a px of a fade", plate({ paint: { opacity: 0.001 } }), undefined, true],
    ["one that is gone and showed a little", plate({ paint: { opacity: 0.0011 } }), undefined, true],
    ["an ellipse in the same box", plate(), ellipse, true],
    ["another class", plate({ class: "calm" }), plate({ class: "loud" }), true],
    ["another name for readers", plate({ label: "A" }), plate({ label: "B" }), false]
  ])
})

describe("a mark's words and pictures", () => {
  const text = (more?: Partial<Scene.Text>): Scene.Mark => ({
    _tag: "Text",
    id: "words",
    role: "label",
    x: 200,
    y: 160,
    lines: ["ten"],
    widths: [18],
    font: { family: "sans-serif", size: 12 },
    anchor: "start",
    ...more
  })
  const icon = (more?: Partial<Scene.Icon>): Scene.Mark => ({
    _tag: "Icon",
    id: "icon",
    role: "label",
    x: 200,
    y: 160,
    size: 16,
    name: "star",
    ...more
  })
  const picture = (more?: Partial<Scene.Image>): Scene.Mark => ({
    _tag: "Image",
    id: "picture",
    role: "node",
    x: 200,
    y: 150,
    width: 40,
    height: 30,
    href: "https://example.com/a.png",
    ...more
  })
  each([
    ["the same words", text(), text(), false],
    ["other words as wide", text(), text({ lines: ["net"] }), true],
    ["another icon", icon(), icon({ name: "moon" }), true],
    ["the same icon", icon(), icon(), false],
    ["the same picture", picture(), picture(), false],
    ["another picture", picture(), picture({ href: "https://example.com/b.png" }), true],
    ["a picture cropped elsewhere", picture({ focus: [0.5, 0.5] }), picture({ focus: [0.5, 0.1] }), true],
    ["a picture's round corner", picture({ radius: 2 }), picture({ radius: 4 }), true]
  ])
})

describe("a line", () => {
  const line = (points: ReadonlyArray<Scene.Point>, more?: Partial<Scene.Path>): Scene.Mark => ({
    _tag: "Path",
    id: "line",
    role: "edge",
    outline: Scene.polyline(points),
    ...more
  })
  const a = { x: 200, y: 150 }
  const b = { x: 230, y: 190 }
  const c = { x: 280, y: 200 }
  const bent = (x: number, y: number, more?: Partial<Scene.Path>) => line([a, { x, y }, c], more)
  each([
    ["the same line", bent(b.x, b.y), bent(b.x, b.y), false],
    ["a bend 0.4 px off inside the same box", bent(b.x, b.y), bent(b.x + 0.4, b.y), false],
    ["a bend 0.6 px off across, inside the same box", bent(b.x, b.y), bent(b.x + 0.6, b.y), true],
    ["a bend 0.6 px off down, inside the same box", bent(b.x, b.y), bent(b.x, b.y - 0.6), true],
    [
      "a bend 0.3 px off on a line drawn twice as large",
      bent(b.x, b.y, { transform: [2, 0, 0, 2, 0, 0] }),
      bent(b.x + 0.3, b.y, { transform: [2, 0, 0, 2, 0, 0] }),
      true
    ],
    ["a line run the other way", line([a, b, c]), line([c, b, a]), true]
  ])
})

describe("how a mark is painted", () => {
  const plain = painted({})
  const wide = (strokeWidth: number, more?: Partial<Scene.Rect>) =>
    plate({ paint: { stroke: "#000000", strokeWidth }, ...more })
  const twice = { transform: [2, 0, 0, 2, 0, 0] } as const
  each([
    ["the same paint", plain, painted({}), false],
    // Half a line's width lies outside: 0.9 px wider moves its edge 0.45.
    ["a line 0.9 px wider", wide(2), wide(2.9), false],
    ["a line 1.1 px wider", wide(2), wide(3.1), true],
    ["a line 1.1 px thinner", wide(3.1), wide(2), true],
    ["a line 1.1 px wider than the 1 px it has unless said", plate({ paint: { stroke: "#000000" } }), wide(2.1), true],
    ["a line 0.6 px wider on a mark drawn twice as large", wide(2, twice), wide(2.6, twice), true],
    [
      "one that keeps its width at any size",
      painted({ strokeWidth: 2, strokeScaling: "fixed" }),
      painted({ strokeWidth: 2.6, strokeScaling: "fixed" }),
      false,
      { zoom: 2 }
    ],
    ["and one that doesn't", painted({ strokeWidth: 2 }), painted({ strokeWidth: 2.6 }), true, { zoom: 2 }],
    ["a line that keeps its width where it scaled", plain, painted({ strokeScaling: "fixed" }), true],
    ["another line end", plain, painted({ cap: "round" }), true],
    ["an arrow's head", plain, painted({ head: "arrow" }), true],
    ["an arrow's tail", plain, painted({ tail: "arrow" }), true],
    ["another blend", plain, painted({ blend: "multiply" }), true],
    ["an effect", plain, painted({ effect: "glow" }), true],
    ["the same effects, listed anew", painted({ effect: ["a", "b"] }), painted({ effect: ["a", "b"] }), false],
    ["other dashes", painted({ dash: [4, 2] }), painted({ dash: [2, 4] }), true],
    ["the same dashes, listed anew", painted({ dash: [4, 2] }), painted({ dash: [4, 2] }), false],
    ["dashes that begin 0.4 px on", painted({ dash: [4, 2] }), painted({ dash: [4, 2], dashOffset: 0.4 }), false],
    ["dashes that begin 0.6 px on", painted({ dash: [4, 2] }), painted({ dash: [4, 2], dashOffset: 0.6 }), true],
    ["a fade of 0.0009", painted({ opacity: 1 }), painted({ opacity: 0.9991 }), false],
    ["a fade of 0.0011", painted({}), painted({ opacity: 0.9989 }), true]
  ])
})

describe("a mark's colours", () => {
  const filled = (fill: string | undefined, opacity = 1) =>
    plate({ paint: { ...(fill === undefined ? {} : { fill }), opacity } })
  const lined = (stroke: string) => plate({ paint: { fill: "#ffffff", stroke } })
  const swatch = (light: string, dark?: string): Around => ({
    palette: { ink: { light, ...(dark === undefined ? {} : { dark }) } }
  })
  const gradient = (angle: number): Around => ({
    defs: { fills: { sky: { _tag: "LinearGradient", angle, stops: [{ offset: 0, color: "#000000" }] } } }
  })
  each([
    ["another fill", filled("#ff0000"), filled("#0000ff"), true],
    ["another line colour", lined("#ff0000"), lined("#0000ff"), true],
    ["the same colour, written otherwise", filled("#ff0000"), filled("rgb(255, 0, 0)"), false],
    ["a fill where there was none", filled(undefined), filled("#ff0000"), true],
    ["a fill of none where none was named", filled(undefined), filled("none"), false],
    ["a fill that is gone", filled("#ff0000"), filled("none"), true],
    // Black to white is a whole change, by as much of the mark as shows: 0.0009 and 0.0011 of 500 px.
    ["black turned white on a mark that hardly shows", filled("#000000", 0.0009), filled("#ffffff", 0.0009), false],
    ["black turned white on one that shows a little", filled("#000000", 0.0011), filled("#ffffff", 0.0011), true],
    ["a token of another colour", filled("ink"), filled("ink"), true, {
      was: swatch("#ff0000"),
      now: swatch("#00ff00")
    }],
    [
      "a token of another colour in the dark alone",
      filled("ink"),
      filled("ink"),
      true,
      { was: swatch("#ff0000", "#ff0000"), now: swatch("#ff0000", "#00ff00") }
    ],
    [
      "a token whose dark colour is the light one, named or not",
      filled("ink"),
      filled("ink"),
      false,
      { was: swatch("#ff0000"), now: swatch("#ff0000", "#ff0000") }
    ],
    ["a token whose colour only the page knows, another one now", filled("ink"), filled("ink"), true, {
      was: swatch("var(--a)"),
      now: swatch("var(--b)")
    }],
    ["the same gradient", filled("sky"), filled("sky"), false, { was: gradient(30), now: gradient(30) }],
    ["a gradient turned", filled("sky"), filled("sky"), true, { was: gradient(30), now: gradient(40) }],
    ["a gradient for a colour", filled("#000000"), filled("sky"), true, { was: gradient(30) }],
    ["a gradient where nothing was drawn", filled("none"), filled("sky"), true, { was: gradient(30) }]
  ])
})

describe("an effect the scene defines", () => {
  const glow = (radius: number): Around => ({ defs: { effects: { glow: { _tag: "Blur", radius } } } })
  const lit = painted({ effect: "glow" })
  each([
    ["the same blur", lit, lit, false, { was: glow(2), now: glow(2) }],
    ["a wider blur", lit, lit, true, { was: glow(2), now: glow(5) }]
  ])
})

describe("a colour's step as one sees it", () => {
  const filled = (fill: string | undefined): Scene.Mark => plate({ paint: fill === undefined ? {} : { fill } })
  const words = (fill: string | undefined): Scene.Mark => ({
    _tag: "Text",
    id: "plate",
    role: "label",
    x: 200,
    y: 160,
    lines: ["ten"],
    widths: [18],
    font: { family: "sans-serif", size: 12 },
    anchor: "start",
    ...(fill === undefined ? {} : { paint: { fill } })
  })
  const star = (fill: string | undefined): Scene.Mark => ({
    _tag: "Icon",
    id: "plate",
    role: "label",
    x: 200,
    y: 160,
    size: 16,
    name: "star",
    ...(fill === undefined ? {} : { paint: { fill } })
  })
  const inks: Around = { palette: { text: { light: "#000000", dark: "#ffffff" }, text2: { light: "#808080" } } }
  // OKLab's lightness is read by okhsl's toe, about 1.15 times as steep at 0.6: 0.0008 of it is 0.46 of 500 px, 0.001
  // is 0.58. A step in a or b counts as it is.
  each([
    ["a grey 0.0008 lighter", filled("oklab(0.6 0 0)"), filled("oklab(0.6008 0 0)"), false],
    ["a grey 0.001 lighter", filled("oklab(0.6 0 0)"), filled("oklab(0.601 0 0)"), true],
    // The toe is flatter near black, about 0.47 at 0.1: 0.002 of it is 0.48 of 500 px, 0.0023 is 0.55.
    ["a near black 0.002 lighter", filled("oklab(0.1 0 0)"), filled("oklab(0.102 0 0)"), false],
    ["a near black 0.0023 lighter", filled("oklab(0.1 0 0)"), filled("oklab(0.1023 0 0)"), true],
    ["a colour 0.0009 redder", filled("oklab(0.6 0.1 0)"), filled("oklab(0.6 0.1009 0)"), false],
    ["a colour 0.0011 redder", filled("oklab(0.6 0.1 0)"), filled("oklab(0.6 0.1011 0)"), true],
    ["a colour 0.0011 yellower", filled("oklab(0.6 0 0.1)"), filled("oklab(0.6 0 0.1011)"), true],
    ["red at an alpha of 0.0009 where nothing was", filled(undefined), filled("rgba(255, 0, 0, 0.0009)"), false],
    ["red at an alpha of 0.0011 where nothing was", filled(undefined), filled("rgba(255, 0, 0, 0.0011)"), true],
    ["black turned clear", filled("#000000"), filled("rgba(0, 0, 0, 0)"), true],
    ["words in black where none was named", words(undefined), words("#000000"), false],
    ["words in the palette's ink where none was named", words(undefined), words("text"), false, { was: inks }],
    ["words in another colour where none was named", words(undefined), words("text2"), true, { was: inks }],
    ["an icon in its own ink where none was named", star(undefined), star("text2"), false, { was: inks }],
    ["an icon in the words' ink where none was named", star(undefined), star("text"), true, { was: inks }],
    ["words that had no colour at all", words("none"), words(undefined), true]
  ])
})

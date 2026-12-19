/**
 * The one engine `Transition.between` and `Morph.between` draw by: at one share the two draw a pair alike, a guarded
 * text stays legible all the way whatever names its colours and whichever policy holds it, and a key written undefined
 * is a key left out.
 *
 * Contrast is WCAG 2's, worked here from the drawn marks: a card's texts are laid over it in order, each at its
 * opacity, in sRGB as a browser composites them.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { isText } from "../tags.ts"

const encodeScene = Schema.encodeUnknownExit(Scene.Schema)

type Palette = Scene.Scene["palette"]

const card = (fill: string, more: Partial<Scene.Rect> = {}): Scene.Mark => ({
  _tag: "Rect",
  id: "card",
  role: "node",
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  paint: { fill },
  ...more
})
const text = (more: Partial<Scene.Text> = {}): Scene.Mark => ({
  _tag: "Text",
  id: "label",
  role: "label",
  x: 100,
  y: 55,
  lines: ["Ready"],
  widths: [30],
  anchor: "middle",
  font: { family: "Geist", size: 12 },
  ...more
})
const scene = (marks: ReadonlyArray<Scene.Mark>, palette: Palette = {}): Scene.Scene => ({
  ...Scene.overlay(Scene.empty(200, 100), marks),
  palette
})
const linear = { duration: 100, curve: "linear" } as const
const marksOf = (s: Scene.Scene, id: string) => Array.filter(s.marks, (m) => m.id === id)

// ── contrast, worked apart from the module ──

type Side = "light" | "dark"
type Rgb = ReadonlyArray<number>

const bytes = (hex: string): Rgb =>
  Array.map([1, 3, 5], (i) => globalThis.Number.parseInt(String.slice(i, i + 2)(hex), 16))
const read = (s: Scene.Scene, value: string, side: Side): Rgb => {
  const swatch = s.palette[value]
  return bytes(swatch === undefined ? value : swatch[side] ?? swatch.light)
}
const luminance = (rgb: Rgb): number => {
  const [r = 0, g = 0, b = 0] = Array.map(rgb, (v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** The card's luminance and its texts', all of them laid over it, in one palette. */
const shown = (s: Scene.Scene, side: Side): readonly [card: number, text: number] => {
  const under = read(s, marksOf(s, "card")[0]?.paint?.fill ?? "#000000", side)
  const drawn = Array.reduce(s.marks, under, (back, m) => {
    if (!isText(m)) return back
    const ink = read(s, m.paint?.fill ?? (s.palette["text"] === undefined ? "#000000" : "text"), side)
    const a = m.paint?.opacity ?? 1
    return Array.map(back, (v, k) => (ink[k] ?? 0) * a + v * (1 - a))
  })
  return [luminance(under), luminance(drawn)]
}
const contrast = ([a, b]: readonly [number, number]): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/** Both engines' frames at every hundredth of the way, the ends left out. */
const framesOf = (from: Scene.Scene, to: Scene.Scene, options: Morph.MorphOptions) => {
  const tr = Transition.between(from, to, { ...linear, ...options })
  const shares = Array.makeBy(99, (i) => (i + 1) / 100)
  return {
    transition: Array.map(shares, (t) => tr.sample(t * 100)),
    blend: Array.map(shares, (t) => Morph.between(from, to, t, options))
  }
}
const lowest = (frames: ReadonlyArray<Scene.Scene>, side: Side): number =>
  Number.ReducerMin.combineAll(Array.map(frames, (s) => contrast(shown(s, side))))
/** A colour's step of a byte, which the guard's search stops at. */
const SLACK = 0.06

describe("Transition.between and Morph.between, one engine", () => {
  const palette = { surface: { light: "#ffffff", dark: "#101010" }, ink: { light: "#000000", dark: "#eeeeee" } }
  const triangle: Scene.Mark = {
    _tag: "Path",
    id: "shape",
    role: "node",
    outline: Scene.polyline([{ x: 10, y: 40 }, { x: 60, y: 40 }, { x: 30, y: 5 }], { closed: true })
  }
  const disc: Scene.Mark = { _tag: "Ellipse", id: "shape", role: "node", cx: 120, cy: 50, rx: 30, ry: 20 }
  const cases: ReadonlyArray<readonly [string, Scene.Mark, Scene.Mark]> = [
    [
      "a box moved, rounded and repainted, its colour a token's",
      card("surface", { radius: 2, paint: { fill: "surface", stroke: "#ff0000", strokeWidth: 1 } }),
      card("#336699", { x: 50, width: 90, radius: 9, paint: { fill: "#336699", stroke: "#0000ff", strokeWidth: 4 } })
    ],
    [
      "a box turned a half turn",
      card("ink", { transform: [1, 0, 0, 1, 0, 0] }),
      card("ink", { transform: [-1, 0, 0, -1, 80, 20] })
    ],
    ["an ellipse into a triangle", disc, triangle],
    [
      "a text grown and recoloured between two tokens",
      text({ paint: { fill: "ink" } }),
      text({ x: 60, widths: [60], font: { family: "Geist", size: 24 }, paint: { fill: "surface" } })
    ],
    [
      "an icon moved and faded",
      { _tag: "Icon", id: "i", role: "decoration", x: 0, y: 0, size: 10, name: "star", paint: { opacity: 0.4 } },
      { _tag: "Icon", id: "i", role: "decoration", x: 40, y: 8, size: 30, name: "star" }
    ]
  ]
  for (const [name, a, b] of cases) {
    it(`draw ${name} alike`, () => {
      const from = scene([a], palette)
      const to = scene([b], palette)
      const tr = Transition.between(from, to, linear)
      // From halfway the blend draws the later mark too, its id and discrete paint the transition's. A blend writes
      // every opacity (its presence), a transition only one that changes.
      const opaque = (s: Scene.Scene) => Array.map(s.marks, (m) => ({ ...m, paint: { opacity: 1, ...m.paint } }))
      for (const t of [0.5, 0.6, 0.85, 0.99]) {
        const blend = Morph.between(from, to, t)
        const frame = tr.sample(t * 100)
        expect(opaque(frame), `at ${t}`).toEqual(opaque(blend))
        expect(frame.palette).toEqual(blend.palette)
      }
    })
  }

  it("draw a text whose words change as both texts, in one box, colour and opacity", () => {
    const from = scene([text({ paint: { fill: "#000000" } })])
    const to = scene([text({ lines: ["Done", "now"], widths: [40, 20], paint: { fill: "#ffffff" } })])
    const drawn = (s: Scene.Scene) => Array.map(s.marks, (m) => [isText(m) ? m.lines : [], m.paint, Scene.bounds([m])])
    const tr = Transition.between(from, to, linear)
    for (const t of [0.2, 0.5, 0.7]) expect(drawn(tr.sample(t * 100))).toEqual(drawn(Morph.between(from, to, t)))
    // The transition keeps its names: the earlier fades out as `~from`.
    expect(Array.map(tr.sample(50).marks, (m) => m.id)).toEqual(["label~from", "label"])
  })

  it("run past an end alike: a mark shows no more than drawn, a size never falls under 0", () => {
    const from = scene([card("#000000", { width: 10, paint: { fill: "#000000", opacity: 0.2 } })])
    const to = scene([card("#000000", { width: 100, paint: { fill: "#000000", opacity: 0.5 } })])
    expect(Morph.between(from, to, 1.2).marks[0]).toMatchObject({ width: 118, paint: { opacity: 0.5 } })
    expect(Morph.between(from, to, -0.5).marks[0]).toMatchObject({
      width: 0,
      paint: { opacity: expect.closeTo(0.2, 12) }
    })
  })
})

describe("The contrast guard, all the way", () => {
  const tokens = { paper: { light: "#ffffff", dark: "#000000" }, ink: { light: "#000000", dark: "#ffffff" } }
  const turned = { paper: { light: "#000000", dark: "#ffffff" }, ink: { light: "#ffffff", dark: "#000000" } }
  /** Black on white into white on black: the fill crosses the text's own lightness on the way. */
  const cases: ReadonlyArray<readonly [string, Scene.Scene, Scene.Scene]> = [
    [
      "written out",
      scene([card("#ffffff"), text({ paint: { fill: "#000000" } })]),
      scene([
        card("#000000"),
        text({ paint: { fill: "#ffffff" } })
      ])
    ],
    [
      "both ends tokens the two scenes define apart, on a card a token fills",
      scene([
        card("paper"),
        text({ paint: { fill: "ink" } })
      ], tokens),
      scene([card("paper"), text({ paint: { fill: "ink" } })], turned)
    ],
    [
      "a token at one end alone",
      scene([card("paper"), text({ paint: { fill: "ink" } })], tokens),
      scene([
        card("#000000"),
        text({ paint: { fill: "#ffffff" } })
      ])
    ],
    [
      "no fill named, so drawn in its palette's ink",
      scene([card("#ffffff"), text()], { text: tokens.ink }),
      scene([
        card("#000000"),
        text()
      ], { text: { light: "#ffffff" } })
    ]
  ]
  for (const policy of ["hold", "crossfade"] as const) {
    for (const [name, from, to] of cases) {
      it(`keeps a text at 4.5 by "${policy}": ${name}`, () => {
        const { blend, transition } = framesOf(from, to, { contrast: { min: 4.5, policy } })
        // Where an end itself reads lower in a palette (white ink on the white card of the third and fourth), the floor
        // is that end's; every other holds 4.5.
        for (const side of ["light", "dark"] as const) {
          const floor = Math.min(4.5, contrast(shown(from, side)), contrast(shown(to, side)))
          expect(lowest(transition, side), `transition, ${side}`).toBeGreaterThanOrEqual(floor - SLACK)
          expect(lowest(blend, side), `blend, ${side}`).toBeGreaterThanOrEqual(floor - SLACK)
        }
      })
    }
  }

  it("crossfades on a still fill with both texts as opaque as the one, the heavier keeping the name", () => {
    // Black reads 4.69 on #777777 and white 4.48; halfway at even shares the two read 1.65 together.
    const on = (fill: string) => scene([card("#777777"), text({ paint: { fill } })])
    const { blend, transition } = framesOf(on("#000000"), on("#ffffff"), {
      contrast: { min: 4.5, policy: "crossfade" }
    })
    for (const frames of [blend, transition]) {
      expect(lowest(frames, "light")).toBeGreaterThanOrEqual(4.48 - SLACK)
      for (const s of frames) {
        const clear = Array.reduce(
          s.marks,
          1,
          (left, m) => isText(m) ? left * (1 - (m.paint?.opacity ?? 1)) : left
        )
        expect(clear).toBeCloseTo(0, 6)
        expect(marksOf(s, "label")).toHaveLength(1)
      }
    }
  })

  it("holds a text that goes from darker than its fill to lighter with one turn, and no other jump", () => {
    const [, from, to] = cases[0] ?? ["", scene([]), scene([])]
    for (const frames of Record.values(framesOf(from, to, { contrast: { min: 4.5, policy: "hold" } }))) {
      const lit = Array.map(frames, (s) => shown(s, "light"))
      const steps = Array.zip(lit, Array.drop(lit, 1))
      const side = ([back, ink]: readonly [number, number]) => Math.sign(ink - back)
      expect(Array.filter(steps, ([a, b]) => side(a) !== side(b))).toHaveLength(1)
      // Either side of that turn the text moves by steps the size of its fill's.
      for (const [a, b] of steps) if (side(a) === side(b)) expect(Math.abs(a[1] - b[1])).toBeLessThan(0.25)
    }
  })

  it("holds a dark text dark over a fill white would read better on, while black still stands at the floor", () => {
    // Over #6a6a6a (luminance 0.144) black reads 3.88 and white 5.41: at a floor of 3 the text has no need to turn
    // white and back. #303030 itself reads 2.4 there.
    const from = scene([card("#6a6a6a")])
    const to = scene([card("#ffffff"), text({ paint: { fill: "#303030" } })])
    for (const frames of Record.values(framesOf(from, to, { contrast: { min: 3, policy: "hold" } }))) {
      for (const s of frames) {
        const label = Option.getOrThrow(Array.findFirst(s.marks, (m) => m.id === "label"))
        const whole = { ...s, marks: [...marksOf(s, "card"), { ...label, paint: { ...label.paint, opacity: 1 } }] }
        const [back, ink] = shown(whole, "light")
        expect(ink).toBeLessThan(back)
        expect(contrast([back, ink])).toBeGreaterThanOrEqual(3 - SLACK)
      }
    }
  })

  it("holds each of two copies on its own, read whole while it fades", () => {
    // An effect gained is a change no blend makes: the text is drawn twice, black over a card going black, and white.
    const from = scene([card("#ffffff"), text({ paint: { fill: "#000000" } })])
    const to = scene([card("#000000"), text({ paint: { fill: "#ffffff", effect: "glow" } })])
    const tr = Transition.between(from, to, { ...linear, contrast: { min: 4.5, policy: "hold" } })
    for (const ms of [10, 30, 50, 70, 90]) {
      const s = tr.sample(ms)
      for (const id of ["label~from", "label"]) {
        const [copy] = marksOf(s, id)
        expect(copy?.paint?.opacity).toBeCloseTo(id === "label" ? ms / 100 : 1 - ms / 100, 9)
        const whole = Array.map(copy === undefined ? [] : [copy], (m) => ({ ...m, paint: { ...m.paint, opacity: 1 } }))
        expect(contrast(shown({ ...s, marks: [...marksOf(s, "card"), ...whole] }, "light")), `${id} at ${ms}`)
          .toBeGreaterThanOrEqual(4.5 - SLACK)
      }
    }
  })
})

describe("A key written undefined", () => {
  const encodes = (s: Scene.Scene) => Exit.isSuccess(encodeScene(s))
  /** Two scenes: a mark that moves, a text whose words change, one that leaves and one that enters, in a group. */
  const pairOf = (blank: object): readonly [Scene.Scene, Scene.Scene] => {
    const paint = (fill: string) => ({ ...blank, fill })
    const mark = { ...blank, group: "g" }
    const made = (x: number, words: string, only: string): Scene.Scene => ({
      ...scene([
        card("#ff0000", { ...mark, x, paint: paint("#ff0000") }),
        text({ ...mark, lines: [words], paint: paint("#000000") }),
        card("#00ff00", { ...mark, id: only, paint: paint("#00ff00") })
      ]),
      groups: [{ ...blank, id: "g" }]
    })
    return [made(0, "Ready", "gone"), made(40, "Done", "new")]
  }
  const blank = {
    transform: undefined,
    clip: undefined,
    pose: undefined,
    label: undefined,
    stroke: undefined,
    dash: undefined,
    effect: undefined,
    opacity: undefined,
    parent: undefined,
    radius: undefined
  }

  it("is a key left out: the frames are those of the scenes without it, and read by the scene's Schema", () => {
    const [a, b] = pairOf(blank)
    const [x, y] = pairOf({})
    // One side written and the other not is no change either, so nothing is drawn as two copies for it.
    for (const [from, to] of [[a, b], [a, y], [x, b]] as const) {
      for (const t of [0.2, 0.5, 0.8]) {
        const frames = [
          [Transition.between(from, to, linear).sample(t * 100), Transition.between(x, y, linear).sample(t * 100)],
          [Morph.between(from, to, t), Morph.between(x, y, t)]
        ] as const
        for (const [got, want] of frames) {
          expect(got.marks).toStrictEqual(want.marks)
          expect(got.groups).toStrictEqual(want.groups)
          expect(encodes(got)).toBe(true)
        }
      }
    }
  })
})

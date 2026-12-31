/** One colour of ink, tone made of lines: what a stamp or a banknote does. At night, ink and paper change places. */
import * as Look from "effect-diagram/Look"
import type * as Scene from "effect-diagram/Scene"
import * as Shape from "effect-diagram/Shape"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import { box, disc } from "../forms.ts"
import { type Light, lights } from "./lights.ts"

const INK = "#1f4a3d"
const PAPER = "#f7f2e3"

/** How dark a material is (0 paper, 1 solid) and which way its lines run. */
const TONES = {
  kraft: [0.34, 45],
  tape: [0.12, 0],
  paper: [0, 0],
  wall: [0.14, 90],
  roof: [0.62, -45],
  glass: [0.4, 0],
  metal: [0.46, 90],
  rubber: [1, 0],
  hide: [0.52, 28],
  leaf: [0.44, 60],
  rock: [0.3, -20],
  ground: [0.2, 0],
  water: [0.36, 0],
  cloud: [0, 0],
  accent: [0.78, 45],
  ink: [1, 0]
} as const satisfies Record<string, readonly [tone: number, angle: number]>
const LIGHT: Readonly<Record<Light, number>> = { lit: -0.14, plain: 0, shade: 0.24 }
const STEPS = 12
const PITCH = 5

const ANGLES = /*#__PURE__*/ (() => Array.dedupe(Array.map(Record.values(TONES), ([, angle]) => angle)))()
/** Lines at each angle, from a hair to nearly touching. */
const cuts: Record<string, Scene.FillDef> = /*#__PURE__*/ (() =>
  Record.fromEntries(
    Array.flatMap(ANGLES, (angle) =>
      Array.makeBy(STEPS - 1, (i) =>
        [`cut${angle}/${i + 1}`, {
          _tag: "Pattern",
          kind: "hatch",
          size: PITCH,
          color: "ink",
          background: "canvas",
          angle,
          strokeWidth: 0.35 + ((i + 1) / STEPS) * PITCH * 0.86
        }] as const))
  ))()
const cut = (tone: number, angle: number): string => {
  const step = Math.round(Number.clamp(tone, { minimum: 0, maximum: 1 }) * STEPS)
  return step === 0 ? "canvas" : step >= STEPS ? "ink" : `cut${angle}/${step}`
}

/** A surface of a tone, its lines all one way, with an outline of its own. */
const engrave = (tone: number, angle: number, strokeWidth = 1.8): Scene.Surface =>
  lights((light) => [{
    fill: tone === 1
      ? "ink"
      : tone === 0
      ? cut(light === "shade" ? 0.16 : 0, angle)
      : cut(Math.max(0.05, tone + LIGHT[light]), angle),
    stroke: "ink",
    strokeWidth
  }])

const inked = (fill: string, stroke = "ink", strokeWidth = 1.8): Scene.Surface => [{ fill, stroke, strokeWidth }]

/** Lines all one way, in a colour. */
const ruled = (size: number, angle: number, color: string, strokeWidth: number): Scene.FillDef => ({
  _tag: "Pattern",
  kind: "hatch",
  size,
  color,
  background: "canvas",
  angle,
  strokeWidth
})

/** A sheet with a sky ruled over its upper half, for a scene of this size: `finish: { sheet: sky(size) }`. */
export const sky = ({ height, width }: Scene.Size): Scene.Coats => [
  { name: "paper", fill: "canvas" },
  { name: "sky", fill: "sky", opacity: 0.55, outline: Shape.outline(box(0, 0, width, height * 0.5)) }
]

/** A stamp's own edge for a scene of this size, a mat with a row of half holes bitten out: `finish: { frame: stamp(size) }`. */
export const stamp = ({ height, width }: Scene.Size): Scene.Coats => {
  const inset = 22
  const pitch = 38.5
  const along = (length: number) => {
    const count = Math.max(1, Math.round((length - 2 * inset) / pitch))
    return Array.makeBy(count, (i) => inset + ((length - 2 * inset) * (i + 0.5)) / count)
  }
  const holes = [
    ...Array.flatMap(along(width), (x) => [disc(x, inset, 10), disc(x, height - inset, 10)]),
    ...Array.flatMap(along(height), (y) => [disc(inset, y, 10), disc(width - inset, y, 10)])
  ]
  const window = `M${inset} ${inset}V${height - inset}H${width - inset}V${inset}Z`
  const outline = Shape.outline(Array.join([box(0, 0, width, height), window, ...holes], ""))
  return [{ name: "mat", fill: "mat", outline: { ...outline, fillRule: "nonzero" } }]
}

export const engraved: Look.Look = /*#__PURE__*/ (() =>
  Look.merge(Look.standard, {
    name: "engraved",
    // The typeface stays the built-in one, whose tables every program has: an app merges its own (`metrics.font`).
    light: { canvas: PAPER },
    dark: { canvas: INK },
    motion: {
      reveal: { _tag: "Pose", wipe: "right", opacity: 1, easing: "ease-in-out" },
      travel: "ease-in-out",
      easing: "ease-out"
    },
    finish: {
      // Drawn for a film 1280 px wide; finer than this, a screen can't keep the lines apart.
      scale: 0.55,
      colors: {
        ink: { light: INK, dark: PAPER },
        canvas: { light: PAPER, dark: INK },
        mat: { light: "#d9cfb4", dark: "#12302a" },
        half: { light: "#66816f", dark: "#a9bba6" },
        faint: { light: "#cdd1bd", dark: "#426a5b" },
        pale: { light: "#b4c1ae", dark: "#3f6758" },
        // The one other colour a stamp ever gets: its postmark.
        postmark: { light: "#a03328", dark: "#f3b3a4" }
      },
      defs: {
        fills: {
          ...cuts,
          // Slanted and pale under a diagram's own lines, which run level and upright.
          apart: ruled(5, -45, "pale", 0.9),
          "apart-more": ruled(6, 45, "pale", 2),
          marked: ruled(5, -45, "postmark", 2.6),
          "marked-light": ruled(6, -45, "postmark", 0.8),
          sky: {
            _tag: "Pattern",
            kind: "hatch",
            size: 7,
            color: "ink",
            background: "canvas",
            angle: 0,
            strokeWidth: 0.55,
            opacity: 0.5
          },
          dotted: { _tag: "Pattern", kind: "dots", size: 7, color: "ink", background: "canvas" },
          crossed: { _tag: "Pattern", kind: "cross", size: 7, color: "ink", background: "canvas", strokeWidth: 1.2 },
          banded: { _tag: "Pattern", kind: "stripes", size: 13, color: "ink", background: "canvas", angle: -45 }
        }
      },
      surfaces: {
        ...Record.map(TONES, ([tone, angle], name) => engrave(tone, angle, name === "cloud" ? 1 : 1.8)),
        // A diagram's own: a card is bare paper with an outline, and what is set apart is ruled very lightly.
        surface: engrave(0, 0),
        canvas: "canvas",
        subtle: inked("apart", "half", 0.9),
        muted: inked("apart-more", "half", 0.9),
        accentTint: engrave(0.16, 45),
        danger: inked("marked", "postmark"),
        dangerTint: inked("marked-light", "postmark"),
        warning: inked("banded"),
        success: engrave(0.3, 60)
      },
      // Next to each other they differ in darkness, and those as dark as each other in how they are cut.
      series: Array.map(
        ["dotted", cut(0.34, -45), cut(0.5, 90), "banded", cut(0.66, 45), cut(0.16, 0), "crossed", "ink"],
        (fill) => inked(fill)
      ),
      tones: Array.makeBy(8, (i) => [{
        fill: i === 0 ? "canvas" : cut(0.12 + (i / 7) * 0.88, 45),
        stroke: "ink",
        strokeWidth: 0.4
      }]),
      line: {
        stroke: "ink",
        widths: [0.9, 1.8, 4.2],
        cap: "round",
        of: {
          // On what is dark, a line of what is light is paper left bare.
          ...Record.map(Record.filter(TONES, ([tone]) => tone < 0.3), () => "canvas"),
          // With one ink, what stands out is cut deeper.
          accent: { stroke: "ink", strokeWidth: 3 },
          danger: "postmark",
          warning: "postmark",
          success: "ink",
          grid: "faint"
        },
        // With one ink, by how they are broken, and then by how dark they are.
        series: [
          { stroke: "ink" },
          { stroke: "ink", dash: [14, 8] },
          { stroke: "half" },
          { stroke: "ink", dash: [3, 7] },
          { stroke: "half", dash: [14, 8] },
          { stroke: "ink", dash: [18, 6, 3, 6] },
          { stroke: "half", dash: [3, 7] },
          { stroke: "half", dash: [18, 6, 3, 6] }
        ]
      },
      words: {
        fill: ["ink", "canvas"],
        plate: "canvas",
        // Solid like the ink, but a tyre or a strap is no sign: words on it get a label.
        on: { rubber: { fill: "ink", plate: "canvas" } }
      },
      sheet: "canvas"
    }
  }))()

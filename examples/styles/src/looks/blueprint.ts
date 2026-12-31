/** White lines on blue, over a grid: every surface is an outline that draws itself, and hides what is behind it. */
import * as Look from "effect-diagram/Look"
import type * as Scene from "effect-diagram/Scene"
import * as Shape from "effect-diagram/Shape"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import { box } from "../forms.ts"
import { type Light, lights } from "./lights.ts"

const SHEET = "#14406b"
const LINE = "#e9f3ff"

/** What each material is filled with, so that it is told from its neighbours: hatching, or nothing but the sheet. */
const HATCHED = {
  kraft: undefined,
  tape: undefined,
  paper: undefined,
  wall: undefined,
  roof: "close",
  glass: "level",
  metal: "wide",
  rubber: "solid",
  hide: "wide",
  leaf: undefined,
  rock: "wide",
  ground: undefined,
  water: undefined,
  cloud: undefined,
  accent: undefined,
  ink: "solid"
} as const satisfies Record<string, string | undefined>
const WASH: Readonly<Record<Light, string>> = { lit: "wash-lit", plain: "canvas", shade: "wash-shade" }

/** A fill, and an outline that a reveal draws from its start to its end. */
const outlined = (fill: string, stroke = "line", more: Partial<Scene.Coat> = {}): readonly [Scene.Coat, Scene.Coat] => [
  { fill },
  { name: "edge", open: true, stroke, strokeWidth: 1.8, cap: "round", ...more }
]

/** The same, coloured in with its pencil. */
const washed = (fill: string, stroke: string): Scene.Coats => {
  const [face, ...edge] = outlined(fill, stroke)
  return [face, { name: "wash", fill: stroke, opacity: 0.24 }, ...edge]
}

const hatch = (size: number, angle: number, color: string, strokeWidth = 0.7): Scene.FillDef => ({
  _tag: "Pattern",
  kind: "hatch",
  size,
  color,
  background: "canvas",
  strokeWidth,
  angle
})
const tile = (kind: Scene.PatternKind, size: number, color: string): Scene.FillDef => ({
  _tag: "Pattern",
  kind,
  size,
  color,
  background: "canvas",
  strokeWidth: 0.9
})

/** A series in pencils of its own, each hatched its own way, for whoever can't tell the pencils apart. */
const SERIES: ReadonlyArray<readonly [pencil: string, fill: (color: string) => Scene.FillDef]> = [
  ["lilac", (color) => hatch(7, 90, color, 1)],
  ["soft", (color) => tile("stripes", 14, color)],
  ["coral", (color) => hatch(7, 0, color, 1)],
  ["line", (color) => tile("grid", 9, color)],
  ["line", (color) => hatch(8, 45, color, 1)],
  ["aqua", (color) => tile("dots", 9, color)],
  ["mint", (color) => tile("cross", 11, color)],
  // The same pencil as the accent's, so it comes last.
  ["mark", (color) => hatch(8, -45, color, 1)]
]

/** A rule round a drawing of this size: `finish: { frame: border(size) }`. */
export const border = ({ height, width }: Scene.Size): Scene.Coats => [
  { name: "rule", stroke: "soft", strokeWidth: 1.4, outline: Shape.outline(box(18, 18, width - 36, height - 36)) }
]

export const blueprint: Look.Look = /*#__PURE__*/ (() =>
  Look.merge(Look.standard, {
    name: "blueprint",
    // The typeface stays the built-in one, whose tables every program has: an app merges its own (`metrics.font`).
    // Pale on dark by day too, so its colours by name are those of the standard dark palette.
    light: { ...Look.standard.dark, canvas: SHEET, text: LINE },
    dark: { canvas: "#0a2340" },
    motion: {
      reveal: { _tag: "Pose", draw: true, easing: "ease-in-out" },
      travel: "linear",
      easing: "ease-out"
    },
    finish: {
      // Drawn for a film 1280 px wide; a diagram's words and lines are about half as big.
      scale: 0.55,
      colors: {
        canvas: { light: SHEET, dark: "#0a2340" },
        line: { light: LINE, dark: "#dcebfd" },
        soft: { light: "#9cc3e6", dark: "#86aed3" },
        mark: { light: "#ffd166", dark: "#f7cb63" },
        aqua: { light: "#7fd8ff", dark: "#74c9ef" },
        coral: { light: "#ffab98", dark: "#f39d8a" },
        mint: { light: "#93e6b8", dark: "#86d6aa" },
        lilac: { light: "#cdbdff", dark: "#bdaef0" },
        "wash-lit": { light: "#1b4c7c", dark: "#0f2f54" },
        "wash-shade": { light: "#103556", dark: "#071a31" },
        solid: { light: "#0c2947", dark: "#040f1e" },
        pencil: { light: "#6b9ccb", dark: "#5583b0" },
        "grid-small": { light: "#2a5c8d", dark: "#173a61" },
        "grid-large": { light: "#3f74a8", dark: "#24507d" },
        rule: { light: "#5b8cbc", dark: "#3d6c9a" }
      },
      defs: {
        fills: {
          small: { _tag: "Pattern", kind: "grid", size: 20, color: "grid-small", strokeWidth: 0.6 },
          large: { _tag: "Pattern", kind: "grid", size: 100, color: "grid-large", strokeWidth: 1 },
          close: hatch(6, 45, "soft", 0.9),
          wide: hatch(11, 45, "pencil"),
          level: hatch(7, 0, "pencil"),
          ...Record.fromEntries(Array.map(SERIES, ([color, fill], i) => [`series${i + 1}`, fill(color)] as const))
        }
      },
      surfaces: {
        ...Record.map(HATCHED, (fill, name) =>
          lights((light) =>
            outlined(
              fill ?? WASH[light],
              name === "accent" ? "mark" : name === "cloud" || name === "ground" ? "soft" : "line",
              name === "cloud" ? { dash: [8, 6] } : {}
            )
          )),
        // A diagram's own: a card is an outline over the grid, and what is set apart is a wash with a quieter one.
        surface: lights((light) => outlined(WASH[light])),
        canvas: "canvas",
        subtle: outlined("wash-lit", "pencil", { strokeWidth: 1.2 }),
        muted: outlined("wash-shade", "soft", { strokeWidth: 1.2 }),
        accent: lights((light) => washed(WASH[light], "mark")),
        accentTint: outlined("wash-shade", "mark", { strokeWidth: 1.2 }),
        danger: washed("wash-shade", "coral"),
        dangerTint: outlined("wash-shade", "coral", { strokeWidth: 1.2 }),
        warning: outlined("wash-shade", "mark", { dash: [8, 6] }),
        success: outlined("wash-shade", "mint")
      },
      series: Array.map(SERIES, ([color], i) => outlined(`series${i + 1}`, color)),
      tones: Array.makeBy(8, (i) =>
        i === 0
          ? [{ fill: "canvas", stroke: "rule", strokeWidth: 0.8 }]
          : [{ fill: "line", opacity: 0.14 + (i / 7) * 0.86 }]),
      line: {
        stroke: "line",
        widths: [1, 1.8, 3.4],
        cap: "round",
        of: { accent: "mark", danger: "coral", warning: "mark", success: "mint", grid: "rule" },
        // Two pencils that are near each other are told apart by a dash.
        series: [
          { stroke: "lilac" },
          { stroke: "soft", dash: [14, 8] },
          { stroke: "coral" },
          { stroke: "line", dash: [3, 7] },
          { stroke: "line", dash: [14, 8] },
          { stroke: "aqua" },
          { stroke: "mint", dash: [14, 8] },
          { stroke: "mark", dash: [14, 8] }
        ]
      },
      // Pale first here, for the sheet is dark; the sheet's own colour is for words on something filled with lines' white.
      words: { fill: ["line", "canvas"], soft: ["soft", "line", "canvas"], plate: "canvas" },
      sheet: [{ name: "blue", fill: "canvas" }, { name: "small", fill: "small", opacity: 0.5 }, {
        name: "large",
        fill: "large",
        opacity: 0.5
      }]
    }
  }))()

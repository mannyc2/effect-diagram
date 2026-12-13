/**
 * The four looks a diagram can be drawn in: `standard` (the designed default, light and dark), `print`, `contrast`
 * and `mermaid`; the path data of the shapes and line ends they draw; the effects they all define; and the shapes
 * every drawing knows without any.
 * No Schema and no Effect.
 */
import * as Record from "effect/Record"
import * as String from "effect/String"
import type * as Scene from "../scene/sceneTypes.ts"
import type * as Look from "./lookTypes.ts"
import { TypeId } from "./lookTypes.ts"

type Metrics = Look.Metrics

const okabeIto = ["#e69f00", "#56b4e9", "#009e73", "#f0e442", "#0072b2", "#d55e00", "#cc79a7", "#000000"]

/**
 * Unit-box outlines for the shapes drawn as paths (box, round, stadium, the circles and text are drawn natively).
 * Later subpaths are stroked details; a leading `!` marks an outline that is stroked and never filled (s2).
 */
// dprint-ignore: a table, one shape per line
const shapes: Readonly<Record<string, Look.ShapeDef>> = /*#__PURE__*/ (() => {
  const R = "M0 0L1 0L1 1L0 1Z"
  const D = "M0 0L1 0L1 0.86C0.75 0.72 0.75 1.02 0.5 0.9C0.25 0.78 0.25 1.04 0 0.92Z"
  const C = "M0 0.1C0 -0.033 1 -0.033 1 0.1L1 0.9C1 1.033 0 1.033 0 0.9Z M0 0.1C0 0.233 1 0.233 1 0.1"
  const BL = "M0.12 0C0.04 0 0.04 0.04 0.04 0.1L0.04 0.42C0.04 0.48 0 0.5 0 0.5C0 0.5 0.04 0.52 0.04 0.58L0.04 0.9C0.04 0.96 0.04 1 0.12 1"
  const BR = "M0.88 0C0.96 0 0.96 0.04 0.96 0.1L0.96 0.42C0.96 0.48 1 0.5 1 0.5C1 0.5 0.96 0.52 0.96 0.58L0.96 0.9C0.96 0.96 0.96 1 0.88 1"
  const H = "M0.12 0L0.88 0L1 0.5L0.88 1L0.12 1L0 0.5Z"
  const raw: Record<string, string> = {
    diamond: H, hexagon: H,
    parallelogram: "M0.1 0L1 0L0.9 1L0 1Z", "lean-l": "M0 0L0.9 0L1 1L0.1 1Z",
    "trap-b": "M0.1 0L0.9 0L1 1L0 1Z", "trap-t": "M0 0L1 0L0.9 1L0.1 1Z",
    cylinder: C, subroutine: `${R} M0.06 0L0.06 1 M0.94 0L0.94 1`,
    note: "M0 0L0.9 0L1 0.2L1 1L0 1Z M0.9 0L0.9 0.2L1 0.2", odd: "M0 0L1 0L1 1L0 1L0.1 0.5Z",
    "notch-rect": "M0.1 0L1 0L1 1L0 1L0 0.25Z", "lin-rect": `${R} M0.06 0L0.06 1`,
    fork: "M0 0.3L1 0.3L1 0.7L0 0.7Z", hourglass: "M0 0L1 0L0 1L1 1Z",
    brace: `!${BL}`, "brace-r": `!${BR}`, braces: `!${BL} ${BR}`,
    bolt: "M0.6 0L0.15 0.55L0.45 0.55L0.35 1L0.85 0.4L0.55 0.4Z", doc: D,
    delay: "M0 0L0.75 0C1.08 0 1.08 1 0.75 1L0 1Z",
    "h-cyl": "M0.1 0L0.9 0C1.033 0 1.033 1 0.9 1L0.1 1C-0.033 1 -0.033 0 0.1 0Z M0.9 0C0.767 0 0.767 1 0.9 1",
    "lin-cyl": `${C} M0 0.2C0 0.333 1 0.333 1 0.2`,
    "curv-trap": "M0.15 0L0.85 0C1.05 0 1.05 1 0.85 1L0.15 1L0 0.5Z",
    "div-rect": `${R} M0 0.28L1 0.28`, tri: "M0.5 0L1 1L0 1Z",
    "win-pane": `${R} M0.1 0L0.1 1 M0 0.22L1 0.22`, "lin-doc": `${D} M0.07 0L0.07 0.9`,
    "notch-pent": "M0.12 0L0.88 0L1 0.3L1 1L0 1L0 0.3Z", "flip-tri": "M0 0L1 0L0.5 1Z",
    "sl-rect": "M0 0.25L1 0L1 1L0 1Z",
    docs: "M0 0.12L0.9 0.12L0.9 0.86C0.7 0.74 0.65 1.02 0.45 0.92C0.25 0.82 0.2 1.04 0 0.94Z M0.05 0.12L0.05 0.06L0.95 0.06L0.95 0.8 M0.1 0.06L0.1 0L1 0L1 0.74",
    "st-rect": "M0 0.12L0.9 0.12L0.9 1L0 1Z M0.05 0.12L0.05 0.06L0.95 0.06L0.95 0.94L0.9 0.94 M0.1 0.06L0.1 0L1 0L1 0.88L0.95 0.88",
    flag: "M0 0.08C0.25 -0.08 0.25 0.24 0.5 0.08C0.75 -0.08 0.75 0.24 1 0.08L1 0.92C0.75 1.08 0.75 0.76 0.5 0.92C0.25 1.08 0.25 0.76 0 0.92Z",
    "bow-rect": "M0.1 0L1 0C0.9 0.33 0.9 0.67 1 1L0.1 1C0 0.67 0 0.33 0.1 0Z",
    "cross-circ": "M0.5 0C0.776 0 1 0.224 1 0.5C1 0.776 0.776 1 0.5 1C0.224 1 0 0.776 0 0.5C0 0.224 0.224 0 0.5 0Z M0.146 0.146L0.854 0.854 M0.854 0.146L0.146 0.854",
    "tag-doc": `${D} M0.78 0.86L1 0.66`, "tag-rect": `${R} M0.82 1L1 0.78`,
    datastore: `${R} M0 0.14L1 0.14`, folder: "M0 0.12L0.04 0L0.36 0L0.4 0.12L1 0.12L1 1L0 1Z",
    bucket: "M0 0.1C0 -0.033 1 -0.033 1 0.1L0.9 0.9C0.9 1.033 0.1 1.033 0.1 0.9Z M0 0.1C0 0.233 1 0.233 1 0.1",
    console: `${R} M0 0.16L1 0.16 M0.04 0.04L0.07 0.08L0.04 0.12`, browser: `${R} M0 0.16L1 0.16`,
    person: "M0 1L0 0.62C0 0.48 0.25 0.42 0.5 0.42C0.75 0.42 1 0.48 1 0.62L1 1Z M0.5 0C0.6 0 0.68 0.08 0.68 0.18C0.68 0.28 0.6 0.36 0.5 0.36C0.4 0.36 0.32 0.28 0.32 0.18C0.32 0.08 0.4 0 0.5 0Z",
    bang: "M0.5 0L0.638 0.167L0.854 0.146L0.833 0.362L1 0.5L0.833 0.638L0.854 0.854L0.638 0.833L0.5 1L0.362 0.833L0.146 0.854L0.167 0.638L0 0.5L0.167 0.362L0.146 0.146L0.362 0.167Z",
    cloud: "M0.25 0.9C0.06 0.9 0 0.72 0.08 0.6C0 0.42 0.12 0.26 0.28 0.3C0.34 0.08 0.6 0.06 0.68 0.24C0.84 0.16 1 0.3 0.94 0.5C1.04 0.64 0.96 0.9 0.76 0.9Z"
  }
  return Record.map(raw, (path) => (String.startsWith(path, "!") ? { path, filled: false } : { path }))
})()

/** Shapes and line ends every drawing knows without path data. */
export const NATIVE_SHAPES: ReadonlyArray<string> = [
  "box",
  "round",
  "stadium",
  "circle",
  "sm-circ",
  "f-circ",
  "fr-circ",
  "dbl-circ",
  "text"
]
/** Line ends every drawing knows without path data. */
export const NATIVE_MARKERS: ReadonlyArray<string> = ["none"]

// dprint-ignore: a table, a few metrics per line
const metrics: Metrics = {
  // No `src`: the face is the bundled one, and a page embeds its data only by asking (`effect-diagram/fonts/geist`).
  font: { family: "Geist ED", size: 14, weight: 400, lineHeight: 20 / 14 },
  mono: { family: "ui-monospace", size: 13, weight: 400, lineHeight: 20 / 13 },
  type: {
    caption: { size: 12, line: 16, weight: 500 }, body: { size: 14, line: 20, weight: 400 },
    label: { size: 14, line: 20, weight: 500 }, heading: { size: 16, line: 24, weight: 600 },
    title: { size: 20, line: 28, weight: 600 }
  },
  space: { grid: 4, nodePadding: [10, 14], groupPadding: 20, margin: { wide: 32, narrow: 16 } }, density: "regular",
  stroke: { grid: 1, border: 1, edge: 1.5, emphasis: 2 }, radius: { node: 8, group: 12, bar: 3 },
  arrowhead: { lengthPerStroke: 6, halfWidthPerStroke: 3 }, curve: "curved", label: { wrap: 14, maxLines: 4 },
  minText: 12, maxWidth: { gantt: 1200, xychart: 960 }, readingWidth: 816
}

export const dash = { reply: "5 4", deadEnd: "4 3" }

/**
 * The effects every built-in look defines: two soft shadows, a hard one in the ink's colour, a sticker's white
 * outline with its own shadow, a glow in the accent, and paper grain.
 */
// dprint-ignore: a table, one effect per line
export const effects: Readonly<Record<string, Scene.EffectDef>> = {
  "shadow-sm": { _tag: "Shadow", dx: 0, dy: 1, blur: 2, color: "#000000", opacity: 0.18 },
  "shadow-md": { _tag: "Shadow", dx: 0, dy: 4, blur: 8, color: "#000000", opacity: 0.2 },
  "shadow-hard": { _tag: "Shadow", dx: 4, dy: 4, blur: 0, color: "text" },
  sticker: { _tag: "Sticker", width: 4, color: "#ffffff", shadow: { dx: 0, dy: 2, blur: 3, color: "#000000", opacity: 0.25 } },
  "glow-accent": { _tag: "Glow", blur: 6, color: "accent", opacity: 0.6 },
  "grain-paper": { _tag: "Grain", amount: 0.25, color: "text", seed: 7 }
}

/** The designed default (r11's tokens), light and dark. */
// dprint-ignore: palettes are tables, a few tokens per line
export const standard: Look.Look = {
  [TypeId]: TypeId,
  name: "standard",
  metrics,
  light: {
    canvas: "#ffffff", surface: "#ffffff", subtle: "#f5f7f9", muted: "#edf0f5", grid: "#dfe3e8", border: "#808790",
    edge: "#565e69", strong: "#202730", text: "#1a2028", text2: "#535c66", textOnAccent: "#ffffff", accent: "#3764cd",
    accentTint: "#eff4fd", accentLine: "#587dce", accentText: "#1c45ab", danger: "#c92f33", dangerTint: "#fdf0ef",
    warning: "#b97424", success: "#14874e",
    categorical: okabeIto,
    sequential: ["#e4efff", "#bad1ff", "#8aadf4", "#5d88e7", "#3764cd", "#2047a6", "#13317a"],
    diverging: ["#3764cd", "#7f9edd", "#c4d1ec", "#eff2f5", "#f1cdab", "#e59b5b", "#cb6620"],
    dash
  },
  dark: {
    canvas: "#111418", surface: "#191d23", subtle: "#161a1f", muted: "#1d2228", grid: "#2c3136", border: "#6e757e",
    edge: "#989fa8", strong: "#dadee5", text: "#eceff2", text2: "#b5bbc2", textOnAccent: "#03060d", accent: "#94b7fe",
    accentTint: "#1a2438", accentLine: "#5b7ec8", accentText: "#acc4f6", danger: "#f2716a", dangerTint: "#351c1a",
    warning: "#eca851", success: "#57bc80",
    categorical: ["#e69f00", "#56b4e9", "#2bb98f", "#f0e442", "#4a9fdf", "#f07b3f", "#d98db8", "#e8e8e8"],
    sequential: ["#212d47", "#2e4678", "#3f60a7", "#587dce", "#759cef", "#9dbdff", "#cddeff"],
    diverging: ["#759cef", "#5370ac", "#35425d", "#23272b", "#694323", "#ad6723", "#ea9344"],
    dash
  },
  shapes,
  markers: {
    arrow: { path: "M0 0L1 0.5L0 1Z", size: 6, filled: true },
    circle: { path: "M0.5 0C0.776 0 1 0.224 1 0.5C1 0.776 0.776 1 0.5 1C0.224 1 0 0.776 0 0.5C0 0.224 0.224 0 0.5 0Z", size: 5, filled: true },
    cross: { path: "M0 0L1 1 M1 0L0 1", size: 5, filled: false }
  },
  motion: { duration: 200, easing: "ease-in-out" },
  rules: [],
  defs: { effects }
}

/** Print and e-ink: greys eight steps apart in lightness, and fills hatched with straight strokes. Light only. */
// dprint-ignore: palettes are tables, a few tokens per line
export const print: Look.Look = /*#__PURE__*/ (() => ({
  ...standard,
  name: "print",
  light: {
    canvas: "#ffffff", surface: "#ffffff", subtle: "#f5f5f5", muted: "#ebebeb", grid: "#d9d9d9", border: "#767676",
    edge: "#595959", strong: "#262626", text: "#111111", text2: "#4d4d4d", textOnAccent: "#ffffff", accent: "#333333",
    accentTint: "#f0f0f0", accentLine: "#555555", accentText: "#222222", danger: "#000000", dangerTint: "#e6e6e6",
    warning: "#404040", success: "#595959",
    categorical: ["#1b1b1b", "#303030", "#484848", "#606060", "#7a7a7a", "#959595", "#b1b1b1", "#cecece"],
    sequential: ["#f2f2f2", "#d7d7d7", "#bababa", "#9b9b9b", "#7a7a7a", "#5b5b5b", "#3d3d3d"],
    diverging: ["#2e2e2e", "#636363", "#9e9e9e", "#f2f2f2", "#9e9e9e", "#636363", "#2e2e2e"],
    dash
  },
  dark: undefined
}))()

/** High contrast: 7:1 text, black or white lines a step heavier, and no tints. */
// dprint-ignore: palettes are tables, a few tokens per line
export const contrast: Look.Look = /*#__PURE__*/ (() => ({
  ...standard,
  name: "contrast",
  metrics: { ...metrics, stroke: { grid: 1, border: 1.5, edge: 2, emphasis: 3 } },
  light: {
    canvas: "#ffffff", surface: "#ffffff", subtle: "#ffffff", muted: "#ffffff", grid: "#8a8a8a", border: "#000000",
    edge: "#000000", strong: "#000000", text: "#000000", text2: "#2b2b2b", textOnAccent: "#ffffff", accent: "#0040c1",
    accentTint: "#ffffff", accentLine: "#0040c1", accentText: "#0033a0", danger: "#b00020", dangerTint: "#ffffff",
    warning: "#8a4b00", success: "#006b2e",
    categorical: ["#000000", "#0040c1", "#b00020", "#006b2e", "#8a4b00", "#6a1b9a", "#00707a", "#5c5c5c"],
    sequential: ["#d6e2ff", "#a8c1ff", "#7a9ff5", "#4d7de6", "#2a5cd0", "#0040c1", "#002a80"],
    diverging: ["#0040c1", "#5b84e0", "#b3c6f2", "#ffffff", "#f2c4a0", "#d9822b", "#8a4b00"],
    dash
  },
  dark: {
    canvas: "#000000", surface: "#000000", subtle: "#000000", muted: "#000000", grid: "#8a8a8a", border: "#ffffff",
    edge: "#ffffff", strong: "#ffffff", text: "#ffffff", text2: "#e0e0e0", textOnAccent: "#000000", accent: "#8ab4ff",
    accentTint: "#000000", accentLine: "#8ab4ff", accentText: "#a8c7ff", danger: "#ff8a8a", dangerTint: "#000000",
    warning: "#ffc266", success: "#6fdc8c",
    categorical: ["#ffffff", "#8ab4ff", "#ff8a8a", "#6fdc8c", "#ffc266", "#d7a6ff", "#5fe0e0", "#b0b0b0"],
    sequential: ["#0a1a40", "#14306e", "#2050a8", "#3a72d8", "#5f93f0", "#8ab4ff", "#c2d8ff"],
    diverging: ["#8ab4ff", "#4f78c4", "#24365c", "#000000", "#5c3a14", "#c47f2a", "#ffc266"],
    dash
  }
}))()

/** Mermaid's default theme (#ececff nodes, #9370db borders, #333 lines and text, #ffffde clusters). Light only. */
// dprint-ignore: palettes are tables, a few tokens per line
export const mermaid: Look.Look = /*#__PURE__*/ (() => ({
  ...standard,
  name: "mermaid",
  metrics: {
    ...metrics,
    font: { family: "trebuchet ms", size: 16, weight: 400, lineHeight: 1.5 },
    type: {
      caption: { size: 12, line: 18, weight: 400 }, body: { size: 16, line: 24, weight: 400 },
      label: { size: 16, line: 24, weight: 400 }, heading: { size: 16, line: 24, weight: 600 },
      title: { size: 18, line: 27, weight: 600 }
    },
    stroke: { grid: 1, border: 1, edge: 2, emphasis: 3 },
    radius: { node: 0, group: 0, bar: 0 }
  },
  light: {
    canvas: "#ffffff", surface: "#ececff", subtle: "#ffffde", muted: "#e8e8e8", grid: "#e0e0e0", border: "#9370db",
    edge: "#333333", strong: "#333333", text: "#333333", text2: "#555555", textOnAccent: "#000000", accent: "#9370db",
    accentTint: "#ececff", accentLine: "#9370db", accentText: "#5a3d99", danger: "#c62828", dangerTint: "#ffebee",
    warning: "#aaaa33", success: "#2e7d32",
    categorical: okabeIto, sequential: standard.light.sequential, diverging: standard.light.diverging,
    dash: { reply: "3 3", deadEnd: "3 3" }
  },
  dark: undefined,
  shapes: { ...shapes, diamond: { path: "M0.5 0L1 0.5L0.5 1L0 0.5Z" } }
}))()

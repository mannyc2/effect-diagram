/**
 * The plain half of `Look`: the five looks, merging, per-type refinement, which half a change touched, the audit,
 * a look from one colour, authors' colours as washes, and the styler. No Schema, so a page that only draws loads none.
 */
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import * as Color from "./color.ts"
import * as Keys from "./keys.ts"

type Palette = Look.Palette
type Metrics = Look.Metrics
type Metric = NonNullable<Look.Override["metrics"]>
/** An override that may carry per-type refinements: a whole look passed to `merge` does. */
type Over = Look.Override & { readonly types?: Readonly<Record<string, Look.Override>> | undefined }
type Key = Exclude<keyof Palette, "categorical" | "sequential" | "diverging" | "dash">

const okabeIto = ["#e69f00", "#56b4e9", "#009e73", "#f0e442", "#0072b2", "#d55e00", "#cc79a7", "#000000"]

/**
 * Unit-box outlines for the shapes drawn as paths (box, round, stadium, the circles and text are drawn natively).
 * Later subpaths are stroked details; a leading `!` marks an outline that is stroked and never filled (s2).
 */
// dprint-ignore: a table, one shape per line
const shapes: Readonly<Record<string, Look.ShapeDef>> = {
  diamond: { path: "M0.12 0L0.88 0L1 0.5L0.88 1L0.12 1L0 0.5Z" },
  hexagon: { path: "M0.12 0L0.88 0L1 0.5L0.88 1L0.12 1L0 0.5Z" },
  parallelogram: { path: "M0.1 0L1 0L0.9 1L0 1Z" },
  "lean-l": { path: "M0 0L0.9 0L1 1L0.1 1Z" },
  "trap-b": { path: "M0.1 0L0.9 0L1 1L0 1Z" },
  "trap-t": { path: "M0 0L1 0L0.9 1L0.1 1Z" },
  cylinder: { path: "M0 0.1C0 -0.033 1 -0.033 1 0.1L1 0.9C1 1.033 0 1.033 0 0.9Z M0 0.1C0 0.233 1 0.233 1 0.1" },
  subroutine: { path: "M0 0L1 0L1 1L0 1Z M0.06 0L0.06 1 M0.94 0L0.94 1" },
  note: { path: "M0 0L0.9 0L1 0.2L1 1L0 1Z M0.9 0L0.9 0.2L1 0.2" },
  odd: { path: "M0 0L1 0L1 1L0 1L0.1 0.5Z" },
  "notch-rect": { path: "M0.1 0L1 0L1 1L0 1L0 0.25Z" },
  "lin-rect": { path: "M0 0L1 0L1 1L0 1Z M0.06 0L0.06 1" },
  fork: { path: "M0 0.3L1 0.3L1 0.7L0 0.7Z" },
  hourglass: { path: "M0 0L1 0L0 1L1 1Z" },
  brace: { path: "!M0.12 0C0.04 0 0.04 0.04 0.04 0.1L0.04 0.42C0.04 0.48 0 0.5 0 0.5C0 0.5 0.04 0.52 0.04 0.58L0.04 0.9C0.04 0.96 0.04 1 0.12 1" },
  "brace-r": { path: "!M0.88 0C0.96 0 0.96 0.04 0.96 0.1L0.96 0.42C0.96 0.48 1 0.5 1 0.5C1 0.5 0.96 0.52 0.96 0.58L0.96 0.9C0.96 0.96 0.96 1 0.88 1" },
  braces: { path: "!M0.12 0C0.04 0 0.04 0.04 0.04 0.1L0.04 0.42C0.04 0.48 0 0.5 0 0.5C0 0.5 0.04 0.52 0.04 0.58L0.04 0.9C0.04 0.96 0.04 1 0.12 1 M0.88 0C0.96 0 0.96 0.04 0.96 0.1L0.96 0.42C0.96 0.48 1 0.5 1 0.5C1 0.5 0.96 0.52 0.96 0.58L0.96 0.9C0.96 0.96 0.96 1 0.88 1" },
  bolt: { path: "M0.6 0L0.15 0.55L0.45 0.55L0.35 1L0.85 0.4L0.55 0.4Z" },
  doc: { path: "M0 0L1 0L1 0.86C0.75 0.72 0.75 1.02 0.5 0.9C0.25 0.78 0.25 1.04 0 0.92Z" },
  delay: { path: "M0 0L0.75 0C1.08 0 1.08 1 0.75 1L0 1Z" },
  "h-cyl": { path: "M0.1 0L0.9 0C1.033 0 1.033 1 0.9 1L0.1 1C-0.033 1 -0.033 0 0.1 0Z M0.9 0C0.767 0 0.767 1 0.9 1" },
  "lin-cyl": { path: "M0 0.1C0 -0.033 1 -0.033 1 0.1L1 0.9C1 1.033 0 1.033 0 0.9Z M0 0.1C0 0.233 1 0.233 1 0.1 M0 0.2C0 0.333 1 0.333 1 0.2" },
  "curv-trap": { path: "M0.15 0L0.85 0C1.05 0 1.05 1 0.85 1L0.15 1L0 0.5Z" },
  "div-rect": { path: "M0 0L1 0L1 1L0 1Z M0 0.28L1 0.28" },
  tri: { path: "M0.5 0L1 1L0 1Z" },
  "win-pane": { path: "M0 0L1 0L1 1L0 1Z M0.1 0L0.1 1 M0 0.22L1 0.22" },
  "lin-doc": { path: "M0 0L1 0L1 0.86C0.75 0.72 0.75 1.02 0.5 0.9C0.25 0.78 0.25 1.04 0 0.92Z M0.07 0L0.07 0.9" },
  "notch-pent": { path: "M0.12 0L0.88 0L1 0.3L1 1L0 1L0 0.3Z" },
  "flip-tri": { path: "M0 0L1 0L0.5 1Z" },
  "sl-rect": { path: "M0 0.25L1 0L1 1L0 1Z" },
  docs: { path: "M0 0.12L0.9 0.12L0.9 0.86C0.7 0.74 0.65 1.02 0.45 0.92C0.25 0.82 0.2 1.04 0 0.94Z M0.05 0.12L0.05 0.06L0.95 0.06L0.95 0.8 M0.1 0.06L0.1 0L1 0L1 0.74" },
  "st-rect": { path: "M0 0.12L0.9 0.12L0.9 1L0 1Z M0.05 0.12L0.05 0.06L0.95 0.06L0.95 0.94L0.9 0.94 M0.1 0.06L0.1 0L1 0L1 0.88L0.95 0.88" },
  flag: { path: "M0 0.08C0.25 -0.08 0.25 0.24 0.5 0.08C0.75 -0.08 0.75 0.24 1 0.08L1 0.92C0.75 1.08 0.75 0.76 0.5 0.92C0.25 1.08 0.25 0.76 0 0.92Z" },
  "bow-rect": { path: "M0.1 0L1 0C0.9 0.33 0.9 0.67 1 1L0.1 1C0 0.67 0 0.33 0.1 0Z" },
  "cross-circ": { path: "M0.5 0C0.776 0 1 0.224 1 0.5C1 0.776 0.776 1 0.5 1C0.224 1 0 0.776 0 0.5C0 0.224 0.224 0 0.5 0Z M0.146 0.146L0.854 0.854 M0.854 0.146L0.146 0.854" },
  "tag-doc": { path: "M0 0L1 0L1 0.86C0.75 0.72 0.75 1.02 0.5 0.9C0.25 0.78 0.25 1.04 0 0.92Z M0.78 0.86L1 0.66" },
  "tag-rect": { path: "M0 0L1 0L1 1L0 1Z M0.82 1L1 0.78" },
  datastore: { path: "M0 0L1 0L1 1L0 1Z M0 0.14L1 0.14" },
  folder: { path: "M0 0.12L0.04 0L0.36 0L0.4 0.12L1 0.12L1 1L0 1Z" },
  bucket: { path: "M0 0.1C0 -0.033 1 -0.033 1 0.1L0.9 0.9C0.9 1.033 0.1 1.033 0.1 0.9Z M0 0.1C0 0.233 1 0.233 1 0.1" },
  console: { path: "M0 0L1 0L1 1L0 1Z M0 0.16L1 0.16 M0.04 0.04L0.07 0.08L0.04 0.12" },
  browser: { path: "M0 0L1 0L1 1L0 1Z M0 0.16L1 0.16" },
  person: { path: "M0 1L0 0.62C0 0.48 0.25 0.42 0.5 0.42C0.75 0.42 1 0.48 1 0.62L1 1Z M0.5 0C0.6 0 0.68 0.08 0.68 0.18C0.68 0.28 0.6 0.36 0.5 0.36C0.4 0.36 0.32 0.28 0.32 0.18C0.32 0.08 0.4 0 0.5 0Z" },
  bang: { path: "M0.5 0L0.638 0.167L0.854 0.146L0.833 0.362L1 0.5L0.833 0.638L0.854 0.854L0.638 0.833L0.5 1L0.362 0.833L0.146 0.854L0.167 0.638L0 0.5L0.167 0.362L0.146 0.146L0.362 0.167Z" },
  cloud: { path: "M0.25 0.9C0.06 0.9 0 0.72 0.08 0.6C0 0.42 0.12 0.26 0.28 0.3C0.34 0.08 0.6 0.06 0.68 0.24C0.84 0.16 1 0.3 0.94 0.5C1.04 0.64 0.96 0.9 0.76 0.9Z" }
}

/** Shapes and line ends every drawing knows without path data. */
const NATIVE = ["box", "round", "stadium", "circle", "sm-circ", "f-circ", "fr-circ", "dbl-circ", "text", "none"]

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

const dash = { reply: "5 4", deadEnd: "4 3" }

/** The designed default (r11's tokens), light and dark. */
// dprint-ignore: palettes are tables, a few tokens per line
export const standard: Look.Look = {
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
  rules: []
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
  dark: undefined,
  sketch: { roughness: 0, fill: "hachure" }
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

/** The standard look drawn by hand. */
export const sketch: Look.Look =
  /*#__PURE__*/ (() => ({ ...standard, name: "sketch", sketch: { roughness: 1.2, fill: "hachure" } }))()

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

// dprint-ignore: one line per group of metrics
const metricsOf = (m: Metrics, o: Look.Override["metrics"]): Metrics =>
  o === undefined ? m : {
    font: { ...m.font, ...o.font }, mono: { ...m.mono, ...o.mono }, type: { ...m.type, ...o.type },
    space: { ...m.space, ...o.space }, density: o.density ?? m.density, stroke: { ...m.stroke, ...o.stroke },
    radius: { ...m.radius, ...o.radius }, arrowhead: { ...m.arrowhead, ...o.arrowhead }, curve: o.curve ?? m.curve,
    label: { ...m.label, ...o.label }, minText: o.minText ?? m.minText, maxWidth: { ...m.maxWidth, ...o.maxWidth },
    readingWidth: o.readingWidth ?? m.readingWidth
  }

/** Two overrides' metrics as one: a group both set, one level deep; the rest, the later's. */
// dprint-ignore: one line per group of metrics
const both = (x: Metric, y: Metric): Metric => ({
  ...x, ...y,
  ...(x.font && y.font && { font: { ...x.font, ...y.font } }),
  ...(x.mono && y.mono && { mono: { ...x.mono, ...y.mono } }),
  ...(x.type && y.type && { type: { ...x.type, ...y.type } }),
  ...(x.space && y.space && { space: { ...x.space, ...y.space } }),
  ...(x.stroke && y.stroke && { stroke: { ...x.stroke, ...y.stroke } }),
  ...(x.radius && y.radius && { radius: { ...x.radius, ...y.radius } }),
  ...(x.arrowhead && y.arrowhead && { arrowhead: { ...x.arrowhead, ...y.arrowhead } }),
  ...(x.label && y.label && { label: { ...x.label, ...y.label } }),
  ...(x.maxWidth && y.maxWidth && { maxWidth: { ...x.maxWidth, ...y.maxWidth } })
})

/** Two overrides as one: objects one level deep, the later winning; rules concatenated. Associative. */
// dprint-ignore: one line per field both may set
export const combine = (a: Look.Override, b: Look.Override): Look.Override => ({
  ...a, ...b,
  ...(a.metrics && b.metrics && { metrics: both(a.metrics, b.metrics) }),
  ...(a.light && b.light && { light: { ...a.light, ...b.light } }),
  ...(a.dark && b.dark && { dark: { ...a.dark, ...b.dark } }),
  ...(a.shapes && b.shapes && { shapes: { ...a.shapes, ...b.shapes } }),
  ...(a.markers && b.markers && { markers: { ...a.markers, ...b.markers } }),
  ...(a.rules && b.rules && { rules: [...a.rules, ...b.rules] })
})

/** Overrides merged left to right: objects one level deep, rules concatenated, types merged per type. */
export const merge = (look: Look.Look, ...overrides: ReadonlyArray<Over | undefined>): Look.Look =>
  overrides.reduce<Look.Look>((out, o) =>
    o === undefined ? out : {
      ...out,
      name: o.name ?? out.name,
      metrics: metricsOf(out.metrics, o.metrics),
      light: { ...out.light, ...o.light },
      dark: o.dark === undefined ? out.dark : { ...(out.dark ?? out.light), ...o.dark },
      sketch: o.sketch ?? out.sketch,
      shapes: { ...out.shapes, ...o.shapes },
      markers: { ...out.markers, ...o.markers },
      rules: [...out.rules, ...(o.rules ?? [])],
      types: o.types === undefined ? out.types : {
        ...out.types,
        ...Object.fromEntries(Object.entries(o.types).map(([t, v]) => [t, combine(out.types?.[t] ?? {}, v)]))
      }
    }, look)

/** The look one type sees: the base, then its per-type refinements. */
export const forType = (look: Look.Look, type: string): Look.Look => {
  const own = look.types?.[type]
  return own === undefined ? look : merge(look, own)
}

/**
 * The rules one type sees, as `forType(look, type).rules` holds them, with nothing else of the look merged: a drawing
 * that paints by rules needs no more, so its entry carries no `merge`.
 */
export const rulesOf = (look: Look.Look, type: string): ReadonlyArray<Look.Rule> => [
  ...look.rules,
  ...(look.types?.[type]?.rules ?? [])
]

/** Rule fields that change what is measured or how much room a part takes. */
const LAYOUT = ["size", "weight", "font", "shape", "icon", "hidden"] as const
const layoutOf = (look: Look.Look) => {
  const rules = (list: ReadonlyArray<Look.Rule> | undefined) => list?.map((r) => [r.when, LAYOUT.map((f) => r.set[f])])
  const m = (o: Look.Override["metrics"]) => o === undefined ? o : { ...o, font: { ...o.font, src: undefined } }
  return [
    m(look.metrics),
    rules(look.rules),
    Object.entries(look.types ?? {}).map(([t, o]) => [t, m(o.metrics), rules(o.rules)])
  ]
}

/** Which half of a look a change touched: `layout` needs a new layout, `paint` only `Scene.repaint`. */
export const affects = (before: Look.Look, after: Look.Look): "layout" | "paint" | "none" =>
  !Keys.same(layoutOf(before), layoutOf(after)) ? "layout" : Keys.same(before, after) ? "none" : "paint"

const has = <T extends object>(o: T, k: PropertyKey): k is keyof T => Object.hasOwn(o, k)

/** A token's colour in a palette: `accent`, `categorical.3`; undefined when the palette names none. */
export const colorOf = (palette: Palette | undefined, token: string): string | undefined => {
  const [name = "", index] = token.split(".")
  if (palette === undefined || !has(palette, name)) return undefined
  const value = palette[name]
  return typeof value === "string"
    ? index === undefined ? value : undefined
    : "length" in value && index !== undefined
    ? value[Number(index)]
    : undefined
}

/** A token's swatch in a look, or undefined when the look names no such colour. */
export const swatchOf = (look: Look.Look, token: string): Scene.Swatch | undefined => {
  const light = colorOf(look.light, token)
  return light === undefined ? undefined : { light, dark: colorOf(look.dark, token) }
}

export const schemesOf = (look: Look.Look): ReadonlyArray<readonly ["light" | "dark", Palette]> =>
  look.dark === undefined ? [["light", look.light]] : [["light", look.light], ["dark", look.dark]]

/** The colour pairs `audit` holds to 4.5:1 (words) and 3:1 (lines that identify something), by contrast job (r11). */
export const TEXT: ReadonlyArray<readonly [Key, ReadonlyArray<Key>]> = [
  ["text", ["canvas", "surface", "subtle", "muted", "accentTint"]],
  ["text2", ["canvas", "surface", "subtle", "muted", "accentTint"]],
  ["accentText", ["canvas", "accentTint", "surface"]],
  ["textOnAccent", ["accent"]]
]
export const LINES: ReadonlyArray<readonly [Key, ReadonlyArray<Key>]> = [
  ["border", ["canvas", "surface", "subtle", "muted"]],
  ["edge", ["canvas", "surface", "subtle", "accentTint"]],
  ["accentLine", ["accentTint", "canvas", "surface"]],
  ["accent", ["canvas", "surface", "subtle"]],
  ["strong", ["canvas"]]
]

/** Two series colours closer than this in OKLab (about 5 ΔE) are too alike to tell apart. */
const SEPARATION = 0.05

/**
 * `fg` moved in OKLCH lightness, away from its backgrounds, until it keeps `min` against each of them; undefined
 * when no lightness does.
 */
export const nudge = (fg: string, bgs: ReadonlyArray<string>, min: number): string | undefined => {
  const c = Color.rgba(fg)
  if (c === undefined) return undefined
  const [L, C, H] = Color.oklch(c)
  const under = bgs.map((bg) => Color.oklch(Color.rgba(bg) ?? [255, 255, 255, 1])[0])
  const away = L <= under.reduce((a, b) => a + b, 0) / Math.max(1, under.length) ? -1 : 1
  for (let k = 0; k <= 50; k++) {
    const next = Color.fromOklch(Math.min(1, Math.max(0, L + away * k * 0.02)), C, H)
    if (bgs.every((bg) => (Color.ratio(next, bg) ?? 0) >= min)) return next
  }
  return undefined
}

type Code = Problem.Problem["code"]
type More = Partial<Problem.Problem>
/** A problem at `at` (`wrong-value` at `error`, the rest at `warning`); `value`, when given, is its replace fix. */
const problem = (code: Code, at: string, message: string, more: More, value?: string | number): Problem.Problem => {
  const fix = value === undefined ? {} : { fix: [{ op: "replace" as const, path: at, value }] }
  return { code, severity: code === "wrong-value" ? "error" : "warning", at, message, ...more, ...fix }
}

/** Text contrast (4.5:1), mark contrast (3:1), series separation, text under the floor, unknown names. */
export const audit = (look: Look.Look): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  for (const [scheme, p] of schemesOf(look)) {
    for (const [pairs, min] of [[TEXT, 4.5], [LINES, 3]] as const) {
      for (const [fg, bgs] of pairs) {
        const low = bgs.filter((bg) => (Color.ratio(p[fg], p[bg]) ?? 0) < min)
        const message = `${fg} ${p[fg]} on ${
          low.map((bg) => `${bg} ${p[bg]}`).join(", ")
        } in ${scheme} is under ${min}:1`
        const code = Color.rgba(p[fg]) === undefined ? "wrong-value" : "low-contrast"
        const more = { expected: min, related: low.map((bg) => `/${scheme}/${bg}`) }
        const fixed = low.length === 0 ? undefined : nudge(p[fg], bgs.map((bg) => p[bg]), min)
        if (low.length > 0) out.push(problem(code, `/${scheme}/${fg}`, message, more, fixed))
      }
    }
    p.categorical.forEach((a, i) =>
      p.categorical.slice(0, i).forEach((b, j) => {
        const [d, at] = [Color.distance(a, b), `/${scheme}/categorical/`]
        const [message, related] = [`${a} and ${b} are ${d.toFixed(3)} apart`, [at + j]]
        if (d < SEPARATION) out.push(problem("series-too-close", at + i, message, { expected: SEPARATION, related }))
      })
    )
  }
  const { minText, type } = look.metrics
  const floor = Math.max(11, minText)
  if (minText < 11) out.push(problem("small-text", "/metrics/minText", `the floor is ${minText} px, under 11`, {}, 12))
  for (const [name, step] of Object.entries(type)) {
    const message = `${name} is ${step.size} px, under ${floor}`
    if (step.size < floor) out.push(problem("small-text", `/metrics/type/${name}/size`, message, { expected: floor }))
  }
  look.rules.forEach((rule, i) => {
    for (const field of ["shape", "head", "tail", "fill", "stroke", "color"] as const) {
      const [value, at] = [rule.set[field], `/rules/${i}/set/${field}`]
      if (value === undefined) continue
      if (field === "fill" || field === "stroke" || field === "color") {
        if (colorOf(look.light, value) !== undefined || Color.rgba(value) !== undefined) continue
        const message = `${value} is neither a token of the look nor a CSS colour`
        out.push(problem("wrong-value", at, message, {}, Keys.nearest(value, Object.keys(look.light))))
      } else {
        const known = field === "shape" ? look.shapes : look.markers
        const expected = [...Object.keys(known), ...NATIVE]
        const code = field === "shape" ? "unknown-shape" : "unknown-marker"
        if (!expected.includes(value)) out.push(problem(code, at, `${value} is not defined by the look`, { expected }))
      }
    }
  })
  for (const type of Object.keys(look.types ?? {})) {
    const base = new Set(out.map((p) => p.message))
    for (const p of audit({ ...forType(look, type), types: undefined })) {
      const fix = p.fix?.map((op) => ({ ...op, path: `/types/${type}${op.path}` }))
      if (!base.has(p.message)) out.push({ ...p, at: `/types/${type}${p.at}`, ...(fix && { fix }) })
    }
  }
  return out
}

/** Every failing pair's foreground nudged until it passes; lines first, since `accent` is a background for words. */
const settle = (p: Palette): Palette => {
  const out: Record<Key, string> = { ...p }
  for (const [pairs, min] of [[LINES, 3], [TEXT, 4.5]] as const) {
    for (const [fg, bgs] of pairs) out[fg] = nudge(out[fg], bgs.map((bg) => out[bg]), min) ?? out[fg]
  }
  return { ...p, ...out }
}

/** A palette at one hue over a canvas: neutrals tinted toward the accent, ink on the side away from the canvas. */
// dprint-ignore: a palette is a table, a few tokens per line
const paletteFor = (canvas: string, accent: string, H: number, C: number): Palette => {
  const L = Color.oklch(Color.rgba(canvas) ?? [255, 255, 255, 1])[0]
  const s = L > 0.6 ? -1 : 1
  const at = (dl: number, c: number, h = H) => Color.fromOklch(Math.min(1, Math.max(0, L + s * dl)), c, h)
  const toward = (h: number) => h + (((H - h + 540) % 360) - 180) * 0.15
  const ink = (bg: string) => ((Color.ratio("#ffffff", bg) ?? 0) >= (Color.ratio("#000000", bg) ?? 0) ? "#ffffff" : "#000000")
  const p = settle({
    canvas, surface: canvas, subtle: at(0.02, 0.006), muted: at(0.04, 0.01), grid: at(0.1, 0.012), border: at(0.42, 0.015),
    edge: at(0.55, 0.02), strong: at(0.78, 0.02), text: at(0.82, 0.02), text2: at(0.55, 0.02), textOnAccent: "#ffffff",
    accent: s < 0 ? accent : at(0.62, C), accentTint: at(0.035, Math.min(C, 0.04)), accentLine: at(0.4, C * 0.8),
    accentText: at(0.6, C), danger: at(0.45, 0.17, toward(27)), dangerTint: at(0.035, 0.03, toward(27)),
    warning: at(0.4, 0.13, toward(65)), success: at(0.45, 0.13, toward(150)),
    categorical: Array.from({ length: 8 }, (_, i) => Color.fromOklch(s < 0 ? 0.62 : 0.74, 0.14, (H + i * 45) % 360)),
    sequential: Array.from({ length: 7 }, (_, i) => at(0.05 + i * 0.11, C * (0.3 + i * 0.1))),
    diverging: [...[0.5, 0.3, 0.1].map((d) => at(d, C)), at(0.02, 0.005), ...[0.1, 0.3, 0.5].map((d) => at(d, C, H + 180))],
    dash
  })
  return { ...p, textOnAccent: ink(p.accent) }
}

/** A full look from one brand colour, checked by `audit` and nudged until it passes. */
export const derive = (from: Parameters<typeof Look.derive>[0]): Look.Look => {
  const [, C, H] = Color.oklch(Color.rgba(from.accent) ?? [55, 100, 205, 1])
  const light = paletteFor(from.background ?? "#ffffff", from.accent, H, C)
  const dark = paletteFor(Color.fromOklch(0.18, 0.012, H), from.accent, H, C)
  return merge(standard, {
    name: from.name ?? "derived",
    light,
    dark,
    metrics: { ...(from.font && { font: from.font }), ...(from.density && { density: from.density }) },
    ...(from.rules && { rules: from.rules })
  })
}

interface Tinted {
  readonly swatch: Scene.Swatch
  readonly problems: ReadonlyArray<Problem.Problem>
}
const tints = /*#__PURE__*/ new WeakMap<Look.Look, Map<string, Tinted>>()

/** An author's colour as the strongest wash, per scheme, that keeps the look's lines at 3:1 and words at 4.5:1. */
export const tint = (look: Look.Look, css: string): Tinted => {
  const cache = tints.get(look) ?? new Map<string, Tinted>()
  tints.set(look, cache)
  const known = cache.get(css)
  if (known !== undefined) return known
  const c = Color.rgba(css)
  const wash = (p: Palette | undefined) =>
    p === undefined || c === undefined
      ? p?.subtle
      : Color.wash(c, p.canvas, [p.border, p.edge], [p.text, p.text2], c[3] < 1 ? c[3] : 0.3)
  const message = `${css} is not a CSS colour; drawn in the look's subtle`
  const expected = "a CSS colour: a name, transparent, #hex, rgb[a]() or hsl[a]()"
  const out = {
    swatch: { light: wash(look.light) ?? look.light.subtle, dark: wash(look.dark) },
    problems: c !== undefined ? [] : [problem("wrong-value", "", message, { expected })]
  }
  cache.set(css, out)
  return out
}

/** What a selector names, most telling first: ids, class, each `where` field, collection, role, type. */
const specificity = (s: Keys.Selector): ReadonlyArray<number> => {
  const named = (v: unknown) => (v === undefined ? 0 : 1)
  return [
    named(s.ids),
    named(s.class),
    Object.keys(s.where ?? {}).length,
    named(s.collection),
    named(s.role),
    named(s.type)
  ]
}

/** The style a part's marks of one role get: every rule that picks them, least specific first, ties in order. */
export const styler = (look: Look.Look, type: string) => {
  const rules = rulesOf(look, type)
    .filter((r) => r.when.state === undefined)
    .map((r) => ({ r, s: specificity(r.when) }))
    .sort((a, b) => a.s.reduce((d, v, k) => d || v - (b.s[k] ?? 0), 0))
  return (collection: string, key: string, element: unknown, role: string): Look.Style => {
    let out: Look.Style = {}
    for (const { r } of rules) {
      if ((r.when.role === undefined || r.when.role === role) && Keys.picks(r.when, type, collection, key, element)) {
        out = { ...out, ...r.set }
      }
    }
    return out
  }
}

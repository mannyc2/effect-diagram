/** Flat screenprint colours, as on a park poster: no outlines, and each surface a little darker to one side. */
import * as Color from "effect-diagram/Color"
import * as Look from "effect-diagram/Look"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { lights } from "./lights.ts"

const NAVY = "#1d3043"
const CREAM = "#fff6e2"

/** Each material by day: where the light falls, plain, and in shade. */
const COLOURS = {
  kraft: ["#dba968", "#c68a49", "#a26a33"],
  tape: ["#f0d9a4", "#e5c481", "#c9a45f"],
  paper: ["#fffaf0", "#fdf4e0", "#e9d9b8"],
  wall: ["#f6e2b8", "#ecd09a", "#d0aa6c"],
  roof: ["#c9543a", "#ad3f2a", "#87301f"],
  glass: ["#a9cbc4", "#7fada8", "#5a8a88"],
  metal: ["#5b8791", "#41707c", "#2f5560"],
  rubber: ["#33475a", NAVY, "#142332"],
  hide: ["#a8734a", "#8a5a37", "#6d4528"],
  leaf: ["#8a9f5a", "#6b8446", "#4d6433"],
  rock: ["#de8a5b", "#c96f43", "#a75532"],
  ground: ["#e9bd7a", "#dba75f", "#c18c47"],
  water: ["#4f97a0", "#377d89", "#28636f"],
  cloud: ["#fff6e2", "#fbeac8", "#f0d8a8"],
  accent: ["#dc5a34", "#c8401f", "#a53016"],
  ink: ["#2b4256", NAVY, "#142332"]
} as const satisfies Record<string, readonly [lit: string, plain: string, shade: string]>

/** A day colour at night: its hue kept, and all lightness pressed into the lower half, so pale words read on any of it. */
const night = (day: string): string =>
  Option.match(Color.rgba(day), {
    onNone: () => day,
    onSome: (c) => {
      const [lightness, chroma, hue] = Color.oklch(c)
      return Color.fromOklch(0.2 + 0.3 * lightness, chroma * 0.8, hue)
    }
  })
const byNight = (light: string): Scene.Swatch => ({ light, dark: night(light) })
const always = (light: string): Scene.Swatch => ({ light, dark: light })

/** `kraft`, `kraft-lit` and `kraft-shade`, and so on. The accent glows at night, and what is ink turns pale. */
const materials: Record<string, Scene.Swatch> = /*#__PURE__*/ (() => ({
  ...Record.fromEntries(Array.flatMap(Record.toEntries(COLOURS), ([name, [lit, plain, shade]]) => {
    const swatch = name === "accent" ? always : byNight
    return [[`${name}-lit`, swatch(lit)], [name, swatch(plain)], [`${name}-shade`, swatch(shade)]] as const
  })),
  "ink-lit": { light: COLOURS.ink[0], dark: "#ffffff" },
  ink: { light: NAVY, dark: CREAM },
  "ink-shade": { light: COLOURS.ink[2], dark: "#d9cdb2" }
}))()

/** What tells things apart that are only different: strong on the day's sky and on the night's. */
const SERIES: Record<string, Scene.Swatch> = {
  teal: { light: "#2f6f7d", dark: "#7fc4cf" },
  gold: { light: "#e0a63c", dark: "#f0c268" },
  brick: { light: "#9c3524", dark: "#f08a6a" },
  mint: { light: "#8fbdb4", dark: "#b5dcd3" },
  plum: { light: "#74395a", dark: "#dfa3c2" },
  mauve: { light: "#e4bfc4", dark: "#56304b" },
  moss: { light: "#4d6433", dark: "#b3cc7a" },
  apricot: { light: "#eb9e6b", dark: "#f4bd97" },
  // Apricot, gold and mint as lines: too pale on the day's sky, so there they are deeper.
  rust: { light: "#b4622c", dark: "#f4bd97" },
  ochre: { light: "#94660f", dark: "#f0c268" },
  sea: { light: "#4c8479", dark: "#b5dcd3" }
}

/** From sand through brick to navy: a number's colour. At night the largest is the brightest. */
const RAMP: ReadonlyArray<Scene.Swatch> = [
  { light: "#eab67a", dark: "#5a3a2c" },
  { light: "#e08c55", dark: "#83452a" },
  { light: "#c8522f", dark: "#a8431f" },
  { light: "#8f3a32", dark: "#e39a58" },
  { light: NAVY, dark: "#f7e2b4" }
]
const ramp = (share: number) =>
  share === 0 ? "ramp0" : `ramp${Math.min(RAMP.length, Math.floor(share * RAMP.length) + 1)}`

export const poster: Look.Look = /*#__PURE__*/ (() =>
  Look.merge(Look.standard, {
    name: "poster",
    // The typeface stays the built-in one, whose tables every program has: an app merges its own (`metrics.font`).
    light: { canvas: "#fbeed2" },
    dark: { canvas: "#1a2338" },
    motion: {
      reveal: {
        _tag: "Pose",
        from: { y: 36 },
        easing: { _tag: "Spring", frequency: 2.4, damping: 0.62, velocity: 0 },
        fade: 0.3
      },
      travel: "ease-in-out",
      easing: { _tag: "Spring", frequency: 2.2, damping: 0.6, velocity: 0 }
    },
    finish: {
      // Drawn for a film 1280 px wide; a diagram's words and lines are about half as big.
      scale: 0.5,
      colors: {
        ...materials,
        ...SERIES,
        ...Record.fromEntries(Array.map(RAMP, (swatch, i) => [`ramp${i + 1}`, swatch] as const)),
        ramp0: { light: "#f3dcae", dark: "#2a334c" },
        canvas: { light: "#fbeed2", dark: "#1a2338" },
        "sky-top": { light: "#f3c98b", dark: "#10172a" },
        "sky-middle": { light: "#f9e3b6", dark: "#162036" },
        card: { light: "#fffaf0", dark: "#3a4a68" },
        "card-shadow": { light: "#a26a33", dark: "#0a0f1c" },
        sand: { light: "#e9bd7a", dark: "#26324e" },
        dune: { light: "#dba75f", dark: "#2f3e5e" },
        blush: { light: "#f8cfae", dark: "#6e3322" },
        rule: { light: "#e3c48e", dark: "#3c4866" },
        glow: { light: COLOURS.accent[1], dark: "#f5835c" },
        bright: always(CREAM),
        deep: always(NAVY),
        turned: { light: CREAM, dark: NAVY },
        quiet: { light: "#6a4a2c", dark: "#f0e2c8" },
        "quiet-bright": always("#f3d3b0")
      },
      defs: {
        fills: {
          sky: {
            _tag: "LinearGradient",
            angle: 90,
            stops: [{ offset: 0, color: "sky-top" }, { offset: 0.55, color: "sky-middle" }, {
              offset: 1,
              color: "canvas"
            }]
          },
          turn: {
            _tag: "LinearGradient",
            angle: 0,
            stops: [{ offset: 0, color: NAVY, opacity: 0 }, { offset: 1, color: NAVY, opacity: 0.16 }]
          }
        }
      },
      surfaces: {
        ...Record.map(COLOURS, (_, name) =>
          lights((light) =>
            light === "plain"
              ? name === "paper" || name === "ink" ? name : [{ fill: name }, { name: "turn", fill: "turn" }]
              : `${name}-${light}`
          )),
        // A diagram's own: a card is paper on the shadow it throws, since nothing here has an outline.
        surface: [{ name: "shadow", fill: "card-shadow", shift: [3, 5] }, { name: "face", fill: "card" }],
        canvas: "canvas",
        subtle: "sand",
        muted: "dune",
        accentTint: "blush",
        // Far from the accent, which is as red as brick is.
        danger: "plum",
        dangerTint: "mauve",
        warning: "apricot",
        success: "moss"
      },
      // Neighbours differ. Brick and ink, near the accent and a line's own colour, come after those that are only a series'.
      series: ["moss", "apricot", "gold", "mint", "brick", "teal", "plum", "ink"],
      tones: Array.makeBy(8, (i) => ramp(i / 7)),
      line: {
        stroke: "ink",
        widths: [1.6, 3, 6],
        cap: "round",
        of: {
          ...Record.map(COLOURS, (_, name) => name),
          accent: "glow",
          danger: "plum",
          warning: "rust",
          success: "moss",
          grid: "rule"
        },
        // Whole and in dashes turn about, for whoever can't tell the colours apart.
        series: [
          { stroke: "moss" },
          { stroke: "rust", dash: [14, 9] },
          { stroke: "ochre" },
          { stroke: "sea", dash: [14, 9] },
          { stroke: "brick" },
          { stroke: "teal", dash: [14, 9] },
          { stroke: "plum" },
          { stroke: "ink", dash: [14, 9] }
        ]
      },
      words: {
        // Dark by day and pale at night, then the three other pairs, so that some word reads on any flat colour.
        fill: ["ink", "bright", "turned", "deep"],
        soft: ["quiet", "quiet-bright", "ink", "bright", "turned", "deep"],
        plate: "canvas",
        // On terracotta and moss neither has the contrast small words need, so by itself a finish would lay a plate. A
        // poster's words are large: it takes the nearer one.
        on: {
          rock: { fill: "bright", soft: "quiet-bright" },
          leaf: { fill: "ink", soft: "quiet" }
        }
      },
      sheet: "sky"
    }
  }))()

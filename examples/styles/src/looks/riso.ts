/** Two inks printed one over the other and not quite lined up, tone in dots, and only a dozen pictures a second. */
import * as Look from "effect-diagram/Look"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import { disc } from "../forms.ts"
import { type Light, lights } from "./lights.ts"

/** How far the second ink lands from the first. */
const OFF = [3, -2] as const

/** How much of each ink a material takes, 0 to 1. */
const MIX = {
  kraft: [0.55, 0.12],
  tape: [0.25, 0],
  paper: [0, 0],
  wall: [0.18, 0],
  roof: [1, 0.35],
  glass: [0, 0.35],
  metal: [0, 0.6],
  rubber: [0.3, 1],
  hide: [0.7, 0.55],
  leaf: [0, 0.5],
  rock: [0.7, 0.12],
  ground: [0.3, 0],
  water: [0, 0.7],
  cloud: [0, 0],
  accent: [1, 0],
  ink: [0, 1]
} as const satisfies Record<string, readonly [pink: number, blue: number]>
const LIGHT: Readonly<Record<Light, number>> = { lit: -0.1, plain: 0, shade: 0.22 }
const STEPS = 10
const PITCH = 7

type Ink = "pink" | "blue"

/** Dots of an ink that cover a share of the paper. */
const dots = (ink: Ink, angle: number): Record<string, Scene.FillDef> =>
  Record.fromEntries(Array.makeBy(STEPS - 1, (i) => {
    const radius = PITCH * Math.sqrt((i + 1) / STEPS / Math.PI)
    const path = disc(PITCH / 2, PITCH / 2, radius)
    return [`${ink}${i + 1}`, { _tag: "Pattern", kind: "custom", size: PITCH, color: ink, angle, path }] as const
  }))

/** One ink's coat, covering a share of the surface: none for none of it, solid once the dots would close up. */
const print = (ink: Ink, share: number, more: Partial<Scene.Coat> = {}): ReadonlyArray<Scene.Coat> => {
  const step = Math.round(Number.clamp(share, { minimum: 0, maximum: 1 }) * STEPS)
  return step === 0 ? [] : [{ name: ink, fill: step >= STEPS - 1 ? ink : `${ink}${step}`, ...more }]
}

/** A surface that takes so much of each ink, on paper that hides what is behind it. */
const mixed = ([pink, blue]: readonly [pink: number, blue: number]): Scene.Surface =>
  lights((light) => {
    const by = (share: number) => (share === 0 ? 0 : share + LIGHT[light])
    return [
      { fill: "canvas" },
      ...print("pink", by(pink)),
      ...print("blue", by(blue) || (light === "shade" ? 0.18 : 0), { shift: OFF, blend: "multiply" }),
      // What takes little of either ink would be lost on the paper: a line of the second one holds it.
      ...(pink + blue < 0.5
        ? [{ name: "edge", shift: OFF, stroke: "blue", strokeWidth: 2, blend: "multiply" } as const]
        : [])
    ]
  })

export const riso: Look.Look = /*#__PURE__*/ (() =>
  Look.merge(Look.standard, {
    name: "riso",
    // The typeface stays the built-in one, whose tables every program has: an app merges its own (`metrics.font`).
    light: { canvas: "#f6f1e6" },
    // Inks darken what they are printed on, so the paper is dimmed at night and never dark.
    dark: { ...Look.standard.light, canvas: "#c2bbab" },
    motion: {
      reveal: { _tag: "Pose", from: { scale: 0.86, rotate: -3 }, easing: "bouncy", fade: 0.1 },
      travel: "ease-in-out",
      easing: "bouncy",
      cadence: 12
    },
    finish: {
      // Drawn for a film 1280 px wide; a diagram's words and lines are about half as big.
      scale: 0.5,
      colors: {
        canvas: { light: "#f6f1e6", dark: "#c2bbab" },
        pink: { light: "#ff5a5f", dark: "#dc4a50" },
        blue: { light: "#2b4bb3", dark: "#233d94" },
        words: { light: "#22367f", dark: "#17265c" },
        // One ink over the other.
        both: { light: "#2b1a43", dark: "#0c0516" },
        bare: { light: "#ece5d4", dark: "#b5ad9b" },
        faint: { light: "#cfd0da", dark: "#a09ea3" }
      },
      defs: { fills: { ...dots("pink", 15), ...dots("blue", 45) } },
      surfaces: {
        ...Record.map(MIX, mixed),
        // A diagram's own: a card is bare paper held by a line, and what is set apart takes a few dots.
        surface: mixed([0, 0]),
        canvas: "canvas",
        subtle: mixed([0, 0.1]),
        muted: mixed([0, 0.2]),
        accentTint: mixed([0.2, 0]),
        danger: mixed([1, 0.5]),
        dangerTint: mixed([0.3, 0.1]),
        warning: mixed([0.5, 0.3]),
        success: mixed([0, 0.4])
      },
      // Each neighbour changes ink or how much of it. The two solid inks are the accent's and a line's own, so they come
      // after those that are only a series'.
      series: Array.map(
        [[0.4, 0], [0.7, 0.3], [0, 0.4], [0, 0.15], [0, 1], [1, 0.8], [0.2, 0.2], [1, 0]] as const,
        mixed
      ),
      tones: Array.makeBy(8, (i) => [
        { fill: i === 0 ? "bare" : "canvas" },
        ...print("pink", (i / 7) * 1.5),
        ...print("blue", (i / 7) * 1.5 - 0.5, { blend: "multiply" })
      ]),
      line: {
        stroke: "blue",
        widths: [1.4, 3, 6],
        cap: "round",
        of: {
          // A line of what is light is paper left bare.
          ...Record.map(Record.filter(MIX, ([pink, blue]) => pink + blue < 0.3), () => "canvas"),
          accent: "pink",
          danger: "both",
          warning: { stroke: "pink", dash: [14, 9] },
          success: "blue",
          grid: "faint"
        },
        // Two inks and what they make together, whole first and then broken.
        series: [
          { stroke: "pink" },
          { stroke: "both", dash: [14, 9] },
          { stroke: "blue" },
          { stroke: "blue", dash: [3, 8] },
          { stroke: "blue", dash: [14, 9] },
          { stroke: "both" },
          { stroke: "pink", dash: [14, 9] },
          { stroke: "pink", dash: [3, 8] }
        ]
      },
      // On the solid blue, words are paper left bare, and on pink they are blue over it. On dots they get a label.
      words: { fill: ["words", "canvas", "both"], plate: "canvas" },
      sheet: "canvas"
    }
  }))()

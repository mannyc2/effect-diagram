/**
 * A look from one brand colour: a palette at its hue over the canvas and over a dark one, every failing colour pair
 * settled. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Color from "../../Color.ts"
import type { Key } from "./audit.ts"
import { LINES, nudge, TEXT } from "./audit.ts"
import { merge } from "./look.ts"
import type * as Look from "./lookTypes.ts"
import { dash, standard } from "./presets.ts"

type Palette = Look.Palette

const WHITE: Color.Rgba = [255, 255, 255, 1]
/** The contrast of two colours, 0 when one does not read. */
const ratioOf = (a: string, b: string): number => Option.getOrElse(Color.ratio(a, b), () => 0)

/** Every failing pair's foreground nudged until it passes; lines first, since `accent` is a background for words. */
const settle = (p: Palette): Palette => {
  const out: Record<Key, string> = { ...p }
  for (const [pairs, min] of [[LINES, 3], [TEXT, 4.5]] as const) {
    for (const [fg, bgs] of pairs) {
      out[fg] = Option.getOrElse(nudge(out[fg], Array.map(bgs, (bg) => out[bg]), min), () => out[fg])
    }
  }
  return { ...p, ...out }
}

/** A palette at one hue over a canvas: neutrals tinted toward the accent, ink on the side away from the canvas. */
// dprint-ignore: a palette is a table, a few tokens per line
const paletteFor = (canvas: string, accent: string, H: number, C: number): Palette => {
  const L = Color.oklch(Option.getOrElse(Color.rgba(canvas), () => WHITE))[0]
  const s = L > 0.6 ? -1 : 1
  const at = (dl: number, c: number, h = H) => Color.fromOklch(Number.clamp(L + s * dl, { minimum: 0, maximum: 1 }), c, h)
  const toward = (h: number) => h + (((H - h + 540) % 360) - 180) * 0.15
  const ink = (bg: string) => (ratioOf("#ffffff", bg) >= ratioOf("#000000", bg) ? "#ffffff" : "#000000")
  const p = settle({
    canvas, surface: canvas, subtle: at(0.02, 0.006), muted: at(0.04, 0.01), grid: at(0.1, 0.012), border: at(0.42, 0.015),
    edge: at(0.55, 0.02), strong: at(0.78, 0.02), text: at(0.82, 0.02), text2: at(0.55, 0.02), textOnAccent: "#ffffff",
    accent: s < 0 ? accent : at(0.62, C), accentTint: at(0.035, Math.min(C, 0.04)), accentLine: at(0.4, C * 0.8),
    accentText: at(0.6, C), danger: at(0.45, 0.17, toward(27)), dangerTint: at(0.035, 0.03, toward(27)),
    warning: at(0.4, 0.13, toward(65)), success: at(0.45, 0.13, toward(150)),
    categorical: Array.makeBy(8, (i) => Color.fromOklch(s < 0 ? 0.62 : 0.74, 0.14, (H + i * 45) % 360)),
    sequential: Array.makeBy(7, (i) => at(0.05 + i * 0.11, C * (0.3 + i * 0.1))),
    diverging: [...Array.map([0.5, 0.3, 0.1], (d) => at(d, C)), at(0.02, 0.005), ...Array.map([0.1, 0.3, 0.5], (d) => at(d, C, H + 180))],
    dash
  })
  return { ...p, textOnAccent: ink(p.accent) }
}

/** A full look from one brand colour, checked by `audit` and nudged until it passes. */
export const derive = (from: Look.Brand): Look.Look => {
  const acc = Option.getOrUndefined(Color.rgba(from.accent))
  const accent = acc === undefined ? standard.light.accent : Color.hex(acc[0], acc[1], acc[2])
  const bgc = from.background === undefined ? undefined : Option.getOrUndefined(Color.rgba(from.background))
  const background = bgc === undefined ? "#ffffff" : Color.hex(bgc[0], bgc[1], bgc[2])
  const [, C, H] = Color.oklch(acc ?? [55, 100, 205, 1])
  return merge(standard, {
    name: from.name ?? "derived",
    light: paletteFor(background, accent, H, C),
    dark: paletteFor(Color.fromOklch(0.18, 0.012, H), accent, H, C),
    metrics: { ...(from.font && { font: from.font }), ...(from.density && { density: from.density }) },
    ...(from.rules && { rules: from.rules })
  })
}

/**
 * Colours worked out with no browser: what a tone is in light and in dark, as red, green, blue and alpha, and a mix
 * of tones as `color-mix()` mixes it in sRGB. `Svg.render` writes a mix's colour this way for a rasterizer, which
 * reads no CSS, so a PNG shows the pixels a browser shows. The board and a page take only its table of tones,
 * `TONES`, which Paint draws in and gives.
 */
import type { Mark, Picture, Tone } from "../../model/Mark.ts"

/** A colour as red, green and blue from 0 to 255, and alpha from 0 to 1. */
export type Rgba = readonly [red: number, green: number, blue: number, alpha: number]

export type Theme = "light" | "dark"

/**
 * The tones a mark can name, each with its colour in light and dark when the page sets none. They are the
 * board's own tokens, so a page's `--ed-*` variables restyle the SVG string and the board alike.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const TONES: Readonly<Record<string, readonly [light: string, dark: string]>> = {
  fg: ["#18181b", "#f4f4f5"],
  muted: ["#71717a", "#a1a1aa"],
  line: ["#a1a1aa", "#71717a"],
  "line-faint": ["#d4d4d8", "#52525b"],
  divider: ["#d4d4d8", "#3f3f46"],
  "frame-line": ["#e4e4e7", "#3f3f46"],
  "frame-bg": ["rgba(244, 244, 245, 0.6)", "rgba(39, 39, 42, 0.6)"],
  bg: ["#ffffff", "#18181b"],
  raised: ["#f4f4f5", "#27272a"],
  accent: ["#c2410c", "#fb923c"],
  "on-accent": ["#ffffff", "#18181b"],
  "series-1": ["#4e79a7", "#7aa6d6"],
  "series-2": ["#f28e2b", "#f7a85a"],
  "series-3": ["#59a14f", "#80c376"],
  "series-4": ["#e15759", "#ee8486"],
  "series-5": ["#76b7b2", "#9fd1cd"],
  "series-6": ["#edc948", "#f3da7a"],
  "series-7": ["#b07aa1", "#c99dbe"],
  "series-8": ["#ff9da7", "#ffbcc2"],
  "series-9": ["#9c755f", "#bf9a84"],
  "series-10": ["#bab0ac", "#d3ccc9"],
  "series-11": ["#5778a4", "#86a3c8"],
  "series-12": ["#d37295", "#e49ab5"]
}

/** The colour a CSS value is, where it is a hex, an rgb() or rgba() of numbers, or transparent; none for anything else. */
export const parse = (css: string): Rgba | undefined => {
  const value = css.trim().toLowerCase()
  if (value === "transparent" || value === "none") return [0, 0, 0, 0]
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value)?.[1]
  if (hex !== undefined) {
    const digits = hex.length <= 4 ? [...hex].map((digit) => digit + digit) : (hex.match(/../g) ?? [])
    const [red = 0, green = 0, blue = 0, alpha = 255] = digits.map((pair) => parseInt(pair, 16))
    return [red, green, blue, alpha / 255]
  }
  const parts = /^rgba?\(([\d.\s,/]+)\)$/.exec(value)?.[1]?.split(/[\s,/]+/).filter((part) => part !== "").map(Number) ?? []
  const [red, green, blue, alpha = 1] = parts
  return red === undefined || green === undefined || blue === undefined || parts.length > 4 ? undefined : [red, green, blue, alpha]
}

/**
 * The colour a tone is in a theme, where it's known: a named tone's from `TONES`, "none" clear, and a mix
 * as `color-mix()` in sRGB mixes it, each colour's red, green and blue weighed by its alpha and the sum divided by
 * the alpha it comes to. None where a tone has no known colour.
 */
export const ofTone = (value: Tone, theme: Theme): Rgba | undefined => {
  if (typeof value === "string") return value === "none" ? [0, 0, 0, 0] : parse(TONES[value]?.[theme === "dark" ? 1 : 0] ?? value)
  let [red, green, blue, alpha, total] = [0, 0, 0, 0, 0]
  for (const [name, weight] of value.mix) {
    const colour = ofTone(name, theme)
    if (colour === undefined) return undefined
    const share = colour[3] * weight
    red += colour[0] * share
    green += colour[1] * share
    blue += colour[2] * share
    alpha += share
    total += weight
  }
  return alpha === 0 ? [0, 0, 0, 0] : [red / alpha, green / alpha, blue / alpha, alpha / total]
}

const byte = (value: number): string => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, "0")

/** A colour as CSS: a hex where it's opaque, and rgba() where it isn't. */
export const css = ([red, green, blue, alpha]: Rgba): string =>
  alpha > 0.9995 ? `#${byte(red)}${byte(green)}${byte(blue)}` : `rgba(${[red, green, blue].map(Math.round).join(", ")}, ${Math.round(alpha * 1000) / 1000})`

/** A tone written out: a mix as the colour it comes to, or as the tone that weighs most where a tone in it has no known colour. */
const written = (value: Tone | undefined, theme: Theme): Tone | undefined => {
  if (typeof value !== "object") return value
  const colour = ofTone(value, theme)
  return colour === undefined ? value.mix.reduce((most, part) => (part[1] > most[1] ? part : most), ["none", -1])[0] : css(colour)
}

/** The picture with each mark's mixed tones written out as the colours they come to in a theme, for a rasterizer. */
export const resolved = (picture: Picture, theme: Theme): Picture => ({
  ...picture,
  marks: picture.marks.map((mark): Mark => {
    const [fill, stroke, ink] = [mark.fill, mark.stroke, mark.ink].map((value) => written(value, theme))
    return typeof mark.fill !== "object" && typeof mark.stroke !== "object" && typeof mark.ink !== "object"
      ? mark
      : { ...mark, ...(fill === undefined ? {} : { fill }), ...(stroke === undefined ? {} : { stroke }), ...(ink === undefined ? {} : { ink }) }
  })
})

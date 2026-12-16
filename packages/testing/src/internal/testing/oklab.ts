/**
 * OKLab worked apart from the library, as an oracle for the colour laws: Björn Ottosson's matrices (2020) from linear
 * sRGB, the sRGB transfer curve, Display P3 through its matrix to linear sRGB (CSS Color 4), and a reader of what
 * `Color` writes (`#rrggbb`, `rgba()`, `color(display-p3 …)`). Nothing here imports `Color`.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"

/** OKLab: lightness and the two axes. */
export type Lab = readonly [number, number, number]

/** Encoded channels, each 0 to 1 inside the gamut. */
export type Rgb = readonly [number, number, number]

/** An encoded sRGB channel (0 to 1) made linear: the sRGB transfer undone, its sign kept. */
export const linearOf = (v: number): number => {
  const a = Math.abs(v)
  return Math.sign(v) * (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4)
}

const encodedOf = (v: number): number => {
  const a = Math.abs(v)
  return Math.sign(v) * (a <= 0.0031308 ? 12.92 * a : 1.055 * a ** (1 / 2.4) - 0.055)
}

/** OKLab of linear sRGB. */
const labOfLinear = (r: number, g: number, b: number): Lab => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

/** OKLab of encoded sRGB channels (0 to 1). */
export const labOfSrgb = ([r, g, b]: Rgb): Lab => labOfLinear(linearOf(r), linearOf(g), linearOf(b))

/** OKLab of encoded Display P3 channels: linear P3 taken to linear sRGB by CSS Color 4's matrix. */
export const labOfP3 = ([r, g, b]: Rgb): Lab => {
  const lr = linearOf(r)
  const lg = linearOf(g)
  const lb = linearOf(b)
  return labOfLinear(
    1.2249401 * lr - 0.2249404 * lg,
    -0.0420569 * lr + 1.0420571 * lg,
    -0.0196376 * lr - 0.0786361 * lg + 1.0982735 * lb
  )
}

/** Encoded sRGB of OKLab, unclipped (a channel past 0 or 1 is outside sRGB). */
export const srgbOfLab = ([L, a, b]: Lab): Rgb => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    encodedOf(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encodedOf(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encodedOf(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  ]
}

/** OKLab of OKLCH (hue in degrees). */
export const labOfLch = (L: number, C: number, H: number): Lab => [
  L,
  C * Math.cos((H * Math.PI) / 180),
  C * Math.sin((H * Math.PI) / 180)
]

/** The OKLab distance of two colours. */
export const deltaE = (p: Lab, q: Lab): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

/** A colour as `Color` writes it, read back: its gamut, encoded channels and alpha. */
export interface Written {
  readonly gamut: "srgb" | "p3"
  readonly rgb: Rgb
  readonly alpha: number
}

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/
const RGBA = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/
const P3 = /^color\(display-p3 (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)(?: \/ ([\d.]+))?\)$/

/** What `Color` writes, read: `#rrggbb`, `rgba(r, g, b, a)` or `color(display-p3 r g b[ / a])`; none for any other. */
export const readWritten = (css: string): Option.Option<Written> => {
  const hex = HEX.exec(css)
  if (hex !== null) {
    const [r, g, b] = Array.map([hex[1], hex[2], hex[3]], (h) => globalThis.Number.parseInt(h ?? "", 16) / 255)
    return Option.some({ gamut: "srgb", rgb: [r ?? 0, g ?? 0, b ?? 0], alpha: 1 })
  }
  const rgba = RGBA.exec(css)
  if (rgba !== null) {
    const [r, g, b] = Array.map([rgba[1], rgba[2], rgba[3]], (n) => globalThis.Number(n) / 255)
    return Option.some({ gamut: "srgb", rgb: [r ?? 0, g ?? 0, b ?? 0], alpha: globalThis.Number(rgba[4]) })
  }
  const p3 = P3.exec(css)
  if (p3 !== null) {
    const [r, g, b] = Array.map([p3[1], p3[2], p3[3]], (n) => globalThis.Number(n))
    return Option.some({
      gamut: "p3",
      rgb: [r ?? 0, g ?? 0, b ?? 0],
      alpha: p3[4] === undefined ? 1 : globalThis.Number(p3[4])
    })
  }
  return Option.none()
}

/** A written colour's OKLab. */
export const labOfWritten = (w: Written): Lab => (w.gamut === "p3" ? labOfP3(w.rgb) : labOfSrgb(w.rgb))

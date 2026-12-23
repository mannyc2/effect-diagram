/**
 * Colour as the eye compares it, plain: sRGB (and Display P3) to OKLab and back, OKLCH, the CSS Color 4 gamut map
 * (chroma reduced by binary search until the clipped colour is within a just-noticeable difference), and blends of
 * any number of colours in premultiplied OKLab. Channels here are linear-light or OKLab numbers; Color.ts reads and
 * writes CSS. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"

/** Red, green and blue, 0 to 1, in a space's own (gamma-encoded) numbers. */
export type Rgb = readonly [r: number, g: number, b: number]

/** OKLab: lightness 0 to 1, then the green–red and blue–yellow axes. */
export type Lab = readonly [L: number, a: number, b: number, alpha?: number]

/** OKLab and an alpha, 0 to 1. */
export type Oklab = readonly [L: number, a: number, b: number, alpha: number]

/** The spaces a colour can be mapped into. */
export type Gamut = "srgb" | "p3"

/** The sRGB transfer, encoded 0 to 1 to linear light (it also serves Display P3). */
export const toLinear = (v: number): number => {
  const s = Math.sign(v)
  const x = Math.abs(v)
  return s * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
}

/** Linear light back to the sRGB transfer's 0 to 1. */
const toEncoded = (v: number): number => {
  const s = Math.sign(v)
  const x = Math.abs(v)
  return s * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
}

// dprint-ignore: the two 3 by 3 maps between linear sRGB and linear Display P3 (both D65)
const P3_OF_SRGB = [0.8224621, 0.177538, 0, 0.0331941, 0.9668058, 0, 0.0170827, 0.0723974, 0.9105199] as const
// dprint-ignore: its inverse
const SRGB_OF_P3 = [1.2249401, -0.2249404, 0, -0.0420569, 1.0420571, 0, -0.0196376, -0.0786361, 1.0982735] as const

const apply = (m: ReadonlyArray<number>, [r, g, b]: Rgb): Rgb => [
  (m[0] ?? 0) * r + (m[1] ?? 0) * g + (m[2] ?? 0) * b,
  (m[3] ?? 0) * r + (m[4] ?? 0) * g + (m[5] ?? 0) * b,
  (m[6] ?? 0) * r + (m[7] ?? 0) * g + (m[8] ?? 0) * b
]

/** OKLab as a gamut's encoded channels, 0 to 1 when inside it, unclipped (Ottosson's matrices). */
export const encodedOfLab = ([L, a, b]: Lab, gamut: Gamut): Rgb => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const srgb: Rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
  const [red, green, blue] = gamut === "p3" ? apply(P3_OF_SRGB, srgb) : srgb
  return [toEncoded(red), toEncoded(green), toEncoded(blue)]
}

/** A gamut's encoded channels as OKLab (the same matrices, turned round). */
export const labOfEncoded = (rgb: Rgb, gamut: Gamut): readonly [L: number, a: number, b: number] => {
  const linear: Rgb = [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])]
  const [r, g, b] = gamut === "p3" ? apply(SRGB_OF_P3, linear) : linear
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

/** OKLab as OKLCH: lightness, chroma and hue in degrees, 0 to 360. */
export const lchOfLab = ([L, a, b]: Lab): readonly [number, number, number] => [
  L,
  Math.hypot(a, b),
  ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
]

/** OKLCH as OKLab. */
export const labOfLch = (L: number, C: number, H: number): readonly [L: number, a: number, b: number] => {
  const rad = (H * Math.PI) / 180
  return [L, C * Math.cos(rad), C * Math.sin(rad)]
}

/** The OKLab distance between two colours: ΔE_OK. */
export const deltaE = (p: Lab, q: Lab): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

const EDGE = 1e-6
const within = (v: number): boolean => Number.between(v, { minimum: -EDGE, maximum: 1 + EDGE })
const inside = (rgb: Rgb): boolean => within(rgb[0]) && within(rgb[1]) && within(rgb[2])
const clip = (rgb: Rgb): Rgb => [
  Number.clamp(rgb[0], { minimum: 0, maximum: 1 }),
  Number.clamp(rgb[1], { minimum: 0, maximum: 1 }),
  Number.clamp(rgb[2], { minimum: 0, maximum: 1 })
]

/** The just-noticeable difference CSS Color 4 maps to, and how fine the chroma search goes. */
const JND = 0.02
const EPSILON = 0.0001

/**
 * CSS Color 4's gamut map: a colour inside the gamut as it is; one with lightness at or past an end as white or
 * black; any other with its OKLCH chroma reduced by binary search until clipping it moves it less than a
 * just-noticeable difference, then clipped. Encoded channels, each 0 to 1.
 */
export const mapToGamut = (lab: Lab, gamut: Gamut): Rgb => {
  const [L, C, H] = lchOfLab(lab)
  if (!(globalThis.Number.isFinite(L) && globalThis.Number.isFinite(C) && globalThis.Number.isFinite(H))) {
    return [0, 0, 0]
  }
  if (L >= 1) return [1, 1, 1]
  if (L <= 0) return [0, 0, 0]
  const origin = encodedOfLab(lab, gamut)
  if (inside(origin)) return clip(origin)
  const at = (chroma: number): Lab => labOfLch(L, chroma, H)
  let clipped = clip(origin)
  if (deltaE(labOfEncoded(clipped, gamut), lab) < JND) return clipped
  let low = 0
  let high = C
  let lowInside = true
  while (high - low > EPSILON) {
    const chroma = (low + high) / 2
    const current = at(chroma)
    const encoded = encodedOfLab(current, gamut)
    if (lowInside && inside(encoded)) {
      low = chroma
      continue
    }
    clipped = clip(encoded)
    const e = deltaE(labOfEncoded(clipped, gamut), current)
    if (e < JND) {
      if (JND - e < EPSILON) return clipped
      lowInside = false
      low = chroma
    } else {
      high = chroma
    }
  }
  return clipped
}

/**
 * The barycentric blend of colours in premultiplied OKLab: weights scaled to sum to one, each colour's lightness and
 * axes taken at its alpha, the sums divided by the blended alpha. Undefined when the weights do not sum above zero, a
 * weight is not finite, or the counts differ.
 */
export const blend = (colours: ReadonlyArray<Oklab>, weights: ReadonlyArray<number>): Oklab | undefined => {
  const total = Number.sumAll(weights)
  if (colours.length !== weights.length || !(total > 0) || !Array.every(weights, globalThis.Number.isFinite)) {
    return undefined
  }
  const shares = Array.zipWith(colours, weights, (c, w) => (w / total) * c[3])
  const alpha = Number.sumAll(shares)
  if (alpha <= 0) return [0, 0, 0, 0]
  const at = (axis: 0 | 1 | 2) => Number.sumAll(Array.zipWith(colours, shares, (c, k) => k * c[axis])) / alpha
  return [at(0), at(1), at(2), Math.min(1, alpha)]
}

/**
 * Two colours blended in premultiplied OKLCH at `t`: lightness and chroma taken at their alphas, hue along the
 * shorter or longer arc (a colour without chroma takes the other's hue).
 */
export const blendLch = (
  from: Oklab,
  to: Oklab,
  t: number,
  arc: "shorter" | "longer"
): Oklab => {
  const p = lchOfLab(from)
  const q = lchOfLab(to)
  const grey = 1e-4
  const [h0, h1] = p[1] < grey ? [q[2], q[2]] : q[1] < grey ? [p[2], p[2]] : [p[2], q[2]]
  let d = h1 - h0
  if (arc === "shorter") {
    if (d > 180) d -= 360
    else if (d < -180) d += 360
  } else if (d > 0 && d < 180) d -= 360
  else if (d > -180 && d <= 0) d += 360
  const alpha = from[3] + (to[3] - from[3]) * t
  const pre = (v0: number, v1: number) => v0 * from[3] + (v1 * to[3] - v0 * from[3]) * t
  const [L, C] = alpha > 0 ? [pre(p[0], q[0]) / alpha, pre(p[1], q[1]) / alpha] : [0, 0]
  const hue = (((h0 + d * t) % 360) + 360) % 360
  return [...labOfLch(L, Number.max(C, 0), hue), Number.clamp(alpha, { minimum: 0, maximum: 1 })]
}

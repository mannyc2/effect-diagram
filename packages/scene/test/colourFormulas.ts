/**
 * Colours by their published formulas, so a test's answer owes nothing to the module under test: WCAG 2's contrast, and
 * OKLab by way of XYZ, with the matrices of CSS Color 4's sample code (the module goes straight from sRGB, with
 * Ottosson's own). The ways back are these matrices undone, not a second set of numbers.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"

type Triple = readonly [number, number, number]
type Matrix = readonly [Triple, Triple, Triple]

/** #rrggbb as three shares, 0 to 1. */
export const shares = (hex: string): Triple => {
  const at = (i: number) => parseInt(String.slice(hex, i, i + 2), 16) / 255
  return [at(1), at(3), at(5)]
}

/** #rrggbb at a share of 0 to 1, laid over another: each channel's weighted mean, as CSS composites. */
export const laidOver = (top: string, share: number, under: string): string => {
  const below = shares(under)
  const mixed = Array.map(shares(top), (v, i) => Math.round(255 * (v * share + (below[i] ?? NaN) * (1 - share))))
  return `#${Array.join(Array.map(mixed, (v) => String.padStart(v.toString(16), 2, "0")), "")}`
}

/** A curve given above 0, turned about the origin below it, as CSS carries its transfers past a gamut. */
const mirrored = (above: (v: number) => number) => (v: number): number => v < 0 ? -above(-v) : above(v)

/** A share of a channel in linear light (the sRGB and the Display P3 transfer). */
export const linear = mirrored((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** Linear light as a share of a channel. */
export const encoded = mirrored((v) => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

const each = ([x, y, z]: Triple, f: (v: number) => number): Triple => [f(x), f(y), f(z)]

/** WCAG 2's relative luminance of #rrggbb. */
export const luminance = (hex: string): number => {
  const [r, g, b] = each(shares(hex), linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2's contrast of two #rrggbb, 1 to 21. */
export const contrast = (a: string, b: string): number => {
  const one = luminance(a)
  const other = luminance(b)
  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)
}

/** A colour's light as APCA-W3 0.1.9 sees it: on a plain power curve, near black lifted. */
const seen = (hex: string): number => {
  const [r, g, b] = each(shares(hex), (v) => v ** 2.4)
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
  return y > 0.022 ? y : y + (0.022 - y) ** 1.414
}

/** APCA-W3 0.1.9's lightness contrast of words on a ground, 0 to about 108, without its sign for light on dark. */
export const lightnessContrast = (words: string, ground: string): number => {
  const w = seen(words)
  const g = seen(ground)
  const apart = 1.14 * (g > w ? g ** 0.56 - w ** 0.57 : w ** 0.62 - g ** 0.65)
  return apart < 0.1 ? 0 : 100 * (apart - 0.027)
}

const dot = ([a, b, c]: Triple, [x, y, z]: Triple): number => a * x + b * y + c * z
const times = ([p, q, r]: Matrix, v: Triple): Triple => [dot(p, v), dot(q, v), dot(r, v)]
const cross = ([a, b, c]: Triple, [x, y, z]: Triple): Triple => [b * z - c * y, c * x - a * z, a * y - b * x]

/** A matrix undone: its rows' cross products as columns, over its determinant. */
const undone = ([p, q, r]: Matrix): Matrix => {
  const a = cross(q, r)
  const b = cross(r, p)
  const c = cross(p, q)
  const k = dot(p, a)
  return [[a[0] / k, b[0] / k, c[0] / k], [a[1] / k, b[1] / k, c[1] / k], [a[2] / k, b[2] / k, c[2] / k]]
}

const XYZ_OF = {
  srgb: [
    [506752 / 1228815, 87881 / 245763, 12673 / 70218],
    [87098 / 409605, 175762 / 245763, 12673 / 175545],
    [7918 / 409605, 87881 / 737289, 1001167 / 1053270]
  ],
  p3: [
    [608311 / 1250200, 189793 / 714400, 198249 / 1000160],
    [35783 / 156275, 247089 / 357200, 198249 / 2500400],
    [0, 32229 / 714400, 5220557 / 5000800]
  ]
} as const satisfies Record<string, Matrix>

const LMS_OF_XYZ: Matrix = [
  [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
  [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
  [0.0481771893596242, 0.2642395317527308, 0.6335478284694309]
]

const LAB_OF_LMS: Matrix = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.4285922420485799, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774]
]

/** The spaces a colour is written in. */
export type Space = keyof typeof XYZ_OF

/** Channels (shares, 0 to 1) in OKLab. */
export const labOf = (channels: Triple, space: Space = "srgb"): Triple =>
  times(LAB_OF_LMS, each(times(LMS_OF_XYZ, times(XYZ_OF[space], each(channels, linear))), Math.cbrt))

/** OKLab as channels, outside 0 to 1 where the space does not hold it. */
export const channelsOf = (lab: Triple, space: Space = "srgb"): Triple => {
  const lms = each(times(undone(LAB_OF_LMS), lab), (v) => v ** 3)
  return each(times(undone(XYZ_OF[space]), times(undone(LMS_OF_XYZ), lms)), encoded)
}

/** OKLab from lightness, chroma and hue in degrees. */
export const labOfLch = (L: number, C: number, H: number): Triple => {
  const turn = (H / 180) * Math.PI
  return [L, C * Math.cos(turn), C * Math.sin(turn)]
}

/** Lightness, chroma and hue (0 to 360) of OKLab. */
export const lchOf = ([L, a, b]: Triple): Triple => {
  const turn = (Math.atan2(b, a) / Math.PI) * 180
  return [L, Math.sqrt(a * a + b * b), turn < 0 ? turn + 360 : turn]
}

/** How far apart two colours are in OKLab. */
export const apart = (p: Triple, q: Triple): number =>
  Math.sqrt(Number.sumAll(Array.map(Array.zip(p, q), ([a, b]) => (a - b) ** 2)))

/** The most a colour of eight bits a channel can be off in OKLab for its rounding, on light and middling colours. */
export const ROUNDING = 0.004

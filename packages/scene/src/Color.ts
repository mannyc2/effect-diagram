/**
 * Colours as CSS writes them: read to red, green, blue and alpha, compared by WCAG 2 contrast and by how far apart
 * they look, made in OKLCH, laid one over another, and an author's colour washed onto a canvas so that what is drawn
 * on it keeps its contrast (lines 3:1, words 4.5:1). Looks build and audit their palettes with these, and a scene's
 * lint checks its text with them.
 *
 * A colour is any CSS colour `rgba` reads: a name, `transparent`, #hex of 3, 4, 6 or 8 digits, `rgb[a]()` or
 * `hsl[a]()`. What does not read is `Option.none()`; the colours this module makes are #rrggbb.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Perceptual from "./internal/scene/color.ts"

// The 148 named colours of CSS Color 4: the 139 unique names and their 6-digit hexes split so prefixes compress,
// with *grey, cyan and magenta added on first use.
const NAMES =
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson darkblue darkcyan darkgoldenrod darkgray darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkturquoise darkviolet deeppink deepskyblue dimgray dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightpink lightsalmon lightseagreen lightskyblue lightslategray lightsteelblue lightyellow lime limegreen linen maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
const HEX =
  "f0f8fffaebd700ffff7fffd4f0fffff5f5dcffe4c4000000ffebcd0000ff8a2be2a52a2adeb8875f9ea07fff00d2691eff7f506495edfff8dcdc143c00008b008b8bb8860ba9a9a9006400bdb76b8b008b556b2fff8c009932cc8b0000e9967a8fbc8f483d8b2f4f4f00ced19400d3ff149300bfff6969691e90ffb22222fffaf0228b22ff00ffdcdcdcf8f8ffffd700daa520808080008000adff2ff0fff0ff69b4cd5c5c4b0082fffff0f0e68ce6e6fafff0f57cfc00fffacdadd8e6f08080e0fffffafad2d3d3d390ee90ffb6c1ffa07a20b2aa87cefa778899b0c4deffffe000ff0032cd32faf0e680000066cdaa0000cdba55d39370db3cb3717b68ee00fa9a48d1ccc71585191970f5fffaffe4e1ffe4b5ffdead000080fdf5e68080006b8e23ffa500ff4500da70d6eee8aa98fb98afeeeedb7093ffefd5ffdab9cd853fffc0cbdda0ddb0e0e6800080663399ff0000bc8f8f4169e18b4513fa8072f4a4602e8b57fff5eea0522dc0c0c087ceeb6a5acd708090fffafa00ff7f4682b4d2b48c008080d8bfd8ff634740e0d0ee82eef5deb3fffffff5f5f5ffff009acd32"

// pattern-exception: PAT-14 — a constant built on the first colour read, the same for every caller; `rgba` reads every colour a paint makes legible, so it stays until a measurement clears a memo there
// oxlint-disable-next-line effect-diagram/no-module-let
let table: ReadonlyMap<string, string> | undefined
const named = (): ReadonlyMap<string, string> => {
  if (table === undefined) {
    const pairs = Array.flatMap(String.split(NAMES, " "), (name, i) => {
      const pair = [name, `#${String.slice(HEX, i * 6, i * 6 + 6)}`] as const
      return String.includes(name, "gray") ? [pair, [String.replace(name, "gray", "grey"), pair[1]] as const] : [pair]
    })
    table = new Map<string, string>([...pairs, ["cyan", "#00ffff"], ["magenta", "#ff00ff"]])
  }
  return table
}

/** The 148 colour names of CSS Color 4, each of which `rgba` reads. */
export const names = (): ReadonlyArray<string> => Array.fromIterable(named().keys())

/** A colour as red, green and blue (0 to 255) and alpha (0 to 1). */
export type Rgba = readonly [r: number, g: number, b: number, a: number]

const WHITE: Rgba = [255, 255, 255, 1]
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/
const ANGLE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|grad|rad|turn)?$/
const HEX_COLOR = /^#([0-9a-f]{3,8})$/
const FUNCTION = /^(rgba?|hsla?)\(([^)]*)\)$/
/** A separator first, last or twice over: `rgb(,1,2)`, `rgb(1 2 3/)`, `rgb(1,,2)`. */
const STRAY = /^[,/]|[,/]$|[,/]\s*[,/]/
const SEPARATOR = /[\s,/]+/
const strict = (s: string): number => (NUMBER.test(s) ? globalThis.Number(s) : NaN)

/** A channel: a number, or a percentage of `full`; NaN when it does not read. */
const channel = (s: string | undefined, full: number): number =>
  s === undefined ? NaN : String.endsWith(s, "%") ? (strict(String.slice(s, 0, -1)) / 100) * full : strict(s)

/** HSL saturation or lightness: CSS Color 4 reads both `50%` and unitless `50` as `0.5`. */
const fraction = (s: string | undefined): number =>
  s === undefined ? NaN : strict(String.endsWith(s, "%") ? String.slice(s, 0, -1) : s) / 100

/** A hue in degrees, 0 to 360, from a number of degrees or a `deg`, `grad`, `rad` or `turn` angle; NaN if none. */
const hue = (s: string | undefined): number => {
  const m = s === undefined ? null : ANGLE.exec(s)
  if (m === null) return NaN
  const [v, unit] = [globalThis.Number(m[1]), m[2]]
  const deg = unit === "turn" ? v * 360 : unit === "rad" ? (v * 180) / Math.PI : unit === "grad" ? v * 0.9 : v
  return ((deg % 360) + 360) % 360
}

/** HSL (hue in degrees, saturation and lightness 0 to 1) as red, green and blue; NaN when one does not read. */
const fromHsl = (h: number, s: number, l: number): readonly [number, number, number] => {
  if (!globalThis.Number.isFinite(h) || !globalThis.Number.isFinite(s) || !globalThis.Number.isFinite(l)) {
    return [NaN, NaN, NaN]
  }
  const [sat, light] = [Number.clamp(s, { minimum: 0, maximum: 1 }), Number.clamp(l, { minimum: 0, maximum: 1 })]
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return 255 * (light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [f(0), f(8), f(4)]
}

/**
 * #hex digits (`HEX_COLOR` lets only hex digits through): 3 or 4 of one digit a channel (`f` is `ff`, 17 times its
 * value), 6 or 8 of two. Read as one number and cut by shifts: a channel sliced and read apiece cost a parse half its
 * time.
 */
const fromHex = (digits: string): Option.Option<Rgba> => {
  const v = parseInt(digits, 16)
  const nibble = (shift: number) => ((v >>> shift) & 15) * 17
  const octet = (shift: number) => (v >>> shift) & 255
  switch (digits.length) {
    case 3:
      return Option.some([nibble(8), nibble(4), nibble(0), 1])
    case 4:
      return Option.some([nibble(12), nibble(8), nibble(4), nibble(0) / 255])
    case 6:
      return Option.some([octet(16), octet(8), octet(0), 1])
    case 8:
      return Option.some([octet(24), octet(16), octet(8), octet(0) / 255])
    default:
      return Option.none()
  }
}

/** `rgb[a]()` or `hsl[a]()`: three channels and an alpha, split by spaces, commas or a slash. */
const fromFunction = (name: string, body: string): Option.Option<Rgba> => {
  if (String.isEmpty(body) || STRAY.test(body)) return Option.none()
  const p = String.split(body, SEPARATOR)
  if (!Number.between(p.length, { minimum: 3, maximum: 4 })) return Option.none()
  const alpha = p[3] === undefined ? 1 : channel(p[3], 1)
  const [r, g, b]: readonly [number, number, number] = String.startsWith(name, "rgb")
    ? [channel(p[0], 255), channel(p[1], 255), channel(p[2], 255)]
    : fromHsl(hue(p[0]), fraction(p[1]), fraction(p[2]))
  return globalThis.Number.isFinite(alpha) && globalThis.Number.isFinite(r) && globalThis.Number.isFinite(g) &&
      globalThis.Number.isFinite(b)
    ? Option.some([
      Number.clamp(r, { minimum: 0, maximum: 255 }),
      Number.clamp(g, { minimum: 0, maximum: 255 }),
      Number.clamp(b, { minimum: 0, maximum: 255 }),
      Number.clamp(alpha, { minimum: 0, maximum: 1 })
    ])
    : Option.none()
}

const PERCEPTUAL = /^(oklab|oklch|color)\(([^)]*)\)$/

/**
 * `oklab()`, `oklch()` or `color(srgb | display-p3 …)` as OKLab and alpha, unclipped (a colour outside sRGB keeps
 * its chroma until a gamut map takes it); none when it does not read.
 */
const perceptual = (name: string, body: string): Option.Option<Perceptual.Weighted> => {
  if (String.isEmpty(body) || STRAY.test(body)) return Option.none()
  const all = String.split(body, SEPARATOR)
  const [space, p] = name === "color" ? [all[0], Array.drop(all, 1)] : [name, all]
  if (!Number.between(p.length, { minimum: 3, maximum: 4 })) return Option.none()
  const alpha = p[3] === undefined ? 1 : channel(p[3], 1)
  const lab: Perceptual.Lab | undefined = space === "oklab"
    ? [channel(p[0], 1), channel(p[1], 0.4), channel(p[2], 0.4)]
    : space === "oklch"
    ? Perceptual.labOfLch(channel(p[0], 1), channel(p[1], 0.4), hue(p[2]))
    : space === "srgb" || space === "display-p3"
    ? Perceptual.labOfEncoded([channel(p[0], 1), channel(p[1], 1), channel(p[2], 1)], space === "srgb" ? "srgb" : "p3")
    : undefined
  return lab !== undefined && Array.every([lab[0], lab[1], lab[2], alpha], (v) => globalThis.Number.isFinite(v))
    ? Option.some({ lab, alpha: Number.clamp(alpha, { minimum: 0, maximum: 1 }) })
    : Option.none()
}

/** An sRGB colour as OKLab and alpha. */
const weighted = (c: Rgba): Perceptual.Weighted => ({
  lab: Perceptual.labOfEncoded([c[0] / 255, c[1] / 255, c[2] / 255], "srgb"),
  alpha: c[3]
})

/** A colour's encoded channel, 0 to 1, as 0 to 255. */
const toByte = (v: number): number => Number.clamp(v * 255, { minimum: 0, maximum: 255 })

/**
 * A CSS colour as red, green, blue and alpha; none when it does not read. Besides names, hex, `rgb[a]()` and
 * `hsl[a]()`, it reads `oklab()`, `oklch()` and `color(srgb …)` / `color(display-p3 …)`, clipped into sRGB.
 */
export const rgba = (css: string): Option.Option<Rgba> => {
  const c = String.toLowerCase(String.trim(css))
  if (c === "transparent") return Option.some([0, 0, 0, 0])
  const digits = HEX_COLOR.exec(named().get(c) ?? c)?.[1]
  if (digits !== undefined) return fromHex(digits)
  const wide = PERCEPTUAL.exec(c)
  if (wide !== null) {
    return Option.map(perceptual(wide[1] ?? "", String.trim(wide[2] ?? "")), ({ alpha, lab }): Rgba => {
      const [r, g, b] = Perceptual.encodedOfLab(lab, "srgb")
      return [toByte(r), toByte(g), toByte(b), alpha]
    })
  }
  const fn = FUNCTION.exec(c)
  return fn === null ? Option.none() : fromFunction(fn[1] ?? "", String.trim(fn[2] ?? ""))
}

/** Any colour this module reads, as OKLab and alpha, with nothing clipped; none when it does not read. */
const labOf = (css: string): Option.Option<Perceptual.Weighted> => {
  const wide = PERCEPTUAL.exec(String.toLowerCase(String.trim(css)))
  return wide === null ? Option.map(rgba(css), weighted) : perceptual(wide[1] ?? "", String.trim(wide[2] ?? ""))
}

const byte = (v: number): string =>
  String.padStart(
    Math.round(globalThis.Number.isNaN(v) ? 0 : Number.clamp(v, { minimum: 0, maximum: 255 })).toString(16),
    2,
    "0"
  )

/** An opaque colour as #rrggbb, each channel rounded into 0 to 255 (NaN as 0). */
export const hex = (r: number, g: number, b: number): string => `#${byte(r)}${byte(g)}${byte(b)}`

/** `f` at opacity `a` over `b`, as #rrggbb. */
const laid = (f: Rgba, b: Rgba, a: number): string =>
  hex(f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a))

const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

/**
 * `fg` at `alpha` (clamped to 0 to 1, times its own alpha) over `bg`, as #rrggbb; `fg` as given when that is opaque or
 * when either does not read.
 */
export const over = (fg: string, bg: string, alpha = 1): string => {
  const f = rgba(fg)
  if (Option.isNone(f)) return fg
  // pattern-exception: PAT-04 — every colour a scene lays over another (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  // oxlint-disable-next-line effecttsgo/prefer-effect-number
  const a = Math.min(1, Math.max(0, globalThis.Number.isFinite(alpha) ? alpha : 1)) * f.value[3]
  const b = a < 1 ? rgba(bg) : Option.none()
  return Option.match(b, { onNone: () => fg, onSome: (back) => laid(f.value, back, a) })
}

/** WCAG 2's relative luminance. */
const luminance = (c: Rgba): number => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2])

const contrast = (x: Rgba, y: Rgba): number => {
  const [l1, l2] = [luminance(x), luminance(y)]
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/** WCAG 2 contrast of two colours, each taken as opaque: 1 to 21; none when one does not read. */
export const ratio = (a: string, b: string): Option.Option<number> => Option.zipWith(rgba(a), rgba(b), contrast)

const lab3 = (c: Rgba): readonly [number, number, number] => {
  const [r, g, b] = [linear(c[0]), linear(c[1]), linear(c[2])]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

/** A colour in OKLCH: lightness 0 to 1, chroma, and hue in degrees. */
export const oklch = (c: Rgba): readonly [lightness: number, chroma: number, hue: number] => {
  const [L, a, b] = lab3(c)
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]
}

// pattern-exception: PAT-04 — three a step of the chroma search, up to 200 steps a colour (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
const inGamut = (v: number): boolean => v >= -0.0005 && v <= 1.0005

/** An OKLCH colour as #rrggbb, its chroma reduced until it is inside sRGB; #000000 when an input is not finite. */
export const fromOklch = (L: number, C: number, H: number): string => {
  if (!globalThis.Number.isFinite(L) || !globalThis.Number.isFinite(C) || !globalThis.Number.isFinite(H)) {
    return "#000000"
  }
  const [lc, rad] = [Number.clamp(L, { minimum: 0, maximum: 1 }), (H * Math.PI) / 180]
  const [ch, sh] = [Math.cos(rad), Math.sin(rad)]
  // Each step takes 5% and 0.001 off the chroma; the 200th returns what it has.
  for (let c = Number.clamp(C, { minimum: 0, maximum: 0.5 }), step = 0;; c = c * 0.95 - 0.001, step++) {
    const [k, a, b] = [Math.max(c, 0), Math.max(c, 0) * ch, Math.max(c, 0) * sh]
    const l = (lc + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (lc - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (lc - 0.0894841775 * a - 1.291485548 * b) ** 3
    const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    const blue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    if (k === 0 || step === 199 || (inGamut(red) && inGamut(green) && inGamut(blue))) {
      return hex(gamma(red), gamma(green), gamma(blue))
    }
  }
}

/** How far apart two colours look: their OKLab distance, 0 to about 0.5; none when one does not read. */
export const distance = (a: string, b: string): Option.Option<number> =>
  Option.zipWith(rgba(a), rgba(b), (x, y) => {
    const [p, q] = [lab3(x), lab3(y)]
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  })

/**
 * The strongest wash of `color` over `canvas`, as #rrggbb, on which every colour of `lines` keeps 3:1 and every colour
 * of `words` 4.5:1: its opacity at most `most` (clamped to 0 to 1), stepping down by 0.01. `canvas` as given when no
 * wash keeps them or one of them does not read; a canvas that does not read is taken as white.
 */
export const wash = (
  color: Rgba,
  canvas: string,
  lines: ReadonlyArray<string>,
  words: ReadonlyArray<string>,
  most: number
): string => {
  const under = Option.getOrElse(rgba(canvas), () => WHITE)
  const cap = globalThis.Number.isFinite(most) ? Number.clamp(most, { minimum: 0, maximum: 1 }) : 0
  const keeps = (list: ReadonlyArray<string>, bg: string, min: number) =>
    Array.every(list, (fg) => Option.exists(ratio(fg, bg), Number.isGreaterThanOrEqualTo(min)))
  for (let k = Math.round(cap * 100); k > 0; k--) {
    const bg = laid(color, under, k / 100)
    if (keeps(lines, bg, 3) && keeps(words, bg, 4.5)) return bg
  }
  return canvas
}

/** A colour in OKLab: lightness 0 to 1, the green–red and blue–yellow axes, and alpha 0 to 1. */
export type Oklab = readonly [L: number, a: number, b: number, alpha: number]

/**
 * How two colours blend (`mix`): in premultiplied OKLab (the default, the space `mixMany` blends any number in), or
 * in OKLCH along the `shorter` (default) or `longer` hue arc; and the gamut the result is mapped into, sRGB
 * (`#rrggbb`, or `rgba()` when not opaque) unless `"p3"` (`color(display-p3 …)`).
 */
export interface MixOptions {
  /** The space they blend in: premultiplied OKLab (the default) or OKLCH. */
  readonly space?: "oklab" | "oklch" | undefined
  /** In OKLCH, the way round the hue circle: the `shorter` arc (the default) or the `longer`. */
  readonly hue?: "shorter" | "longer" | undefined
  /** The gamut the result is mapped into and written for: `srgb` (the default) or `p3`. */
  readonly gamut?: "srgb" | "p3" | undefined
}

const fixed = (v: number, digits: number): string => globalThis.Number(v.toFixed(digits)).toString()

/**
 * The places a written alpha keeps: a fade's frames step by their weights to within 0.0001, which a whole fade across
 * a large scene asks (at 120 Hz over 120 ms a frame weighs 1/14.4; three places step 0.070 and 0.069 by turns, and a
 * step 0.001 over is 1.37 px of a 1369 px diagonal).
 */
const ALPHA_PLACES = 4

/** The least alpha written as opaque: one that rounds to 1 at `ALPHA_PLACES`. */
const OPAQUE = 1 - 0.5 * 10 ** -ALPHA_PLACES

/** A blended colour written in a gamut: mapped into it as CSS Color 4 maps colours, then as CSS. */
const written = (c: Perceptual.Weighted, gamut: Perceptual.Gamut): string => {
  const [r, g, b] = Perceptual.mapToGamut(c.lab, gamut)
  const alpha = fixed(c.alpha, ALPHA_PLACES)
  if (gamut === "p3") {
    const body = `${fixed(r, 4)} ${fixed(g, 4)} ${fixed(b, 4)}`
    return c.alpha >= OPAQUE ? `color(display-p3 ${body})` : `color(display-p3 ${body} / ${alpha})`
  }
  if (c.alpha >= OPAQUE) return hex(r * 255, g * 255, b * 255)
  return `rgba(${Math.round(toByte(r))}, ${Math.round(toByte(g))}, ${Math.round(toByte(b))}, ${alpha})`
}

/** A colour as OKLab with its alpha (each channel read from 0 to 255, alpha from 0 to 1). */
export const oklab = (c: Rgba): Oklab => {
  const [L, a, b] = Perceptual.labOfEncoded([c[0] / 255, c[1] / 255, c[2] / 255], "srgb")
  return [L, a, b, c[3]]
}

/**
 * An OKLab colour as CSS, mapped into sRGB as CSS Color 4 maps it (its chroma reduced until it shows): `#rrggbb`
 * when opaque (alpha 1 unless given), `rgba()` otherwise; `#000000` when an input is not finite.
 */
export const fromOklab = (L: number, a: number, b: number, alpha = 1): string =>
  written({
    lab: [L, a, b],
    alpha: Number.clamp(globalThis.Number.isFinite(alpha) ? alpha : 1, { minimum: 0, maximum: 1 })
  }, "srgb")

/**
 * The blend of any number of colours, each by its weight (scaled to sum to one), in premultiplied OKLab, mapped into
 * the gamut (sRGB unless given). Two colours blend exactly as `mix` blends them in OKLab, so a blend stays continuous
 * as a third weight leaves zero. None when a colour does not read, the counts differ, or the weights do not sum above
 * zero.
 */
export const mixMany = (
  colors: Array.NonEmptyReadonlyArray<string>,
  weights: ReadonlyArray<number>,
  options?: { readonly gamut?: "srgb" | "p3" | undefined }
): Option.Option<string> =>
  Option.flatMap(
    Option.all(Array.map(colors, labOf)),
    (read) =>
      Option.map(Option.fromNullishOr(Perceptual.blend(read, weights)), (c) => written(c, options?.gamut ?? "srgb"))
  )

/**
 * Two colours blended at `t` (0 is `from`, 1 is `to`): in premultiplied OKLab unless `space` is `"oklch"`, mapped into
 * the gamut (sRGB unless given). Subject first, or piped from `from`. None when either does not read.
 */
export const mix: {
  (to: string, t: number, options?: MixOptions): (from: string) => Option.Option<string>
  (from: string, to: string, t: number, options?: MixOptions): Option.Option<string>
} = /*#__PURE__*/ dual(
  (args) => Predicate.isString(args[1]),
  (from: string, to: string, t: number, options?: MixOptions): Option.Option<string> =>
    options?.space === "oklch"
      ? Option.zipWith(
        labOf(from),
        labOf(to),
        (p, q) => written(Perceptual.blendLch(p, q, t, options.hue ?? "shorter"), options.gamut ?? "srgb")
      )
      : mixMany([from, to], [1 - t, t], { gamut: options?.gamut })
)

/**
 * A colour mapped into a gamut (sRGB unless `"p3"`) as CSS Color 4 maps it: inside it, as it is; otherwise its OKLCH
 * chroma reduced by binary search until clipping it moves it less than a just-noticeable difference (ΔE_OK 0.02).
 * None when it does not read.
 */
export const toGamut = (color: string, gamut: "srgb" | "p3" = "srgb"): Option.Option<string> =>
  Option.map(labOf(color), (c) => written(c, gamut))

/**
 * How far a colour sits outside a gamut: the most any of its channels there passes 0 or 1 (0 inside, negative when
 * every channel is clear of the edges). None when it does not read. What `toGamut` gives is inside.
 */
export const outsideOf = (color: string, gamut: "srgb" | "p3" = "srgb"): Option.Option<number> =>
  Option.map(
    labOf(color),
    (c) => Array.reduce(Perceptual.encodedOfLab(c.lab, gamut), -1, (most, v) => Number.max(most, Number.max(-v, v - 1)))
  )

/** A colour this module reads as OKLab with its alpha, nothing clipped (unlike `oklab` of `rgba`); none when not. */
export const toOklab = (color: string): Option.Option<Oklab> =>
  Option.map(labOf(color), ({ alpha, lab }): Oklab => [lab[0], lab[1], lab[2], alpha])

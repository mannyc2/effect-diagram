/**
 * Colours, plain: CSS colours read as sRGB, WCAG 2 contrast, OKLCH for building palettes, and an author's colour
 * washed onto a canvas so that what is drawn on it keeps its contrast (lines 3:1, words 4.5:1).
 */

// The 148 named colours of CSS Color 4: the 139 unique names and their 6-digit hexes split so prefixes compress,
// with *grey, cyan and magenta added on first use.
const NAMES =
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson darkblue darkcyan darkgoldenrod darkgray darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkturquoise darkviolet deeppink deepskyblue dimgray dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightpink lightsalmon lightseagreen lightskyblue lightslategray lightsteelblue lightyellow lime limegreen linen maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
const HEX =
  "f0f8fffaebd700ffff7fffd4f0fffff5f5dcffe4c4000000ffebcd0000ff8a2be2a52a2adeb8875f9ea07fff00d2691eff7f506495edfff8dcdc143c00008b008b8bb8860ba9a9a9006400bdb76b8b008b556b2fff8c009932cc8b0000e9967a8fbc8f483d8b2f4f4f00ced19400d3ff149300bfff6969691e90ffb22222fffaf0228b22ff00ffdcdcdcf8f8ffffd700daa520808080008000adff2ff0fff0ff69b4cd5c5c4b0082fffff0f0e68ce6e6fafff0f57cfc00fffacdadd8e6f08080e0fffffafad2d3d3d390ee90ffb6c1ffa07a20b2aa87cefa778899b0c4deffffe000ff0032cd32faf0e680000066cdaa0000cdba55d39370db3cb3717b68ee00fa9a48d1ccc71585191970f5fffaffe4e1ffe4b5ffdead000080fdf5e68080006b8e23ffa500ff4500da70d6eee8aa98fb98afeeeedb7093ffefd5ffdab9cd853fffc0cbdda0ddb0e0e6800080663399ff0000bc8f8f4169e18b4513fa8072f4a4602e8b57fff5eea0522dc0c0c087ceeb6a5acd708090fffafa00ff7f4682b4d2b48c008080d8bfd8ff634740e0d0ee82eef5deb3fffffff5f5f5ffff009acd32"

let table: Map<string, string> | undefined
const load = () => {
  if (table === undefined) {
    table = new Map()
    NAMES.split(" ").forEach((n, i) => {
      const h = `#${HEX.slice(i * 6, i * 6 + 6)}`
      table?.set(n, h)
      if (n.includes("gray")) table?.set(n.replace("gray", "grey"), h)
    })
    table.set("cyan", "#00ffff").set("magenta", "#ff00ff")
  }
  return table
}

/** The 148 names. */
export const names = (): ReadonlyArray<string> => [...load().keys()]

/** Red, green and blue (0 to 255) and alpha (0 to 1). */
export type Rgba = readonly [r: number, g: number, b: number, a: number]

const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/
const ANGLE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|grad|rad|turn)?$/

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const strictNum = (s: string): number => (NUM.test(s) ? Number(s) : NaN)

const channel = (s: string | undefined, full: number): number => {
  if (s === undefined) return NaN
  return s.endsWith("%") ? (strictNum(s.slice(0, -1)) / 100) * full : strictNum(s)
}

/** HSL saturation / lightness: CSS Color 4 accepts both `50%` and unitless `50` as `0.5`. */
const hslPct = (s: string | undefined): number =>
  s === undefined ? NaN : strictNum(s.endsWith("%") ? s.slice(0, -1) : s) / 100

const hue = (s: string | undefined): number => {
  const m = s === undefined ? null : ANGLE.exec(s)
  if (m === null) return NaN
  const [v, u] = [Number(m[1]), m[2]]
  const deg = u === "turn" ? v * 360 : u === "rad" ? (v * 180) / Math.PI : u === "grad" ? v * 0.9 : v
  return ((deg % 360) + 360) % 360
}

const hsl = (h: number, s: number, l: number): [number, number, number] => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [f(0), f(8), f(4)]
}

/** A CSS colour: a name, `transparent`, #hex of 3, 4, 6 or 8 digits, `rgb[a]()`, `hsl[a]()`; else undefined. */
export const rgba = (css: string): Rgba | undefined => {
  const c = css.trim().toLowerCase()
  if (c === "transparent") return [0, 0, 0, 0]
  const h = /^#([0-9a-f]{3,8})$/.exec(load().get(c) ?? c)?.[1]
  if (h !== undefined) {
    const full = h.length <= 4 ? [...h].map((d) => d + d).join("") : h
    if (full.length !== 6 && full.length !== 8) return undefined
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16)
    return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1]
  }
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(c)
  if (fn === null) return undefined
  const body = (fn[2] ?? "").trim()
  if (body === "" || /^[,/]|[,/]$|[,/]\s*[,/]/.test(body)) return undefined
  const p = body.split(/[\s,/]+/)
  if (p.length < 3 || p.length > 4) return undefined
  const aRaw = p[3] === undefined ? 1 : channel(p[3], 1)
  if (!Number.isFinite(aRaw)) return undefined
  const rgb: readonly [number, number, number] = (fn[1] ?? "").startsWith("rgb")
    ? [channel(p[0], 255), channel(p[1], 255), channel(p[2], 255)]
    : (() => {
      const [hv, sv, lv] = [hue(p[0]), hslPct(p[1]), hslPct(p[2])]
      return Number.isFinite(hv) && Number.isFinite(sv) && Number.isFinite(lv)
        ? hsl(hv, clamp(sv, 0, 1), clamp(lv, 0, 1))
        : [NaN, NaN, NaN]
    })()
  return rgb.every(Number.isFinite)
    ? [clamp(rgb[0], 0, 255), clamp(rgb[1], 0, 255), clamp(rgb[2], 0, 255), clamp(aRaw, 0, 1)]
    : undefined
}

/** An opaque colour as #rrggbb (`NaN` channels clamp to `0`). */
export const hex = (r: number, g: number, b: number): string =>
  `#${[r, g, b].map((v) => Math.round(Number.isNaN(v) ? 0 : clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("")}`

const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

/** A colour at `alpha` (clamped `[0, 1]`, times its own) over an opaque one; itself when opaque. */
export const over = (fg: string, bg: string, alpha = 1): string => {
  const f = rgba(fg)
  const a = clamp(Number.isFinite(alpha) ? alpha : 1, 0, 1) * (f?.[3] ?? 1)
  const b = a < 1 ? rgba(bg) : undefined
  return f === undefined || b === undefined
    ? fg
    : hex(f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a))
}

const lum = (c: Rgba) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2])

/** WCAG 2 contrast of two CSS colours, each taken as opaque; undefined when one does not read. */
export const ratio = (a: string, b: string): number | undefined => {
  const [x, y] = [rgba(a), rgba(b)]
  if (x === undefined || y === undefined) return undefined
  const [l1, l2] = [lum(x), lum(y)]
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

const oklab = (c: Rgba): readonly [number, number, number] => {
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

/** OKLCH: lightness 0 to 1, chroma, hue in degrees. */
export const oklch = (c: Rgba): readonly [number, number, number] => {
  const [L, a, b] = oklab(c)
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]
}

/** An OKLCH colour as #rrggbb, chroma reduced until inside sRGB; non-finite inputs return `#000000`. */
export const fromOklch = (L: number, C: number, H: number): string => {
  if (!Number.isFinite(L) || !Number.isFinite(C) || !Number.isFinite(H)) return "#000000"
  const [lc, rad] = [clamp(L, 0, 1), (H * Math.PI) / 180]
  const [ch, sh] = [Math.cos(rad), Math.sin(rad)]
  for (let c = clamp(C, 0, 0.5), iter = 0; iter < 200; c = c * 0.95 - 0.001, iter++) {
    const [k, a, b] = [Math.max(c, 0), Math.max(c, 0) * ch, Math.max(c, 0) * sh]
    const l = (lc + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (lc - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (lc - 0.0894841775 * a - 1.291485548 * b) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ]
    if (k === 0 || iter === 199 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) {
      return hex(gamma(rgb[0] ?? 0), gamma(rgb[1] ?? 0), gamma(rgb[2] ?? 0))
    }
  }
  const g = gamma(lc ** 3)
  return hex(g, g, g)
}

/** How far apart two colours look: OKLab distance (0 to about 0.5); Infinity when one does not read. */
export const distance = (a: string, b: string): number => {
  const [x, y] = [rgba(a), rgba(b)]
  if (x === undefined || y === undefined) return Infinity
  const [p, q] = [oklab(x), oklab(y)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

type Strs = ReadonlyArray<string>

/**
 * The strongest wash of `color` over `canvas` (opacity at most `most` in `[0, 1]`, down by 0.01) on which every colour
 * of `lines` keeps 3:1 and every colour of `words` 4.5:1; the canvas when no wash keeps them or an fg fails to parse.
 */
export const wash = (color: Rgba, canvas: string, lines: Strs, words: Strs, most: number): string => {
  const under = rgba(canvas) ?? [255, 255, 255, 1]
  const cap = Number.isFinite(most) ? clamp(most, 0, 1) : 0
  const keeps = (list: Strs, bg: string, min: number) => list.every((fg) => (ratio(fg, bg) ?? 0) >= min)
  for (let k = Math.round(cap * 100); k > 0; k--) {
    const a = k / 100
    const bg = hex(
      color[0] * a + under[0] * (1 - a),
      color[1] * a + under[1] * (1 - a),
      color[2] * a + under[2] * (1 - a)
    )
    if (keeps(lines, bg, 3) && keeps(words, bg, 4.5)) return bg
  }
  return canvas
}

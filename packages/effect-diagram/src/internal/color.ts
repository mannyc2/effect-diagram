/**
 * Colours, plain: CSS colours read as sRGB, WCAG 2 contrast, OKLCH for building palettes, and an author's colour
 * washed onto a canvas so that what is drawn on it keeps its contrast (lines 3:1, words 4.5:1).
 */

// The 148 named colours of CSS Color 4, name and hex in one string, read into a map on first use.
const NAMED =
  "aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32"

let table: Map<string, string> | undefined

/** The 148 names. */
export const names = (): ReadonlyArray<string> => NAMED.split(" ").filter((_, i) => i % 2 === 0)

/** Red, green and blue (0 to 255) and alpha (0 to 1). */
export type Rgba = readonly [r: number, g: number, b: number, a: number]

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const channel = (s: string | undefined, full: number): number =>
  s === undefined ? NaN : s.endsWith("%") ? (parseFloat(s) / 100) * full : parseFloat(s)

const hsl = (h: number, s: number, l: number): [number, number, number] => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [f(0), f(8), f(4)]
}

/** A CSS colour: a name, `transparent`, #hex of 3, 4, 6 or 8 digits, `rgb[a]()`, `hsl[a]()`; else undefined. */
export const rgba = (css: string): Rgba | undefined => {
  if (table === undefined) {
    const words = NAMED.split(" ")
    table = new Map()
    for (let i = 0; i + 1 < words.length; i += 2) table.set(words[i] ?? "", `#${words[i + 1]}`)
  }
  const c = css.trim().toLowerCase()
  if (c === "transparent") return [0, 0, 0, 0]
  const hex = /^#([0-9a-f]{3,8})$/.exec(table.get(c) ?? c)?.[1]
  if (hex !== undefined) {
    const full = hex.length <= 4 ? [...hex].map((d) => d + d).join("") : hex
    if (full.length !== 6 && full.length !== 8) return undefined
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16)
    return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1]
  }
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(c)
  const parts = fn?.[2]?.split(/[\s,/]+/).filter((x) => x !== "") ?? []
  if (fn === null || parts.length < 3 || parts.length > 4) return undefined
  const alpha = parts[3] === undefined ? 1 : clamp(channel(parts[3], 1), 0, 1)
  const rgb = fn[1]?.startsWith("rgb") === true
    ? [channel(parts[0], 255), channel(parts[1], 255), channel(parts[2], 255)]
    : hsl(
      ((parseFloat(parts[0] ?? "") % 360) + 360) % 360,
      clamp(channel(parts[1], 1), 0, 1),
      clamp(channel(parts[2], 1), 0, 1)
    )
  if (![...rgb, alpha].every(Number.isFinite)) return undefined
  return [clamp(rgb[0] ?? 0, 0, 255), clamp(rgb[1] ?? 0, 0, 255), clamp(rgb[2] ?? 0, 0, 255), alpha]
}

/** An opaque colour as #rrggbb. */
export const hex = (r: number, g: number, b: number): string =>
  `#${[r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("")}`

const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

/** A colour at `alpha` (times its own) over an opaque one, as an opaque colour; itself when that is opaque. */
export const over = (fg: string, bg: string, alpha = 1): string => {
  const f = rgba(fg)
  const a = alpha * (f?.[3] ?? 1)
  const b = a < 1 ? rgba(bg) : undefined
  if (f === undefined || b === undefined) return fg
  return hex(f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a))
}

/** WCAG 2 contrast of two CSS colours, each taken as opaque; undefined when one does not read. */
export const ratio = (a: string, b: string): number | undefined => {
  const [x, y] = [rgba(a), rgba(b)]
  if (x === undefined || y === undefined) return undefined
  const lum = (c: Rgba) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2])
  const [l1, l2] = [lum(x), lum(y)]
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/** OKLab lightness and axes of a colour. */
export const oklab = (c: Rgba): readonly [number, number, number] => {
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

/** An OKLCH colour as #rrggbb, chroma reduced until it is inside sRGB. */
export const fromOklch = (L: number, C: number, H: number): string => {
  for (let c = C;; c = c * 0.95 - 0.001) {
    const [a, b] = [Math.max(c, 0) * Math.cos((H * Math.PI) / 180), Math.max(c, 0) * Math.sin((H * Math.PI) / 180)]
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ]
    if (c <= 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) {
      return hex(gamma(rgb[0] ?? 0), gamma(rgb[1] ?? 0), gamma(rgb[2] ?? 0))
    }
  }
}

/** How far apart two colours look: OKLab distance (0 to about 0.5); Infinity when one does not read. */
export const distance = (a: string, b: string): number => {
  const [x, y] = [rgba(a), rgba(b)]
  if (x === undefined || y === undefined) return Infinity
  const [p, q] = [oklab(x), oklab(y)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

/**
 * The strongest wash of `color` over `canvas` (opacity at most `most`, down by 0.01) on which every colour of
 * `lines` keeps 3:1 and every colour of `words` 4.5:1, as an opaque colour; the canvas when no wash keeps them.
 */
export const wash = (
  color: Rgba,
  canvas: string,
  lines: ReadonlyArray<string>,
  words: ReadonlyArray<string>,
  most: number
): string => {
  const under = rgba(canvas) ?? [255, 255, 255, 1]
  const keeps = (list: ReadonlyArray<string>, bg: string, min: number) =>
    list.every((fg) => (ratio(fg, bg) ?? min) >= min)
  for (let k = Math.round(most * 100); k > 0; k--) {
    const a = k / 100
    const bg = hex(
      color[0] * a + under[0] * (1 - a),
      color[1] * a + under[1] * (1 - a),
      color[2] * a + under[2] * (1 - a)
    )
    if (keeps(lines, bg, 3) && keeps(words, bg, 4.5)) return bg
  }
  return hex(under[0], under[1], under[2])
}

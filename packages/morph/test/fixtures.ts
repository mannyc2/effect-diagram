/**
 * Scenes, marks and measures the tests of this package share. What a result is checked against (WCAG's contrast, a
 * slope, whether a polygon crosses itself) is worked out here, never by the library.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import { expect } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** Hoisted Schema predicate for verifying morph outputs stay valid Scenes with no undefined keys. */
export const isValidScene = Schema.is(Scene.Schema)

/** Mark tag guards built via Data.taggedEnum (no raw `_tag` checks). */
const { $is } = Data.taggedEnum<Scene.Mark>()
export const isRect = $is("Rect")
export const isEllipse = $is("Ellipse")
export const isPath = $is("Path")
export const isText = $is("Text")
export const isIcon = $is("Icon")
export const isImage = $is("Image")

/** Round to 6 decimal places for exact hand-worked box comparisons. */
export const round6 = Number.round(6)

/** Build a scene with sensible defaults (400×300 unless overridden). */
export const scene = (
  marks: ReadonlyArray<Scene.Mark>,
  extra?: Partial<Omit<Scene.Scene, "marks">>
): Scene.Scene => ({
  ...Scene.empty(extra?.width ?? 400, extra?.height ?? 300),
  ...extra,
  marks
})

/** Find a mark by id. */
export const markOf = (s: Scene.Scene, id: string): Scene.Mark | undefined =>
  Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))

/** Find all marks matching id. */
export const marksOf = (s: Scene.Scene, id: string): ReadonlyArray<Scene.Mark> =>
  Array.filter(s.marks, (m) => m.id === id)

/** Find a group by id. */
export const groupOf = (s: Scene.Scene, id: string): Scene.Group | undefined =>
  Option.getOrUndefined(Array.findFirst(s.groups ?? [], (g) => g.id === id))

export const rect = (
  id: string,
  extra?: Partial<Omit<Scene.Rect, "_tag" | "id">>
): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 10,
  y: 20,
  width: 80,
  height: 40,
  ...extra
})

export const ellipse = (
  id: string,
  extra?: Partial<Omit<Scene.Ellipse, "_tag" | "id">>
): Scene.Ellipse => ({
  _tag: "Ellipse",
  id,
  role: "node",
  cx: 50,
  cy: 50,
  rx: 30,
  ry: 20,
  ...extra
})

export const path = (
  id: string,
  outline: Scene.Outline,
  extra?: Partial<Omit<Scene.Path, "_tag" | "id" | "outline">>
): Scene.Path => ({
  _tag: "Path",
  id,
  role: "node",
  outline,
  ...extra
})

export const poly = (
  id: string,
  pts: ReadonlyArray<readonly [number, number]>,
  options?: { readonly closed?: boolean; readonly extra?: Partial<Omit<Scene.Path, "_tag" | "id" | "outline">> }
): Scene.Path =>
  path(
    id,
    Scene.polyline(
      Array.map(pts, ([x, y]) => ({ x, y })),
      { closed: options?.closed ?? true }
    ),
    options?.extra
  )

export const text = (
  id: string,
  lines: ReadonlyArray<string>,
  extra?: Partial<Omit<Scene.Text, "_tag" | "id" | "lines">>
): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  x: 100,
  y: 60,
  lines,
  widths: extra?.widths ?? Array.map(lines, (l) => Math.max(8, l.length * 8)),
  font: extra?.font ?? { family: "sans-serif", size: 14 },
  anchor: extra?.anchor ?? "middle",
  ...extra
})

export const icon = (
  id: string,
  name: string,
  extra?: Partial<Omit<Scene.Icon, "_tag" | "id" | "name">>
): Scene.Icon => ({
  _tag: "Icon",
  id,
  role: "decoration",
  name,
  x: 20,
  y: 30,
  size: 16,
  ...extra
})

export const image = (
  id: string,
  href: string,
  extra?: Partial<Omit<Scene.Image, "_tag" | "id" | "href">>
): Scene.Image => ({
  _tag: "Image",
  id,
  role: "decoration",
  href,
  x: 10,
  y: 10,
  width: 100,
  height: 80,
  ...extra
})

/** Deterministic stub Text.Measure for Visual.prepare without pulling @effect-diagram/text. */
export const fixedMeasure = ({ font, text: said }: {
  readonly text: string | ReadonlyArray<{ readonly text: string }>
  readonly font: Scene.Text["font"]
}) => {
  const label = Predicate.isString(said) ? said : Array.join(Array.map(said, ({ text }) => text), "")
  const width = label.length * font.size * 0.6
  return {
    width,
    height: font.size * (font.lineHeight ?? 1.25),
    ascent: font.size * 0.8,
    lines: [label],
    widths: [width],
    truncated: false
  }
}

export const rotationMatrix = (theta: number, tx = 0, ty = 0): Scene.Matrix => [
  Math.cos(theta),
  Math.sin(theta),
  -Math.sin(theta),
  Math.cos(theta),
  tx,
  ty
]

export const turnDeg = (deg: number): Scene.Matrix => rotationMatrix((deg * Math.PI) / 180)

/** What a paint value reads as in a scene's palette, or the literal colour written. */
export const swatchOf = (s: Scene.Scene, value: string | undefined): Scene.Swatch | undefined =>
  value === undefined ? undefined : Record.has(s.palette, value) ? s.palette[value] : { light: value }

/** Independent 5-point one-sided derivative at 0 (exact up to quartic polynomials). */
export const slopeAt0 = (f: (x: number) => number, h: number): number =>
  (-25 * f(0) + 48 * f(h) - 36 * f(2 * h) + 16 * f(3 * h) - 3 * f(4 * h)) / (12 * h)

/** Independent WCAG 2.1 sRGB channel linearization. */
const linearize = (byte: number): number => {
  const c = byte / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Independent WCAG 2.1 relative luminance from RGB bytes [0..255]. */
export const relativeLuminance = (rgb: readonly [number, number, number]): number =>
  0.2126 * linearize(rgb[0]) + 0.7152 * linearize(rgb[1]) + 0.0722 * linearize(rgb[2])

/** Parse `#rrggbb` or `#rrggbbaa` hex into RGBA bytes + alpha [0..1]. */
export const parseHex = (css: string): readonly [number, number, number, number] | undefined => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(css)
  if (m === null) return undefined
  const byte = (s: string | undefined, fallback = 0) => s === undefined ? fallback : globalThis.Number.parseInt(s, 16)
  return [byte(m[1]), byte(m[2]), byte(m[3]), byte(m[4], 255) / 255]
}

/** Format RGB bytes as lowercase `#rrggbb`. */
export const toHex = ([r, g, b]: readonly [number, number, number]): string =>
  `#${Array.join(Array.map([r, g, b], (n) => String.padStart(n.toString(16), 2, "0")), "")}`

/** Composite sRGB foreground over opaque background at `opacity` (unrounded float for WCAG oracle). */
export const compositeRgbExact = (
  fg: readonly [number, number, number],
  bg: readonly [number, number, number],
  opacity: number
): readonly [number, number, number] => {
  const a = Number.clamp(opacity, { minimum: 0, maximum: 1 })
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a)
  ]
}

/** Independent WCAG 2.1 contrast of `fg` at `opacity` composited over opaque `bg`. */
export const wcagContrast = (
  fg: readonly [number, number, number],
  bg: readonly [number, number, number],
  opacity = 1
): number => {
  const l1 = relativeLuminance(compositeRgbExact(fg, bg, opacity))
  const l2 = relativeLuminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/** Build a card+label scene for contrast guard tests (literal colours or light/dark palette tokens). */
export const contrastCard = (
  bg: string,
  fg: string,
  palette?: Scene.Scene["palette"],
  opacity = 1
): Scene.Scene =>
  scene(
    [
      rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: bg } }),
      text("lbl", ["Contrast"], { x: 100, y: 55, paint: { fill: fg, opacity } })
    ],
    palette === undefined ? undefined : { palette }
  )

/** Resolve a fill string (token or hex) in a scene's light or dark palette to RGB bytes. */
export const resolveRgb = (
  s: Scene.Scene,
  fill: string | undefined,
  scheme: "light" | "dark" = "light"
): readonly [number, number, number] | undefined => {
  if (fill === undefined) return undefined
  const swatch = Record.has(s.palette, fill) ? s.palette[fill] : undefined
  const css = swatch === undefined ? fill : scheme === "dark" ? (swatch.dark ?? swatch.light) : swatch.light
  const rgba = parseHex(css)
  return rgba === undefined ? undefined : [rgba[0], rgba[1], rgba[2]]
}

/** Extract on-curve corners of a cubic contour, dropping the duplicate closing vertex. */
export const contourCorners = (c: Scene.Contour): ReadonlyArray<Scene.Point> => {
  const p = c.points
  const all = Array.map(
    Array.range(0, Math.floor((p.length - 2) / 6)),
    (k) => ({ x: p[6 * k] ?? 0, y: p[6 * k + 1] ?? 0 })
  )
  const first = all[0]
  const last = all[all.length - 1]
  return all.length > 1 && first !== undefined && last !== undefined &&
      Math.hypot(first.x - last.x, first.y - last.y) < 1e-9
    ? Array.dropRight(all, 1)
    : all
}

const orient = (a: Scene.Point, b: Scene.Point, c: Scene.Point): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

const segmentsCross = (a: Scene.Point, b: Scene.Point, c: Scene.Point, d: Scene.Point): boolean => {
  const eps = 1e-9 * (1 + Math.abs(a.x) + Math.abs(a.y) + Math.abs(c.x) + Math.abs(c.y)) ** 2
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
}

/** Return the first pair of strictly crossing non-adjacent polygon edges, if any. */
export const selfCrossing = (pts: ReadonlyArray<Scene.Point>): Option.Option<readonly [number, number]> => {
  const n = pts.length
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const a = pts[i]
      const b = pts[(i + 1) % n]
      const c = pts[j]
      const d = pts[(j + 1) % n]
      if (a !== undefined && b !== undefined && c !== undefined && d !== undefined && segmentsCross(a, b, c, d)) {
        return Option.some([i, j] as const)
      }
    }
  }
  return Option.none()
}

/** Expects a map to be `want`, each of its six numbers to `digits` decimals. */
export const approxMatrix = (actual: Scene.Matrix | undefined, want: Scene.Matrix, digits = 6) => {
  expect(actual).toBeDefined()
  for (let i = 0; i < 6; i++) {
    expect(actual?.[i], `entry ${i}`).toBeCloseTo(want[i] ?? 0, digits)
  }
}

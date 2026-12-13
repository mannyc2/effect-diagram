/**
 * Shared plain scene-building, typography, path/marker, tinting, and framing primitives across all family kits
 * (`graph`, `order`, `chart`) and standalone diagram types. Schema-free, Track-free, and side-effect-free.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Color from "@effect-diagram/scene/Color"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Box } from "./dodge.ts"

export type { Box }
/**
 * A step of the look's type scale (`caption`, `body`, `label`, `heading`, `title`): the size, line and weight a font is
 * set at.
 */
export type Step = keyof Look.Metrics["type"]
/** One subpath of `unitPath`: its flat cubic points, and whether it closes. */
export type SubPath = { readonly points: ReadonlyArray<number>; readonly closed: boolean }
type Part = string | undefined
type At = readonly [number, number]
type Role = Scene.Role
type Paint = Scene.Paint
type HaloOpt = {
  readonly role?: Role
  readonly fill?: string
  readonly anchor?: Scene.Text["anchor"]
  readonly px?: number
  readonly py?: number
  readonly radius?: number
  readonly backId?: string
}

const tag = (part: Part) => (part === undefined ? {} : { part })

/** Clamps `v` into `[lo, max(lo, hi)]`. */
// pattern-exception: PAT-04 — the kits' clamp, per element in the drawers that call it (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
export const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi))

/** Responsive margin: compact (`<480` -> narrow, else `wide / 2`) or full (`<600` -> narrow, else `wide`). */
export const marginOf = (m: Look.Metrics, room: number | undefined, full = false): number =>
  full
    ? room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide
    : room !== undefined && room < 480
    ? m.space.margin.narrow
    : m.space.margin.wide / 2

/** What a font takes from a style: a look rule's size step, weight and face, or a drawing's own (italic). */
export interface FontStyle {
  /** The step to set the text at instead of the drawing's own. */
  readonly size?: Step | undefined
  /** The weight, over the step's. */
  readonly weight?: number | undefined
  /** The face: the look's body font, or its monospace one. */
  readonly font?: "body" | "mono" | undefined
  /** Italic, which only a drawing asks for (a look rule sets no slant). */
  readonly italic?: boolean | undefined
}

/** The font at a step of the look's type scale, as a style sets it: its step, weight and face; every kit's. */
export const fontOf = (m: Look.Metrics, step: Step, s: FontStyle = {}): Text.Font => {
  const t = m.type[s.size ?? step]
  const font: Text.Font = { ...(s.font === "mono" ? m.mono : m.font), size: t.size, lineHeight: t.line / t.size }
  return { ...font, weight: s.weight ?? t.weight, ...(s.italic === true ? { style: "italic" as const } : {}) }
}

/** Resolves a look rule's `strokeWidth` token or literal number against `m.stroke`, falling back to `fallback`. */
export const strokeWidth = (m: Look.Metrics, w: Look.Style["strokeWidth"], fallback: number): number =>
  Option.getOrElse(Look.widthOf(m, w), () => fallback)

/** Measures `text` wrapped at `maxWidth` without breaking any individual whitespace-delimited word. */
export const wrapWhole = (measure: Text.Measure, text: string, font: Text.Font, maxWidth?: number): Text.Box => {
  const max = maxWidth !== undefined && globalThis.Number.isFinite(maxWidth) ? maxWidth : undefined
  const t = measure({ text, font, maxWidth: max })
  if (max === undefined || t.lines.length < 2) return t
  const widest = Number.ReducerMax.combineAll(
    Array.map(String.split(text, /\s+/), (w) => measure({ text: w, font }).width)
  )
  return widest <= max ? t : measure({ text, font, maxWidth: widest })
}

/** Appends a straight segment to flat cubic points, written as the cubic it is, its handles at the thirds. */
const lineTo = (out: Array<number>, x: number, y: number): void => {
  const [px, py] = [out[out.length - 2] ?? x, out[out.length - 1] ?? y]
  out.push(px + (x - px) / 3, py + (y - py) / 3, px + ((x - px) * 2) / 3, py + ((y - py) * 2) / 3, x, y)
}

/** Straight runs through flat points, as flat cubics. */
export const poly = (pts: ReadonlyArray<number>): Array<number> => {
  const out = pts.slice(0, 2)
  for (let i = 2; i + 1 < pts.length; i += 2) lineTo(out, pts[i] ?? 0, pts[i + 1] ?? 0)
  return out
}

/** Appends straight runs to flat cubic points. */
export const lines = (out: Array<number>, ...pts: ReadonlyArray<number>): Array<number> => {
  for (let i = 0; i + 1 < pts.length; i += 2) lineTo(out, pts[i] ?? 0, pts[i + 1] ?? 0)
  return out
}

/** How far a quarter circle's cubic reaches toward its corner, as a share of the radius: 4(√2 − 1)/3, rounded. */
const K = 0.5523

/** Appends a quarter ellipse from the end of `out` to `(x, y)`, leaving along x first or along y first. */
export const quarter = (out: Array<number>, x: number, y: number, alongX: boolean): Array<number> => {
  const [x0, y0] = [out[out.length - 2] ?? x, out[out.length - 1] ?? y]
  if (alongX) out.push(x0 + (x - x0) * K, y0, x, y - (y - y0) * K, x, y)
  else out.push(x0, y0 + (y - y0) * K, x - (x - x0) * K, y, x, y)
  return out
}

/** Polyline as straight cubic segments; closes back to the start point when `closed` is true. */
export const outline = (pts: ReadonlyArray<number>, closed = false): Scene.Outline => {
  const out = poly(pts)
  if (closed && pts.length >= 2) lineTo(out, pts[0] ?? 0, pts[1] ?? 0)
  return Scene.cubicOutline([{ points: out, closed }])
}

/** A text mark from a measured box and font, its first line's top at `top`. */
export const text = (
  id: string,
  part: Part,
  role: Role,
  b: Text.Box,
  font: Text.Font,
  [x, top]: At,
  fill = "text",
  anchor: Scene.Text["anchor"] = "start"
): Scene.Text => ({
  _tag: "Text",
  id,
  role,
  ...tag(part),
  x,
  y: top + b.ascent,
  lines: b.lines,
  widths: b.widths,
  font,
  anchor,
  paint: { fill }
})

/** A rectangle; `radius` 0 is square. */
export const rect = (id: string, role: Role, part: Part, [x, y, width, height]: Box, paint?: Paint, radius = 0) =>
  ({
    _tag: "Rect",
    id,
    role,
    ...tag(part),
    x,
    y,
    width,
    height,
    ...(paint === undefined ? {} : { paint }),
    ...(radius > 0 ? { radius } : {})
  }) satisfies Scene.Rect

/** A path through flat cubic outline points. */
export const path = (id: string, role: Role, part: Part, points: ReadonlyArray<number>, paint: Paint, closed = false) =>
  ({
    _tag: "Path",
    id,
    role,
    ...tag(part),
    outline: Scene.cubicOutline([{ points, closed }]),
    paint
  }) satisfies Scene.Path

/** A circle (equal-radius ellipse). */
export const circle = (id: string, role: Role, part: Part, cx: number, cy: number, r: number, paint: Paint) =>
  ({ _tag: "Ellipse", id, role, ...tag(part), cx, cy, rx: r, ry: r, paint }) satisfies Scene.Ellipse

/** A picture in a box: where it comes from, how it fills the box, where it is cropped to, its corners, and its words. */
export const image = (
  id: string,
  role: Role,
  part: Part,
  [x, y, width, height]: Box,
  picture: Pick<Scene.Image, "href" | "fit" | "focus" | "radius" | "alt">
): Scene.Image => ({ _tag: "Image", id, role, ...tag(part), x, y, width, height, ...picture })

/**
 * The marks as one group's (`Scene.Group`): each takes the group's id, and they stay one run in the order given, which
 * a writer draws as one element and which moves, turns, scales and fades as one. The scene takes the group itself in
 * its `groups`; `Scene.group` does both for a scene.
 */
export const group = (id: string, marks: ReadonlyArray<Scene.Mark>): ReadonlyArray<Scene.Mark> =>
  Array.map(marks, (m) => ({ ...m, group: id }))

/** A filled triangular arrowhead pointing along unit vector `(ux, uy)` with tip at `(x, y)`. */
export const arrowHead = (
  id: string,
  part: Part,
  role: Role,
  x: number,
  y: number,
  ux: number,
  uy: number,
  size: number,
  fill: string,
  half = size / 2
): Scene.Path => {
  const [bx, by, nx, ny] = [x - ux * size, y - uy * size, -uy * half, ux * half]
  return path(id, role, part, outline([x, y, bx + nx, by + ny, bx - nx, by - ny], true).contours[0]?.points ?? [], {
    fill
  }, true)
}

/** Text halo bounds around a measured box positioned at `(x, top)` with `anchor`. */
export const textBox = (b: Text.Box, x: number, top: number, anchor: Scene.Text["anchor"], px = 3, py = 1): Box => {
  const left = anchor === "middle" ? x - b.width / 2 : anchor === "end" ? x - b.width : x
  return [left - px, top - py, b.width + 2 * px, b.height + 2 * py]
}

/** Canvas-coloured backing rect and text mark (`[back, label]`). */
export const halo = (id: string, part: Part, box: Text.Box, font: Text.Font, at: At, opt?: HaloOpt) => {
  const anchor = opt?.anchor ?? "start"
  const hb = textBox(box, at[0], at[1], anchor, opt?.px ?? 3, opt?.py ?? 1)
  return [
    rect(opt?.backId ?? `${id}#back`, "label", part, hb, { fill: "canvas" }, opt?.radius ?? 3),
    text(id, part, opt?.role ?? "label", box, font, at, opt?.fill ?? "text", anchor)
  ] as const
}

/** Measured optional title mark at `(margin, margin)` and the `y` below it. */
export const heading = (
  measure: Text.Measure,
  m: Look.Metrics,
  title: Part,
  margin: number,
  maxWidth: number | undefined,
  gap = 12
) => {
  if (title === undefined || title === "") return undefined
  const font = fontOf(m, "title")
  const box = measure(maxWidth === undefined ? { text: title, font } : { text: title, font, maxWidth })
  return {
    box,
    font,
    mark: text("title", undefined, "title", box, font, [margin, margin]),
    top: margin + box.height + gap
  }
}

type FrameMeta = {
  readonly title?: Part
  readonly description: string
  readonly titleGap?: number | undefined
  readonly titleMaxWidth?: number | undefined
  readonly points?: Readonly<Record<string, Scene.Point>> | undefined
  readonly palette?: Readonly<Record<string, Scene.Swatch>> | undefined
  readonly layout?: ReadonlyArray<Problem.Problem> | undefined
  readonly fitProblems?: ReadonlyArray<Problem.Problem> | undefined
}

/** Frames translated marks inside `margin` with an optional wrapped title above. */
export const frameScene = (
  type: string,
  m: Look.Metrics,
  measure: Text.Measure,
  room: number | undefined,
  margin: number,
  bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  marks: ReadonlyArray<Scene.Mark>,
  meta: FrameMeta
): Scene.Scene => {
  const max = meta.titleMaxWidth ?? (room === undefined ? undefined : room - 2 * margin)
  const head = heading(measure, m, meta.title, margin, max, meta.titleGap ?? 12)
  const top = head?.top ?? margin
  const empty = Scene.empty(Math.max(bounds.width, head?.box.width ?? 0) + 2 * margin, top + bounds.height + margin)
  const pts = meta.points === undefined ? {} : { points: meta.points }
  const base = Scene.translate({ ...empty, marks, ...pts }, { x: margin - bounds.x, y: top - bounds.y })
  return {
    ...base,
    type,
    title: meta.title ?? "",
    description: meta.description,
    marks: head === undefined ? base.marks : [head.mark, ...base.marks],
    ...(meta.palette === undefined ? {} : { palette: meta.palette }),
    layout: meta.layout ?? [],
    fit: { ...base.fit, problems: meta.fitProblems ?? [] }
  }
}

/** Author CSS colours turned into look tints (4.5:1 text / 3:1 line contrast), cached by short hash in `palette`. */
export const tinter = (look: Look.Look) => {
  const [palette, problems]: [Record<string, Scene.Swatch>, Array<Problem.Problem>] = [{}, []]
  const of = (css: Part, none: string, at: string): string => {
    if (css === undefined || !String.hasNonWhitespace(css)) return none
    const t = Look.tint(look, css)
    if (t.problems.length > 0) {
      problems.push(
        ...Array.map(t.problems, (p) => ({ ...p, at, message: `${css} is no CSS colour; ${none} stands in` }))
      )
      return none
    }
    if (Option.exists(Color.rgba(css), (c) => c[3] === 0)) return "none"
    let h = 0
    for (const c of css) h = (h * 31 + Option.getOrElse(String.codePointAt(c, 0), () => 0)) >>> 0
    const name = `tint-${h.toString(36)}`
    palette[name] = t.swatch
    return name
  }
  return { palette, problems, of }
}

/** SVG path data with M, L, C and Z in a unit box, as subpaths of flat cubics; a leading `!` strokes only. */
export const unitPath = (d: string): ReadonlyArray<SubPath> => {
  const [out, tokens]: [Array<SubPath>, ReadonlyArray<string>] = [
    [],
    Option.getOrElse(String.match(String.replace(d, /^!/, ""), /[MLCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi), () => [])
  ]
  let [cur, start]: [Array<number>, At] = [[], [0, 0]]
  for (let i = 0; i < tokens.length;) {
    const [c, n] = [
      String.toUpperCase(tokens[i++] ?? ""),
      (k: number) => Array.map(tokens.slice(i, i += k), globalThis.Number)
    ]
    if (c === "M") {
      if (cur.length > 2) out.push({ points: cur, closed: false })
      const [sx = 0, sy = 0] = n(2)
      ;[start, cur] = [[sx, sy], [sx, sy]]
    } else if (c === "L") {
      const [x = 0, y = 0] = n(2)
      lineTo(cur, x, y)
    } else if (c === "C") cur.push(...n(6))
    else if (c === "Z") {
      if (cur.at(-2) !== start[0] || cur.at(-1) !== start[1]) lineTo(cur, ...start)
      out.push({ points: cur, closed: !String.startsWith(d, "!") })
      cur = []
    }
  }
  if (cur.length > 2) out.push({ points: cur, closed: false })
  return out
}

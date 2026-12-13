/**
 * Paint blended: a colour written out (not a palette token, which only a look can read) blends with another in
 * premultiplied OKLab (`Color.mixMany`), or along an OKLCH hue arc when a two-way blend asks; and the contrast guard,
 * which keeps a text's colour legible against the fill under it while both blend. Plain.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

type Mark = Scene.Mark

/** The colour space a blend takes: premultiplied OKLab, or (two-way only) OKLCH the shorter or longer way round. */
export type Space = "oklab" | "oklch-shorter" | "oklch-longer"

/** How a text keeps its contrast while it blends: `hold` keeps the more legible colour, `crossfade` fades the two. */
export interface Contrast {
  readonly min: number
  readonly policy: "hold" | "crossfade"
}

/** Whether a paint value is a colour to blend: it reads as one and names none of the palettes' tokens. */
export const isLiteral = (v: string | undefined, tokens: (k: string) => boolean): v is string =>
  v !== undefined && !tokens(v) && Option.isSome(Color.toOklab(v))

/** Colours blended by weight in `space` (OKLCH only for two); none when one does not read. */
export const mixColors = (
  colors: ReadonlyArray<string>,
  weights: ReadonlyArray<number>,
  space: Space = "oklab"
): Option.Option<string> => {
  const [a, b] = [colors[0], colors[1]]
  if (a === undefined) return Option.none()
  if (colors.length === 2 && b !== undefined && space !== "oklab") {
    const [wa, wb] = [weights[0] ?? 0, weights[1] ?? 0]
    const sum = wa + wb
    return sum > 0
      ? Color.mix(a, b, wb / sum, { space: "oklch", hue: space === "oklch-longer" ? "longer" : "shorter" })
      : Option.none()
  }
  return Color.mixMany([a, ...colors.slice(1)], weights)
}

/** The fill of the shape a text stands on: the nearest earlier shape with a written colour whose box holds its middle. */
const background = (marks: ReadonlyArray<Mark>, i: number, tokens: (k: string) => boolean): string | undefined => {
  const t = marks[i]
  if (t === undefined) return undefined
  const b = Scene.bounds([t])
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
  for (let j = i - 1; j >= 0; j--) {
    const m = marks[j]
    const fill = m?.paint?.fill
    if (m === undefined || m._tag === "Text" || !isLiteral(fill, tokens)) continue
    const c = Scene.bounds([m])
    if (x >= c.x && x <= c.x + c.width && y >= c.y && y <= c.y + c.height) return fill
  }
  return undefined
}

/** The contrast of two colours, 1 when either does not read. */
const ratio = (a: string, b: string): number => Option.getOrElse(Color.ratio(a, b), () => 1)

/**
 * Texts kept legible: each text with candidate colours (the colours it blends from, by weight) whose blended colour
 * falls under `min` against the fill under it either holds the candidate most legible there (`hold`) or is drawn
 * once in each candidate, faded by its weight (`crossfade`).
 */
export const guard = (
  marks: ReadonlyArray<Mark>,
  candidates: ReadonlyMap<string, ReadonlyArray<readonly [string, number]>>,
  contrast: Contrast,
  tokens: (k: string) => boolean
): ReadonlyArray<Mark> => {
  if (candidates.size === 0) return marks
  return Array.flatMap(marks, (m, i): ReadonlyArray<Mark> => {
    const cs = m._tag === "Text" ? candidates.get(m.id) : undefined
    const fill = m.paint?.fill
    if (cs === undefined || cs.length < 2 || fill === undefined) return [m]
    const bg = background(marks, i, tokens)
    if (bg === undefined || ratio(fill, bg) >= contrast.min) return [m]
    if (contrast.policy === "hold") {
      const best = Array.reduce(cs, cs[0], (a, c) => (a === undefined || ratio(c[0], bg) > ratio(a[0], bg) ? c : a))
      return [{ ...m, paint: { ...m.paint, fill: best?.[0] ?? fill } }]
    }
    const op = m.paint?.opacity ?? 1
    const sum = Array.reduce(cs, 0, (s, c) => s + c[1])
    return Array.map(cs, ([c, w], k) => ({
      ...m,
      id: k === 0 ? m.id : `${m.id}~${k}`,
      paint: { ...m.paint, fill: c, opacity: sum > 0 ? (op * w) / sum : op }
    }))
  })
}

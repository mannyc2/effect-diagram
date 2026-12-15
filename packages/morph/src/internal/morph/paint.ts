/**
 * Paint blended: a colour written out (not a palette token, which only a look can read) blends with another in
 * premultiplied OKLab (`Color.mixMany`), or along an OKLCH hue arc when a two-way blend asks; and the contrast guard,
 * which keeps a text's colour legible against the fill under it while both blend. Plain.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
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
export const background = (
  marks: ReadonlyArray<Mark>,
  i: number,
  tokens: (k: string) => boolean
): string | undefined => {
  const t = marks[i]
  if (t === undefined) return undefined
  const b = Scene.bounds([t])
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
  // The nearest shape below is the first found walking back from the text.
  for (let j = i - 1; j >= 0; j--) {
    const m = marks[j]
    const fill = m?.paint?.fill
    if (m === undefined || m._tag === "Text" || !isLiteral(fill, tokens)) continue
    const c = Scene.bounds([m])
    const inside = Number.between(x, { minimum: c.x, maximum: c.x + c.width }) &&
      Number.between(y, { minimum: c.y, maximum: c.y + c.height })
    if (inside) return fill
  }
  return undefined
}

/** The contrast of two colours, 1 when either does not read. */
export const ratio = (a: string, b: string): number => Option.getOrElse(Color.ratio(a, b), () => 1)

/** A text the guard keeps legible: the colours it blends from, by weight, and the least contrast it may fall to. */
export interface Guarded {
  readonly colours: ReadonlyArray<readonly [string, number]>
  /** `min`, or the lower of the ends' own contrasts when one is under it: the guard never pops a text at an end. */
  readonly floor: number
}

/**
 * The floor of a text whose ends stand at contrasts `ends` (none when an end has no written fill under it): `min`,
 * or the lowest end's when that is under it.
 */
export const floorOf = (min: number, ends: ReadonlyArray<number>): number =>
  Array.reduce(ends, min, (f, r) => Math.min(f, r))

const BLACK = "#000000"
const WHITE = "#ffffff"

/**
 * `colour` taken toward black or white (whichever reads better on `bg`) just far enough to stand at `floor` on it:
 * itself when it does, and the extreme when even that falls short. Continuous in `colour` and `bg`, so a held text
 * darkens or lightens as the fill under it changes, and never jumps.
 */
const legible = (colour: string, bg: string, floor: number): string => {
  if (ratio(colour, bg) >= floor) return colour
  const extreme = ratio(BLACK, bg) >= ratio(WHITE, bg) ? BLACK : WHITE
  if (ratio(extreme, bg) < floor) return extreme
  let [lo, hi, best] = [0, 1, extreme]
  // A bisection: each step halves the share toward the extreme that still reads.
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2
    const c = Option.getOrUndefined(Color.mix(colour, extreme, mid))
    if (c !== undefined && ratio(c, bg) >= floor) [hi, best] = [mid, c]
    else lo = mid
  }
  return best
}

/** Names under none of `taken`: `id~1`, `id~2` and on, each the first no mark has and none given before it. */
export const namer = (taken: Set<string>) => (id: string): string => {
  let k = 1
  while (taken.has(`${id}~${k}`)) k++
  const name = `${id}~${k}`
  taken.add(name)
  return name
}

/**
 * Texts kept legible: each guarded text whose blended colour falls under its floor against the fill under it is
 * taken toward black or white just far enough to stand at the floor (`hold`), or, when it blends between colours
 * that differ, is drawn once in each of them, faded by its weight, each after the first under a name no mark has,
 * `id~1` and on (`crossfade`).
 */
export const guard = (
  marks: ReadonlyArray<Mark>,
  texts: ReadonlyMap<string, Guarded>,
  contrast: Contrast,
  tokens: (k: string) => boolean
): ReadonlyArray<Mark> => {
  if (texts.size === 0) return marks
  let fresh: ((id: string) => string) | undefined
  return Array.flatMap(marks, (m, i): ReadonlyArray<Mark> => {
    const g = m._tag === "Text" ? texts.get(m.id) : undefined
    const fill = m.paint?.fill
    if (g === undefined || fill === undefined) return [m]
    const bg = background(marks, i, tokens)
    if (bg === undefined || ratio(fill, bg) >= g.floor) return [m]
    const distinct = new Set(Array.map(g.colours, ([c]) => c)).size > 1
    if (contrast.policy === "hold" || !distinct) {
      return [{ ...m, paint: { ...m.paint, fill: legible(fill, bg, g.floor) } }]
    }
    const op = m.paint?.opacity ?? 1
    const sum = Array.reduce(g.colours, 0, (s, c) => s + c[1])
    const named = (fresh ??= namer(new Set(Array.map(marks, (n) => n.id))))
    return Array.map(g.colours, ([c, w], k) => ({
      ...m,
      id: k === 0 ? m.id : named(m.id),
      paint: { ...m.paint, fill: c, opacity: sum > 0 ? (op * w) / sum : op }
    }))
  })
}

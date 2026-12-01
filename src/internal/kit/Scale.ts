/**
 * How a chart's numbers become places, each from 0 to 1 along its axis: a linear scale over a domain the data makes,
 * made round at both ends and kept to 0 where bars stand on it, with its ticks on a step of 1, 2 or 5 times a power
 * of ten; a band of equal places, each with the part of its step its bars take; and the parts of a whole stacked one
 * after another, as a pie's slices go round. A coordinate (Coord.ts) then puts a place in a chart's box or circle.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/xychart/ticks.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */

/** A range of numbers, from `lo`, drawn at 0, to `hi`, drawn at 1. */
export type Linear = Readonly<{ lo: number; hi: number }>

/** A row of `count` equal places, each `step` of the axis long, whose bars leave `padding` of a step between them. */
export type Band = Readonly<{ count: number; step: number; padding: number }>

/** A row as a part of a whole: its share of it, and where it starts and ends once the rows before it are laid end to end. */
export type Part<A> = Readonly<{ row: A; share: number; from: number; to: number }>

/**
 * A step of 1, 2 or 5 times a power of ten that divides `span` into about `count` parts. A step below one
 * comes back as the negative of its inverse, which is a whole number, so tick values are found by division
 * and print without rounding noise (0.3, not 0.30000000000000004).
 */
export const tickStep = (span: number, count: number): number => {
  const raw = span / Math.max(count, 1)
  const power = Math.floor(Math.log10(raw))
  const unit = raw / 10 ** power
  const factor = unit >= 7.07 ? 10 : unit >= 3.16 ? 5 : unit >= 1.41 ? 2 : 1
  return power < 0 ? -(10 ** -power) / factor : factor * 10 ** power
}

const tickIndex = (step: number, value: number): number => (step > 0 ? value / step : value * -step)

const tickValue = (step: number, index: number): number => (step > 0 ? index * step : index / -step)

/** The multiples of a step from `lo` to `hi`, both included. */
export const ticksBetween = (lo: number, hi: number, step: number): ReadonlyArray<number> => {
  let first = Math.round(tickIndex(step, lo))
  if (tickValue(step, first) < lo) first++
  let last = Math.round(tickIndex(step, hi))
  if (tickValue(step, last) > hi) last--
  const out: Array<number> = []
  for (let i = first; i <= last && out.length < 100; i++) out.push(tickValue(step, i))
  return out
}

/** How many ticks an axis `length` long has, about one each `spacing`, from 2 to 10. */
export const tickCount = (length: number, spacing: number): number => Math.max(2, Math.min(10, Math.floor(length / spacing)))

/** The step a scale's ticks land on, for about `count` of them. */
export const stepOf = (scale: Linear, count: number): number => tickStep(Math.abs(scale.hi - scale.lo), count)

/** The least and the most of some numbers, or undefined where there are none. */
export const extent = (values: ReadonlyArray<number>): Linear | undefined => {
  let lo = Infinity
  let hi = -Infinity
  for (const value of values) {
    if (value < lo) lo = value
    if (value > hi) hi = value
  }
  return lo > hi ? undefined : { lo, hi }
}

/**
 * A linear scale over a domain, 0 to 0 where there is none. With `zero`, as bars stand on 0, the domain reaches 0.
 * A domain of one number is widened by half of it either way, and 0 to 0 up to 1, so a scale always has a length.
 */
export const linear = (domain: Linear | undefined, options?: Readonly<{ zero?: boolean }>): Linear => {
  let { lo, hi } = domain ?? { lo: 0, hi: 0 }
  if (options?.zero === true) {
    lo = Math.min(lo, 0)
    hi = Math.max(hi, 0)
  }
  if (lo !== hi) return { lo, hi }
  return lo === 0 ? { lo, hi: 1 } : { lo: lo - Math.abs(lo) / 2, hi: hi + Math.abs(hi) / 2 }
}

/** A scale made round at both ends: each moved out to the multiple of `step` at or past it. */
export const nice = (scale: Linear, step: number): Linear => ({
  lo: tickValue(step, Math.floor(tickIndex(step, scale.lo) + 1e-9)),
  hi: tickValue(step, Math.ceil(tickIndex(step, scale.hi) - 1e-9))
})

/** A scale's ticks: the multiples of `step` in its domain, from its least end to its most. */
export const ticks = (scale: Linear, step: number): ReadonlyArray<number> => ticksBetween(Math.min(scale.lo, scale.hi), Math.max(scale.lo, scale.hi), step)

/** Where a value falls on a scale: 0 at `lo`, 1 at `hi`, and past them outside it. */
export const at = (scale: Linear, value: number): number => (value - scale.lo) / (scale.hi - scale.lo)

/** A band of `count` places, at least one, whose bars leave `padding` of each place's step between them. */
export const band = (count: number, padding: number): Band => {
  const places = Math.max(count, 1)
  return { count: places, step: 1 / places, padding }
}

/** The middle of a band's place, from 0 to 1 along it. */
export const middle = (band: Band, index: number): number => (index + 0.5) * band.step

/** How long a band's place is on an axis `length` long. */
export const slot = (band: Band, length: number): number => length * band.step

/** How long a place's bars are together on an axis `length` long: its slot, less its padding. */
export const thickness = (band: Band, length: number): number => slot(band, length) * (1 - band.padding)

/**
 * Rows as the parts of a whole, laid end to end from 0 in their order: each its value's share of the values' sum, and
 * none where its value or the sum isn't above 0, so a part of nothing takes no room and a sum of 0 leaves all none.
 */
export const stack = <A>(rows: ReadonlyArray<A>, value: (row: A) => number): ReadonlyArray<Part<A>> => {
  const sum = rows.reduce((total, row) => total + value(row), 0)
  let from = 0
  return rows.map((row) => {
    const share = sum > 0 && value(row) > 0 ? value(row) / sum : 0
    const part = { row, share, from, to: from + share }
    from += share
    return part
  })
}

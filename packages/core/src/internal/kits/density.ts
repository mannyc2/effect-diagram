/**
 * A look's `density`, read: how far it scales the room between things. `compact` draws at 0.75×, `regular` as given,
 * `airy` at 1.3×, each rounded to whole px. The pipeline draws in the look `spaced` gives (its `space` scaled), and a
 * kit scales its own default spacing with `dense`; spacing a layout sets is drawn as given.
 */
import type * as Look from "@effect-diagram/scene/Look"

const FACTOR: { readonly [K in Look.Metrics["density"]]: number } = { compact: 0.75, regular: 1, airy: 1.3 }

/** `v` px at the look's density, in whole px: `v` itself when `regular`. */
export const dense = (m: Look.Metrics, v: number): number => {
  const k = FACTOR[m.density]
  return k === 1 ? v : Math.round(v * k)
}

/** The look with its `space` (grid, paddings and margins) at its density: the same look when `regular`. */
export const spaced = (look: Look.Look): Look.Look => {
  const m = look.metrics
  if (FACTOR[m.density] === 1) return look
  const at = (v: number) => dense(m, v)
  const { grid, nodePadding: [block, inline], groupPadding, margin } = m.space
  const space = {
    grid: at(grid),
    nodePadding: [at(block), at(inline)] as const,
    groupPadding: at(groupPadding),
    margin: { wide: at(margin.wide), narrow: at(margin.narrow) }
  }
  return { ...look, metrics: { ...m, space } }
}

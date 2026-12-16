/**
 * Plain rays against polylines: where a ray from a point first crosses a set of rings (flat polylines, `x0, y0, x1,
 * y1, …`). No Effect and no Schema: these run in hot loops.
 */

/**
 * The least `t > 0` at which the ray `(ox, oy) + t·(dx, dy)` crosses a side of one of the rings; Infinity when it
 * crosses none. `t` counts lengths of `(dx, dy)`, so a ray toward a point crosses before it when `t < 1`.
 */
export const rayRings = (
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  rings: Iterable<ArrayLike<number>>
): number => {
  let best = Infinity
  for (const ring of rings) {
    for (let j = 0; j + 3 < ring.length; j += 2) {
      const ax = ring[j] ?? 0
      const ay = ring[j + 1] ?? 0
      const sx = (ring[j + 2] ?? 0) - ax
      const sy = (ring[j + 3] ?? 0) - ay
      const den = dx * sy - dy * sx
      if (den === 0) continue
      const t = ((ax - ox) * sy - (ay - oy) * sx) / den
      const u = ((ax - ox) * dy - (ay - oy) * dx) / den
      // pattern-exception: PAT-04 — for every side of every ring a ray is cast at, for every line end (bench: corpus draw 1.110 with effect/Number on the per-call paths, 0.977 native, A/A 1.004)
      // oxlint-disable-next-line effecttsgo/prefer-effect-number
      if (u >= 0 && u <= 1 && t > 0 && t < best) best = t
    }
  }
  return best
}

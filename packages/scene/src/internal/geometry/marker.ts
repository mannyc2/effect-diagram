/**
 * Plain line-end markers: how long a look's marker is drawn on a stroke, and its unit-box points (tip at x = 1, the
 * line along y = 0.5) set at a line's end along its tangent. No Effect and no Schema.
 */

/**
 * How long a marker of `size` (6 unless given; 0 to 24, not a number as 0) is drawn on a stroke `strokeWidth` wide:
 * its size times 0.8 of the stroke, at least once.
 */
export const markerLength = (size: number | undefined, strokeWidth: number): number => {
  const s = size ?? 6
  const clamped = s > 0 ? (s < 24 ? s : 24) : 0
  const per = strokeWidth * 0.8
  return clamped * (per > 1 ? per : 1)
}

/**
 * A marker's unit-box points (flat, `u0, v0, u1, v1, …`) set at the tip `(x, y)` pointing along the unit tangent
 * `(tx, ty)`, `len` long and wide: the unit box's x = 1 on the tip, its y = 0.5 on the line.
 */
export const placeMarker = (
  unit: ArrayLike<number>,
  x: number,
  y: number,
  tx: number,
  ty: number,
  len: number
): Array<number> => {
  const out = new Array<number>(unit.length)
  for (let i = 0; i + 1 < unit.length; i += 2) {
    const a = ((unit[i] ?? 0) - 1) * len
    const b = ((unit[i + 1] ?? 0) - 0.5) * len
    out[i] = x + tx * a - ty * b
    out[i + 1] = y + ty * a + tx * b
  }
  return out
}

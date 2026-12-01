/**
 * A short hash of what a picture draws, for a test that holds drawings still: its size, title, words and every mark,
 * each key in one order, so a picture built with its keys in another order hashes the same. The form a type drew it
 * in, its `form`, is left out, so a drawing the forms by room choose holds against one drawn before they named it, and
 * so is the data row each mark names, its `row`, which no SVG shows, so a drawing holds whatever rows its marks name.
 */
import { createHash } from "node:crypto"
import type { Mark } from "effect-diagram"

/** The value as JSON with each record's keys sorted and each undefined left out. */
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value !== "object" || value === null) return value
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => {
    const each: unknown = Reflect.get(value, key)
    return each === undefined ? [] : [[key, canonical(each)]]
  }))
}

/** The picture's hash, without its form or its marks' rows. */
export const digest = (picture: Mark.Picture): string => {
  const drawn = Object.fromEntries(Object.entries(picture).filter(([key]) => key !== "form"))
  const marks = picture.marks.map(({ row: _row, ...mark }) => mark)
  return createHash("sha256").update(JSON.stringify(canonical({ ...drawn, marks }))).digest("hex").slice(0, 16)
}

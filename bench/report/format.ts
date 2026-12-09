/** What the report's sections share: a measure.ts run read field by field, and how its numbers are written. */
export { formatMs as ms, mdTable as table } from "../lib/md.ts"

// A measure.ts run, as its JSON comes: read field by field.
export type Loose = any

/** A figure with thousands separators and `digits` decimals, "n/a" when there is none, else the value as text. */
export const n = (v: number | string | boolean | null | undefined, digits = 0): string =>
  typeof v === "number" && Number.isFinite(v)
    ? v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : v === null || v === undefined
    ? "n/a"
    : String(v)

/** Whether a measure ran and came back ok. */
export const ok = (m: Loose): boolean => m !== undefined && m.status === "ok"

/** The change from `b` to `a`, as a signed percentage. */
export const pct = (a: number | undefined, b: number | undefined): string =>
  a !== undefined && b !== undefined && b !== 0
    ? `${a / b - 1 >= 0 ? "+" : ""}${((a / b - 1) * 100).toFixed(1)}%`
    : "n/a"

/**
 * Rows and verdicts: a figure judged against its row in budgets.json, and how a row and a stage's rows are printed.
 * A time budget is a quiet measurement, so a run passes at the row's ratio times it; a frame's limit and every kB,
 * byte, count and ratio row pass at their figure; a `target` row is judged at its figure, and a miss is `open`.
 */
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"

export type Verdict = "pass" | "fail" | "open" | "unheld" | "info"

export interface Row {
  readonly name: string
  readonly figure?: number | undefined
  readonly unit: string
  /** The row's figure in budgets.json, the factor a run passes at, and their product. */
  readonly budget?: number | undefined
  readonly factor?: number | undefined
  readonly limit?: number | undefined
  /** True when the figure must reach the limit (a count of clean drawings), not stay under it. */
  readonly atLeast?: boolean | undefined
  readonly kind?: string | undefined
  readonly verdict: Verdict
  readonly note?: string | undefined
}

export interface Judge {
  readonly factor?: number | undefined
  readonly kind?: string | undefined
  readonly atLeast?: boolean | undefined
  readonly note?: string | undefined
}

/** A finite number: what a figure or a budget must be to be judged. */
export const isNumber = (x: unknown): x is number => Predicate.isNumber(x) && Number.isFinite(x)

/** A figure against its budget: `info` when the row has no budget, `fail` when the measure gave no figure. */
export const judge = (name: string, figure: unknown, unit: string, budget: unknown, how: Judge = {}): Row => {
  const note = how.note
  if (!isNumber(budget)) return { name, figure: isNumber(figure) ? figure : undefined, unit, verdict: "info", note }
  const kind = how.kind ?? "measured"
  const factor = kind === "target" ? 1 : how.factor ?? 1
  const limit = budget * factor
  const base = { name, unit, budget, factor, limit, atLeast: how.atLeast, kind }
  if (!isNumber(figure)) return { ...base, verdict: "fail", note: note ?? "no figure: the measure did not run" }
  const ok = how.atLeast === true ? figure >= limit : figure <= limit
  return { ...base, figure, verdict: ok ? "pass" : kind === "target" ? "open" : "fail", note }
}

/** A row's kind in budgets.json as the judge reads it: `target...`, `estimated...`, or measured. */
export const kindOf = (kind: string | undefined): string =>
  kind === undefined
    ? "measured"
    : String.startsWith(kind, "target")
    ? "target"
    : String.startsWith(kind, "estimated")
    ? "estimated"
    : "measured"

/** A time row: the row's ratio (2 where it names none) times its quiet figure; a target at its figure. */
export const time = (
  name: string,
  figure: unknown,
  budget: unknown,
  kind: string | undefined,
  ratio = 2,
  note?: string
): Row =>
  judge(name, figure, "ms", budget, { factor: ratio, kind: kindOf(kind), ...(note === undefined ? {} : { note }) })

/** A row no script measures on the rewrite. */
export const unheld = (name: string, unit: string, budget: unknown, note: string): Row => ({
  name,
  unit,
  budget: isNumber(budget) ? budget : undefined,
  verdict: "unheld",
  note
})

/** A figure as the report prints it: four significant places at most, `-` for none. */
export const fmt = (x: unknown): string =>
  !isNumber(x)
    ? "-"
    : Math.abs(x) >= 100
    ? x.toFixed(0)
    : Math.abs(x) >= 10
    ? x.toFixed(1)
    : Math.abs(x) >= 0.1
    ? x.toFixed(3)
    : x.toFixed(4)

/** How many rows have each verdict: `N pass`, then each other verdict any row has. */
export const tallyOf = (rows: ReadonlyArray<Row>): string => {
  const count = (verdict: Verdict): number => Array.filter(rows, (r) => r.verdict === verdict).length
  const others = Array.filter(
    Array.map(["fail", "open", "unheld", "info"] as const, (v) => [v, count(v)] as const),
    ([, n]) => n > 0
  )
  return Array.join([`${count("pass")} pass`, ...Array.map(others, ([v, n]) => `${n} ${v}`)], ", ")
}

/** A row on one line: its verdict, name, figure, limit, kind and note. */
export const line = (r: Row): string => {
  const limit = r.limit === undefined
    ? ""
    : ` ${r.atLeast ? ">=" : "<="} ${fmt(r.limit)}${
      r.factor !== undefined && r.factor !== 1 ? ` (${r.factor} x ${fmt(r.budget)})` : ""
    }`
  const kind = r.kind !== undefined && r.kind !== "measured" ? `, ${r.kind}` : ""
  return `${String.padEnd(String.toUpperCase(r.verdict), 6)} ${r.name}: ${fmt(r.figure)}${
    r.unit === "" || r.figure === undefined ? "" : ` ${r.unit}`
  }${limit}${kind}${r.note === undefined ? "" : ` (${r.note})`}`
}

/** A row's line without its verdict, as the Markdown's sections and the closing failures print it. */
export const said = (r: Row): string => String.replace(line(r), /^\S+\s+/, "")

/** The first line of a text, as a stage's verdict line quotes a failure. */
export const firstLine = (text: string): string => Array.headNonEmpty(String.split(text, "\n"))

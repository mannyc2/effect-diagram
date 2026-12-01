/**
 * What the chart types write in their words and their checks: a count of things, the nearest of a few names, and a
 * table. Their words are set and placed through `Text`, their title through `Frame` and their size through `Frame.SIZE`
 * or `Chart.sizes`, as every type's are.
 */

/** A count and what is counted, one or many as the count is. */
export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`

// ---------------------------------------------------------------------------------------------- problems

export { closest } from "../../../model/Problem.ts"

/** A markdown table: a header row and its rows, pipes in a cell escaped. */
export const table = (head: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string => {
  const cell = (value: string): string => value.replace(/\|/g, "\\|").replace(/\n/g, " ")
  return [`| ${head.map(cell).join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n")
}

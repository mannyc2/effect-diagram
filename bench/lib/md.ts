/** Markdown table and millisecond formatters shared by bench reports. */
export const formatMs = (v: unknown): string =>
  typeof v !== "number" ? "n/a" : v < 0.1 ? `${v.toFixed(4)} ms` : v < 10 ? `${v.toFixed(3)} ms` : `${v.toFixed(1)} ms`

export const mdTable = (
  head: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
  align?: ReadonlyArray<"l" | "r">
): string =>
  [
    `| ${head.join(" | ")} |`,
    `|${head.map((_, i) => ((align?.[i] ?? (i === 0 ? "l" : "r")) === "l" ? "---" : "---:")).join("|")}|`,
    ...rows.map((r) => `| ${r.join(" | ")} |`)
  ].join("\n")

/**
 * The built-in types by family, by type name: the types drawn with the same shared code (the graphs on the graph kit,
 * the order types on the order kit, and so on). release.ts holds a type with no draw-time figure of its own to its
 * family's. bench/test/types.test.ts keeps this list equal to the package's own (effect-diagram/Types).
 *
 * Plain, and importing nothing: the rewrite probe reads the names when it loads, inside the processes the yardstick
 * times (lib/first.ts, lib/runner.ts).
 */
// pattern-exception: PAT-04 — the type names, read as the probe loads inside a timed process (bench: measure.ts's probe rows, layout to motion; no harness code inside a measurement)
/* oxlint-disable effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-record, effecttsgo/prefer-effect-string */

export const FAMILIES = {
  graphs: ["flowchart", "swimlane", "state", "class", "er", "requirement", "usecase", "agentflow"],
  grid: ["block", "c4", "architecture"],
  order: ["sequence", "gantt", "gitGraph", "timeline", "journey", "eventmodeling", "kanban"],
  trees: ["mindmap", "treeView", "ishikawa", "treemap"],
  charts: ["pie", "xychart", "radar", "quadrantChart", "sankey", "venn"],
  maps: ["wardley", "cynefin"],
  strips: ["railroad", "packet"],
  info: ["info"]
} as const satisfies Record<string, ReadonlyArray<string>>

/** Canonical diagram type folder name under `packages/effect-diagram/src/types/`. */
export const typeFolder = (type: string): string => (type === "quadrantChart" ? "quadrant" : type.toLowerCase())

/** The built-in type names, sorted. */
export const typeNames = (): ReadonlyArray<string> => Object.values(FAMILIES).flat().sort()

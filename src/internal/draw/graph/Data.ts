/**
 * The graph algorithms a diagram's data names by its layout's type, the flow first: what a flowchart and every type
 * drawn through a diagram place by, where a host gives none.
 */
import * as Along from "./Along.ts"
import * as Columns from "./Columns.ts"
import * as Flow from "./Flow.ts"
import * as Pinned from "./Pinned.ts"

export const ALL = [Flow.algorithm, Columns.algorithm, Pinned.algorithm, Along.algorithm] as const

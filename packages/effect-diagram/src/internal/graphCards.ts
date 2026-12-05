/**
 * Shared drawing helpers for card/compartment graph types (class, ER, state, use case, requirement, agent flow, C4,
 * architecture, block): omitted-part warnings, note nodes with dotted `#for` links, group-spec mapping, and alt-text
 * formatting. Kept separate from `internal/graph.ts` so flowchart and board pages load zero extra bytes. Schema-free.
 */
import type * as Problem from "../Problem.ts"
import type * as Kit from "./graph.ts"

/** A hollow triangle marker shared by class inheritance and use-case generalization. */
export const TRIANGLE = { path: "M0 0L1 0.5L0 1Z", size: 10, filled: false } as const

/** Pushes an `omitted` warning onto `problems`. */
export const omit = (problems: Array<Problem.Problem>, at: string, message: string): [] => (
  problems.push({ code: "omitted", severity: "warning", at, message }), []
)

/** Pushes an `omitted` warning for an edge whose `from` or `to` names no part. */
export const missingEnd = (
  problems: Array<Problem.Problem>,
  coll: string,
  key: string,
  fromMissing: boolean,
  singular: string,
  target: string
): [] => (
  problems.push({
    code: "omitted",
    severity: "warning",
    at: `/${coll}/${key}/${fromMissing ? "from" : "to"}`,
    message: `the ${singular} ${key} names no ${target}`
  }), []
)

/** Appends note nodes and dotted `#for` edges onto `nodes` and `edges`. */
export const addNotes = <N extends { readonly id: string; readonly text: string; readonly for?: string | undefined }>(
  list: ReadonlyArray<N> | undefined,
  nodes: Array<Kit.NodeSpec>,
  edges: Array<Kit.EdgeSpec>,
  target: (id: string) => string | undefined,
  group?: (id: string | undefined) => string | undefined
): void => {
  for (const n of list ?? []) {
    const key = `notes/${n.id}`
    const to = n.for === undefined ? undefined : target(n.for)
    nodes.push({ key, id: n.id, element: n, label: n.text, shape: "note", group: group?.(n.for) })
    if (to !== undefined) {
      edges.push({
        key: `${key}#for`,
        part: key,
        id: n.id,
        element: n,
        from: key,
        to,
        line: "dotted",
        head: "none",
        tail: "none"
      })
    }
  }
}

/** Formats standard alt text: `<head> of <counts>` followed by up to four item names when non-empty. */
export const describeList = (
  title: string | undefined,
  kind: string,
  counts: string,
  items: ReadonlyArray<{ readonly id: string; readonly label?: string | undefined }>
): string => {
  const first = items.slice(0, 4).map((x) => x.label ?? x.id).join("; ")
  return `${title === undefined ? "A" : `${title}: a`} ${kind} of ${counts}${first ? `: ${first}` : ""}.`
}

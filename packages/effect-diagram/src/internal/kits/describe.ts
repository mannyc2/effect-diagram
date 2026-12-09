import * as Array from "effect/Array"
/** Words a type's `describe` says with, as the catalog's own do. */

/**
 * A count and the word for what it counts, the one for 1 and the other for any other number, both given as ICU plural
 * messages give them, so no plural is made from its singular: `counted(1, "section", "sections")` is "1 section",
 * `counted(0, "category", "categories")` "0 categories".
 */
export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * A drawing's description as most types say it: `<title>: a <kind> of <counts>`, then up to four of its items by
 * label (else id): `describeList("Plan", "flowchart", "3 nodes", nodes)` is "Plan: a flowchart of 3 nodes: A; B; C."
 */
export const describeList = (
  title: string | undefined,
  kind: string,
  counts: string,
  items: ReadonlyArray<{ readonly id: string; readonly label?: string | undefined }>
): string => {
  const first = Array.join(Array.map(items.slice(0, 4), (x) => x.label ?? x.id), "; ")
  return `${title === undefined ? "A" : `${title}: a`} ${kind} of ${counts}${first ? `: ${first}` : ""}.`
}

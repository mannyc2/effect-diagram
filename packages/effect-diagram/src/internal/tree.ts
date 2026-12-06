/**
 * Shared parent-map tree grouping helper for tree diagram drawings (`ishikawa`, `mindmap`, `treeview`).
 * Schema-free and Mermaid-free so `/draw` entries do not pull reader helpers.
 */

/** Groups `items` by valid parent id (`undefined` for roots, ignoring dangling or self parents). */
export const kidsOf = <T extends { readonly id: string; readonly parent?: string | undefined }>(
  items: ReadonlyArray<T>
): Map<string | undefined, Array<T>> => {
  const ids = new Set(items.map((n) => n.id))
  const kids = new Map<string | undefined, Array<T>>()
  for (const n of items) {
    const p = n.parent !== undefined && n.parent !== n.id && ids.has(n.parent) ? n.parent : undefined
    const list = kids.get(p)
    if (list === undefined) kids.set(p, [n])
    else list.push(n)
  }
  return kids
}

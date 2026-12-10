import * as Array from "effect/Array"
/**
 * What the tree types are written with: items that name their parent (`parent`), grouped as a tree's children by
 * parent (`kidsOf`), as ishikawa, mindmap, treeview and treemap draw them. Reading and writing a tree as an indented
 * outline is kit/Mermaid's (`initTree`, `pushTree`, `writeTree`). Schema-free and Mermaid-free, so a page that only
 * draws loads no reader.
 *
 * @since 1.0.0
 */

/** Groups `items` by valid parent id (`undefined` for roots, ignoring dangling or self parents). */
export const kidsOf = <T extends { readonly id: string; readonly parent?: string | undefined }>(
  items: ReadonlyArray<T>
): Map<string | undefined, Array<T>> => {
  const ids = new Set(Array.map(items, (n) => n.id))
  const kids = new Map<string | undefined, Array<T>>()
  for (const n of items) {
    const p = n.parent !== undefined && n.parent !== n.id && ids.has(n.parent) ? n.parent : undefined
    const list = kids.get(p)
    if (list === undefined) kids.set(p, [n])
    else list.push(n)
  }
  return kids
}

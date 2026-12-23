/**
 * What the tree types are written with: items that name their parent (`parent`), grouped as a tree's children by
 * parent (`kidsOf`), and as a graph's parts (`spec`), for the engines that draw trees (`engines`). Reading and writing
 * a tree as an indented outline is kit/Mermaid's (`initTree`, `pushTree`, `writeTree`). Schema-free and Mermaid-free,
 * so a page that only draws loads no reader.
 *
 * @since 1.0.0
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import type { EdgeSpec, NodeSpec } from "./Graph.ts"

interface Item {
  readonly id: string
  readonly parent?: string | undefined
}

/** The tree engine first (the default), then layered and manual, for a model that names one. */
export const engines: ReadonlyArray<Layout.Engine> = [Layout.tree, Layout.layered, Layout.manual]

/** Groups `items` by valid parent id (`undefined` for roots, ignoring dangling or self parents). */
export const kidsOf = <T extends Item>(items: ReadonlyArray<T>): Map<string | undefined, Array<T>> => {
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

/**
 * A collection's items as a graph's nodes, and a plain line to each from its parent: the item's own part, which a rule
 * names `lines/<id>`. The roots hang from the node `top`, when there is one.
 */
export const spec = <T extends Item>(
  key: string,
  items: ReadonlyArray<T>,
  draw: (item: T, kids: number, root: boolean) => Pick<NodeSpec, "label" | "shape">,
  top?: string
): { readonly nodes: Array<NodeSpec>; readonly edges: Array<EdgeSpec> } => {
  const kids = kidsOf(items)
  const roots = new Set(kids.get(undefined))
  return {
    nodes: Array.map(items, (n) => ({
      ...draw(n, kids.get(n.id)?.length ?? 0, roots.has(n)),
      key: `${key}/${n.id}`,
      id: n.id,
      element: n
    })),
    edges: Array.flatMap(items, (n): Array<EdgeSpec> => {
      const from = roots.has(n) ? top : `${key}/${n.parent}`
      const part = `${key}/${n.id}`
      const ends = { line: "solid", head: "none", tail: "none" } as const
      return from === undefined ? [] : [{ ...ends, key: `lines/${n.id}`, part, id: n.id, element: n, from, to: part }]
    })
  }
}

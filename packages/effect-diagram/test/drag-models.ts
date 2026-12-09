import * as Array from "effect/Array"
/** Flowchart models for the drag laws, the spike's bench and its tests: plain data, no imports. */
interface Model {
  readonly title: string
  readonly nodes: ReadonlyArray<{ readonly id: string; readonly label: string; readonly group?: string }>
  readonly edges: ReadonlyArray<{ readonly from: string; readonly to: string }>
  readonly groups?: ReadonlyArray<{ readonly id: string; readonly label: string; readonly parent?: string }>
  readonly layout?: { readonly engine: string }
}

/** A chain with branches, so ranks hold more than one node. */
export const branching = (n: number): Model => ({
  title: "Branching",
  nodes: globalThis.Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `Step ${i}` })),
  edges: globalThis.Array.from({ length: n - 1 }, (_, i) => ({ from: `n${Math.floor(i / 2)}`, to: `n${i + 1}` }))
})

/** Groups in groups: `outer` groups, each holding two inner ones, nodes spread over all of them. */
export const nested = (n: number, outer = 3): Model => {
  const groups = [
    ...globalThis.Array.from({ length: outer }, (_, o) => ({ id: `g${o}`, label: `Outer ${o}` })),
    ...globalThis.Array.from(
      { length: outer },
      (_, o) => Array.map([0, 1], (k) => ({ id: `g${o}_${k}`, label: `Inner ${o}.${k}`, parent: `g${o}` }))
    ).flat()
  ]
  return {
    title: "Nested",
    nodes: globalThis.Array.from(
      { length: n },
      (_, i) => ({ id: `n${i}`, label: `Item ${i}`, group: groups[i % groups.length]!.id })
    ),
    edges: globalThis.Array.from({ length: n - 1 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` })),
    groups
  }
}

export const free = (n: number): Model => ({ ...branching(n), layout: { engine: "manual" } })

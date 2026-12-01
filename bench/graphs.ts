// The fixed inputs every speed measure reads: the random graphs of HISTORY.md's "Speed today" table, and
// stress graphs made to be slow. Each is the same diagram on every run, and Pele's text for the same graph
// sits beside it, so a time can be held against Pele's on one machine.
import type { Diagram } from "../src/model/Diagram.ts"

type Edge = { from: string; to: string; label?: string }

/** The plan's generator: about 1.3 edges a node, every fourth labelled, and from 20 nodes a third of them in groups. */
export const random = (n: number, groups: number): Diagram => {
  let seed = 7
  const rand = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const nodes = Array.from({ length: n }, (_, i) => ({
    id: `n${i}`,
    label: `Node number ${i}`,
    ...(groups > 0 && i % 3 === 0 ? { group: `g${i % groups}` } : {})
  }))
  const edges: Array<Edge> = []
  for (let i = 1; i < n; i++) {
    edges.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}`, ...(i % 4 === 0 ? { label: "leads to" } : {}) })
    if (rand() < 0.3) edges.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}` })
  }
  return {
    title: `g${n}`,
    nodes,
    edges,
    ...(groups > 0 ? { groups: Array.from({ length: groups }, (_, g) => ({ id: `g${g}`, label: `Group ${g}` })) } : {})
  }
}

/** The sizes the plan measured at, with the groups each has. */
export const SIZES: ReadonlyArray<readonly [nodes: number, groups: number]> = [[8, 0], [20, 2], [50, 4], [100, 6], [200, 8]]

const seeded = (start: number) => {
  let seed = start
  return (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
}

const diagram = (title: string, count: number, edges: ReadonlyArray<Edge>, group?: (i: number) => string | undefined, groups?: Diagram["groups"]): Diagram => ({
  title,
  nodes: Array.from({ length: count }, (_, i) => {
    const home = group?.(i)
    return { id: `n${i}`, label: `Node ${i}`, ...(home === undefined ? {} : { group: home }) }
  }),
  edges,
  ...(groups === undefined ? {} : { groups })
})

/**
 * Graphs made to be slow, each where one cost of a layered layout grows fastest. Every one must draw in
 * under a second.
 *
 * - dense: 40 nodes and every pair joined at even odds, so most lines are long and every rank is full of them.
 * - deep: a chain of 300 with lines that skip up to 12 steps ahead, so there are hundreds of ranks.
 * - wide: one node fans out to 150 that all meet in one, with lines between neighbours.
 * - nested: groups twelve deep, with lines from every depth to every other.
 * - labelled: 120 nodes in a tree with every line labelled, so each line takes two ranks.
 */
export const stress = (): ReadonlyArray<Readonly<{ name: string; diagram: Diagram }>> => {
  const rand = seeded(11)
  const dense: Array<Edge> = []
  for (let a = 0; a < 40; a++) for (let b = a + 1; b < 40; b++) if (rand() < 0.5) dense.push({ from: `n${a}`, to: `n${b}` })
  const deep: Array<Edge> = []
  for (let i = 1; i < 300; i++) {
    deep.push({ from: `n${i - 1}`, to: `n${i}` })
    if (rand() < 0.4) deep.push({ from: `n${Math.max(0, i - 2 - Math.floor(rand() * 11))}`, to: `n${i}` })
  }
  const wide: Array<Edge> = []
  for (let i = 1; i <= 150; i++) {
    wide.push({ from: "n0", to: `n${i}` }, { from: `n${i}`, to: "n151" })
    if (i > 1 && rand() < 0.3) wide.push({ from: `n${i - 1}`, to: `n${i}` })
  }
  const depth = 12
  const nested: Array<Edge> = []
  const homeOf = (i: number): string | undefined => (i % (depth + 1) === depth ? undefined : `g${i % (depth + 1)}`)
  for (let i = 1; i < 80; i++) {
    nested.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}` })
    if (rand() < 0.5) nested.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}` })
  }
  const labelled: Array<Edge> = []
  for (let i = 1; i < 120; i++) labelled.push({ from: `n${Math.floor(rand() * i)}`, to: `n${i}`, label: `step ${i}` })
  return [
    { name: "dense", diagram: diagram("dense", 40, dense) },
    { name: "deep", diagram: diagram("deep", 300, deep) },
    { name: "wide", diagram: diagram("wide", 152, wide) },
    {
      name: "nested",
      diagram: diagram("nested", 80, nested, homeOf, Array.from({ length: depth }, (_, g) => ({
        id: `g${g}`,
        label: `Group ${g}`,
        ...(g === 0 ? {} : { group: `g${g - 1}` })
      })))
    },
    { name: "labelled", diagram: diagram("labelled", 120, labelled) }
  ]
}

const quoted = (text: string): string => `"${text.replace(/"/g, "#quot;")}"`

/**
 * The diagram as a Mermaid flowchart, to time Pele on the same graph: the nodes, then the lines, then each
 * group as a subgraph naming its members, nested, in the order of each group's first node. For the random
 * graphs it is the text the plan's Pele timings drew.
 */
export const mermaid = (diagram: Diagram, direction: "LR" | "TB" = "LR"): string => {
  const lines = [`flowchart ${direction}`]
  const groups = diagram.groups ?? []
  for (const node of diagram.nodes) lines.push(`  ${node.id}[${quoted(node.label)}]`)
  for (const edge of diagram.edges) {
    lines.push(`  ${edge.from} -->${edge.label === undefined ? "" : `|${quoted(edge.label)}|`} ${edge.to}`)
  }
  const firstOf = new Map<string, number>()
  const parentOf = new Map(groups.map((group) => [group.id, group.group]))
  diagram.nodes.forEach((node, index) => {
    for (let at = node.group, hops = 0; at !== undefined && hops <= groups.length; at = parentOf.get(at), hops++) {
      if (!firstOf.has(at)) firstOf.set(at, index)
    }
  })
  const write = (parent: string | undefined, indent: string): void => {
    const children = groups
      .filter((group) => group.group === parent && firstOf.has(group.id))
      .sort((a, b) => (firstOf.get(a.id) ?? 0) - (firstOf.get(b.id) ?? 0))
    for (const child of children) {
      lines.push(`${indent}subgraph ${child.id}${child.label === undefined ? "" : ` [${quoted(child.label)}]`}`)
      for (const node of diagram.nodes) if (node.group === child.id) lines.push(`${indent}  ${node.id}`)
      write(child.id, `${indent}  `)
      lines.push(`${indent}end`)
    }
  }
  write(undefined, "  ")
  return lines.join("\n")
}

const LABELS = ["", "owns", "paid by wire", "talked to buyers on"] as const

const TITLES = ["", "A", "In Akram’s name"] as const

/**
 * Small grouped graphs drawn as the flow's property tests draw them: one to eight boxes of any size from 40 by
 * 24 to 240 by 90, two to fourteen lines, some labelled, three groups that may nest and be titled, either
 * direction and either kind of line. Seeded, so each count of them is the same graphs on every run.
 */
export const small = (count: number, start = 3): ReadonlyArray<Diagram> => {
  const rand = seeded(start)
  const int = (low: number, high: number): number => low + Math.floor(rand() * (high - low + 1))
  return Array.from({ length: count }, (_, index): Diagram => {
    const sizes = Array.from({ length: int(1, 8) }, () => ({ width: int(40, 240), height: int(24, 90) }))
    const n = sizes.length
    const edges = Array.from({ length: int(2, 14) }, () => ({ from: int(0, 7) % n, to: int(0, 7) % n, label: LABELS[int(0, 3)] ?? "" }))
      .filter((edge) => edge.from !== edge.to)
      .map((edge): Edge => ({ from: `n${edge.from}`, to: `n${edge.to}`, ...(edge.label === "" ? {} : { label: edge.label }) }))
    const homes = sizes.map(() => int(-1, 2))
    const nests = [int(-1, 1), int(-1, 1), int(-1, 1)]
    return {
      title: `small ${index}`,
      layout: {
        type: "flow",
        direction: rand() < 0.5 ? "right" : "down",
        lines: rand() < 0.5 ? "curved" : "square",
        sizes: Object.fromEntries(sizes.map((size, at) => [`n${at}`, size]))
      },
      nodes: sizes.map((_, at) => {
        const home = homes[at] ?? -1
        return { id: `n${at}`, label: `Node ${at}`, ...(home >= 0 ? { group: `g${home}` } : {}) }
      }),
      edges,
      groups: nests.map((nest, at) => {
        const title = TITLES[int(0, 2)] ?? ""
        return { id: `g${at}`, ...(title === "" ? {} : { label: title }), ...(nest >= 0 && nest < at ? { group: `g${nest}` } : {}) }
      })
    }
  })
}

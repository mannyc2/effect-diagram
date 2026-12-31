/**
 * A graph cut into its groups for the composer: each group a level with its own members, lines, rules, engine and
 * direction, laid out inner first; and what the composer knows of the engines it wrapped. Rules are narrowed to each
 * level, and one an engine does not honour comes back as a problem naming an engine that does. A graph whose engine lays
 * it out as a whole is one level, which holds everything. Plain.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { growGraph } from "./detour.ts"
import type { Extent } from "./geom.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"
import * as R from "./rules.ts"

type Rule = Layout.Asked
type Graph = Layout.Graph
type Placed = Layout.Placed
type Engine = Layout.Engine

/**
 * One group's level (the root is `""`): its own graph, its `own` parts first and then the groups inside it, and its
 * engine; then its placement and box once laid out.
 */
export interface Level {
  readonly id: string
  readonly graph: Graph
  readonly own: number
  readonly edges: ReadonlyArray<number>
  readonly engine: Engine
  readonly spacing: Layout.Spacing
  placed: Placed
  minX: number
  minY: number
  w: number
  h: number
}

/** The engine each level runs: the one inside an engine composed for groups (its `level`), or the engine itself. */
export const flat = (e: Engine): Engine => e.level ?? e

/** What the composer knows of an engine, nothing when it says nothing. */
export const metaOf = (e: Engine): Layout.EngineMeta => e.meta ?? {}

/** A rule every engine honours: a size or a nudge, which the composer applies, and a port free to be on any side. */
export const isAlways = (r: Layout.Asked): boolean => P.isSize(r) || P.isNudge(r) || r.free === true

/** A rule the engine does not honour, with a fix naming one of `available` that does when there is one. */
export const unhonored = (
  rule: Rule,
  at: string,
  engine: Pick<Engine, "name">,
  available: ReadonlyArray<Engine>,
  group?: string
): Problem.Problem => {
  const other = Option.getOrUndefined(
    Array.findFirst(available, (e) => e.honors.includes(rule._tag) && e.name !== engine.name)
  )
  const msg = `the ${engine.name} engine does not honour ${rule._tag}${group === undefined ? "" : ` in group ${group}`}`
  if (other === undefined) return R.refused("unhonored", at, msg)
  const description = group === undefined
    ? `lays out with ${other.name}, which honours ${rule._tag}`
    : `lays out group ${group} with ${other.name}`
  const fix = group === undefined
    ? { op: "add" as const, path: "/layout/engine", value: other.name, description }
    : { op: "add" as const, path: "/layout/rules/-", value: { _tag: "Group", group, engine: other.name }, description }
  return Problem.make("unhonored", at, msg, { expected: other.name, fix: [fix] })
}

/** A name no engine on offer answers to, with a fix putting back `value`. */
export const unknownEngine = (at: string, msg: string, expected: ReadonlyArray<string>, value: string, path = at) =>
  Problem.make("unknown-engine", at, msg, { expected, fix: [{ op: "replace", path, value }] })

/** Keeps the parts of a rule that name what a level holds; undefined when nothing is left. */
const narrow = (r: Rule, holds: (id: string) => boolean, line: (id: string) => boolean): Rule | undefined => {
  if (P.isGroup(r) || P.isNudge(r)) return undefined
  const names = R.namesOf(r)
  const kept = Array.filter(names, P.isPort(r) ? line : holds)
  if (kept.length === 0 || kept.length === names.length) return kept.length === 0 ? undefined : r
  return P.isPin(r) || P.isGap(r) ? undefined : R.renamed(r, () => kept)
}

/**
 * A graph cut into its levels. `pool`: the engines a group may name, those the run was handed first, then the
 * built-ins (the composer's `poolOf`).
 */
export const structure = (engine: Engine, given: Graph, spacing: Layout.Spacing, pool: ReadonlyArray<Engine>) => {
  const rules = Array.filter(given.rules, (r) => R.isFor(r, given.form))
  const graph: Graph = { ...given, rules }
  const pointer = (r: Rule) => R.pointerOf(r, given.rules.indexOf(r))
  const nodeIx = P.indexOf(graph)
  const gt = P.groupTree(graph, nodeIx)
  const { wholeGraph: whole = false } = metaOf(engine)
  const mixed = Array.some(
    [...gt.groupRules.values()],
    (r) => r.gap !== undefined || (r.engine ?? engine.name) !== engine.name
  )
  const recursive = graph.groups.length > 0 && flat(engine).honors.includes("Group") && (!whole || mixed)
  /** What stands for a part in a level: itself, or the group there that holds it; undefined where it is not inside. */
  const repAt = (id: string, level: string): string | undefined => {
    const c = gt.chainOf(id)
    const i = c.indexOf(level)
    return i < 0 ? undefined : i === 0 ? id : c[i - 1]
  }
  const known = (id: string): boolean => nodeIx.has(id) || gt.groupIx.has(id)
  const named = new Set(Array.map(rules.length === 0 ? [] : graph.edges, (e) => e.id))
  const problems = [
    ...(recursive || whole
      ? []
      : Array.map([...gt.groupRules.values()], (r) => unhonored(r, pointer(r), engine, pool))),
    ...Array.flatMap(rules, (r) =>
      Array.some(R.namesOf(r), (id) => known(id) || named.has(id))
        ? []
        : [R.refused("unmet", pointer(r), `the ${r._tag} rule names no part`)])
  ]
  const levelOfEdge = Array.map(graph.edges, (e) => {
    if (!known(e.from) || !known(e.to)) return undefined
    if (!recursive) return ""
    const b = gt.chainOf(e.to)
    const lca = Option.getOrElse(Array.findFirst(gt.chainOf(e.from), (c) => b.includes(c)), () => "")
    const ra = repAt(e.from, lca)
    const rb = repAt(e.to, lca)
    // A line between a part and a group around it lies in no level: `outward` draws it once the group has its box.
    return ra !== undefined && rb !== undefined && (ra !== rb || e.from === e.to) ? lca : undefined
  })
  /** The lines each level lays out, as they come. */
  const lines = new Map<string, Array<number>>()
  Array.forEach(levelOfEdge, (level, i) => level === undefined ? undefined : P.pushMap(lines, level, i))
  const children = new Map<string, Array<string>>()
  for (const g of graph.groups) P.pushMap(children, gt.parentOf.get(g.id) ?? "", g.id)
  /** A group after every group inside it. */
  const innerFirst = (g: string): ReadonlyArray<string> => [...Array.flatMap(children.get(g) ?? [], innerFirst), g]
  return {
    ...gt,
    graph,
    engine,
    pool,
    spacing,
    edgeGap: Math.max(10, spacing.edge / 2),
    pointer,
    problems,
    nodeIx,
    recursive,
    levelOfEdge,
    lines,
    children,
    order: recursive ? innerFirst("") : [""],
    levels: new Map<string, Level>(),
    origOf: new Map<Rule, Rule>(),
    repAt,
    known
  }
}
/** A graph cut into its levels, and what the composer says about it. */
export type K = ReturnType<typeof structure>

/** A level's engine: the one its group names, else the one around it. */
const engineOf = (k: K, g: string): Engine => {
  if (g === "") return k.engine
  const around = () => engineOf(k, k.parentOf.get(g) ?? "")
  const rule = k.groupRules.get(g)
  const name = rule?.engine
  if (rule === undefined || name === undefined) return around()
  return Option.getOrElse(Array.findFirst([k.engine, ...k.pool], (e) => e.name === name), () => {
    const parent = around()
    const at = k.pointer(rule)
    const msg = `no engine named ${name} is available for group ${g}`
    k.problems.push(unknownEngine(at, msg, Array.map(k.pool, (e) => e.name), parent.name, `${at}/engine`))
    return parent
  })
}

/** A level's rules, each narrowed to the parts and lines it holds; one its engine does not honour is said once. */
const levelRules = (
  k: K,
  id: string,
  engine: Engine,
  nodes: Graph["nodes"],
  edges: Graph["edges"]
): ReadonlyArray<Rule> => {
  if (k.graph.rules.length === 0) return []
  const ids = new Set(Array.map(nodes, (n) => n.id))
  const lineIds = new Set(Array.map(edges, (e) => e.id))
  const whole = !k.recursive && metaOf(engine).wholeGraph === true
  return Array.flatMap(k.graph.rules, (r) => {
    const mine = whole && P.isGroup(r) ? r : narrow(r, (x) => ids.has(x), (x) => lineIds.has(x))
    if (mine === undefined) return []
    if (mine !== r) k.origOf.set(mine, r)
    const at = k.pointer(r)
    if (
      !flat(engine).honors.includes(r._tag) && !isAlways(r) &&
      !Array.some(k.problems, (p) => p.code === "unhonored" && p.at === at)
    ) k.problems.push(unhonored(r, at, engine, k.pool, id === "" ? undefined : id))
    return [mine]
  })
}

/**
 * One level: its own parts and the groups inside it (sized by their levels), the lines between them and the rules on
 * them. In a graph that is one level, a line to a group goes to the first part in it.
 */
export const build = (k: K, id: string): Level => {
  const { graph, groupIx, recursive } = k
  const own = recursive ? Array.filter(graph.nodes, (n) => k.containerOf(n.id) === id) : graph.nodes
  const inner = recursive ? k.children.get(id) ?? [] : []
  const end = (x: string) =>
    recursive
      ? k.repAt(x, id)
      : groupIx.has(x)
      ? Option.getOrUndefined(Array.findFirst(graph.nodes, (n) => k.chainOf(n.id).includes(x)))?.id
      : x
  const lines = Array.flatMap(k.lines.get(id) ?? [], (i) => {
    const e = graph.edges[i]
    if (e === undefined) return []
    const from = end(e.from)
    const to = end(e.to)
    if (from === undefined || to === undefined) return []
    return [{ i, edge: from === e.from && to === e.to ? e : { ...e, from, to } }]
  })
  const engine = engineOf(k, id)
  const nodes = [
    ...own,
    ...Array.map(inner, (g) => ({ id: g, width: k.levels.get(g)?.w ?? 0, height: k.levels.get(g)?.h ?? 0 }))
  ]
  const edges = Array.map(lines, (l) => l.edge)
  const level: Graph = {
    ...graph,
    direction: k.directionOf(id),
    nodes,
    edges,
    groups: recursive ? [] : graph.groups,
    rules: levelRules(k, id, engine, nodes, edges)
  }
  const gap = id === "" ? undefined : k.groupRules.get(id)?.gap
  const spacing = gap === undefined ? k.spacing : { ...k.spacing, node: gap }
  return {
    id,
    graph: level,
    own: own.length,
    edges: Array.map(lines, (l) => l.i),
    engine,
    spacing,
    placed: P.empty(level),
    minX: 0,
    minY: 0,
    w: 0,
    h: 0
  }
}

/** Whether a rule its engine honours names parts of more than one level: no level can keep it. A `Port` names lines. */
export const crosses = (k: K, r: Rule): boolean =>
  k.recursive && flat(k.engine).honors.includes(r._tag) && !isAlways(r) && !P.isPort(r) &&
  new Set(Array.map(Array.filter(R.namesOf(r), k.known), k.containerOf)).size > 1

type Group = Graph["groups"][number]

/** Where a group's content starts in its box: inside its padding, under its label. */
export const inset = (g: Group): number => g.padding + (g.label === undefined ? 0 : g.label.height + 4)

/** A group's size round content `w` by `h`: padded, with room for its label, and some of its own when `empty`. */
export const around = (g: Group, empty: boolean, w = 0, h = 0): P.Size => ({
  width: Math.max(w, empty ? 48 : 0, g.label?.width ?? 0) + 2 * g.padding,
  height: Math.max(h, empty ? 24 : 0) + g.padding + inset(g)
})

/** A level's size round content `w` by `h`: that at the root, and a group's round it. */
export const boxed = (k: K, l: Level, w: number, h: number): P.Size => {
  const g = k.graph.groups[k.groupIx.get(l.id) ?? -1]
  return g === undefined ? { width: w, height: h } : around(g, l.graph.nodes.length === 0, w, h)
}

/** A level's box from its placement, around its parts and lines. */
export const measure = (k: K, l: Level): void => {
  const ext: Extent = [Infinity, Infinity, -Infinity, -Infinity]
  growGraph(ext, l.graph.nodes, l.placed.x, l.placed.y, l.placed.routes)
  if (ext[0] === Infinity) ext.fill(0)
  const { height, width } = boxed(k, l, ext[2] - ext[0], ext[3] - ext[1])
  Object.assign(l, { minX: ext[0], minY: ext[1], w: width, h: height })
}

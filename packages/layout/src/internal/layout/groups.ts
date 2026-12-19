/**
 * A graph cut into its groups for the composer: each group a level with its own members, lines, rules, engine and
 * direction, laid out inner first; and what the composer knows of the engines it wrapped. Rules are narrowed to each
 * level, and one an engine does not honour comes back as a problem naming an engine that does. Plain.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { growGraph } from "./detour.ts"
import type { Extent } from "./geom.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"

type Rule = Layout.Rule
type Graph = Layout.Graph
type Placed = Layout.Placed
type Engine = Layout.Engine
type Tag = Layout.Tag

/** One group's level (the root is `""`): its own graph and engine, then its placement and box once laid out. */
export interface Level {
  readonly id: string
  readonly graph: Graph
  readonly edges: ReadonlyArray<number>
  readonly engine: Engine
  readonly gap: number | undefined
  placed: Placed
  minX: number
  minY: number
  w: number
  h: number
}

/** The engine each level runs: the one inside an engine composed for groups (its `level`), or the engine itself. */
export const flat = (e: Engine): Engine => e.level ?? e

/** What an engine says of itself, none. */
const NO_META: Layout.EngineMeta = {
  wholeGraph: false,
  flowOriented: false,
  obstacleDetour: false,
  ownsRoutes: false
}

/** What the composer knows of an engine: its own `meta`, else its level's, else nothing. */
export const metaOf = (e: Engine): Layout.EngineMeta => e.meta ?? flat(e).meta ?? NO_META

/** The rules every engine honours, as the composer applies them after placement. */
export const ALWAYS: ReadonlyArray<Tag> = ["Size", "Nudge"]

/** A rule the engine does not honour, with a fix naming one of `available` that does when there is one. */
export const unhonored = (
  rule: Rule,
  at: string,
  engine: Engine,
  available: ReadonlyArray<Engine>,
  group?: string
): Problem.Problem => {
  const other = Option.getOrUndefined(
    Array.findFirst(available, (e) => e.honors.includes(rule._tag) && e.name !== engine.name)
  )
  const msg = `the ${engine.name} engine does not honour ${rule._tag}${group === undefined ? "" : ` in group ${group}`}`
  if (other === undefined) {
    return /\/\d+$/.test(at)
      ? Problem.removable("unhonored", at, msg)
      : Problem.make("unhonored", at, msg)
  }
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

/** A rule's targets as ids. */
const targetsOf = (r: { readonly targets: Layout.Targets }): ReadonlyArray<string> => P.targetIds(r.targets)

/** Every part or line id a rule addresses; exhaustive over `Layout.Rule`. */
const ruleIds: (r: Rule) => ReadonlyArray<string> = /*#__PURE__*/ P.matchRule({
  Pin: (r) => [r.part],
  Gap: (r) => [r.from, r.to],
  Group: (r) => [r.group],
  Port: (r) => P.targetIds(r.lines),
  Nudge: targetsOf,
  Align: targetsOf,
  Distribute: targetsOf,
  Order: targetsOf,
  Rank: targetsOf,
  Near: targetsOf,
  Size: targetsOf
})

/** A rule that names its parts as `targets`. */
type Targeting = Extract<Rule, { readonly targets: Layout.Targets }>

/** Keeps the parts of a rule that address a level's members; undefined when nothing is left. */
const narrow = (r: Rule, has: (id: string) => boolean, edges: ReadonlySet<string>): Rule | undefined => {
  const keep = (r: Targeting): Rule | undefined => {
    const all = P.targetIds(r.targets)
    const kept = Array.filter(all, has)
    return kept.length === 0 ? undefined : kept.length === all.length ? r : { ...r, targets: kept }
  }
  return P.matchRule(r, {
    Pin: (r) => (has(r.part) ? r : undefined),
    Gap: (r) => (has(r.from) && has(r.to) ? r : undefined),
    Group: () => undefined,
    Nudge: () => undefined,
    Port: (r) => {
      const all = P.targetIds(r.lines)
      const kept = Array.filter(all, (id) => edges.has(id))
      return kept.length === 0 ? undefined : kept.length === all.length ? r : { ...r, lines: kept }
    },
    Align: keep,
    Distribute: keep,
    Order: keep,
    Rank: keep,
    Near: keep,
    Size: keep
  })
}

/**
 * A graph cut into its levels. `pool`: the engines a group may name, those the run was handed first, then the
 * built-ins (the composer's `poolOf`).
 */
export const structure = (
  engine: Engine,
  given: Graph,
  spacing: Layout.Spacing,
  pointer = (_r: Rule) => "/layout/rules",
  pool: ReadonlyArray<Engine> = []
) => {
  const otherPin = (r: Rule) => P.isPin(r) && r.form !== undefined && r.form !== given.form
  const graph = Array.some(given.rules, otherPin)
    ? { ...given, rules: Array.filter(given.rules, (r) => !otherPin(r)) }
    : given
  const nodeIx = P.indexOf(graph)
  const gt = P.groupTree(graph, nodeIx)
  const fe = flat(engine)
  const whole = metaOf(engine).wholeGraph
  const mixed = Array.some(
    [...gt.groupRules.values()],
    (r) => r.gap !== undefined || (r.engine ?? engine.name) !== engine.name
  )
  const recursive = graph.groups.length > 0 && fe.honors.includes("Group") && (!whole || mixed)
  const problems: Array<Problem.Problem> = []
  const repAt = (id: string, level: string): string | undefined => {
    const c = gt.chainOf(id)
    const i = c.indexOf(level)
    return i < 0 ? undefined : i === 0 ? id : c[i - 1]
  }
  const known = (id: string): boolean => nodeIx.has(id) || gt.groupIx.has(id)
  if (!recursive && !whole) {
    for (const r of gt.groupRules.values()) problems.push(unhonored(r, pointer(r), engine, pool))
  }
  const lines = new Set(Array.map(graph.edges, (e) => e.id))
  for (const r of graph.rules) {
    if (Array.some(ruleIds(r), (id) => known(id) || lines.has(id))) continue
    const at = pointer(r)
    const fix = /\/\d+$/.test(at) ? { fix: [{ op: "remove" as const, path: at }] } : undefined
    problems.push(Problem.make("unmet", at, `the ${r._tag} rule names no part`, fix))
  }
  const levelOfEdge = Array.map(graph.edges, (e) => {
    if (!known(e.from) || !known(e.to)) return undefined
    if (!recursive) return ""
    const b = gt.chainOf(e.to)
    const lca = Option.getOrElse(Array.findFirst(gt.chainOf(e.from), (c) => b.includes(c)), () => "")
    const ra = repAt(e.from, lca)
    const rb = repAt(e.to, lca)
    if (ra !== undefined && rb !== undefined && (ra !== rb || e.from === e.to)) return lca
    const msg = `the line ${e.id} joins a part to the group around it and is not drawn`
    problems.push(Problem.make("omitted", "", msg, { related: [e.id] }))
    return undefined
  })
  const children = new Map<string, Array<string>>()
  for (const g of graph.groups) P.pushMap(children, gt.parentOf.get(g.id) ?? "", g.id)
  const order: Array<string> = []
  const visit = (g: string) => {
    for (const c of children.get(g) ?? []) visit(c)
    order.push(g)
  }
  if (recursive) visit("")
  else order.push("")
  return {
    ...gt,
    graph,
    engine,
    pool,
    edgeGap: Math.max(10, spacing.edge / 2),
    pointer,
    problems,
    nodeIx,
    recursive,
    levelOfEdge,
    children,
    order,
    levels: new Map<string, Level>(),
    origOf: new Map<Rule, Rule>(),
    repAt,
    known
  }
}
/** A graph cut into its levels, and what the composer says about it. */
export type K = ReturnType<typeof structure>

const engineOf = (k: K, g: string): Engine => {
  if (g === "") return k.engine
  const rule = k.groupRules.get(g)
  const name = rule?.engine
  if (rule === undefined || name === undefined) return engineOf(k, k.parentOf.get(g) ?? "")
  const found = name === k.engine.name
    ? k.engine
    : Option.getOrUndefined(Array.findFirst(k.pool, (e) => e.name === name))
  if (found !== undefined) return found
  const parent = engineOf(k, k.parentOf.get(g) ?? "")
  const at = k.pointer(rule)
  const msg = `no engine named ${name} is available for group ${g}`
  k.problems.push(unknownEngine(at, msg, Array.map(k.pool, (e) => e.name), parent.name, `${at}/engine`))
  return parent
}

/** A level's placement before its engine has run. */
const UNPLACED: Placed = { width: 0, height: 0, x: P.NONE, y: P.NONE, routes: [], groups: P.NONE, unmet: [] }

const levelEdgesOf = (k: K, id: string, edges: ReadonlyArray<number>) => {
  const { graph, recursive } = k
  const end = (x: string) =>
    recursive
      ? k.repAt(x, id)
      : k.groupIx.has(x)
      ? Option.getOrUndefined(Array.findFirst(graph.nodes, (n) => k.chainOf(n.id).includes(x)))?.id
      : x
  const list: Array<Graph["edges"][number]> = []
  const of: Array<number> = []
  for (const i of edges) {
    const e = graph.edges[i]
    const [from, to] = e === undefined ? [undefined, undefined] : [end(e.from), end(e.to)]
    if (e === undefined || from === undefined || to === undefined) continue
    list.push(from === e.from && to === e.to ? e : { ...e, from, to })
    of.push(i)
  }
  return { list, of }
}

const levelRules = (
  k: K,
  id: string,
  eng: Engine,
  memberSet: ReadonlySet<string>,
  edgeIds: ReadonlySet<string>
): Array<Rule> => {
  const fe = flat(eng)
  const whole = metaOf(eng).wholeGraph
  const kept: Array<Rule> = []
  for (const r of k.graph.rules) {
    const nr = P.isGroup(r) && !k.recursive && whole ? r : narrow(r, (x) => memberSet.has(x), edgeIds)
    if (nr === undefined) continue
    if (nr !== r) k.origOf.set(nr, r)
    kept.push(nr)
    if (fe.honors.includes(nr._tag) || ALWAYS.includes(nr._tag)) continue
    const at = k.pointer(r)
    if (!Array.some(k.problems, (p) => p.code === "unhonored" && p.at === at)) {
      k.problems.push(unhonored(r, at, eng, k.pool, id === "" ? undefined : id))
    }
  }
  return kept
}

/** One level's graph: its member parts and inner groups (sized by their levels), lines and narrowed rules. */
export const build = (k: K, id: string): Level => {
  const { graph, recursive } = k
  const memberNodes = recursive ? Array.filter(graph.nodes, (n) => k.containerOf(n.id) === id) : graph.nodes
  const memberGroups = recursive ? k.children.get(id) ?? [] : []
  const edges: Array<number> = []
  for (let i = 0; i < k.levelOfEdge.length; i++) if (k.levelOfEdge[i] === id) edges.push(i)
  const eng = engineOf(k, id)
  const direct = !recursive && edges.length === graph.edges.length &&
    Array.every(graph.edges, (e) => !k.groupIx.has(e.from) && !k.groupIx.has(e.to))
  const mapped = direct ? { list: graph.edges, of: edges } : levelEdgesOf(k, id, edges)
  const memberSet = new Set([...Array.map(memberNodes, (n) => n.id), ...memberGroups])
  const kept = levelRules(k, id, eng, memberSet, new Set(Array.map(mapped.list, (e) => e.id)))
  const nodes = recursive
    ? [
      ...Array.map(memberNodes, (n) => ({ id: n.id, width: n.width, height: n.height })),
      ...Array.map(memberGroups, (g) => ({ id: g, width: k.levels.get(g)?.w ?? 0, height: k.levels.get(g)?.h ?? 0 }))
    ]
    : memberNodes
  const levelGraph: Graph = direct ? graph : {
    direction: k.directionOf(id),
    nodes,
    edges: mapped.list,
    groups: recursive ? [] : graph.groups,
    rules: kept,
    ...(graph.previous === undefined ? {} : { previous: graph.previous })
  }
  const gap = id === "" ? undefined : k.groupRules.get(id)?.gap
  return { id, graph: levelGraph, edges: mapped.of, engine: eng, gap, placed: UNPLACED, minX: 0, minY: 0, w: 0, h: 0 }
}

/** A level's box from its placement, around its parts and lines; a group's padded, with room for its label. */
export const measure = (k: K, l: Level): void => {
  const ext: Extent = [Infinity, Infinity, -Infinity, -Infinity]
  growGraph(ext, l.graph.nodes, l.placed.x, l.placed.y, l.placed.routes)
  if (ext[0] === Infinity) ext.fill(0)
  l.minX = ext[0]
  l.minY = ext[1]
  const b = l.id === "" ? undefined : k.graph.groups[k.groupIx.get(l.id) ?? -1]
  if (b === undefined) {
    l.w = ext[2] - ext[0]
    l.h = ext[3] - ext[1]
    return
  }
  const emp = l.graph.nodes.length === 0
  l.w = Math.max(Math.max(ext[2] - ext[0], emp ? 48 : 0), b.label?.width ?? 0) + 2 * b.padding
  l.h = Math.max(ext[3] - ext[1], emp ? 24 : 0) + 2 * b.padding + (b.label === undefined ? 0 : b.label.height + 4)
}

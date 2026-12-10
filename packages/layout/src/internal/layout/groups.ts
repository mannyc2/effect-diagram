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

/** How `withGroups` treats an engine it wraps: a kind also lets a group name it. */
export type Kind = "builtin" | "whole" | "flow" | "detour"

// pattern-exception: PAT-14 — what the composer knows of each engine it wrapped (this map and the four sets after it), kept beside the engine (its key) until phase 5 puts it on the wrapper
const flatOf = /*#__PURE__*/ new WeakMap<Engine, Engine>()
/** The flat engine inside one `withGroups` wrapped, or the engine itself. */
export const flat = (e: Engine): Engine => flatOf.get(e) ?? e
/** Flat engines whose routes are their own, moved in place rather than copied. */
export const trusted = /*#__PURE__*/ new WeakSet<Engine>()
/** Flat engines that lay a graph's groups out themselves, as a whole (grid). */
export const whole = /*#__PURE__*/ new WeakSet<Engine>()
/** Flat engines that place along a flow, where a pin can fall before the lines into it (layered). */
export const flowEngine = /*#__PURE__*/ new WeakSet<Engine>()
/** Flat engines whose straight lines are routed round the parts they cross (manual). */
export const detourEngine = /*#__PURE__*/ new WeakSet<Engine>()
/** The built-in engines a group may name: those a page loads, each kept as it is composed. */
// pattern-exception: PAT-14 — the built-ins register as they load, so a page bundles only the engines it uses and a group may name one its type does not offer; the engines a run is handed come first
const held: Array<Engine> = []
/** The rules every engine honours, as the composer applies them after placement. */
export const ALWAYS: ReadonlyArray<Tag> = ["Size", "Nudge"]

/** Notes what `withGroups` made of `engine`: the flat engine inside `wrapped`, whether it owns its routes, its kind. */
export const note = (wrapped: Engine, engine: Engine, own: boolean, as: Kind | undefined): void => {
  const f = flat(engine)
  flatOf.set(wrapped, f)
  if (own) trusted.add(f)
  if (as === "whole") whole.add(f)
  if (as === "flow") flowEngine.add(f)
  if (as === "detour") detourEngine.add(f)
  if (as !== undefined) held.push(wrapped)
}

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

/** Every part or line id a rule addresses; exhaustive over `Layout.Rule`. */
// dprint-ignore
const ruleIds = (r: Rule): ReadonlyArray<string> => {
  switch (r._tag) {
    case "Pin": return [r.part]
    case "Gap": return [r.from, r.to]
    case "Group": return [r.group]
    case "Port": return P.targetIds(r.lines)
    case "Nudge": case "Align": case "Distribute": case "Order": case "Rank": case "Near": case "Size":
      return P.targetIds(r.targets)
    default: return P.absurd(r)
  }
}

/** Keeps the parts of a rule that address a level's members; undefined when nothing is left. */
// dprint-ignore
const narrow = (r: Rule, has: (id: string) => boolean, edges: ReadonlySet<string>): Rule | undefined => {
  switch (r._tag) {
    case "Pin": return has(r.part) ? r : undefined
    case "Gap": return has(r.from) && has(r.to) ? r : undefined
    case "Group": case "Nudge": return undefined
    case "Port": {
      const all = P.targetIds(r.lines)
      const kept = Array.filter(all, (id) => edges.has(id))
      return kept.length === 0 ? undefined : kept.length === all.length ? r : { ...r, lines: kept }
    }
    case "Align": case "Distribute": case "Order": case "Rank": case "Near": case "Size": {
      const all = P.targetIds(r.targets)
      const kept = Array.filter(all, has)
      return kept.length === 0 ? undefined : kept.length === all.length ? r : { ...r, targets: kept }
    }
    default: return P.absurd(r)
  }
}

/** The engines a group may name: those a run was handed, then each built-in one loaded whose name none of them has. */
const poolOf = (cur: ReadonlyArray<Engine>): ReadonlyArray<Engine> =>
  cur.length === 0 ? held : [...cur, ...Array.filter(held, (e) => !Array.some(cur, (a) => a.name === e.name))]

export const structure = (
  engine: Engine,
  given: Graph,
  spacing: Layout.Spacing,
  pointer = (_r: Rule) => "/layout/rules",
  flatOnly = false,
  engines: ReadonlyArray<Engine> = []
) => {
  const otherPin = (r: Rule) => r._tag === "Pin" && r.form !== undefined && r.form !== given.form
  const graph = Array.some(given.rules, otherPin)
    ? { ...given, rules: Array.filter(given.rules, (r) => !otherPin(r)) }
    : given
  const nodeIx = P.indexOf(graph)
  const gt = P.groupTree(graph, nodeIx)
  const [fe, pool] = [flat(engine), poolOf(engines)]
  const mixed = Array.some(
    [...gt.groupRules.values()],
    (r) => r.gap !== undefined || (r.engine ?? engine.name) !== engine.name
  )
  const recursive = !flatOnly && graph.groups.length > 0 && fe.honors.includes("Group") && (!whole.has(fe) || mixed)
  const problems: Array<Problem.Problem> = []
  const repAt = (id: string, level: string): string | undefined => {
    const c = gt.chainOf(id)
    const i = c.indexOf(level)
    return i < 0 ? undefined : i === 0 ? id : c[i - 1]
  }
  const known = (id: string): boolean => nodeIx.has(id) || gt.groupIx.has(id)
  if (!recursive && !whole.has(fe) && !(flatOnly && fe.honors.includes("Group"))) {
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
    const [ra, rb] = [repAt(e.from, lca), repAt(e.to, lca)]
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
  const [parent, at] = [engineOf(k, k.parentOf.get(g) ?? ""), k.pointer(rule)]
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
  const [list, of]: [Array<Graph["edges"][number]>, Array<number>] = [[], []]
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
  const kept: Array<Rule> = []
  for (const r of k.graph.rules) {
    const nr = r._tag === "Group" && !k.recursive && whole.has(fe) ? r : narrow(r, (x) => memberSet.has(x), edgeIds)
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
  ;[l.minX, l.minY] = [ext[0], ext[1]]
  const b = l.id === "" ? undefined : k.graph.groups[k.groupIx.get(l.id) ?? -1]
  if (b === undefined) {
    ;[l.w, l.h] = [ext[2] - ext[0], ext[3] - ext[1]]
    return
  }
  const emp = l.graph.nodes.length === 0
  l.w = Math.max(Math.max(ext[2] - ext[0], emp ? 48 : 0), b.label?.width ?? 0) + 2 * b.padding
  l.h = Math.max(ext[3] - ext[1], emp ? 24 : 0) + 2 * b.padding + (b.label === undefined ? 0 : b.label.height + 4)
}

/**
 * The plain half of `Layout`: recursive group composer, built-in engine wrappers, rule narrowing/verification,
 * and `pick`, `best` and `quality`. No Schema and no Effect.
 */
import { grid as gridFlat } from "../engines/grid.ts"
import { layered as layeredFlat } from "../engines/layered.ts"
import { manual as manualFlat } from "../engines/manual.ts"
import { radial as radialFlat } from "../engines/radial.ts"
import { rail as railFlat } from "../engines/rail.ts"
import { stress as stressFlat } from "../engines/stress.ts"
import { tree as treeFlat } from "../engines/tree.ts"
import type * as Layout from "../Layout.ts"
import type * as Problem from "../Problem.ts"
import { around, boxesAround, fixEnd, growGraph, reroute } from "./detour.ts"
import { type Extent, grow, growBox } from "./geom.ts"
import * as Keys from "./keys.ts"
import { activeEngines } from "./layoutCombine.ts"
import * as P from "./place.ts"
import { quality } from "./quality.ts"
import * as Run from "./run.ts"

export { quality }

type Rule = Layout.Rule
type Graph = Layout.Graph
type Placed = Layout.Placed
type Engine = Layout.Engine
type Tag = Layout.Tag

interface Level {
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

const warn = (
  code: Problem.Problem["code"],
  at: string,
  message: string,
  extra?: Partial<Problem.Problem>
): Problem.Problem => ({ code, severity: "warning", at, message, ...extra })

const flatOf = /*#__PURE__*/ new WeakMap<Engine, Engine>()
const flat = (e: Engine): Engine => flatOf.get(e) ?? e
const trusted = /*#__PURE__*/ new WeakSet<Engine>()
const whole = /*#__PURE__*/ new WeakSet<Engine>()
const flowEngine = /*#__PURE__*/ new WeakSet<Engine>()
const detourEngine = /*#__PURE__*/ new WeakSet<Engine>()
const held: Array<Engine> = []
const ALWAYS: ReadonlyArray<Tag> = ["Size", "Nudge"]

const unhonored = (
  rule: Rule,
  at: string,
  engine: Engine,
  available: ReadonlyArray<Engine>,
  group?: string
): Problem.Problem => {
  const other = available.find((e) => e.honors.includes(rule._tag) && e.name !== engine.name)
  const msg = `the ${engine.name} engine does not honour ${rule._tag}${group === undefined ? "" : ` in group ${group}`}`
  if (other === undefined) return warn("unhonored", at, msg)
  const description = group === undefined
    ? `lays out with ${other.name}, which honours ${rule._tag}`
    : `lays out group ${group} with ${other.name}`
  const fix = group === undefined
    ? { op: "add" as const, path: "/layout/engine", value: other.name, description }
    : { op: "add" as const, path: "/layout/rules/-", value: { _tag: "Group", group, engine: other.name }, description }
  return warn("unhonored", at, msg, { expected: other.name, fix: [fix] })
}

const unknownEngine = (at: string, msg: string, expected: ReadonlyArray<string>, value: string, path = at) =>
  warn("unknown-engine", at, msg, { expected, fix: [{ op: "replace", path, value }] })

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
      const kept = all.filter((id) => edges.has(id))
      return kept.length === 0 ? undefined : kept.length === all.length ? r : { ...r, lines: kept }
    }
    case "Align": case "Distribute": case "Order": case "Rank": case "Near": case "Size": {
      const all = P.targetIds(r.targets)
      const kept = all.filter(has)
      return kept.length === 0 ? undefined : kept.length === all.length ? r : { ...r, targets: kept }
    }
    default: return P.absurd(r)
  }
}

const verify = (graph: Graph, placed: Placed, honors: ReadonlyArray<Tag>): Array<Rule> => {
  const index = P.indexOf(graph)
  const out: Array<Rule> = []
  let off: ReadonlyArray<Rule> | undefined
  for (const r of graph.rules) {
    if (!honors.includes(r._tag) || placed.unmet.includes(r)) continue
    if (r._tag === "Pin") {
      const i = index.get(r.part)
      const dx = r.x === undefined ? 0 : Math.abs(P.v(placed.x, i ?? 0) - r.x)
      const dy = r.y === undefined ? 0 : Math.abs(P.v(placed.y, i ?? 0) - r.y)
      if (i !== undefined && (dx > 0.5 || dy > 0.5)) out.push(r)
    } else if (r._tag === "Align") {
      if ((off ??= P.misaligned(graph, index, placed.x, placed.y, P.sizes(graph, index))).includes(r)) out.push(r)
    } else if (r._tag === "Gap") {
      const [a, b] = [index.get(r.from), index.get(r.to)]
      if (a === undefined || b === undefined) continue
      const p = r.axis === "x" ? placed.x : placed.y
      if (P.v(p, b) - P.v(p, a) < r.min - 0.5) out.push(r)
    }
  }
  return out
}

const poolOf = (): ReadonlyArray<Engine> => {
  const cur = activeEngines()
  return cur.length === 0 ? held : [...cur, ...held.filter((e) => !cur.some((a) => a.name === e.name))]
}

const structure = (
  engine: Engine,
  given: Graph,
  spacing: Layout.Spacing,
  pointer = (_r: Rule) => "/layout/rules",
  flatOnly = false
) => {
  const otherPin = (r: Rule) => r._tag === "Pin" && r.form !== undefined && r.form !== given.form
  const graph = given.rules.some(otherPin) ? { ...given, rules: given.rules.filter((r) => !otherPin(r)) } : given
  const nodeIx = P.indexOf(graph)
  const gt = P.groupTree(graph, nodeIx)
  const [fe, pool] = [flat(engine), poolOf()]
  const mixed = [...gt.groupRules.values()].some((r) =>
    r.gap !== undefined || (r.engine ?? engine.name) !== engine.name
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
  const lines = new Set(graph.edges.map((e) => e.id))
  for (const r of graph.rules) {
    if (ruleIds(r).some((id) => known(id) || lines.has(id))) continue
    const at = pointer(r)
    const fix = /\/\d+$/.test(at) ? { fix: [{ op: "remove" as const, path: at }] } : undefined
    problems.push(warn("unmet", at, `the ${r._tag} rule names no part`, fix))
  }
  const levelOfEdge = graph.edges.map((e) => {
    if (!known(e.from) || !known(e.to)) return undefined
    if (!recursive) return ""
    const b = gt.chainOf(e.to)
    const lca = gt.chainOf(e.from).find((c) => b.includes(c)) ?? ""
    const [ra, rb] = [repAt(e.from, lca), repAt(e.to, lca)]
    if (ra !== undefined && rb !== undefined && (ra !== rb || e.from === e.to)) return lca
    const msg = `the line ${e.id} joins a part to the group around it and is not drawn`
    problems.push(warn("omitted", "", msg, { related: [e.id] }))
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
type K = ReturnType<typeof structure>

const engineOf = (k: K, g: string): Engine => {
  if (g === "") return k.engine
  const rule = k.groupRules.get(g)
  const name = rule?.engine
  if (rule === undefined || name === undefined) return engineOf(k, k.parentOf.get(g) ?? "")
  const found = name === k.engine.name ? k.engine : k.pool.find((e) => e.name === name)
  if (found !== undefined) return found
  const [parent, at] = [engineOf(k, k.parentOf.get(g) ?? ""), k.pointer(rule)]
  const msg = `no engine named ${name} is available for group ${g}`
  k.problems.push(unknownEngine(at, msg, k.pool.map((e) => e.name), parent.name, `${at}/engine`))
  return parent
}

const UNPLACED: Placed = { width: 0, height: 0, x: P.NONE, y: P.NONE, routes: [], groups: P.NONE, unmet: [] }

const levelEdgesOf = (k: K, id: string, edges: ReadonlyArray<number>) => {
  const { graph, recursive } = k
  const end = (x: string) =>
    recursive ? k.repAt(x, id) : k.groupIx.has(x) ? graph.nodes.find((n) => k.chainOf(n.id).includes(x))?.id : x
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
    if (!k.problems.some((p) => p.code === "unhonored" && p.at === at)) {
      k.problems.push(unhonored(r, at, eng, k.pool, id === "" ? undefined : id))
    }
  }
  return kept
}

const build = (k: K, id: string): Level => {
  const { graph, recursive } = k
  const memberNodes = recursive ? graph.nodes.filter((n) => k.containerOf(n.id) === id) : graph.nodes
  const memberGroups = recursive ? k.children.get(id) ?? [] : []
  const edges: Array<number> = []
  for (let i = 0; i < k.levelOfEdge.length; i++) if (k.levelOfEdge[i] === id) edges.push(i)
  const eng = engineOf(k, id)
  const direct = !recursive && edges.length === graph.edges.length &&
    graph.edges.every((e) => !k.groupIx.has(e.from) && !k.groupIx.has(e.to))
  const mapped = direct ? { list: graph.edges, of: edges } : levelEdgesOf(k, id, edges)
  const memberSet = new Set([...memberNodes.map((n) => n.id), ...memberGroups])
  const kept = levelRules(k, id, eng, memberSet, new Set(mapped.list.map((e) => e.id)))
  const nodes = recursive
    ? [
      ...memberNodes.map((n) => ({ id: n.id, width: n.width, height: n.height })),
      ...memberGroups.map((g) => ({ id: g, width: k.levels.get(g)?.w ?? 0, height: k.levels.get(g)?.h ?? 0 }))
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

const measure = (k: K, l: Level): void => {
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

const unmetAs = (k: K, l: Level, r: Rule): Problem.Problem | undefined => {
  const rules = k.graph.rules
  const i = rules.indexOf(r)
  const owns = (o: Rule, part: string, axis: "x" | "y") =>
    (o._tag === "Pin" && o.part === part && o[axis] !== undefined) ||
    (o._tag === "Align" && o.axis === axis && P.targetIds(o.targets).includes(part))
  const claims: Array<readonly [string, "x" | "y"]> = r._tag === "Pin"
    ? (["x", "y"] as const).flatMap((a) => (r[a] === undefined ? [] : [[r.part, a] as const]))
    : r._tag === "Align"
    ? P.targetIds(r.targets).map((t) => [t, r.axis] as const)
    : []
  for (const [part, axis] of claims) {
    const later = rules.find((o, j) => j > i && owns(o, part, axis))
    if (later !== undefined) {
      const msg = `a later ${later._tag} rule places ${part} on ${axis} too; the later wins`
      return warn("clash", k.pointer(r), msg, { related: [k.pointer(later)] })
    }
  }
  const n = r._tag === "Pin" ? l.graph.nodes.findIndex((o) => o.id === r.part) : -1
  if (r._tag !== "Pin" || n < 0 || !flowEngine.has(flat(l.engine))) return undefined
  const { sign, tb } = P.dirTransform(l.graph.direction)
  const asked = r[tb ? "y" : "x"]
  const d = P.v(tb ? l.placed.y : l.placed.x, n) - (asked ?? 0)
  if (asked === undefined || d * sign <= 0.5) return undefined
  const msg = `the pin puts ${r.part} before the lines into it; it is drawn ${Math.round(Math.abs(d))} px along`
  return warn("pin-against-flow", k.pointer(r), msg)
}

const strip = (r: Rule) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "targets" && k !== "lines"))

const makeOut = (graph: Graph) => ({
  X: new Float64Array(graph.nodes.length),
  Y: new Float64Array(graph.nodes.length),
  G: new Float64Array(graph.groups.length * 4),
  routes: graph.edges.map(() => P.NONE),
  labels: new Float64Array(graph.edges.length * 2).fill(NaN),
  unmet: new Array<Rule>(),
  said: new Set<Rule>()
})
type Out = ReturnType<typeof makeOut>

const assemble = (k: K): Out => {
  const { graph } = k
  const out = makeOut(graph)
  const place = (l: Level, ox: number, oy: number) => {
    const p = l.placed
    const pinned = l.id === "" && l.engine.honors.includes("Pin") &&
      graph.rules.some((r) => r._tag === "Pin" && (k.nodeIx.has(r.part) || l.graph.nodes.some((n) => n.id === r.part)))
    const [dx, dy] = pinned ? [0, 0] : [ox - l.minX, oy - l.minY]
    for (const r of p.unmet) {
      const orig = k.origOf.get(r) ??
        (graph.rules.includes(r) ? r : graph.rules.find((o) => Keys.same(strip(o), strip(r))) ?? r)
      if (out.unmet.includes(orig) || out.said.has(orig)) continue
      const why = unmetAs(k, l, orig)
      if (why === undefined) out.unmet.push(orig)
      else {
        out.said.add(orig)
        k.problems.push(why)
      }
    }
    l.graph.nodes.forEach((node, i) => {
      const [cx, cy, ni] = [P.v(p.x, i) + dx, P.v(p.y, i) + dy, k.nodeIx.get(node.id)]
      if (ni !== undefined && (!k.recursive || k.containerOf(node.id) === l.id)) {
        out.X[ni] = cx
        out.Y[ni] = cy
        return
      }
      const gi = k.groupIx.get(node.id)
      const [b, inner] = [graph.groups[gi ?? -1], k.levels.get(node.id)]
      if (gi === undefined || b === undefined || inner === undefined) return
      const [x, y] = [cx - node.width / 2, cy - node.height / 2]
      out.G.set([x, y, node.width, node.height], gi * 4)
      place(inner, x + b.padding, y + b.padding + (b.label === undefined ? 0 : b.label.height + 4))
    })
    const own = trusted.has(flat(l.engine))
    l.edges.forEach((i, j) => {
      const r = p.routes[j]
      if (r === undefined || i < 0) return
      const moved = own ? r : new Float64Array(r)
      P.moveFlat(moved, dx, dy)
      out.routes[i] = moved
      const lx = p.labels?.[j * 2] ?? NaN
      if (!Number.isNaN(lx)) {
        out.labels[i * 2] = lx + dx
        out.labels[i * 2 + 1] = (p.labels?.[j * 2 + 1] ?? 0) + dy
      }
    })
    if (!k.recursive && p.groups.length === graph.groups.length * 4) {
      for (let i = 0; i < p.groups.length; i++) out.G[i] = P.v(p.groups, i) + (i % 4 === 0 ? dx : i % 4 === 1 ? dy : 0)
    }
  }
  const root = k.levels.get("")
  if (root !== undefined) place(root, 0, 0)
  return out
}

const normalise = (k: K, out: Out): Placed & { readonly labels: Float64Array } => {
  const { G, X, Y, labels, routes } = out
  const ext: Extent = [0, 0, 0, 0]
  growGraph(ext, k.graph.nodes, X, Y, routes)
  for (let i = 0; i < k.graph.groups.length; i++) {
    const w = P.v(G, i * 4 + 2)
    if (w > 0) grow(ext, P.v(G, i * 4), P.v(G, i * 4 + 1), P.v(G, i * 4) + w, P.v(G, i * 4 + 1) + P.v(G, i * 4 + 3))
  }
  k.graph.edges.forEach((e, i) => {
    const lx = labels[i * 2] ?? NaN
    if (e.label !== undefined && !Number.isNaN(lx)) {
      growBox(ext, lx, P.v(labels, i * 2 + 1), e.label.width, e.label.height)
    }
  })
  if (ext[0] < 0 || ext[1] < 0) {
    const [sx, sy] = [-ext[0], -ext[1]]
    P.moveFlat(X, sx, 0, 1)
    P.moveFlat(Y, sy, 0, 1)
    for (let i = 0; i < G.length; i += 4) if (P.v(G, i + 2) > 0) [G[i], G[i + 1]] = [P.v(G, i) + sx, P.v(G, i + 1) + sy]
    for (const r of routes) P.moveFlat(r, sx, sy)
    P.moveFlat(labels, sx, sy)
    ;[ext[2], ext[3]] = [ext[2] + sx, ext[3] + sy]
  }
  return { width: ext[2], height: ext[3], x: X, y: Y, routes, groups: G, unmet: out.unmet, labels }
}

const finish = (k: K) => {
  const out = assemble(k)
  for (const r of k.recursive ? k.graph.rules : []) {
    const ids = r._tag === "Gap"
      ? [r.from, r.to]
      : r._tag === "Size" || r._tag === "Nudge" || !("targets" in r)
      ? []
      : P.targetIds(r.targets)
    const cross = new Set(ids.filter(k.known).map(k.containerOf)).size > 1
    if (cross && flat(k.engine).honors.includes(r._tag) && !out.unmet.includes(r)) out.unmet.push(r)
  }
  if (k.graph.groups.length > 0) {
    if (k.recursive) reroute(k, out)
    else boxesAround(k, out)
    k.graph.edges.forEach((e, i) => {
      if ((out.routes[i]?.length ?? 0) < 8) return
      const lv = k.levelOfEdge[i]
      const stoodIn = (id: string) => k.groupIx.has(id) || (k.recursive && lv !== undefined && k.repAt(id, lv) !== id)
      if (stoodIn(e.from)) fixEnd(k, out, i, e.from, false)
      if (stoodIn(e.to)) fixEnd(k, out, i, e.to, true)
    })
  }
  if (!k.recursive && detourEngine.has(flat(k.engine))) around(k, out)
  return { placed: normalise(k, out), problems: k.problems }
}
type Composed = ReturnType<typeof finish>
type RunState = {
  readonly k: K
  li: number
  cur?: { readonly level: Level; readonly run: Run.Run<Placed> } | undefined
}

const compose = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  pointer?: (rule: Rule) => string,
  flatOnly = false
): Run.Run<Composed> =>
  Run.make({
    init: (): RunState => ({ k: structure(engine, graph, spacing, pointer, flatOnly), li: 0 }),
    step: (s, budget) => {
      const id = s.k.order[s.li]
      if (id === undefined) return { units: 0, done: finish(s.k) }
      if (s.cur === undefined) {
        const level = build(s.k, id)
        const sp = level.gap === undefined ? spacing : { ...spacing, node: level.gap }
        s.cur = { level, run: flat(level.engine).run(level.graph, sp) }
      }
      const { level, run } = s.cur
      const before = run.units
      const placed = run.step(budget)
      const units = run.units - before
      if (placed === undefined) return { units }
      const fe = flat(level.engine)
      level.placed = trusted.has(fe)
        ? placed
        : { ...P.withRoutes(level.graph, placed), unmet: [...placed.unmet, ...verify(level.graph, placed, fe.honors)] }
      measure(s.k, level)
      s.k.levels.set(level.id, level)
      s.cur = undefined
      return ++s.li >= s.k.order.length ? { units, done: finish(s.k) } : { units }
    }
  })

export const leastWidth = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  least: (level: Graph, spacing: Layout.Spacing, engine: Engine) => number
): number | undefined => {
  const k = structure(engine, graph, spacing)
  if (!k.recursive) return undefined
  const wide = new Map<string, number>()
  for (const id of k.order) {
    const l = build(k, id)
    const nodes = l.graph.nodes.map((n) => (k.groupIx.has(n.id) ? { ...n, width: wide.get(n.id) ?? 0 } : n))
    const own = least({ ...l.graph, nodes }, l.gap === undefined ? spacing : { ...spacing, node: l.gap }, l.engine)
    const b = k.graph.groups[k.groupIx.get(id) ?? -1]
    wide.set(
      id,
      b === undefined ? own : b.padding * 2 + Math.max(own, nodes.length === 0 ? 48 : 0, b.label?.width ?? 0)
    )
  }
  return wide.get("")
}

const at = (graph: Graph) => (r: Rule): string => {
  const i = graph.rules.indexOf(r)
  return i < 0 ? "/layout/rules" : `/layout/rules/${i}`
}
const said = (
  c: Composed
): Composed["placed"] => (c.problems.length === 0 ? c.placed : { ...c.placed, problems: c.problems })

export const withGroups = (engine: Engine, own = false, as?: "builtin" | "whole" | "flow" | "detour"): Engine => {
  const wrapped: Engine = {
    name: engine.name,
    honors: engine.honors,
    run: (graph, spacing) => Run.map(compose(wrapped, graph, spacing, at(graph)), said)
  }
  const f = flat(engine)
  flatOf.set(wrapped, f)
  if (own) trusted.add(f)
  if (as === "whole") whole.add(f)
  if (as === "flow") flowEngine.add(f)
  if (as === "detour") detourEngine.add(f)
  if (as !== undefined) held.push(wrapped)
  return wrapped
}

export const layered: Engine = /*#__PURE__*/ withGroups(layeredFlat, true, "flow")
export const grid: Engine = /*#__PURE__*/ withGroups(gridFlat, true, "whole")
export const manual: Engine = /*#__PURE__*/ withGroups(manualFlat, true, "detour")
export const rail: Engine = /*#__PURE__*/ withGroups(railFlat, true, "builtin")
export const tree: Engine = /*#__PURE__*/ withGroups(treeFlat, true, "builtin")
export const radial: Engine = /*#__PURE__*/ withGroups(radialFlat, true, "builtin")
export const stress: Engine = /*#__PURE__*/ withGroups(stressFlat, true, "builtin")

const SETTLE: Layout.Spacing = { node: 24, rank: 48, edge: 12 }

export const settle = (
  graph: Graph,
  placed: Placed,
  engine: { readonly name: string; readonly honors: ReadonlyArray<Tag> },
  spacing: Layout.Spacing = SETTLE,
  maxUnits: number = Run.limits().maxUnits
): Placed & { readonly labels: Float64Array } => {
  const stub: Engine = { name: engine.name, honors: engine.honors, run: () => Run.done(placed) }
  const run = compose(stub, graph, spacing, at(graph), true)
  let left = Number.isFinite(maxUnits) && maxUnits > 0 ? Math.round(maxUnits) : Run.limits().maxUnits
  while (left > 0) {
    const before = run.units
    const composed = run.step(left)
    if (composed !== undefined) return said(composed)
    left -= Math.max(1, run.units - before)
  }
  return { ...placed, labels: new Float64Array(graph.edges.length * 2).fill(NaN) }
}

export const pick = (
  available: ReadonlyArray<Engine>,
  settings: Layout.Settings,
  fallback: Engine
): { readonly engine: Engine; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const [problems, names] = [new Array<Problem.Problem>(), available.map((e) => e.name)]
  const found = settings.engine === undefined ? fallback : available.find((e) => e.name === settings.engine)
  if (settings.engine !== undefined && found === undefined) {
    const msg = `no engine named ${settings.engine} is available; drawn with ${fallback.name}`
    problems.push(unknownEngine("/layout/engine", msg, names, fallback.name))
  }
  const engine = found ?? fallback
  ;(settings.rules ?? []).forEach((r, i) => {
    if (r._tag === "Group" && r.engine !== undefined && !names.includes(r.engine) && r.engine !== engine.name) {
      const msg = `no engine named ${r.engine} is available for group ${r.group}`
      problems.push(unknownEngine(`/layout/rules/${i}/engine`, msg, names, engine.name))
    }
    if (!engine.honors.includes(r._tag) && !ALWAYS.includes(r._tag)) {
      problems.push(unhonored(r, `/layout/rules/${i}`, engine, available))
    }
  })
  return { engine, problems }
}

export const best = (engines: ReadonlyArray<Engine>, score?: (placed: Placed) => number): Engine => ({
  name: `best(${engines.map((e) => e.name).join(",")})`,
  honors: (engines[0]?.honors ?? []).filter((t) => engines.every((e) => e.honors.includes(t))),
  run: (graph, spacing) =>
    engines.length === 0
      ? Run.done(P.empty(graph))
      : Run.best(engines.map((e) => e.run(graph, spacing)), score ?? ((p) => quality(graph, p).crossings))
})

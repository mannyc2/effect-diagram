/**
 * The composer's levels put back together: each level's placement moved into its group's box in its parent, rules
 * it did not meet said (or explained, when a later rule overrode them), lines routed round groups and their ends
 * fixed, and the whole moved to start at zero, but where a pin keeps its engine's frame. Plain.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { around, boxesAround, fixEnd, growGraph, outward, reroute } from "./detour.ts"
import { type Extent, grow, growBox } from "./geom.ts"
import { crosses, inset, type K, type Level, metaOf } from "./groups.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"
import * as R from "./rules.ts"

type Rule = Layout.Asked
type Graph = Layout.Graph
type Placed = Layout.Placed

const unmetAs = (k: K, l: Level, r: Rule): Problem.Problem | undefined => {
  const rules = k.graph.rules
  const i = rules.indexOf(r)
  const owns = (o: Rule, part: string, axis: "x" | "y") =>
    (P.isPin(o) && o.part === part && o[axis] !== undefined) ||
    (P.isAlign(o) && o.axis === axis && P.targetIds(o.targets).includes(part))
  const claims: Array<readonly [string, "x" | "y"]> = P.isPin(r)
    ? Array.flatMap(["x", "y"] as const, (a) => (r[a] === undefined ? [] : [[r.part, a] as const]))
    : P.isAlign(r)
    ? Array.map(P.targetIds(r.targets), (t) => [t, r.axis] as const)
    : []
  for (const [part, axis] of claims) {
    const later = Option.getOrUndefined(Array.findFirst(rules, (o, j) => j > i && owns(o, part, axis)))
    if (later !== undefined) {
      const msg = `a later ${later._tag} rule places ${part} on ${axis} too; the later wins`
      return Problem.make("clash", k.pointer(r), msg, { related: [k.pointer(later)] })
    }
  }
  if (!P.isPin(r)) return undefined
  const n = Option.getOrElse(Array.findFirstIndex(l.graph.nodes, (o) => o.id === r.part), () => -1)
  if (n < 0 || !metaOf(l.engine).flowOriented) return undefined
  const { sign, tb } = P.dirTransform(l.graph.direction)
  const asked = r[tb ? "y" : "x"]
  const d = P.v(tb ? l.placed.y : l.placed.x, n) - (asked ?? 0)
  if (asked === undefined || d * sign <= 0.5) return undefined
  const msg = `the pin puts ${r.part} before the lines into it; it is drawn ${Math.round(Math.abs(d))} px along`
  return Problem.make("pin-against-flow", k.pointer(r), msg)
}

const makeOut = (graph: Graph) => ({
  X: new Float64Array(graph.nodes.length),
  Y: new Float64Array(graph.nodes.length),
  G: new Float64Array(graph.groups.length * 4),
  routes: Array.map(graph.edges, () => P.NONE),
  labels: new Float64Array(graph.edges.length * 2).fill(NaN),
  unmet: Array.empty<Rule>(),
  said: new Set<Rule>()
})
type Out = ReturnType<typeof makeOut>

/**
 * Whether the drawing keeps the frame its engine placed it in: always for an engine that meets `Pin` exactly (the
 * manual engine), and for another that honours it when a rule pins one of the parts.
 */
const keepsFrame = (k: K): boolean =>
  k.engine.capabilities?.honours.has("Pin") === true ||
  (k.engine.honors.includes("Pin") && Array.some(k.graph.rules, (r) => P.isPin(r) && k.known(r.part)))

/** A level, and how far its own placement moves to where it lies in the drawing. */
interface Laid {
  readonly level: Level
  readonly dx: number
  readonly dy: number
}

/** The box a level's node takes in the drawing. */
const boxAt = ({ dx, dy, level: { graph, placed } }: Laid, i: number): Scene.Box => {
  const { height = 0, width = 0 } = graph.nodes[i] ?? {}
  return { x: P.v(placed.x, i) + dx - width / 2, y: P.v(placed.y, i) + dy - height / 2, width, height }
}

/** Where each level lies: the root first, and each before those in its groups' boxes. */
const levelsAt = (k: K, kept: boolean): ReadonlyArray<Laid> => {
  const from = (level: Level | undefined, ox: number, oy: number): ReadonlyArray<Laid> => {
    if (level === undefined) return []
    const fixed = level.id === "" && kept
    const laid = { level, dx: fixed ? 0 : ox - level.minX, dy: fixed ? 0 : oy - level.minY }
    const inner = Array.flatMap(Array.drop(level.graph.nodes, level.own), ({ id }, j) => {
      const b = k.graph.groups[k.groupIx.get(id) ?? 0]
      const { x, y } = boxAt(laid, level.own + j)
      return b === undefined ? [] : from(k.levels.get(id), x + b.padding, y + inset(b))
    })
    return [laid, ...inner]
  }
  return from(k.levels.get(""), 0, 0)
}

/** Says each rule a level did not meet, or why, and what its engine, or the solver in its stead, says of its own accord. */
const saySkipped = (k: K, level: Level, out: Out): void => {
  for (const r of new Set(Array.map(level.placed.unmet, (r) => k.origOf.get(r) ?? r))) {
    if (out.said.has(r)) continue
    out.said.add(r)
    const why = unmetAs(k, level, r)
    if (why === undefined) out.unmet.push(r)
    else k.problems.push(why)
  }
  // Once, though two levels say it.
  for (const q of level.placed.problems ?? []) {
    if (!Array.some(k.problems, (o) => o.code === q.code && o.at === q.at)) k.problems.push(q)
  }
}

const placeNodes = (k: K, laid: Laid, out: Out): void => {
  const { dx, dy, level: { graph, own, placed } } = laid
  Array.forEach(graph.nodes, (node, i) => {
    if (i < own) {
      const ni = k.nodeIx.get(node.id) ?? 0
      out.X[ni] = P.v(placed.x, i) + dx
      out.Y[ni] = P.v(placed.y, i) + dy
      return
    }
    const { height, width, x, y } = boxAt(laid, i)
    if (k.levels.has(node.id)) out.G.set([x, y, width, height], (k.groupIx.get(node.id) ?? 0) * 4)
  })
  if (k.recursive || placed.groups.length !== k.graph.groups.length * 4) return
  for (let i = 0; i < placed.groups.length; i++) {
    out.G[i] = P.v(placed.groups, i) + (i % 4 === 0 ? dx : i % 4 === 1 ? dy : 0)
  }
}

const placeLines = ({ dx, dy, level: { edges, engine, placed } }: Laid, out: Out): void => {
  const own = metaOf(engine).ownsRoutes
  Array.forEach(edges, (i, j) => {
    const r = placed.routes[j]
    if (r === undefined) return
    const moved = own ? r : new Float64Array(r)
    P.moveFlat(moved, dx, dy)
    out.routes[i] = moved
    const lx = placed.labels?.[j * 2] ?? NaN
    const ly = placed.labels?.[j * 2 + 1] ?? NaN
    if (Number.isFinite(lx + ly)) out.labels.set([lx + dx, ly + dy], i * 2)
  })
}

const assemble = (k: K, kept: boolean): Out => {
  const out = makeOut(k.graph)
  for (const laid of levelsAt(k, kept)) {
    saySkipped(k, laid.level, out)
    placeNodes(k, laid, out)
    placeLines(laid, out)
  }
  return out
}

/**
 * The whole moved to start at zero, unless it keeps its engine's frame (`keepsFrame`): a pin is in px from that
 * engine's origin, so nothing past the top or left edge (a box pinned there, a neighbour of one, a line's loop, a label)
 * moves what it placed; the placement says where it starts (`origin`). The drawing's frame takes what passes the edge
 * (`points.origin`), and so does a visual's (`visualGraph`).
 */
const normalise = (k: K, out: Out, kept: boolean): Placed & { readonly labels: Float64Array } => {
  const { G, X, Y, labels, routes } = out
  const ext: Extent = [0, 0, 0, 0]
  growGraph(ext, k.graph.nodes, X, Y, routes)
  for (let i = 0; i < k.graph.groups.length; i++) {
    const w = P.v(G, i * 4 + 2)
    if (w > 0) grow(ext, P.v(G, i * 4), P.v(G, i * 4 + 1), P.v(G, i * 4) + w, P.v(G, i * 4 + 1) + P.v(G, i * 4 + 3))
  }
  Array.forEach(k.graph.edges, (e, i) => {
    const lx = labels[i * 2] ?? NaN
    if (e.label !== undefined && !Number.isNaN(lx)) {
      growBox(ext, lx, P.v(labels, i * 2 + 1), e.label.width, e.label.height)
    }
  })
  const past = ext[0] < 0 || ext[1] < 0
  if (past && !kept) {
    const sx = -ext[0]
    const sy = -ext[1]
    P.moveFlat(X, sx, 0, 1)
    P.moveFlat(Y, sy, 0, 1)
    for (let i = 0; i < G.length; i += 4) {
      if (P.v(G, i + 2) > 0) {
        G[i] = P.v(G, i) + sx
        G[i + 1] = P.v(G, i + 1) + sy
      }
    }
    for (const r of routes) P.moveFlat(r, sx, sy)
    P.moveFlat(labels, sx, sy)
    ext[2] = ext[2] + sx
    ext[3] = ext[3] + sy
  }
  const origin = past && kept ? { origin: { x: ext[0], y: ext[1] } } : {}
  const unmet = Array.filter(out.unmet, (r) => r.pointer !== R.OWN)
  return { width: ext[2], height: ext[3], x: X, y: Y, routes, groups: G, unmet, labels, ...origin }
}

/**
 * The levels put together, lines routed round groups, and the whole moved to start at zero; with the problems. Each
 * line routed round the parts in its way says so to `sink` (`DetourStep`).
 */
export const finish = (k: K, sink?: Observe.Sink) => {
  const kept = keepsFrame(k)
  const out = assemble(k, kept)
  for (const r of k.graph.rules) if (crosses(k, r) && !out.unmet.includes(r)) out.unmet.push(r)
  if (k.graph.groups.length > 0) {
    if (k.recursive) {
      reroute(k, out, sink)
      outward(k, out)
    } else boxesAround(k, out)
    Array.forEach(k.graph.edges, (e, i) => {
      if ((out.routes[i]?.length ?? 0) < 8) return
      const lv = k.levelOfEdge[i]
      const stoodIn = (id: string) => k.groupIx.has(id) || (k.recursive && lv !== undefined && k.repAt(id, lv) !== id)
      if (stoodIn(e.from)) fixEnd(k, out, i, e.from, false)
      if (stoodIn(e.to)) fixEnd(k, out, i, e.to, true)
    })
  }
  if (!k.recursive && metaOf(k.engine).obstacleDetour) around(k, out, sink)
  return { placed: normalise(k, out, kept), problems: Array.filter(k.problems, (q) => q.at !== R.OWN) }
}

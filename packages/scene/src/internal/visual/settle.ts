/**
 * A `withRelations` scope settled: its relations' refs resolved inside it, their claims registered, the relations
 * (and the scope's anchored places) ordered and run in rounds, the scope's containers placed again after each, until
 * nothing moves; then each surround's frame drawn behind, in the order of the surrounds' ids, so that permuting
 * independent relations draws the same scene. Given a sink that takes `Observe.SOLVER`, each round is an `EngineRound`
 * of `visual/relations`: the farthest a relation moved a node (the residual), and the nodes the round moved.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as String from "effect/String"
import * as Ids from "../scene/ids.ts"
import { isAnchor } from "./anchors.ts"
import { arrange, claim, fail, regrow } from "./arrange.ts"
import {
  boxIn,
  type Env,
  type Laid,
  laid,
  type Laying,
  link,
  qualified,
  reach,
  type Relay,
  sides,
  tight
} from "./laid.ts"
import * as Leaf from "./leaf.ts"
import * as N from "./node.ts"
import * as Names from "./refs.ts"
import { isAlign, isAnyRelation, isDistribute, type Surround } from "./refs.ts"
import { alignOp, distributeOp, EPS, type Op, ordered, placeOp, ROUNDS } from "./relations.ts"
import type { AnchorExpr, BoxConstraints, Relation } from "./visualTypes.ts"

/** The nodes of a subtree, each after its children. */
const deepestFirst = (l: Laid, out: Array<Laid> = []): ReadonlyArray<Laid> => {
  for (const c of l.children) deepestFirst(c, out)
  out.push(l)
  return out
}

/** Every container of a subtree placed again from its children's sizes, the deepest first. */
const replace = function*(root: Laid, relay: Relay): Laying<void> {
  for (const l of deepestFirst(root)) {
    if (N.isBackdrop(l.node)) yield* regrow(l, relay)
    arrange(l)
  }
}

/** The nodes placed at an anchor in a scope: not in a nested scope, which settled its own. */
const placedIn = (scope: Laid): ReadonlyArray<readonly [Laid, AnchorExpr]> => {
  const out: Array<readonly [Laid, AnchorExpr]> = []
  const visit = (l: Laid) => {
    for (const c of l.children) {
      // Most nodes are placed nowhere: tested first, they skip the guard (through it alone, 2% of the paint loop).
      const at = c.node.at
      if (at !== undefined && isAnchor(at)) out.push([c, at])
      if (!N.isRelations(c.node)) visit(c)
    }
  }
  visit(scope)
  return out
}

const LOOSE: BoxConstraints = { minW: 0, maxW: Infinity, minH: 0, maxH: Infinity }

type Frame = readonly [Surround, ReadonlyArray<Laid>]

const union = (scope: Laid, nodes: ReadonlyArray<Laid>) => {
  const boxes = Array.map(nodes, (l) => boxIn(l, scope))
  return {
    x0: Array.reduce(boxes, Infinity, (m, b) => Number.min(m, b.x)),
    y0: Array.reduce(boxes, Infinity, (m, b) => Number.min(m, b.y)),
    x1: Array.reduce(boxes, -Infinity, (m, b) => Number.max(m, b.x + b.width)),
    y1: Array.reduce(boxes, -Infinity, (m, b) => Number.max(m, b.y + b.height))
  }
}

const labelOf = function*(r: Surround, id: string, scope: Laid, env: Env, relay: Relay): Laying<Laid | undefined> {
  const label = r.options.label
  if (label === undefined) return undefined
  if (typeof label !== "string") return yield* relay(N.nodeOf(label), LOOSE)
  const node = N.make<N.TextNode>({
    _tag: "Text",
    content: label,
    options: { size: "label", fill: "text2" }
  })
  return Leaf.text(node, LOOSE, { names: [], ownId: Ids.sub(id, "label"), prefix: scope.prefix }, env)
}

/** A surround's frame around its nodes, with its label in a band of its own above or below them. */
const frame = function*(scope: Laid, [r, nodes]: Frame, env: Env, relay: Relay): Laying<Laid> {
  const o = r.options
  const { x0, x1, y0, y1 } = union(scope, nodes)
  const s = sides(o.padding ?? 12)
  const id = qualified(scope.prefix, r.id)
  const label = yield* labelOf(r, id, scope, env, relay)
  const position = o.labelPosition ?? "topLeft"
  const band = label === undefined ? 0 : label.height + 4
  const [above, below] = position === "topLeft" || position === "top" ? [band, 0] : [0, band]
  const middle = position === "top" || position === "bottom"
  // As wide as its label at least: to the right of what it frames, or to both sides where the label is in the middle.
  const more = Math.max(0, (label?.width ?? 0) - (x1 - x0))
  const w = x1 - x0 + more + s.left + s.right
  const h = y1 - y0 + s.top + s.bottom + above + below
  const options = {
    ...o,
    radius: o.radius ?? env.look.metrics.radius.group,
    role: o.role ?? "group",
    ...(o.fill === undefined && o.stroke === undefined ? { stroke: "border" } : {})
  }
  const rectNode = N.make<N.RectNode>({ _tag: "Rect", options })
  const rect = Leaf.rect(rectNode, tight(w, h), { names: [], ownId: id, prefix: scope.prefix }, env.look)
  const out = laid(rectNode, {
    names: [],
    ownId: undefined,
    prefix: scope.prefix,
    width: w,
    height: h,
    children: [rect]
  })
  out.tracedAsFirst = true
  if (label !== undefined) {
    label.x = middle ? (w - label.width) / 2 : s.left
    label.y = above > 0 ? s.top / 2 : h - s.bottom / 2 - label.height
    out.children.push(label)
  }
  out.role = "extra"
  out.x = x0 - s.left - (middle ? more / 2 : 0)
  out.y = y0 - s.top - above
  return out
}

const byId: Order.Order<Frame> = /*#__PURE__*/ Order.mapInput(String.Order, (f: Frame) => f[0].id)

/**
 * The owner a relation claims as: its id, or for the second and later relations of a scope that share one (two given
 * no id on the same refs and axis make the same), its id and `#n`, so that their claims clash as two owners.
 */
const ownerOf = (seen: Map<string, number>, id: string): string => {
  const n = (seen.get(id) ?? 0) + 1
  seen.set(id, n)
  return n === 1 ? id : Ids.nth(id, n)
}

const opsOf = (scope: Laid, relations: ReadonlyArray<Relation>, idx: Names.Index) => {
  const ops: Array<Op> = []
  const frames: Array<Frame> = []
  const seen = new Map<string, number>()
  for (const r of relations) {
    if (!isAnyRelation(r)) return fail("SolverFailed", r.id, [], [r.id], `no relation "${r._tag}"`)
    const nodes = Array.map(r.refs, (ref) => Names.resolve(idx, scope.prefix, ref.id, r.id))
    if (isAlign(r)) ops.push(alignOp(scope, r, nodes, ops.length, ownerOf(seen, r.id)))
    else if (isDistribute(r)) ops.push(distributeOp(scope, r, nodes, ops.length, ownerOf(seen, r.id)))
    // A surround of nothing frames nothing: no frame, rather than one around the union of no boxes.
    else if (nodes.length > 0) frames.push([r, nodes])
  }
  for (const [l, at] of placedIn(scope)) ops.push(placeOp(scope, l, at, idx, ops.length))
  return { ops, frames }
}

/** The nodes the ops write, each once, and where each is in the scope's frame (`at`: its x and y, two numbers a node). */
interface Places {
  readonly nodes: ReadonlyArray<Laid>
  readonly at: ReadonlyArray<number>
}

/** Where the nodes the ops write are now. */
const placesOf = (order: ReadonlyArray<Op>, scope: Laid): Places => {
  const nodes = Array.fromIterable(new Set(Array.flatMap(order, (op) => Array.map(op.writes, (w) => w.node))))
  return {
    nodes,
    at: Array.flatMap(nodes, (l) => {
      const b = boxIn(l, scope)
      return [b.x, b.y]
    })
  }
}

/**
 * A round told as an `EngineRound`: the farthest a relation moved a node (a residual that is no number, as
 * `Number.MAX_VALUE`), and how many of the nodes the relations write ended the round `EPS` or more from where they began
 * it, the scope's containers having placed them again.
 */
const tellRound = (
  sink: Observe.Sink,
  scope: Laid,
  round: number,
  residual: number,
  before: Places
): void => {
  const moved = Array.reduce(before.nodes, 0, (n, l, i) => {
    const b = boxIn(l, scope)
    const far = Math.abs(b.x - (before.at[2 * i] ?? b.x)) >= EPS || Math.abs(b.y - (before.at[2 * i + 1] ?? b.y)) >= EPS
    return far ? n + 1 : n
  })
  const value = globalThis.Number.isFinite(residual) ? residual : globalThis.Number.MAX_VALUE
  sink.emit({ _tag: "EngineRound", engine: "visual/relations", phase: "settle", round, value, moved })
}

/**
 * Settles a scope's relations: resolves their refs, registers their claims, orders them, and runs them in rounds,
 * the scope's containers placed again after each, until nothing moves; then draws the surrounds' frames.
 */
export const settle = function*(
  scope: Laid,
  relations: ReadonlyArray<Relation>,
  env: Env,
  relay: Relay,
  given?: Observe.Sink
): Laying<void> {
  const sink = Observe.taking(given, Observe.SOLVER)
  link(scope)
  const { frames, ops } = opsOf(scope, relations, Names.index(scope, scope, false))
  for (const op of ops) for (const w of op.writes) claim(w.node, op.id, w.dimension)
  const order = ordered(ops)
  for (let round = 1; order.length > 0; round++) {
    const before = sink === undefined ? undefined : placesOf(order, scope)
    const moved = Array.reduce(order, 0, (m, op) => Number.max(m, op.run()))
    yield* replace(scope, relay)
    link(scope)
    if (sink !== undefined && before !== undefined) tellRound(sink, scope, round, moved, before)
    if (moved < EPS) break
    if (round >= ROUNDS) {
      fail(
        "NotConverged",
        Names.call(scope),
        [],
        Array.map(order, (op) => op.id),
        `still moving after ${ROUNDS} rounds`
      )
    }
  }
  // Drawn first, behind what they frame; numbered after it (`ids.ts`), so a surround renumbers nothing in the scope.
  const drawn: Array<Laid> = []
  for (const f of Array.sort(frames, byId)) drawn.push(yield* frame(scope, f, env, relay))
  scope.children.unshift(...drawn)
  normalize(scope)
  link(scope)
}

/**
 * A scope's children moved together so that nothing in them, at any depth, starts left of or above its origin (a
 * frame's padding and label reach out of what they surround; a node placed at a negative point in a canvas inside the
 * scope does too): relations hold under a translation, so the scope keeps them.
 */
const normalize = (scope: Laid): void => {
  const r = reach(scope)
  const minX = Number.min(0, r.x0)
  const minY = Number.min(0, r.y0)
  if (minX === 0 && minY === 0) return
  for (const c of scope.children) {
    c.x -= minX
    c.y -= minY
  }
}

/**
 * Stage 1's layout: constraints down, sizes up (as Flutter's `BoxConstraints`), each container placing its children
 * and owning their places, each `withRelations` scope settling its relations once its subtree is laid out. The walk is
 * plain code but where a custom layout's solve is an Effect: there it yields the solve and goes on with its result
 * (`Laying`), so a visual is walked once, whatever it holds.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Solver from "../../Solver.ts"
import { polyline } from "../scene/outline.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { arrange, claim, claimGrid, claimStack, claimZ, fail, ownerLabel, regrow } from "./arrange.ts"
import * as Cache from "./cache.ts"
import { behind, deflate, type Env, fit, type Laid, laid, type Laying, loosen, qualified, sides } from "./laid.ts"
import * as Leaf from "./leaf.ts"
import type * as N from "./node.ts"
import { nodeOf } from "./node.ts"
import { settle } from "./settle.ts"
import type { BoxConstraints, LayoutResult } from "./visualTypes.ts"

/** A custom layout's solve that was an Effect, and its result. */
interface Solved {
  readonly node: N.CustomNode
  readonly measured: ReadonlyMap<string, Solver.Size>
  readonly c: BoxConstraints
  readonly result: LayoutResult
}

/** What a layout runs with. */
export interface Ctx {
  readonly env: Env
  readonly prefix: string
  readonly cache: Cache.Store
  /** The Effects solved so far: a node laid out again alike (a backdrop grown back) is not solved again. */
  readonly solved: Array<Solved>
}

const isPoint = (u: unknown): u is { readonly x: number; readonly y: number } =>
  typeof u === "object" && u !== null && !("_tag" in u) && "x" in u && "y" in u

const whoOf = (node: N.Node, ctx: Ctx): Leaf.Named => {
  const names = Array.map(node.names, (n) => qualified(ctx.prefix, n))
  return { names, ownId: node.id === undefined ? names[0] : qualified(ctx.prefix, node.id), prefix: ctx.prefix }
}

const container = (node: N.Node, who: Leaf.Named, children: Array<Laid>, c: BoxConstraints): Laid => {
  const out = laid(node, { ...who, width: 0, height: 0, children, sealed: node._tag === "Local" })
  out.c = c
  return out
}

const tagged = (l: Laid, role: Laid["role"]): Laid => {
  l.role = role
  return l
}

const stackMax = (o: N.StackNode["options"], c: BoxConstraints): BoxConstraints => ({
  minW: 0,
  maxW: o.width ?? c.maxW,
  minH: 0,
  maxH: o.height ?? c.maxH
})

/** Nodes laid out one after another within the same constraints. */
const each = function*(nodes: ReadonlyArray<N.Node>, c: BoxConstraints, ctx: Ctx): Laying<Array<Laid>> {
  const out: Array<Laid> = []
  for (const n of nodes) out.push(isLeaf(n) ? layLeaf(n, c, ctx) : yield* lay(n, c, ctx))
  return out
}

const stack = function*(node: N.StackNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const within = stackMax(node.options, c)
  let kids = yield* each(node.children, within, ctx)
  if (node.options.align === "stretch") {
    const across = node._tag === "Row"
    const most = Array.reduce(kids, 0, (m, k) => Number.max(m, across ? k.height : k.width))
    const [w, h] = fit(c, across ? 0 : node.options.width ?? most, across ? node.options.height ?? most : 0)
    const given = across ? { ...within, minH: h, maxH: h } : { ...within, minW: w, maxW: w }
    kids = yield* each(node.children, given, ctx)
  }
  const out = container(node, who, kids, c)
  claimStack(out, node)
  return out
}

const grid = function*(node: N.GridNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const out = container(node, who, yield* each(node.children, loosen(c), ctx), c)
  claimGrid(out, node)
  return out
}

const zStack = function*(node: N.ZStackNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const out = container(node, who, yield* each(node.children, loosen(c), ctx), c)
  claimZ(out, node)
  return out
}

const canvas = function*(node: N.CanvasNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  return container(node, who, yield* each(node.children, loosen(stackMax(node.options, c)), ctx), c)
}

const pad = function*(node: N.PadNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const child = yield* lay(node.child, deflate(c, sides(node.padding)), ctx)
  const out = container(node, who, [child], c)
  claim(child, ownerLabel("pad", out), "left")
  claim(child, ownerLabel("pad", out), "top")
  return out
}

const backdrop = function*(node: N.BackdropNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const host = yield* lay(node.child, c, ctx)
  const [w, h] = fit(c, host.width, host.height)
  const within = behind(c, w, h)
  const back = tagged(yield* lay(node.backdrop, within, ctx), "backdrop")
  back.c = within
  const out = container(node, who, [back, host], c)
  out.shape = { _tag: "Like", index: 0 }
  const owner = ownerLabel("backdrop", out)
  for (const k of [host, back]) {
    claim(k, owner, "left")
    claim(k, owner, "top")
  }
  return out
}

const overlay = function*(node: N.OverlayNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const host = yield* lay(node.child, c, ctx)
  const tops = yield* each(node.overlays, loosen(c), ctx)
  return container(node, who, [host, ...Array.map(tops, (k) => tagged(k, "overlay"))], c)
}

const scoped = function*(
  node: N.QualifyNode | N.LocalNode,
  c: BoxConstraints,
  who: Leaf.Named,
  ctx: Ctx
): Laying<Laid> {
  const inner = node._tag === "Qualify" ? { ...ctx, prefix: qualified(ctx.prefix, node.prefix) } : ctx
  return container(node, who, [yield* lay(node.child, c, inner)], c)
}

const besideOf = function*(node: N.BesideNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const out = container(node, who, yield* each([node.self, node.that], loosen(c), ctx), c)
  for (const k of out.children) {
    claim(k, ownerLabel("beside", out), "centerX")
    claim(k, ownerLabel("beside", out), "centerY")
  }
  return out
}

const connector = function*(node: N.ConnectNode, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const label = node.label === undefined ? [] : [tagged(yield* lay(node.label, loosenAll, ctx), "label")]
  return laid(node, { ...who, width: 0, height: 0, children: label, link: node })
}

const callout = function*(node: N.CalloutNode, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const content = tagged(yield* lay(node.content, loosenAll, ctx), "content")
  return laid(node, { ...who, width: 0, height: 0, children: [content], link: node })
}

const loosenAll: BoxConstraints = { minW: 0, maxW: Infinity, minH: 0, maxH: Infinity }

/** Whether a solve's answer is a layout result. */
const isResult = (u: unknown): u is LayoutResult =>
  typeof u === "object" && u !== null && "size" in u && "positions" in u && u.positions instanceof Map

const isSolveEffect = (u: unknown): u is Effect.Effect<unknown, Solver.LayoutError> => Effect.isEffect(u)

/** Sizes measured alike. */
const sameSizes = (a: ReadonlyMap<string, Solver.Size>, b: ReadonlyMap<string, Solver.Size>): boolean =>
  Array.every(Array.fromIterable(a), ([id, size]) => Equal.equals(b.get(id), size))

/**
 * A custom layout's result: its solve's, waited for when that is an Effect. A solve that throws, fails with anything
 * but a `LayoutError`, or gives no result is a `SolverFailed`; one that dies is a defect.
 */
const solve = function*(
  node: N.CustomNode,
  measured: ReadonlyMap<string, Solver.Size>,
  c: BoxConstraints,
  ctx: Ctx
): Laying<LayoutResult> {
  const known = Array.findFirst(
    ctx.solved,
    (s) => s.node === node && Equal.equals(s.c, c) && sameSizes(measured, s.measured)
  )
  if (Option.isSome(known)) return known.value.result
  const owners = [`customLayout(${node.key})`]
  const failed = (detail: string) =>
    new Solver.LayoutError({ reason: "SolverFailed", node: node.key, dimensions: [], owners, detail })
  const failure = (e: unknown) => (Solver.isLayoutError(e) ? e : failed(Inspectable.toStringUnknown(e)))
  const own = Result.getOrThrow(Result.try({ try: () => node.solve(measured, c), catch: failure }))
  if (!isSolveEffect(own)) return isResult(own) ? own : fail("SolverFailed", node.key, [], owners, NO_RESULT)
  const result = yield* Effect.filterOrFail(Effect.mapError(own, failure), isResult, () => failed(NO_RESULT))
  ctx.solved.push({ node, measured, c, result })
  return result
}

const NO_RESULT = "solve gave no LayoutResult"

/** A custom layout: its children measured, placed where its solve says, its routes and extra marks under them. */
const custom = function*(node: N.CustomNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const kids = yield* each(Array.map(node.children, (k) => nodeOf(k.visual)), loosen(c), ctx)
  const measured = new Map(
    Array.map(node.children, (k, i) => [k.id, { width: kids[i]?.width ?? 0, height: kids[i]?.height ?? 0 }])
  )
  const result = yield* solve(node, measured, c, ctx)
  const owner = `customLayout(${node.key})`
  Array.forEach(node.children, (k, i) => {
    const child = kids[i]
    if (child === undefined) return
    const at = result.positions.get(k.id)
    if (at === undefined) {
      return fail("Unresolved", k.id, ["left", "top"], [owner], `the solve placed no child "${k.id}"`)
    }
    child.x = at.x
    child.y = at.y
    claim(child, owner, "left")
    claim(child, owner, "top")
  })
  const paint = { stroke: "edge", strokeWidth: ctx.env.look.metrics.stroke.edge, head: "arrow" }
  const routes = Array.map(
    Array.fromIterable(result.routes ?? new Map<string, ReadonlyArray<Scene.Point>>()),
    ([id, points]): Scene.Mark => ({ _tag: "Path", id, role: "edge", outline: polyline(points), paint })
  )
  const under = laid(node, {
    names: [],
    ownId: undefined,
    prefix: ctx.prefix,
    width: 0,
    height: 0,
    leaf: { _tag: "Marks", marks: [...(result.extraMarks ?? []), ...routes], groups: [], scope: true }
  })
  under.role = "backdrop"
  const out = container(node, who, [under, ...kids], c)
  const [w, h] = fit(c, result.size.width, result.size.height)
  out.width = w
  out.height = h
  return out
}

const relations = function*(node: N.RelationsNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> {
  const out = container(node, who, [yield* lay(node.child, c, ctx)], c)
  yield* settle(out, node.relations, ctx.env, (n, k) => lay(n, k, ctx), ctx.cache.sink)
  return out
}

/** The nodes that hold no others. */
type LeafNode = Extract<N.Node, { readonly _tag: typeof LEAVES[number] }>
type Container = Exclude<N.Node, LeafNode>
const LEAVES = [
  "Empty",
  "Rect",
  "Circle",
  "Ellipse",
  "Line",
  "Path",
  "Polygon",
  "Text",
  "Image",
  "Icon",
  "FromScene",
  "Marks"
] as const
const LEAF: ReadonlySet<string> = /*#__PURE__*/ new Set(LEAVES)
const isLeaf = (node: N.Node): node is LeafNode => LEAF.has(node._tag)

/** A leaf measured within constraints. */
const measureLeaf = (node: LeafNode, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laid => {
  const look = ctx.env.look
  switch (node._tag) {
    case "Rect":
      return Leaf.rect(node, c, who, look)
    case "Circle":
    case "Ellipse":
      return Leaf.ellipse(node, c, who, look)
    case "Line":
    case "Path":
    case "Polygon":
      return Leaf.path(node, c, who, look)
    case "Text":
      return Leaf.text(node, c, who, ctx.env)
    case "Image":
      return Leaf.image(node, c, who)
    case "Icon":
      return Leaf.icon(node, c, who)
    case "FromScene":
      return Leaf.scene(node, c, who)
    case "Marks":
      return Leaf.marks(node, c, who)
    case "Empty":
      return Leaf.empty(node, c, who)
  }
}

/** A container's children laid out, and what it claims of them. */
const contain = (node: Container, c: BoxConstraints, who: Leaf.Named, ctx: Ctx): Laying<Laid> => {
  switch (node._tag) {
    case "Row":
    case "Column":
      return stack(node, c, who, ctx)
    case "Grid":
      return grid(node, c, who, ctx)
    case "ZStack":
      return zStack(node, c, who, ctx)
    case "Canvas":
      return canvas(node, c, who, ctx)
    case "Custom":
      return custom(node, c, who, ctx)
    case "Connect":
      return connector(node, who, ctx)
    case "Callout":
      return callout(node, who, ctx)
    case "Pad":
      return pad(node, c, who, ctx)
    case "Backdrop":
      return backdrop(node, c, who, ctx)
    case "Overlay":
      return overlay(node, c, who, ctx)
    case "Relations":
      return relations(node, c, who, ctx)
    case "Qualify":
    case "Local":
      return scoped(node, c, who, ctx)
    case "Beside":
      return besideOf(node, c, who, ctx)
  }
}

/** A node laid out, put where it is placed (`place`) and kept. */
const settled = (out: Laid, node: N.Node, c: BoxConstraints, ctx: Ctx): Laid => {
  if (isPoint(node.at)) {
    out.x = node.at.x
    out.y = node.at.y
    claim(out, "place", "left")
    claim(out, "place", "top")
  }
  Cache.put(ctx.cache, node, c, ctx.prefix, out)
  return out
}

/** A leaf from the cache when it is kept there, else measured. */
const layLeaf = (node: LeafNode, c: BoxConstraints, ctx: Ctx): Laid => {
  const kept = Cache.get(ctx.cache, node, c, ctx.prefix)
  if (kept !== undefined) return kept
  const out = measureLeaf(node, c, whoOf(node, ctx), ctx)
  out.c = c
  return settled(out, node, c, ctx)
}

/** A node laid out within constraints: from the cache when it is kept there, else measured and placed. */
export const lay = function*(node: N.Node, c: BoxConstraints, ctx: Ctx): Laying<Laid> {
  if (isLeaf(node)) return layLeaf(node, c, ctx)
  const kept = Cache.get(ctx.cache, node, c, ctx.prefix)
  if (kept !== undefined) return kept
  const out = yield* contain(node, c, whoOf(node, ctx), ctx)
  out.c = c
  if (node._tag === "Backdrop") yield* regrow(out, (n, k) => lay(n, k, ctx))
  arrange(out)
  return settled(out, node, c, ctx)
}

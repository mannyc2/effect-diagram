/**
 * Stage 1 run whole: a layout pass over the visual, the root scope settled, ids given, links resolved and routed at
 * rest; the prepared visual made from it, with its scene at rest. A pass is pure and synchronous; an async custom
 * layout's solve makes it ask (`Solves.pending`), and the Effect driver answers and runs the pass again. Given a sink
 * (`CompileOptions.sink`), a pass tells its cache's answers, its relations' rounds and, once it gives a preparation, the
 * boxes it placed (`PassSnapshot`, stage `visual/prepare`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { isLayoutError, LayoutError as LayoutErrorClass } from "../../Solver.ts"
import type { LayoutError } from "../../Solver.ts"
import type * as Look from "../look/lookTypes.ts"
import { boxed, finite } from "../scene/outline.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { placed } from "../scene/space.ts"
import * as Anchors from "./anchors.ts"
import { fail } from "./arrange.ts"
import * as Cache from "./cache.ts"
import * as Emit from "./emit.ts"
import { name } from "./ids.ts"
import { boxIn, type Env, type Laid, link, reach, walk } from "./laid.ts"
import { lay, type Solve, type Solves } from "./layout.ts"
import { fontOf } from "./leaf.ts"
import { isNode, layoutChildren } from "./node.ts"
import type * as N from "./node.ts"
import * as Names from "./refs.ts"
import { route } from "./route.ts"
import { settle } from "./settle.ts"
import { type CompileOptions, PreparedTypeId, type PreparedVisual, type Ref } from "./visualTypes.ts"

/** A prepared visual as this package keeps it. */
export interface Prepared extends PreparedVisual, Emit.Prepared {
  readonly cache: Cache.Store
  readonly index: Names.Index
}

/**
 * Whether a node is a link (a connector, a callout) or inside one (its label, its content). The layout gives a link no
 * room and what it holds no place: each is put where its ends are as the scene is drawn, so the tree has no box for it.
 */
const inLink = (l: Laid): boolean => {
  for (let at: Laid | undefined = l; at !== undefined; at = at.parent) if (at.link !== undefined) return true
  return false
}

const Proto = {
  boxOf(this: Prepared, ref: Ref | string): Option.Option<Scene.Box> {
    if (typeof ref !== "string" && ref.select !== undefined) return Option.some(ref.select(this))
    const key = typeof ref === "string" ? ref : ref.id
    const named = Names.find(this.index, "", key)
    const l = named === undefined ? Names.find(this.index, "", `#${key}`) : named
    // No box for a link's name rather than an empty one at its overlay's corner: the scene has where it is drawn.
    return l === undefined || l === "ambiguous" || inLink(l) ? Option.none() : Option.some(boxIn(l, undefined))
  },
  toJSON(this: Prepared) {
    return { _id: "PreparedVisual", size: this.size, marks: this.scene.marks.length }
  },
  toString(this: Prepared) {
    return Inspectable.toStringUnknown(this.toJSON())
  },
  [Inspectable.NodeInspectSymbol](this: Prepared) {
    return this.toJSON()
  },
  // Two preparations are equal when they draw the same at rest, as two scenes standing as preparations are.
  [Equal.symbol](this: Prepared, that: unknown): boolean {
    return isPrepared(that) && Equal.equals(this.size, that.size) && Equal.equals(this.scene, that.scene)
  },
  [Hash.symbol](this: Prepared): number {
    return Hash.hash(this.scene)
  }
}

/** Whether a value is a prepared visual. */
export const isPrepared = (u: unknown): u is Prepared =>
  Predicate.hasProperty(u, PreparedTypeId) && u[PreparedTypeId] === PreparedTypeId && Predicate.hasProperty(u, "cache")

const sealedAbove = (l: Laid): Laid | undefined => {
  for (let p = l.parent; p !== undefined; p = p.parent) if (p.sealed) return p
  return undefined
}

const anchorsOf = (node: N.Node): ReadonlyArray<Ref> => {
  if (node._tag === "Connect") return [...Anchors.refsOf(node.from), ...Anchors.refsOf(node.to)]
  if (node._tag !== "Callout") return []
  const a = node.options.anchor
  return [...Anchors.refsOf(node.target), ...(a !== undefined && "_tag" in a ? Anchors.refsOf(a) : [])]
}

const LEAVES = /*#__PURE__*/ new Set(["Rect", "Ellipse", "Path", "Text", "Image", "Icon"])

/** Each link's nodes resolved as seen from where it is, and each connector routed at rest. */
const links = (root: Laid): void => {
  const indexes = new Map<Laid | undefined, Names.Index>()
  const found: Array<Laid> = []
  const obstacles: Array<Scene.Box> = []
  walk(root, (l) => {
    if (l.link !== undefined) found.push(l)
    if (LEAVES.has(l.leaf._tag)) obstacles.push(boxIn(l, undefined))
  })
  for (const l of found) {
    const seal = sealedAbove(l)
    const idx = indexes.get(seal) ?? Names.index(root, l, true)
    indexes.set(seal, idx)
    const owner = `${l.node._tag === "Connect" ? "connect" : "callout"}#${l.id}`
    l.targets = new Map(Array.map(anchorsOf(l.node), (ref) => [ref.id, Names.resolve(idx, l.prefix, ref.id, owner)]))
    if (l.node._tag !== "Connect") continue
    const targets = l.targets
    const lookup = (ref: Ref): Anchors.Target => {
      const t = targets.get(ref.id) ?? root
      return { box: boxIn(t, undefined), shape: Anchors.shapeOf(t) }
    }
    const ends = [Anchors.point(l.node.from, lookup, "box"), Anchors.point(l.node.to, lookup, "box")]
    const clear = Array.filter(
      obstacles,
      (b) =>
        !Array.some(
          ends,
          (p) =>
            Number.between(p.x, { minimum: b.x - 1, maximum: b.x + b.width + 1 }) &&
            Number.between(p.y, { minimum: b.y - 1, maximum: b.y + b.height + 1 })
        )
    )
    l.route = route(l.node.from, l.node.to, l.node.options, lookup, clear)
  }
}

/** The previous preparation's cache, when there is one. */
const previousOf = (options: CompileOptions | undefined): Cache.Store | undefined => {
  const p = options?.previous
  const prepared = p === undefined ? undefined : Option.isOption(p) ? Option.getOrUndefined(p) : p
  return isPrepared(prepared) ? prepared.cache : undefined
}

/** A prepared visual from a settled, named and linked tree. */
const make = (root: Laid, look: Look.Look, cache: Cache.Store, taken: ReadonlySet<string>): Prepared => {
  const width = root.width
  const height = root.height
  const out: Prepared = Object.assign(Object.create(Proto), {
    [PreparedTypeId]: PreparedTypeId,
    root,
    look,
    width,
    height,
    taken,
    size: { width, height },
    cache: Cache.kept(cache),
    index: Names.index(root, undefined, true),
    scene: Emit.evaluate({ root, look, width, height, taken }, {})
  })
  return out
}

/** The boxes of a scene's marks as drawn, each with its id and the part it draws; one with no finite box is left out. */
const boxesOf = (scene: Scene.Scene): Array<Observe.Box> =>
  Array.flatMap(placed(scene).marks, (m) => {
    const b = boxed(m)
    if (!finite(b)) return []
    const box = { id: m.id, x: b.x, y: b.y, w: b.width, h: b.height }
    return [m.part === undefined ? box : { ...box, part: m.part }]
  })

/**
 * One Stage-1 pass, the `n`th of the preparation (0 unless an async layout's answers made it run again): the prepared
 * visual, or `undefined` when an async solve it needs has no answer yet. `sink` (the options' unless given) is told
 * the cache's answers (its dropping of the last preparation's once, on the first pass) and the relations' rounds, and
 * the marks' boxes, as pass `n`, when it gives one. With `retain` false (a one-shot compile, whose preparation is
 * thrown away) and no previous, it keeps no subtree for a next.
 */
export const pass = (
  node: N.Node,
  options: CompileOptions | undefined,
  env: Env,
  metrics: unknown,
  solves: Solves,
  retain = true,
  sink: Observe.Sink | undefined = options?.sink,
  n = 0
): Prepared | undefined => {
  const cache = Cache.make([env.look, metrics], previousOf(options), retain, sink, n === 0)
  const ctx = { env, prefix: "", cache, solves }
  const c = { minW: 0, maxW: options?.width ?? Infinity, minH: 0, maxH: options?.height ?? Infinity }
  const root = lay(node, c, ctx)
  if (solves.pending.length > 0) return undefined
  link(root)
  if (node._tag !== "Relations") settle(root, [], env, (n, k) => lay(n, k, ctx), sink)
  // Settling moved what the root holds right of and below its origin; the scene's size now takes in all of it.
  const { x1, y1 } = reach(root)
  root.width = Number.max(root.width, x1)
  root.height = Number.max(root.height, y1)
  const taken = name(root)
  links(root)
  const out = make(root, env.look, cache, taken)
  if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
    sink.emit({ _tag: "PassSnapshot", stage: "visual/prepare", pass: n, boxes: boxesOf(out.scene) })
  }
  return out
}

export type { Solve }

/** Stage 1 still asking for async solves after every pass it may run. */
export const stillAsking = (node: N.Node): LayoutError =>
  new LayoutErrorClass({
    reason: "NotConverged",
    node: node._tag,
    dimensions: [],
    owners: [],
    detail: `custom layouts still asked for solves after ${PASSES} passes`
  })

/** How far a scene reaches from the centre of its size along a unit direction, by its marks' boxes. */
export const envelopeOf = (
  scene: Scene.Scene,
  size: { readonly width: number; readonly height: number },
  ux: number,
  uy: number
): number => {
  const cx = size.width / 2
  const cy = size.height / 2
  const corners = Array.flatMap(scene.marks, (m) => {
    const b = boxed(m)
    return finite(b)
      ? [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]] as const
      : []
  })
  if (corners.length === 0) return (Math.abs(ux) * size.width + Math.abs(uy) * size.height) / 2
  return Array.reduce(corners, -Infinity, (m, [x, y]) => Math.max(m, (x - cx) * ux + (y - cy) * uy))
}

/** The async solves a pass asked for, taken off the list. */
export const asked = (solves: Solves): ReadonlyArray<Solve> => solves.pending.splice(0)

/** A pass run where a `LayoutError` it fails with is a failure; anything else it throws is a defect. */
export const attempt = <A>(f: () => A): Result.Result<A, LayoutError> =>
  Result.try({
    try: f,
    catch: (e) => {
      if (isLayoutError(e)) return e
      throw e
    }
  })

/** Stage 1 run with no Effect: an async custom layout fails it with `SolverFailed`. `retain` as `pass` takes it. */
export const prepareSync = (
  node: N.Node,
  options: CompileOptions | undefined,
  env: Env,
  metrics: unknown,
  retain = true
): Result.Result<Prepared, LayoutError> =>
  attempt(() => {
    const solves: Solves = { known: [], pending: [] }
    const out = pass(node, options, env, metrics, solves, retain)
    const key = solves.pending[0]?.node.key ?? ""
    return out ??
      fail(
        "SolverFailed",
        key,
        [],
        [`customLayout(${key})`],
        "an async customLayout needs Visual.prepare or Visual.compile"
      )
  })

/** The most passes Stage 1 runs to answer async custom layouts nested in each other. */
export const PASSES = 64

const fontsIn = (node: N.Node, look: Look.Look, out: Array<Text.Font>): void => {
  if (node._tag === "Text") out.push(fontOf(node.options, look.metrics))
  if (node._tag === "Relations") {
    for (const r of node.relations) {
      const label = Predicate.hasProperty(r, "options") && Predicate.hasProperty(r.options, "label")
        ? r.options.label
        : undefined
      if (isNode(label)) fontsIn(label, look, out)
    }
  }
  for (const c of layoutChildren(node)) fontsIn(c, look, out)
}

/** The fonts a visual measures with: its texts', and the label step frames are labelled in. */
export const fontsOf = (node: N.Node, look: Look.Look): ReadonlyArray<Text.Font> => {
  const out: Array<Text.Font> = [fontOf({}, look.metrics), fontOf({ size: "label" }, look.metrics)]
  fontsIn(node, look, out)
  return Array.dedupe(out)
}

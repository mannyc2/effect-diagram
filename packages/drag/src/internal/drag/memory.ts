/**
 * A drag's memory, as tagged state machines with no illegal flag combinations: one leaf per discrete state, with its
 * target and status; each `vary`'s numbers and slope; the state shown. Also what the memory reads of a scene: each
 * part's main mark, and where a grab sits in it. Every number in px. Plain.
 */
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Choice, Frame, Grab, Spec } from "./dragTypes.ts"
import { fitsConstraint, type Node, nudged, type Params, type VaryNode } from "./nodes.ts"

export type { Grab } from "./dragTypes.ts"

type Point = Scene.Point
type Box = Scene.Box
type Mark = Scene.Mark

/** Every number in px. The pointer pays for a landed render: it is admitted over this much travel. */
export const ADMIT = 64

/** Target geometry of a discrete leaf: either a grabbed point (`Fixed`/`Switch`) or a mark bbox (`DropTarget`). */
export type LeafTarget =
  | { readonly _tag: "Point"; target: Point | undefined; eff: Point | undefined }
  | {
    readonly _tag: "Zone"
    readonly zone: string
    readonly zoneIn: "state" | "start"
    box: Box | undefined
    effBox: Box | undefined
  }

/** Lifecycle of a discrete leaf: replaces flat `check × next × scene × drawn` (24 combos -> 4 valid states). */
export type LeafStatus<M> =
  | { readonly _tag: "Pending" }
  | { readonly _tag: "Bad" }
  | { readonly _tag: "Checked"; readonly next: M }
  | { readonly _tag: "Drawn"; readonly scene: Scene.Scene | undefined; readonly next: M | undefined }

/** One discrete state of the spec, with what is known of its target. */
export interface Leaf<M> {
  readonly key: string
  readonly choice: Choice
  readonly geom: LeafTarget
  readonly follow: ((model: M) => Spec<M>) | undefined
  /** The part's key once the state is drawn (a line keyed by its ends changes key when an end moves). */
  readonly part: string
  /** Distance added to a state drawn with no guess, paid off by travel: it enters from far away. */
  penalty: number
  /** For `between`: how far the weight has faded in, 0 to 1. */
  fade: number
  /** Under a `between`, whose picture moves with every target: its targets only glide. */
  blended: boolean
  status: LeafStatus<M>
}

export const isDrawn = <M>(leaf: Leaf<M>): boolean => leaf.status._tag === "Drawn"

export const isBad = <M>(leaf: Leaf<M>): boolean => leaf.status._tag === "Bad"

export const leafScene = <M>(leaf: Leaf<M>): Scene.Scene | undefined =>
  leaf.status._tag === "Drawn" ? leaf.status.scene : undefined

/** A leaf's model, while it is kept: checked, or drawn and kept (a switch's, a chain's, a blend's by a join). */
export const leafModel = <M>(leaf: Leaf<M>): M | undefined =>
  leaf.status._tag === "Checked" || leaf.status._tag === "Drawn" ? leaf.status.next : undefined

export interface VaryMemory {
  readonly key: string
  readonly node: VaryNode
  params: Params
  /** The grabbed point's offset from `guess`, as the last landed render showed it. */
  offset: Point
  choice: Choice
  scene: Scene.Scene | undefined
  sceneParams: Params | undefined
  grab: Point | undefined
  wanted: Params | undefined
  /** With no `guess`: the grabbed point's slope per number (Broyden), through `anchor`, the last landed render. */
  slope: Array<Point | undefined>
  /** Bitmask per parameter axis of probe directions already tried (1 = `+step`, 2 = `-step`). */
  probed: Array<number>
  anchor: { readonly params: Params; readonly grab: Point } | undefined
}

/** The check a state passes before it may be shown: the next model, or undefined. */
export interface Check<M> {
  (model: M, patch: Patch.Patch): { readonly next: M } | undefined
}

export const CENTER_GRAB: Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/**
 * A `between`'s blend by the target's join (`Target.blend`): its newest state, which a drop lands on, the state whose
 * render waits, and the newest render landed, shown till the next lands (the marks mixed till the first does).
 */
export interface BlendMemory {
  choice: Choice | undefined
  wanted: Choice | undefined
  scene: Scene.Scene | undefined
}

/** How a target blends states by its join: the patch from `from` to the weighted models mixed. */
export type Blend<M> = (from: M, weighted: ReadonlyArray<readonly [M, number]>) => Patch.Patch

/** Mutually exclusive match output inside `Shown<M>`. */
export type Active<M> =
  | { readonly _tag: "Empty" }
  | { readonly _tag: "Leaf"; readonly leaf: Leaf<M> }
  | { readonly _tag: "Vary"; readonly vary: VaryMemory }
  | {
    readonly _tag: "Blended"
    /** The heaviest contributing leaf (drop target, where the target has no join). */
    readonly leaf: Leaf<M>
    readonly weights: ReadonlyArray<readonly [Leaf<M>, number]>
    /** The blend by the target's join, where it has one: drawn, and dropped on. */
    readonly blend: BlendMemory | undefined
  }

export const EMPTY_ACTIVE: Extract<Active<never>, { readonly _tag: "Empty" }> = { _tag: "Empty" }

export interface Memory<M> {
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: string
  readonly grab: Grab
  readonly root: Node<M>
  readonly leaves: Map<string, Leaf<M>>
  readonly list: Array<Leaf<M>>
  readonly varies: Map<string, VaryMemory>
  readonly winners: Map<string, number>
  readonly check: Check<M>
  readonly keep: number
  /** The spec goes on from its states (`withChaining`): every leaf keeps its model. */
  readonly chains: boolean
  /** The target's join, which a `between` blends its states by (`Target.blend`); absent, it mixes their marks. */
  readonly blend: Blend<M> | undefined
  /** Each `between`'s blend by the join, by its path in the spec. */
  readonly blends: Map<string, BlendMemory>
  /** The drop's patch so far, when a switch has moved the start. */
  readonly before: Patch.Patch
  readonly beforeKeys: ReadonlyArray<string>
  pointer: Point
  shown: Shown<M>
}

/** What a frame shows, before its scene is composed. */
export interface Shown<M> {
  readonly active: Active<M>
  readonly floating: boolean
  readonly snap?: number | undefined
  readonly during: ReadonlyArray<(scene: Scene.Scene, frame: Frame) => Scene.Scene>
  readonly onDrop: ReadonlyArray<(choice: Choice, model: M) => Choice>
  readonly chaining: boolean
  /** Which `whenFar` backgrounds are on, by path: part of the match, so adopting a target never flips one. */
  readonly far: string
}

export const emptyShown = <M>(): Shown<M> => ({
  active: EMPTY_ACTIVE,
  floating: false,
  during: [],
  onDrop: [],
  chaining: false,
  far: ""
})

export const isFinitePoint = (p: Point): boolean => globalThis.Number.isFinite(p.x) && globalThis.Number.isFinite(p.y)

// A step measures every state's gap: the square root is several times faster than Math.hypot, and pixels never
// overflow it.
export const hyp = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)

export const inBox = (b: Box, p: Point) =>
  Number.between(p.x, { minimum: b.x, maximum: b.x + b.width }) &&
  Number.between(p.y, { minimum: b.y, maximum: b.y + b.height })

export const boxOf = (m: Mark | undefined): Box | undefined => (m === undefined ? undefined : Scene.bounds([m]))

const applyMatrix = (p: Point, t: Scene.Matrix | undefined): Point =>
  t === undefined ? p : { x: t[0] * p.x + t[2] * p.y + t[4], y: t[1] * p.x + t[3] * p.y + t[5] }

const mainMarkCache = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, Mark>>()

const IDENTITY: Scene.Matrix = [1, 0, 0, 1, 0, 0]

/**
 * A mark where it is drawn, in the scene's space, as `Scene.hit` sees it: one inside a group with a map, posed, or
 * under a camera carries its whole map (`Scene.worldTransform`) as its transform, with no pose or group left to apply.
 * Any other mark is itself, so it reads as it always did.
 */
const placedMark = (scene: Scene.Scene, m: Mark): Mark => {
  if (m.group === undefined && m.pose === undefined && scene.camera === undefined) return m
  const world = Scene.worldTransform(scene, m)
  const own = m.transform ?? IDENTITY
  if (Array.every(world, (n, i) => n === own[i])) return m
  const { group: _group, pose: _pose, ...rest } = m
  return { ...rest, transform: world }
}

/**
 * Every part's main mark, cached per scene in the scene's order: each where it is drawn (`placedMark`), so a grab, a
 * state's target and a zone are in the pointer's space even inside a group with a map.
 */
export const mainMarks = (scene: Scene.Scene): Map<string, Mark> => {
  const cached = mainMarkCache.get(scene)
  if (cached !== undefined) return cached
  const out = new Map<string, Mark>()
  for (const m of scene.marks) {
    if (m.part === undefined) continue
    if (m.id === m.part || ((m.role === "node" || m.role === "series") && !out.has(m.part))) out.set(m.part, m)
  }
  for (const [part, m] of out) out.set(part, placedMark(scene, m))
  mainMarkCache.set(scene, out)
  return out
}

/** A part's main mark: the mark named as the part, else its first node or series mark (a commit's dot, a bar). */
export const mainMark = (scene: Scene.Scene, part: string): Mark | undefined => mainMarks(scene).get(part)

/** An outline's points, every contour's one after the other: its first is where it starts, its last where it ends. */
const pointsOf = (o: Scene.Outline): ReadonlyArray<number> =>
  o.contours.length === 1 ? (o.contours[0]?.points ?? []) : Array.flatMap(o.contours, (c) => c.points)

/** Where the grabbed point sits in a scene (applying `transform` on `Path` endpoints). */
export const grabIn = (scene: Scene.Scene, part: string, grab: Grab): Point | undefined => {
  const m = mainMark(scene, part)
  if (m === undefined) return undefined
  if (grab._tag === "End") {
    if (m._tag === "Path" && pointsOf(m.outline).length >= 2) {
      const p = pointsOf(m.outline)
      const i = grab.end === "from" ? 0 : p.length - 2
      return applyMatrix({ x: p[i] ?? 0, y: p[i + 1] ?? 0 }, m.transform)
    }
    const b = Scene.bounds([m])
    return { x: b.x + 0.5 * b.width, y: b.y + 0.5 * b.height }
  }
  const b = Scene.bounds([m])
  return { x: b.x + grab.u * b.width, y: b.y + grab.v * b.height }
}

/**
 * Where a press fell on a part: a line's end, when the part has ends (`ends`) and is drawn as an open line with
 * endpoints; else its box (a closed outline, such as a Sankey band, holds the shape for a value drag).
 */
export const grabOf = (scene: Scene.Scene, part: string, at: Point, ends = true): Grab => {
  const finite = globalThis.Number.isFinite(at.x) && globalThis.Number.isFinite(at.y)
  const m = mainMark(scene, part)
  if (
    m?._tag === "Path" && Array.every(m.outline.contours, (c) => !c.closed) && ends && pointsOf(m.outline).length >= 2
  ) {
    if (!finite) return { _tag: "End", end: "from" }
    const p = pointsOf(m.outline)
    const from = applyMatrix({ x: p[0] ?? 0, y: p[1] ?? 0 }, m.transform)
    const to = applyMatrix({ x: p[p.length - 2] ?? 0, y: p[p.length - 1] ?? 0 }, m.transform)
    return { _tag: "End", end: hyp(at, from) <= hyp(at, to) ? "from" : "to" }
  }
  const b = boxOf(m) ?? { x: finite ? at.x : 0, y: finite ? at.y : 0, width: 0, height: 0 }
  const rel = (
    d: number,
    size: number
  ) => (size <= 0 || !globalThis.Number.isFinite(d) ? 0.5 : Number.clamp(d / size, { minimum: 0, maximum: 1 }))
  return { _tag: "Body", u: rel(at.x - b.x, b.width), v: rel(at.y - b.y, b.height) }
}

/** The part's key after a patch: a line keyed `from->to` (with optional `#N` duplicate suffix) follows a moved end. */
// pattern-exception: PAT-04 — once per choice a press offers (bench: start-windows-ab.ts, a line's press over 2,000 presses, p50 1.155 through effect/String and Option, 1.011 native)
/* oxlint-disable effecttsgo/prefer-effect-string */
export const partAfter = (part: string, choice: Choice, grab?: Grab): string => {
  const op = choice.patch[0]
  if (choice.gesture !== "end" || op === undefined || op.op === "remove") return part
  // The end a line moves to is a part's key: a string, or a number written as one.
  const key = op.value
  if (typeof key !== "string" && typeof key !== "number") return part
  // The id after the collection's slash, without its duplicate suffix.
  const slash = part.indexOf("/")
  const id = part.slice(slash + 1).replace(/#\d+$/, "")
  const arrow = id.indexOf("->")
  if (arrow < 0) return part
  const isFrom = grab?._tag === "End" ? grab.end === "from" : op.path.endsWith("/from") || op.path.endsWith("/source")
  const prefix = part.slice(0, slash + 1)
  return isFrom ? `${prefix}${key}->${id.slice(arrow + 2)}` : `${prefix}${id.slice(0, arrow)}->${key}`
}
/* oxlint-enable effecttsgo/prefer-effect-string */

/** The nudge a slope is read off: `+step`, or `-step` where `+step` leaves the constraint (a point at its edge). */
export const reading = (node: VaryNode, i: number, tried = 0): Params | undefined => {
  if ((tried & 1) === 0) {
    const on = nudged(node, i, 1)
    if (fitsConstraint(node, on)) return on
  }
  if ((tried & 2) === 0) {
    const back = nudged(node, i, -1)
    if (fitsConstraint(node, back)) return back
  }
  return undefined
}

export const varyOf = (node: VaryNode, key: string, start: Point | undefined): VaryMemory => ({
  key,
  node,
  params: node.params,
  offset: { x: 0, y: 0 },
  choice: node.state(node.params),
  scene: undefined,
  sceneParams: undefined,
  grab: undefined,
  // With no guess the slope is read first: the state nudged along each number, one render each.
  wanted: node.guess === undefined ? (node.params.length > 0 ? reading(node, 0) : undefined) : node.params,
  slope: Array.map(node.params, () => undefined),
  probed: Array.map(node.params, () => 0),
  anchor: node.guess === undefined && start !== undefined ? { params: node.params, grab: start } : undefined
})

/**
 * The state a `between`'s weights blend to by the target's join: the patch from the start to the weighted models
 * mixed, keyed by its leaves and their weights to four places. It mixes by those weights, so a key names one state,
 * and a drop where the pointer pressed, on the start at full weight, is the start. Undefined with no join, or while a
 * model is let go.
 */
export const joinedChoice = <M>(
  m: Memory<M>,
  weights: ReadonlyArray<readonly [Leaf<M>, number]>
): Choice | undefined => {
  const shares = Array.map(weights, ([leaf, w]) => [leaf, Number.round(w, 4)] as const)
  const models = Array.flatMap(shares, ([leaf, w]) => {
    const next = leafModel(leaf)
    return next === undefined ? [] : [[next, w] as const]
  })
  if (m.blend === undefined || models.length !== weights.length) return undefined
  return {
    key: `between:${Array.join(Array.map(shares, ([leaf, w]) => `${leaf.key}@${w}`), "+")}`,
    gesture: "custom",
    label: Array.join(Array.map(shares, ([leaf, w]) => `${leaf.choice.label} ${Number.round(w * 100, 0)}%`), ", "),
    patch: m.blend(m.model, Array.filter(models, ([, w]) => w > 0)),
    layout: []
  }
}

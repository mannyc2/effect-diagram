/**
 * A drag's memory, as tagged state machines with no illegal flag combinations: one leaf per discrete state, with its
 * target and status; each `vary`'s numbers and slope; each `between`'s blend by its join; the state shown. Also what the
 * memory reads of a scene: each part's main mark, and where a grab sits in it. Every distance is in the scene's px
 * (the feel's screen px over the camera's zoom). Plain, and owned by the actor's fiber alone (`engine.ts`): nothing
 * else reads or writes it.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Choice, FeelConfig, Grab, Preview } from "./dragTypes.ts"
import type { Kernel } from "./kernel.ts"
import { fitsConstraint, type Join, type Keyed, nudged, type Params, type VaryNode, type WrittenNode } from "./nodes.ts"
import type { VarySolverShape } from "./services.ts"

type Point = Scene.Point
type Box = Scene.Box
type Mark = Scene.Mark

/**
 * The feel's distances in the scene's px (screen px over the camera's zoom): a landed render is admitted over `admit`
 * of travel, a state is sticky by `stickiness`, a `whenFar` background is `far` away, and a pointer within `jitter`
 * of where it was matched is hand tremor, admitted by time (`admitMs`) instead of by travel. A whole fade, or a whole
 * change of colour, counts as `fade`, the diagonal of the scene the drag was pressed on (spec 04's law 2).
 */
export interface FeelPx {
  /** Scene px per screen px: a spec's own distances (stickiness, `whenFar`'s gaps, a snap) are screen px times it. */
  readonly scale: number
  readonly admit: number
  readonly stickiness: number
  readonly far: number
  readonly jitter: number
  readonly admitMs: number
  readonly fade: number
}

/**
 * The feel in the scene's px at `zoom` screen px per scene px (1 where the zoom is not a number above 0), pressed on
 * `scene`.
 */
export const feelOf = (config: FeelConfig, zoom: number, scene: Scene.Scene): FeelPx => {
  const z = globalThis.Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  return {
    scale: 1 / z,
    admit: Units.value(config.admitPx) / z,
    stickiness: Units.value(config.stickinessPx) / z,
    far: Units.value(config.farPx) / z,
    jitter: Units.value(config.jitterPx) / z,
    admitMs: Math.max(1, Units.value(config.admitMs)),
    fade: Math.hypot(scene.width, scene.height)
  }
}

/** Target geometry of a discrete leaf: a grabbed point (`fixed`, a switch) or a part's zone (`dropTarget`, `zoneOf`). */
export type LeafTarget =
  | { readonly _tag: "Point"; target: Point | undefined; eff: Point | undefined }
  | {
    readonly _tag: "Zone"
    readonly zone: string
    readonly zoneIn: "state" | "start"
    /** The zone's box on the scene the drag started from: a shown zone holds the pointer over it too. */
    readonly startBox: Box | undefined
    box: Box | undefined
    effBox: Box | undefined
    /** Where the state's render draws the grabbed point: past its box, the zone reaches the pointer by its distance. */
    reach: Point | undefined
  }

/** A leaf's life: checked by the target, then drawn (its scene let go past `keep`, its model past a switch's need). */
export type LeafStatus<M> =
  | { readonly _tag: "Pending" }
  | { readonly _tag: "Bad" }
  | { readonly _tag: "Checked"; readonly next: M }
  | { readonly _tag: "Drawn"; readonly scene: Scene.Scene | undefined; readonly next: M | undefined }

/** One discrete state of the spec, with what is known of its target. */
export interface Leaf<M, A> {
  readonly key: string
  readonly choice: Choice<A>
  readonly geom: LeafTarget
  /** A switch's spec from its state, as written. */
  readonly follow: ((model: M) => WrittenNode<M, A>) | undefined
  /** The part's key once the state is drawn (a line keyed by its ends changes key when an end moves). */
  readonly part: string
  /** The state is the start's own, found when it is checked: a drop there puts the part back. */
  same: boolean
  /** Distance added to a state drawn with no guess, paid off by travel: it enters from far away. */
  penalty: number
  /** For `between`: how far the weight has faded in, 0 to 1. */
  fade: number
  /** Under a `between`, whose picture moves with every target: its targets only glide. */
  blended: boolean
  status: LeafStatus<M>
}

export const isDrawn = <M, A>(leaf: Leaf<M, A>): boolean => leaf.status._tag === "Drawn"

export const isBad = <M, A>(leaf: Leaf<M, A>): boolean => leaf.status._tag === "Bad"

export const leafScene = <M, A>(leaf: Leaf<M, A>): Scene.Scene | undefined =>
  leaf.status._tag === "Drawn" ? leaf.status.scene : undefined

/** A leaf's model, while it is kept: checked, or drawn and kept (a switch's, a chain's, a blend's by a join). */
export const leafModel = <M, A>(leaf: Leaf<M, A>): M | undefined =>
  leaf.status._tag === "Checked" || leaf.status._tag === "Drawn" ? leaf.status.next : undefined

/** A `vary` as the drag solves it: its numbers, and what the renders so far say of where its grabbed point sits. */
export interface VaryMemory<A> {
  /** The vary's own id, its place in the spec: its match id, whatever its numbers. */
  readonly id: string
  readonly node: VaryNode<Choice<A>>
  params: Params
  /** The grabbed point's offset from `guess`, as the last landed render showed it; till one lands, the start's scene. */
  offset: Point
  choice: Choice<A>
  scene: Scene.Scene | undefined
  sceneParams: Params | undefined
  grab: Point | undefined
  /**
   * How far the point the pointer holds (`heldAt`) lay from where the numbers put the grabbed point (`predict`) at the
   * last solve: nought, to the solve's tolerance, within the vary's reach; past it, what of the move the constraints
   * did not allow (drag-semantics §7), or the check where it kept the numbers. None while no such point is known.
   */
  miss: Point | undefined
  /**
   * Where the held part's grabbed point is drawn while that is off the pointer: on its way to where the numbers put it
   * (`miss`), past the reach, or back to the pointer, as far as the pointer pays (`glide.ts`'s `glideHeld`). None where
   * it is drawn on the pointer, and while the vary is not shown.
   */
  drawn: Point | undefined
  /**
   * The numbers the solve is in, where those shown (`params`) are on their way to them: a move that ended the minimum
   * of its miss it was in sends them on to another at the pace the pointer explains (solve.ts `paced`). None where
   * they are the numbers shown.
   */
  aim: Params | undefined
  /**
   * Where the pointer held the grabbed point at the last sample the vary was shown at, scene px: where its next move
   * sets out from, which paces the numbers shown. None while it is not shown; its next solve is a switch's first.
   */
  at: Point | undefined
  /**
   * What the pointer's rest pays at this sample toward the numbers shown, scene px, beyond what its move explains: by
   * time under tremor, as it pays a landing's fade (glide.ts `step`); none while it moves.
   */
  rest: number
  wanted: Params | undefined
  /** With no `guess`: the grabbed point's slope per number (Broyden), through `anchor`, the last landed render. */
  slope: Array<Point | undefined>
  /** Bitmask per number of the probes already tried (1 = `+step`, 2 = `-step`). */
  probed: Array<number>
  anchor: { readonly params: Params; readonly grab: Point } | undefined
}

/** The check a state passes before it may be shown: the next model, or undefined. */
export interface Check<M, A> {
  (model: M, action: A): { readonly next: M } | undefined
}

export const CENTER_GRAB: Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/**
 * A `between`'s blend by its join: its newest state, which a drop lands on, the state whose render waits, and the
 * newest render landed, shown till the next lands (the marks mixed till the first does), and the state it draws.
 */
export interface BlendMemory<A> {
  choice: Choice<A> | undefined
  wanted: Choice<A> | undefined
  scene: Scene.Scene | undefined
  sceneChoice: Choice<A> | undefined
}

/** One state a `between` weighs: a discrete leaf, or a `vary` solved first, at its solution's point. */
export type Member<M, A> =
  | { readonly _tag: "Leaf"; readonly leaf: Leaf<M, A> }
  | { readonly _tag: "Vary"; readonly vary: VaryMemory<A> }

/** What the match shows: nothing (the start), one leaf, a vary, or a `between`'s blend. */
export type Active<M, A> =
  | { readonly _tag: "Empty" }
  | { readonly _tag: "Leaf"; readonly leaf: Leaf<M, A> }
  | { readonly _tag: "Vary"; readonly vary: VaryMemory<A> }
  | {
    readonly _tag: "Blended"
    /** The between's own id: its match id, whatever its weights. */
    readonly id: string
    /** The heaviest member: what a drop lands on where the between has no join; none while no member weighs. */
    readonly heaviest: Member<M, A> | undefined
    /** The members' shares among themselves, summing to 1: what the join mixes and a drop lands by. */
    readonly weights: ReadonlyArray<readonly [Member<M, A>, number]>
    /** Every member drawn, whatever it weighs here: how far its marks move between them is its leverage. */
    readonly members: ReadonlyArray<Member<M, A>>
    /**
     * How much of the blend the members hold, out of 1: the rest is the start's scene, standing in for a member still
     * to land or still fading in.
     */
    readonly held: number
    /** The blend by the between's join, where it has one: drawn, and dropped on. */
    readonly blend: BlendMemory<A> | undefined
    /**
     * Whether every child is placed: a guess-less state is unplaced till its render lands, a nested between till each
     * of its own children is, and the weights stand for the members placed only (match.ts `unplaced`). After a rebase
     * the scene on screen stays till all are (`view.ts` blendedOf).
     */
    readonly placed: boolean
  }

export const EMPTY_ACTIVE: Extract<Active<never, never>, { readonly _tag: "Empty" }> = { _tag: "Empty" }

/** What a frame shows, before its scene is composed: the match, and the modifiers in force over it. */
export interface Shown<M, A> {
  readonly active: Active<M, A>
  readonly floating: boolean
  readonly snap?: number | undefined
  readonly during: ReadonlyArray<(scene: Scene.Scene, preview: Preview<A>) => Scene.Scene>
  readonly onDrop: ReadonlyArray<(choice: Choice<A>, model: M) => Choice<A>>
  readonly chaining: boolean
  /** Which `whenFar` backgrounds are on, by path: part of the match, so adopting a target never flips one. */
  readonly far: ReadonlySet<string>
  /** The least stickiness of the `closest`s whose pick changed in the match that made this, if any did. */
  readonly within?: number | undefined
}

export const emptyShown = <M, A>(): Shown<M, A> => ({
  active: EMPTY_ACTIVE,
  floating: false,
  during: [],
  onDrop: [],
  chaining: false,
  far: new Set()
})

/**
 * A scene as a frame showed it (before a rebase's reflow and the spec's `during`): the parts drawn with the held part
 * where the match placed it, a floating or varied part's, and where the pointer was.
 */
export interface OnScreen {
  readonly scene: Scene.Scene
  readonly follows: ReadonlyArray<string>
  readonly at: Point
  /**
   * Where it drew the held part's grabbed point, where that is off the pointer: past a vary's reach, where its numbers
   * put it, or on its way there (`VaryMemory.drawn`). None where it drew it on the pointer, the press's offset from it.
   */
  readonly off: Point | undefined
  /** The match it showed. */
  readonly matchId: string
}

/**
 * A render landed under the pointer, fading in over the scene that was on screen as the pointer pays (`glide.ts`),
 * whose parts drawn with the held part go on following it: `to` is the render the match draws, and the fade holds
 * while the match still draws it. It takes `span` whole fades, so no mark moves faster than a whole fade's pace.
 */
export interface Display {
  readonly from: OnScreen
  readonly to: Scene.Scene
  fade: number
  /**
   * How many whole fades the landing takes: 1, or the fastest a fade moves what one sees (`fadePace`) over the press's
   * scene's diagonal a fade, where a landing moves one faster than that (spec 04 law 2's "at least").
   */
  readonly span: number
}

export interface Memory<M, A> {
  /** The state the drag goes on from, and the scene it is drawn as: the press's, a switch's, a rebase's. */
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: string
  readonly grab: Grab
  /**
   * The pointer's offset from the grabbed point at the drag's press, kept through a switch and a rebase: a line pressed
   * along it holds its nearer end that far off, and a small mark pressed beside its box the box's nearest point. The
   * grabbed point is where the pointer holds it, that far from the pointer (`heldAt`), so a held part never jumps to
   * put it under the pointer.
   */
  readonly offset: Point
  readonly root: Keyed<M, A>
  readonly leaves: Map<string, Leaf<M, A>>
  readonly list: Array<Leaf<M, A>>
  /** Each `vary` by its id. */
  readonly varies: Map<string, VaryMemory<A>>
  /** Each `closest`'s and `custom`'s pick, by its path. */
  readonly winners: Map<string, number>
  /** Each `between`'s blend by its join, by its id. */
  readonly blends: Map<string, BlendMemory<A>>
  readonly check: Check<M, A>
  readonly keep: number
  /** The spec goes on from its states (`withChaining`): every leaf keeps its model. */
  readonly chains: boolean
  /** The drop's action so far, when a switch has moved the start; undefined till one has. */
  readonly before: A | undefined
  readonly beforeKeys: ReadonlyArray<string>
  /** Two actions in turn as one (`Target.chain`); absent, the later. */
  readonly chain: ((before: A, after: A) => A) | undefined
  /** The held part's key once an action is drawn (`Target.heldAfter`); absent, the part keeps its key. */
  readonly heldAfter: ((part: string, action: A, grab: Grab, state: M) => string) | undefined
  readonly feel: FeelPx
  readonly solver: VarySolverShape
  readonly kernel: Kernel
  /** Where the undrawn leaves' targets are known at the press, for picking the next render (`Scene.index`). */
  readonly targets: Scene.Scene
  /** The pointer the match last ran at, in the scene's space. */
  pointer: Point
  /** Where the pointer last moved past the jitter: a sample within `jitter` of it is tremor, but on a walk (`trail`). */
  anchor: Point
  /** The newest three samples before this one, oldest first: whether the pointer walks (glide.ts `walks`). */
  trail: Array<Point>
  /** The match's last change of id (`Switched`); undefined till it changes. */
  switched: Switched | undefined
  /** The last sample's time, ms, run on by the time the pointer rests with no sample (`glide.ts`'s `restTill`). */
  t: number
  /**
   * Whether a match has been made: a press's once the pointer leaves the tremor radius about it (no tremor sample makes
   * the first match), a switch's or a rebase's new start's at once.
   */
  matched: boolean
  shown: Shown<M, A>
  /** A landed render still fading in; undefined once it is in. */
  display: Display | undefined
  /**
   * The held part kept where an edit found it on screen (law 14(a)); undefined where no edit moved it, or once it is
   * home.
   */
  hold: Hold | undefined
}

/**
 * After a rebase whose edit moved the held part from under the pointer, how far from where the scene draws the part it
 * is drawn (`by`), so its grabbed point stays where it was on screen, under the pointer: the drag in hand keeps it,
 * whatever the edit does to it. It stays while the pointer rests; once the pointer moves past the jitter (`free`), it
 * glides home as the pointer pays, as a target glides to its render (`glide.ts`).
 */
export interface Hold {
  by: Point
  free: boolean
}

/**
 * A change of the match's id, whatever combinator made it: where the pointer held the grabbed point then (`heldAt`),
 * the id it changed from, and how far past it the match does not change back (`within`, the stickiness of the
 * `closest` whose pick changed, the feel's where none did): law 3's hold, `glide.ts`'s `step`.
 */
export interface Switched {
  readonly at: Point
  readonly from: string
  readonly within: number
}

export const isFinitePoint = (p: Point): boolean => globalThis.Number.isFinite(p.x) && globalThis.Number.isFinite(p.y)

/**
 * Where the pointer at `p` holds the grabbed point: `p` less the press's offset from it (`offset`). Every state's
 * target is a grabbed point, so whatever reads where the grabbed point is or should be reads it here, as
 * `Drag.targetOf` answers: the match, a snap, the renders' order, a vary's solve, where a floating or varied part is
 * drawn.
 */
export const heldAt = <M, A>(m: Memory<M, A>, p: Point = m.pointer): Point => ({
  x: p.x - m.offset.x,
  y: p.y - m.offset.y
})

// A step measures every state's gap: the square root is several times faster than Math.hypot, and pixels never
// overflow it.
export const hyp = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)

/** Whether some points all lie within `r` of each other. */
export const huddled = (points: ReadonlyArray<Point>, r: number): boolean =>
  Array.every(points, (p, i) => Array.every(points.slice(i + 1), (q) => hyp(p, q) < r))

export const inBox = (b: Box, p: Point): boolean =>
  Number.between(p.x, { minimum: b.x, maximum: b.x + b.width }) &&
  Number.between(p.y, { minimum: b.y, maximum: b.y + b.height })

/** The smallest box holding both, either absent. */
export const union = (a: Box | undefined, b: Box | undefined): Box | undefined => {
  if (a === undefined || b === undefined) return a ?? b
  const [x0, y0] = [Math.min(a.x, b.x), Math.min(a.y, b.y)]
  const [x1, y1] = [Math.max(a.x + a.width, b.x + b.width), Math.max(a.y + a.height, b.y + b.height)]
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** A box grown by `d` on every side. */
export const inflate = (b: Box, d: number): Box => ({
  x: b.x - d,
  y: b.y - d,
  width: b.width + 2 * d,
  height: b.height + 2 * d
})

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
export const placedMark = (scene: Scene.Scene, m: Mark): Mark => {
  if (m.group === undefined && m.pose === undefined && scene.camera === undefined) return m
  const world = Scene.worldTransform(scene, m)
  const own = m.transform ?? IDENTITY
  if (Array.every(world, (n, i) => n === own[i])) return m
  const { group: _group, pose: _pose, ...rest } = m
  return { ...rest, transform: world }
}

/**
 * Every part's main mark, cached per scene in the scene's order: the mark named as the part, else its first node or
 * series mark (a commit's dot, a bar), each where it is drawn (`placedMark`), so a grab, a state's target and a zone
 * are in the pointer's space even inside a group with a map.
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

/** A part's main mark (`mainMarks`). */
export const mainMark = (scene: Scene.Scene, part: string): Mark | undefined => mainMarks(scene).get(part)

const zoneCache = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, Box>>()

/**
 * Every part's zone, cached per scene: the box round every mark that draws the part or shows it (`Scene.ofPart`), each
 * where it is drawn (`placedMark`). A Kanban column's is its lane with its heading; a Cynefin domain, which has no main
 * mark, has its region's with its words.
 */
const zones = (scene: Scene.Scene): Map<string, Box> => {
  const cached = zoneCache.get(scene)
  if (cached !== undefined) return cached
  const marks = new Map<string, Array<Mark>>()
  for (const m of scene.marks) {
    for (const part of [m.part, ...(m.parts ?? [])]) {
      if (part === undefined) continue
      const drawn = marks.get(part)
      if (drawn === undefined) marks.set(part, [placedMark(scene, m)])
      else drawn.push(placedMark(scene, m))
    }
  }
  const out = new Map<string, Box>()
  for (const [part, drawn] of marks) out.set(part, Scene.bounds(drawn))
  zoneCache.set(scene, out)
  return out
}

/** Where a scene draws a part, its body as well as its main mark (`zones`): none where no mark draws it. */
export const zoneOf = (scene: Scene.Scene, part: string): Box | undefined => zones(scene).get(part)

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
 * A line's end zone, CSS px from the end: half the board's least target (24 px across, WCAG 2.5.8), the plate the
 * board reads a press beside a line within. Read in the scene's px at its fit, the camera's zoom aside, so the engine
 * and the catalog, which knows no camera, read a press alike (D7).
 */
const END_ZONE = 12

/**
 * Where a press fell on a part: a line's end, when the part has ends (`ends`) and is drawn as an open line with
 * endpoints: the nearer, where the press is within its zone (`END_ZONE`) or the line has no body a press moves
 * (`body`, a sequence's message has: its place among the steps); else its box (a line pressed past both ends' zones,
 * a part with no ends, a closed outline, such as a Sankey band, which holds the shape for a value drag).
 */
export const grabOf = (scene: Scene.Scene, part: string, at: Point, ends = true, body = false): Grab => {
  const finite = isFinitePoint(at)
  const m = mainMark(scene, part)
  if (
    m?._tag === "Path" && Array.every(m.outline.contours, (c) => !c.closed) && ends && pointsOf(m.outline).length >= 2
  ) {
    if (!finite) return { _tag: "End", end: "from" }
    const p = pointsOf(m.outline)
    const from = hyp(at, applyMatrix({ x: p[0] ?? 0, y: p[1] ?? 0 }, m.transform))
    const to = hyp(at, applyMatrix({ x: p[p.length - 2] ?? 0, y: p[p.length - 1] ?? 0 }, m.transform))
    if (!body || Math.min(from, to) <= END_ZONE / (scene.fit.scale || 1)) {
      return { _tag: "End", end: from <= to ? "from" : "to" }
    }
  }
  const b = boxOf(m) ?? { x: finite ? at.x : 0, y: finite ? at.y : 0, width: 0, height: 0 }
  const rel = (d: number, size: number) =>
    size <= 0 || !globalThis.Number.isFinite(d) ? 0.5 : Number.clamp(d / size, { minimum: 0, maximum: 1 })
  return { _tag: "Body", u: rel(at.x - b.x, b.width), v: rel(at.y - b.y, b.height) }
}

/** The held part's key once a state is drawn: the target's word for it (a line keyed by its ends follows a moved end). */
export const partAfter = <M, A>(m: Memory<M, A>, part: string, choice: Choice<A>, grab?: Grab): string =>
  m.heldAfter === undefined ? part : m.heldAfter(part, choice.action, grab ?? m.grab, m.model)

/** The nudge a slope is read off: `+step`, or `-step` where `+step` leaves the constraint (a point at its edge). */
export const reading = <L>(node: VaryNode<L>, i: number, tried = 0): Params | undefined => {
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

/**
 * The grabbed point's offset from a vary's guess at its start numbers, where the start's scene draws it (`start`): what
 * its first render there shows (land.ts `calibrate`), known before it lands, so a solve made at once (a switch's)
 * keeps the grab under the pointer. Nought with no guess or no grabbed point drawn.
 */
const startOffset = <A>(node: VaryNode<Choice<A>>, start: Point | undefined): Point => {
  const at = start === undefined ? undefined : node.guess?.(node.params)
  return start === undefined || at === undefined ? { x: 0, y: 0 } : { x: start.x - at.x, y: start.y - at.y }
}

export const varyOf = <A>(node: VaryNode<Choice<A>>, start: Point | undefined): VaryMemory<A> => ({
  id: node.id,
  node,
  params: node.params,
  offset: startOffset(node, start),
  choice: node.state(node.params),
  scene: undefined,
  sceneParams: undefined,
  grab: undefined,
  miss: undefined,
  drawn: undefined,
  aim: undefined,
  at: undefined,
  rest: 0,
  // With no guess the slope is read first: the state nudged along each number, one render each.
  wanted: node.guess === undefined ? (node.params.length > 0 ? reading(node, 0) : undefined) : node.params,
  slope: Array.map(node.params, () => undefined),
  probed: Array.map(node.params, () => 0),
  anchor: node.guess === undefined && start !== undefined ? { params: node.params, grab: start } : undefined
})

/** A member's action, as a blend weighs it. */
export const memberAction = <M, A>(m: Member<M, A>): A =>
  m._tag === "Leaf" ? m.leaf.choice.action : m.vary.choice.action

/**
 * The state a `between`'s weights blend to by its join: the action from the start to the weighted members' models
 * mixed, keyed by the between and its members' weights to four places (a drop's own key, never a match id). Undefined
 * while a member's model is not known.
 */
export const joinedChoice = <M, A>(
  m: Memory<M, A>,
  id: string,
  join: Join<M, A>,
  weights: ReadonlyArray<readonly [Member<M, A>, number]>
): Choice<A> | undefined => {
  const shares = Array.map(weights, ([member, w]) => [member, Number.round(w, 4)] as const)
  const models = Array.flatMap(shares, ([member, w]) => {
    const next = member._tag === "Leaf"
      ? leafModel(member.leaf)
      : m.check(m.model, member.vary.choice.action)?.next
    return next === undefined ? [] : [[next, w] as const]
  })
  if (models.length !== weights.length) return undefined
  const named = (member: Member<M, A>) => member._tag === "Leaf" ? member.leaf.key : member.vary.id
  const worded = (member: Member<M, A>) => member._tag === "Leaf" ? member.leaf.choice.label : member.vary.choice.label
  return {
    key: `${id}@${Array.join(Array.map(shares, ([member, w]) => `${named(member)}:${w}`), "+")}`,
    label: Array.join(Array.map(shares, ([member, w]) => `${worded(member)} ${Number.round(w * 100, 0)}%`), ", "),
    action: join(m.model, Array.filter(models, ([, w]) => w > 0))
  }
}

/**
 * What a drag shows on a frame: the shown state's render or a blend (by the between's join, drawn, where it has one;
 * else the members' marks mixed), a floating part on the pointer as it was pressed, what a drop there does and the
 * match's id. Also where the keyboard goes next, as a snapshot a session reads without the actor. Plain.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Iterable from "effect/Iterable"
import * as Option from "effect/Option"
import { onSegment } from "./between.ts"
import type { Choice, Preview } from "./dragTypes.ts"
import { missedAt, snappedOf } from "./glide.ts"
import { activeLeaf, heaviestOf, matchIdOf } from "./match.ts"
import {
  type Active,
  type Display,
  grabIn,
  heldAt,
  hyp,
  isDrawn,
  type Leaf,
  leafScene,
  type Member,
  type Memory,
  type OnScreen,
  partAfter,
  type VaryMemory
} from "./memory.ts"
import { fitsConstraint, nudged } from "./nodes.ts"
import { fadePace, rendersMove, seenMoves, unseen } from "./seen.ts"
import { predict, sameNumbers } from "./solve.ts"

type Point = Scene.Point
type Mark = Scene.Mark

/** The viewport `StartOptions.camera` is read through: the camera's point shows at the screen's origin. */
const VIEW = { width: 0, height: 0 }

/** Where a scene point shows on the screen through a camera. */
export const toScreen = (camera: Camera.Camera, p: Point): Point => Camera.project(camera, VIEW, p)

/** The scene point that shows at a screen point; the screen point itself where the camera's zoom is no number above 0. */
export const toScene = (camera: Camera.Camera, p: Point): Point =>
  Option.getOrElse(Camera.unproject(camera, VIEW, p), () => p)

/** A delta taken back through a map's turn and scale; none where the map flattens it. */
const unmapped = (m: Scene.Matrix, d: Point): Point | undefined => {
  const det = m[0] * m[3] - m[1] * m[2]
  return Math.abs(det) > 1e-12 ? { x: (m[3] * d.x - m[2] * d.y) / det, y: (m[0] * d.y - m[1] * d.x) / det } : undefined
}

/** A scene with no camera: where a mark's own maps are read alone. */
const BARE = /*#__PURE__*/ Scene.empty(0, 0)

/**
 * A mark moved so it is drawn `d` further on in the scene's space. `Scene.move` moves its own points (or its
 * transform's place), which its groups' maps and the scene's camera then turn and scale, so `d` is taken back through
 * them first; a pose about its own box moves with the mark, and one about a fixed point turns the move too. Where a map
 * flattens the mark, no move draws it elsewhere, and it stays.
 */
const movedBy = (scene: Scene.Scene, mk: Mark, d: Point): Mark => {
  const fixed = mk.pose?.origin !== undefined && typeof mk.pose.origin === "object" && "x" in mk.pose.origin
  if (mk.group === undefined && scene.camera === undefined && !fixed) return Scene.move(mk, d)
  const outer = unmapped(Scene.worldTransform(scene, { ...mk, transform: undefined, pose: undefined }), d)
  const own = outer === undefined || !fixed
    ? outer
    : unmapped(Scene.worldTransform(BARE, { ...mk, group: undefined, transform: undefined }), outer)
  return own === undefined ? mk : Scene.move(mk, own)
}

/** Moves some parts' marks (their labels and heads too) so each is drawn a delta further on (`movedBy`). */
const shift = (scene: Scene.Scene, parts: ReadonlyArray<string>, d: Point): Scene.Scene =>
  (d.x === 0 && d.y === 0) || parts.length === 0
    ? scene
    : {
      ...scene,
      marks: Array.map(
        scene.marks,
        (mk) => (mk.part !== undefined && parts.includes(mk.part) ? movedBy(scene, mk, d) : mk)
      )
    }

/**
 * Some parts' marks drawn after every other mark, each kept in its order: a drawing paints its marks in the scene's
 * order, so a part on the pointer shows over the state behind it (`Drag.withFloating`).
 */
const overAll = (scene: Scene.Scene, parts: ReadonlyArray<string>): Scene.Scene => {
  // One pass a frame: every frame of a floating or varied part is drawn through here.
  const marks: Array<Mark> = []
  const over: Array<Mark> = []
  for (const mk of scene.marks) (mk.part !== undefined && parts.includes(mk.part) ? over : marks).push(mk)
  if (over.length === 0) return scene
  for (const mk of over) marks.push(mk)
  return { ...scene, marks }
}

/**
 * A blend of scenes by weight (`Morph.blend`), marks matched by id over the union of the states: a mark one state
 * lacks fades by its weight instead of popping at a crossover; geometry, transforms and written colours blend.
 */
export const blend = (weights: ReadonlyArray<readonly [Scene.Scene, number]>): Scene.Scene | undefined => {
  const heaviest = heaviestOf(weights)
  if (heaviest === undefined || weights.length === 1) return heaviest?.[0]
  return Morph.blend(Array.map(weights, ([s]) => s), Array.map(weights, ([, w]) => w), { match: "id" })
}

const memberScene = <M, A>(member: Member<M, A>): Scene.Scene | undefined =>
  member._tag === "Leaf" ? leafScene(member.leaf) : member.vary.scene

/** A member's own state; undefined is the start. */
const memberChoice = <M, A>(member: Member<M, A>): Choice<A> | undefined =>
  member._tag === "Vary" ? member.vary.choice : member.leaf.same ? undefined : member.leaf.choice

/** The state a drop on the shown match lands on: a vary's newest, a blend's by its join, else the leaf's. */
const landsOn = <M, A>(a: Active<M, A>): Choice<A> | undefined => {
  switch (a._tag) {
    case "Vary":
      return a.vary.choice
    case "Blended":
      return a.blend?.choice ?? (a.heaviest === undefined ? undefined : memberChoice(a.heaviest))
    case "Leaf":
      return a.leaf.same ? undefined : a.leaf.choice
    case "Empty":
      return undefined
    default:
      return a satisfies never
  }
}

/** A state with the start a switch moved folded in; undefined is the start. */
export const fromStart = <M, A>(m: Memory<M, A>, own: Choice<A> | undefined): Choice<A> | undefined => {
  const before = m.before
  if (before === undefined) return own
  if (own === undefined) return { key: Array.join(m.beforeKeys, ">"), label: "", action: before }
  const action = m.chain === undefined ? own.action : m.chain(before, own.action)
  return { ...own, key: Array.join([...m.beforeKeys, own.key], ">"), action }
}

/** The scene the match draws, the part held in it, and whether it stands in for a render still to land. */
interface Drawn {
  readonly scene: Scene.Scene
  readonly part: string
  readonly standIn: boolean
}

/**
 * The scene a frame shows before the spec's `during`, the part held in it, and whether it stands in for a render
 * still to land (the start's scene, or the scene a rebase keeps on screen: `kept`); the parts drawn with the held part
 * where the match places it (`OnScreen`), a floating or varied part's, and those of the scene a render landing fades in
 * over; where the match places the held part's grabbed point, where it places it (`heldPointOf`); and where the frame
 * draws it off the pointer (`OnScreen.off`).
 */
export interface Framed extends Drawn {
  readonly follows: ReadonlyArray<string>
  readonly held: Point | undefined
  readonly off: Point | undefined
}

/** The render the match draws whole, where it draws one: the shown leaf's, a vary's newest, a blend's by its join. */
export const drawnRender = <M, A>(m: Memory<M, A>): Scene.Scene | undefined => {
  const a = m.shown.active
  switch (a._tag) {
    case "Leaf":
      return leafScene(a.leaf)
    case "Vary":
      return a.vary.scene
    case "Blended":
      return a.blend?.scene
    case "Empty":
      return undefined
    default:
      return a satisfies never
  }
}

/**
 * A between's blend as drawn: with a join, by its render once one has landed, the start's scene (`standIn`) till then,
 * as for a shown state (the members' marks mixed are not the join's picture, and its first render fades in over the
 * scene on screen); with none, the members' marks mixed by their weights, the start's holding what they do not. After a
 * rebase the scene on screen (`standIn`) stays till every member is placed (a guess-less one by its fresh render) and
 * faded in, the members holding the whole blend (`held`), and the blend is drawn as it stands: by the join's render of
 * the newest weights, or with no join by the members' renders whole (each landed). Never over the start's scene, as a
 * shown state is not, nor by a join's render of weights since left, nor by one of weights that leave out a member yet
 * to fade in.
 */
const blendedOf = <M, A>(
  m: Memory<M, A>,
  a: Extract<Active<M, A>, { readonly _tag: "Blended" }>,
  kept: Scene.Scene | undefined,
  standIn: Drawn
): Drawn => {
  const scenes = Array.flatMap(a.weights, ([member, w]) => {
    const sc = memberScene(member)
    return sc === undefined ? [] : [[sc, w * a.held] as const]
  })
  const own = a.held >= 1 && (a.blend === undefined
    ? scenes.length === a.weights.length
    : a.blend.scene !== undefined && a.blend.sceneChoice === a.blend.choice)
  if (kept !== undefined && !(a.placed && own)) return standIn
  const scene = a.blend === undefined
    ? blend(a.held < 1 ? [...scenes, [m.scene, 1 - a.held] as const] : scenes)
    : a.blend.scene
  const first = a.weights[0]?.[0]
  const part = first === undefined
    ? m.part
    : first._tag === "Leaf"
    ? first.leaf.part
    : partAfter(m, m.part, first.vary.choice)
  return scene === undefined ? standIn : { scene, part, standIn: false }
}

/** The scene the match shows and the part held in it: the start's (or `kept`) until a render lands. */
const sceneOf = <M, A>(m: Memory<M, A>, kept: Scene.Scene | undefined): Drawn => {
  const standIn: Drawn = { scene: kept ?? m.scene, part: m.part, standIn: true }
  const a = m.shown.active
  switch (a._tag) {
    case "Blended":
      return blendedOf(m, a, kept, standIn)
    case "Leaf": {
      const sc = leafScene(a.leaf)
      return sc === undefined ? standIn : { scene: sc, part: a.leaf.part, standIn: false }
    }
    case "Vary":
      return a.vary.scene === undefined
        ? standIn
        : { scene: a.vary.scene, part: partAfter(m, m.part, a.vary.choice), standIn: false }
    case "Empty":
      return { scene: m.scene, part: m.part, standIn: false }
    default:
      return a satisfies never
  }
}

/**
 * Where a held part's grabbed point is drawn, and whether that is on the pointer: a floating part's where the pointer
 * holds it, the press's offset from it (`heldAt`); a vary's where its last solve put it, under the pointer too while
 * the pointer is within the vary's reach, and past it at the nearest point the constraints allow (drag-semantics §7),
 * or where the numbers the check kept put it (`missedAt`), so far as the pointer has paid its way there (`glideHeld`).
 * A render landing since moves it nowhere: the next solve reads what it shows. On the pointer while the numbers' point
 * is not known.
 */
const heldPointOf = <M, A>(m: Memory<M, A>): { readonly at: Point; readonly on: boolean } => {
  const a = m.shown.active
  const at = m.shown.floating || a._tag !== "Vary" ? undefined : a.vary.drawn ?? missedAt(m, a.vary)
  return at === undefined ? { at: heldAt(m), on: true } : { at, on: false }
}

/**
 * The scene the match draws with a floating or varied part held: its grabbed point where `heldPointOf` puts it, so a
 * drop moves nothing; drawn over every other mark. Any other part held, where an edit moved it, as far from where its
 * scene draws it as the hold says (`Memory.hold`).
 */
const placedOf = <M, A>(m: Memory<M, A>, drawn: Drawn): Framed => {
  const s = m.shown
  const g = s.floating || s.active._tag === "Vary" ? grabIn(drawn.scene, drawn.part, m.grab) : undefined
  if (g === undefined || snappedOf(m, s)) {
    return {
      ...drawn,
      scene: m.hold === undefined ? drawn.scene : shift(drawn.scene, [drawn.part], m.hold.by),
      follows: [],
      held: undefined,
      off: undefined
    }
  }
  const { at, on } = heldPointOf(m)
  const scene = overAll(shift(drawn.scene, [drawn.part], { x: at.x - g.x, y: at.y - g.y }), [drawn.part])
  return { ...drawn, scene, follows: [drawn.part], held: at, off: on ? undefined : at }
}

/**
 * How far the parts a frame drew with the held part (`OnScreen.follows`) go to follow it: from where the frame drew its
 * grabbed point to where the match places it now (`held`), as far as the pointer went while both are on the pointer.
 * Where the match places it no more, as far as the pointer went if the frame drew it on the pointer, else nowhere.
 */
const followedBy = <M, A>(m: Memory<M, A>, from: OnScreen, held: Point | undefined): Point => {
  const then = from.off ?? heldAt(m, from.at)
  const now = held ?? (from.off === undefined ? heldAt(m) : then)
  return { x: now.x - then.x, y: now.y - then.y }
}

/**
 * The scene the match shows, before the spec's `during` (`placedOf`); a render that landed fading in over the scene
 * that was on screen then, whose parts drawn with the held part go on following it (`followedBy`), over every other
 * mark, so no mark jumps.
 */
export const framedOf = <M, A>(m: Memory<M, A>, kept?: Scene.Scene): Framed => {
  const drawn = sceneOf(m, kept)
  const placed = placedOf(m, drawn)
  const d = m.display
  if (d === undefined || drawn.standIn || d.to !== drawn.scene) return placed
  const from = shift(d.from.scene, d.from.follows, followedBy(m, d.from, placed.held))
  const follows = Array.union(d.from.follows, placed.follows)
  return {
    ...placed,
    scene: d.fade <= 0 ? from : overAll(Morph.between(from, placed.scene, d.fade, { match: "id" }), follows),
    follows,
    // Where the match places the held part no more, it stays where the scene faded from drew it.
    off: placed.held === undefined ? d.from.off : placed.off
  }
}

/** A vary's render at its newest numbers, once it has landed: drawn at numbers no solve tells from them. */
const varyLanded = <A>(v: VaryMemory<A>): Scene.Scene | undefined =>
  v.sceneParams !== undefined && sameNumbers(v, v.sceneParams, v.params) ? v.scene : undefined

/**
 * The render of the state a drop on a continuous match lands on, once it has landed: a vary's at its newest numbers, a
 * blend's by its join at its newest state, else its heaviest member's own. None for a discrete match.
 */
const landedOf = <M, A>(a: Active<M, A>): Scene.Scene | undefined => {
  if (a._tag === "Vary") return varyLanded(a.vary)
  if (a._tag !== "Blended") return undefined
  const b = a.blend
  if (b?.choice !== undefined) return b.sceneChoice === b.choice ? b.scene : undefined
  const h = a.heaviest
  return h === undefined ? undefined : h._tag === "Leaf" ? leafScene(h.leaf) : varyLanded(h.vary)
}

/**
 * What a drop on the shown state does, `onDrop`'s maps applied, the start a switch moved folded in. A continuous
 * match whose state is drawn back where nothing seen differs from the start's scene (`unseen`; the current start's: a
 * switch's, a rebase's) lands nothing of its own: a solver comes back only as near as it converges, and a drag out and
 * back is no edit. Only a landed render is read: till the newest numbers are drawn, a drop lands them.
 */
export const choiceOf = <M, A>(m: Memory<M, A>): Choice<A> | undefined => {
  const landed = landedOf(m.shown.active)
  const back = landed !== undefined && unseen(m.scene, landed, 1 / m.feel.scale, m.feel.fade / m.feel.scale)
  const base = back ? undefined : landsOn(m.shown.active)
  return fromStart(m, base === undefined ? undefined : Array.reduce(m.shown.onDrop, base, (c, f) => f(c, m.model)))
}

/** The scene a frame shows as on screen (`OnScreen`): the match it draws, where the pointer is. */
export const onScreenOf = <M, A>(m: Memory<M, A>, framed: Framed): OnScreen => ({
  scene: framed.scene,
  follows: framed.follows,
  at: m.pointer,
  off: framed.off,
  matchId: matchIdOf(m)
})

/** Whether the match is continuous: a vary, or a between's blend. */
export const continuous = <M, A>(m: Memory<M, A>): boolean =>
  m.shown.active._tag === "Vary" || m.shown.active._tag === "Blended"

/**
 * Whether the scene the match draws changes nothing seen from the scene on screen (`unseen`; its parts drawn with the
 * held part following it): a render landing with nothing to see fade in, shown at once. Read with no landing fading in.
 */
export const landsUnseen = <M, A>(m: Memory<M, A>, onScreen: OnScreen): boolean => {
  const framed = framedOf(m)
  return unseen(following(m, onScreen, framed), framed.scene, 1 / m.feel.scale, m.feel.fade / m.feel.scale)
}

/** The scene on screen with its parts drawn with the held part where they follow it to in `framed` (`followedBy`). */
const following = <M, A>(m: Memory<M, A>, onScreen: OnScreen, framed: Framed): Scene.Scene =>
  shift(onScreen.scene, onScreen.follows, followedBy(m, onScreen, framed.held))

/** A member's render and where it puts the grabbed point, once both are known. */
const placedMember = <M, A>(member: Member<M, A>): { readonly scene: Scene.Scene; readonly at: Point } | undefined => {
  const [scene, at] = member._tag === "Leaf"
    ? [leafScene(member.leaf), member.leaf.geom._tag === "Point" ? member.leaf.geom.target : undefined]
    : [member.vary.scene, member.vary.grab]
  return scene === undefined || at === undefined ? undefined : { scene, at }
}

/** A blend's members whose renders and grabbed points are known (`placedMember`). */
const placedMembers = <M, A>(members: ReadonlyArray<Member<M, A>>) =>
  Array.flatMap(members, (member) => {
    const p = placedMember(member)
    return p === undefined ? [] : [p]
  })

/**
 * How far the match's marks move per screen px of the pointer, at most (`glides` bounds a continuous preview by its
 * listed states' so). A blend's is read off its members' renders, whatever they weigh, as glides reads the listed
 * renders: the most one sees any mark's box, any point of its outline or its opacity move (`rendersMove`, a whole fade
 * `diag`) between two of them, over the screen px between where they put the grabbed point; 0 with fewer than two
 * placed and drawn a px apart. A vary lists no states, and the renders it has landed cannot tell a lever from a jump
 * (a re-layout at its first render would count as either), so its marks are taken to move with the grabbed point: 1.
 * 0 for any other match.
 */
export const leverageOf = <M, A>(m: Memory<M, A>, diag: number): number => {
  const a = m.shown.active
  if (a._tag === "Vary") return 1
  if (a._tag !== "Blended") return 0
  const zoom = 1 / m.feel.scale
  const placed = placedMembers(a.members)
  let most = 0
  Array.forEach(placed, (p, i) => {
    for (const q of placed.slice(i + 1)) {
      const apart = hyp(p.at, q.at) * zoom
      if (apart >= 1) most = Math.max(most, rendersMove(p.scene, q.scene, zoom, diag) / apart)
    }
  })
  return most
}

/**
 * How far the twins the pointer passed since `from` change each mark, by id, in screen px: two of a blend's members
 * that put the grabbed point under a screen px apart, which the pointer cannot tell apart (`leverageOf` reads nothing
 * off them, and the weights swing between them as steeply as they lie close), both within a screen px of the straight
 * way the pointer held the grabbed point along from `from`; the most one sees any two such move a mark, as a landing's
 * step is seen (`seenMoves`, paint too). As glides reads twins (feel/rate.ts `Twins`).
 */
const twinsPassed = <M, A>(m: Memory<M, A>, from: Point, diag: number): ReadonlyMap<string, number> => {
  const most = new Map<string, number>()
  const a = m.shown.active
  if (a._tag !== "Blended") return most
  const zoom = 1 / m.feel.scale
  const [start, end] = [heldAt(m, from), heldAt(m)]
  const passed = Array.filter(placedMembers(a.members), (p) => onSegment(start, end, p.at).d * zoom <= 1)
  Array.forEach(passed, (p, i) => {
    for (const q of passed.slice(i + 1)) {
      if (hyp(p.at, q.at) * zoom >= 1) continue
      for (const [id, move] of seenMoves(p.scene, q.scene, zoom, diag, true)) {
        most.set(id, Math.max(most.get(id) ?? 0, move))
      }
    }
  })
  return most
}

/** A render that landed, as its fade reads it: all in screen px. */
export interface Landing {
  /** The render drawn before it, and itself. */
  readonly before: Scene.Scene | undefined
  readonly after: Scene.Scene
  /** The fade under way when it landed, if any. */
  readonly fading: Display | undefined
  /** How far the pointer went since the render drawn last changed, a frame paying a third of `admitPx` at most. */
  readonly travel: number
  /** Where the pointer was when the render drawn last changed, scene px: where `travel` set out from. */
  readonly from: Point
  /** Whether the pointer is at rest. */
  readonly still: boolean
  /** The press's scene's diagonal: a whole fade's worth. */
  readonly diag: number
}

/**
 * The fade a landing that changed the render the match draws shows, from the scene on screen (its parts drawn with the
 * held part following it); none where it shows at once. At once where it changes nothing one sees from that scene
 * (`landsUnseen`), and where it goes on drawing a continuous match as the pointer moves (a vary's newer numbers, a
 * blend's newer weights: the match on screen, the pointer not at rest) and moves no mark further than the pointer's
 * travel explains: the match's own leverage (`leverageOf`) twice over that travel, and half a px, as `glides` bounds a
 * continuous preview, each mark as much more as the twins the pointer passed on its way change it (`twinsPassed`).
 * Such a landing over a fade under way is measured from the render before it and becomes that fade's end, the fade
 * going on. Else a fade from the scene on screen, over `admitMs` (or `admitPx` of travel), or over as many as the
 * fastest it moves what one sees is the press's scene's diagonals a fade (`span`), so nothing moves faster than a
 * whole fade over `admitMs` (spec 04 law 2). One sees a step as `seenMoves` counts it, a mark at a time, paint too,
 * and a fade as `fadePace` does, a lightness near white faster than its ends apart; a whole fade or change the
 * diagonal.
 */
export const landingFade = <M, A>(m: Memory<M, A>, onScreen: OnScreen, l: Landing): Display | undefined => {
  if (landsUnseen(m, onScreen)) return undefined
  const zoom = 1 / m.feel.scale
  const now = framedOf(m)
  const [shown, framed] = [following(m, onScreen, now), now.scene]
  if (!l.still && continuous(m) && onScreen.matchId === matchIdOf(m)) {
    const steps = l.fading === undefined || l.before === undefined
      ? seenMoves(shown, framed, zoom, l.diag, true)
      : seenMoves(l.before, l.after, zoom, l.diag, true)
    const [explained, twins] = [2 * leverageOf(m, l.diag) * l.travel + 0.5, twinsPassed(m, l.from, l.diag)]
    if (Array.every([...steps], ([id, step]) => step <= explained + (twins.get(id) ?? 0))) {
      return l.fading === undefined ? undefined : { ...l.fading, to: l.after }
    }
  }
  return { from: onScreen, to: l.after, fade: 0, span: Math.max(1, fadePace(shown, framed, zoom, l.diag) / l.diag) }
}

/** What a session stamps a frame with: the sample it answers, the epoch, the velocity, and whether it settled. */
export interface Stamp {
  readonly pointerSeq: number
  readonly epoch: number
  readonly velocity: Point
  readonly settled: boolean
}

/**
 * The frame the memory shows, stamped: the actions bare, the spec's `during` drawn over its scene last. The scene is
 * the match's own (`framedOf`) unless the actor gives the one it shows instead (a rebase's, kept or reflowing).
 */
export const previewOf = <M, A>(
  m: Memory<M, A>,
  stamp: Stamp,
  scene: Scene.Scene = framedOf(m).scene
): Preview<A> => {
  const s = m.shown
  const choice = choiceOf(m)
  const shown = fromStart(m, landsOn(s.active))
  const p: Preview<A> = {
    ...stamp,
    matchId: matchIdOf(m),
    choice: Option.map(Option.fromUndefinedOr(choice), (c) => c.action),
    shown: Option.map(Option.fromUndefinedOr(shown), (c) => c.action),
    continuous: continuous(m),
    scene,
    pointer: m.pointer,
    drawn: Array.countBy(m.list, isDrawn) + Iterable.countBy(m.varies.values(), (v) => v.scene !== undefined),
    states: m.list.length + m.varies.size
  }
  return Array.reduce(s.during, p, (q, f) => ({ ...q, scene: f(q.scene, q) }))
}

/** What the keyboard reads off a frame, plain and immutable: the targets on screen, or a vary's nudges. */
export interface Keyboard {
  /** Where the pointer lands every target but the shown one's (its target plus the press's offset), on screen. */
  readonly targets: ReadonlyArray<Point>
  /** The shown vary's nudges, one step and five, each way along each number: how far each moves the grabbed point on screen. */
  readonly nudges: ReadonlyArray<Point> | undefined
  readonly bigNudges: ReadonlyArray<Point> | undefined
}

const leafCenter = <M, A>(l: Leaf<M, A>): Point | undefined => {
  const g = l.geom
  if (g._tag === "Point") return g.eff
  return g.reach
}

/** The vary the keyboard nudges: the one shown, or the spec's only state. */
const keyedVary = <M, A>(m: Memory<M, A>): VaryMemory<A> | undefined => {
  const a = m.shown.active
  if (a._tag === "Vary") return a.vary
  return m.list.length === 0 && m.varies.size === 1 ? m.varies.values().next().value : undefined
}

/**
 * A vary's nudges on screen: where its grabbed point goes, each number nudged each way by `shift` steps from where the
 * vary stands (its numbers now, not its spec's), so each nudge goes on from where the last left it.
 */
const nudgesOf = <A>(v: VaryMemory<A>, camera: Camera.Camera, shift: number): ReadonlyArray<Point> => {
  const from = predict(v, v.params)
  if (from === undefined) {
    // Nothing known yet of where the point goes: a step along each axis, a number per axis.
    const s0 = (v.node.step?.[0] ?? 8) * shift
    const s1 = (v.node.step?.[1] ?? v.node.step?.[0] ?? 8) * shift
    return [{ x: s0, y: 0 }, { x: -s0, y: 0 }, { x: 0, y: s1 }, { x: 0, y: -s1 }]
  }
  const at = toScreen(camera, from)
  return Array.flatMap(v.params, (_, i) =>
    Array.flatMap([1, -1], (sign) => {
      const q = nudged(v.node, i, sign, shift, v.params)
      const to = fitsConstraint(v.node, q) ? predict(v, q) : undefined
      if (to === undefined) return []
      const s = toScreen(camera, to)
      return [{ x: s.x - at.x, y: s.y - at.y }]
    }))
}

/** The keyboard's snapshot of a frame, through the camera. */
export const keyboardOf = <M, A>(m: Memory<M, A>, camera: Camera.Camera): Keyboard => {
  const vary = keyedVary(m)
  const shown = activeLeaf(m.shown.active)
  // Where the pointer lands each: the press's offset from its target, as `Drag.targetOf` answers.
  const targets: Array<Point> = []
  for (const l of m.list) {
    const t = l.status._tag === "Bad" || l === shown ? undefined : leafCenter(l)
    if (t !== undefined) targets.push(toScreen(camera, { x: t.x + m.offset.x, y: t.y + m.offset.y }))
  }
  return {
    targets,
    nudges: vary === undefined ? undefined : nudgesOf(vary, camera, 1),
    bigNudges: vary === undefined ? undefined : nudgesOf(vary, camera, 5)
  }
}

/** Whether `d` lies within 45° of `dir`, and how far along it. */
const along = (d: Point, dir: Point): number | undefined => {
  const [len, dirLen] = [Math.hypot(d.x, d.y), Math.hypot(dir.x, dir.y)]
  if (len === 0 || dirLen === 0) return undefined
  const a = (d.x * dir.x + d.y * dir.y) / dirLen
  return a > 0 && a >= len * Math.SQRT1_2 - 1e-9 ? a : undefined
}

/** The candidate scoring least, of those `score` keeps. */
const least = (points: ReadonlyArray<Point>, score: (p: Point) => number | undefined): Option.Option<Point> => {
  let best: { readonly point: Point; readonly score: number } | undefined
  for (const point of points) {
    const v = score(point)
    if (v !== undefined && (best === undefined || v < best.score)) best = { point, score: v }
  }
  return Option.map(Option.fromUndefinedOr(best), (b) => b.point)
}

/**
 * The keyboard, in screen px: from `from`, the nearest target within 45° of `direction`, or none; where a vary is
 * nudged, the nudge most along `direction` (within 45°), five steps when `big`.
 */
export const towards = (kb: Keyboard, from: Point, direction: Point, big: boolean): Option.Option<Point> => {
  const nudges = big ? kb.bigNudges : kb.nudges
  if (nudges !== undefined) {
    const nudge = least(nudges, (d) => {
      const a = along(d, direction)
      return a === undefined ? undefined : -a / Math.hypot(d.x, d.y)
    })
    return Option.map(nudge, (d) => ({ x: from.x + d.x, y: from.y + d.y }))
  }
  return least(kb.targets, (t) => {
    const dist = hyp(t, from)
    return dist < 0.5 || along({ x: t.x - from.x, y: t.y - from.y }, direction) === undefined ? undefined : dist
  })
}

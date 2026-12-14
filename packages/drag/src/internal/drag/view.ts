/**
 * What a drag shows on a frame: the shown state's render or a blend (by the between's join, drawn, where it has one;
 * else the members' marks mixed), a floating part on the pointer as it was pressed, what a drop there does and the
 * match's id. Also where the keyboard goes next, as a snapshot a session reads without the actor. Plain.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { Choice, Preview } from "./dragTypes.ts"
import { snappedOf } from "./glide.ts"
import { activeLeaf, heaviestOf } from "./match.ts"
import {
  type Active,
  grabIn,
  hyp,
  isDrawn,
  type Leaf,
  leafScene,
  type Member,
  type Memory,
  type OnScreen,
  partAfter,
  placedMark,
  type VaryMemory
} from "./memory.ts"
import { fitsConstraint, nudged } from "./nodes.ts"
import { predict } from "./solve.ts"

type Point = Scene.Point

/** The viewport `StartOptions.camera` is read through: the camera's point shows at the screen's origin. */
const VIEW = { width: 0, height: 0 }

/** Where a scene point shows on the screen through a camera. */
export const toScreen = (camera: Camera.Camera, p: Point): Point => Camera.project(camera, VIEW, p)

/** The scene point that shows at a screen point; the screen point itself where the camera's zoom is no number above 0. */
export const toScene = (camera: Camera.Camera, p: Point): Point =>
  Option.getOrElse(Camera.unproject(camera, VIEW, p), () => p)

/** Moves some parts' marks (their labels and heads too) by a delta. */
const shift = (scene: Scene.Scene, parts: ReadonlyArray<string>, d: Point): Scene.Scene =>
  (d.x === 0 && d.y === 0) || parts.length === 0
    ? scene
    : {
      ...scene,
      marks: Array.map(scene.marks, (mk) => (mk.part !== undefined && parts.includes(mk.part) ? Scene.move(mk, d) : mk))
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

/** The match's own id: the shown leaf's key, a vary's or a between's own id, never their numbers or weights. */
const ownId = <M, A>(m: Memory<M, A>, a: Active<M, A>): string | undefined => {
  switch (a._tag) {
    case "Vary":
      return m.kernel.varyId(a.vary.id, a.vary.params)
    case "Blended":
      return a.id
    case "Leaf":
      return a.leaf.same ? undefined : a.leaf.key
    case "Empty":
      return undefined
    default:
      return a satisfies never
  }
}

/** The match's id, after the keys of the starts a switch moved through: `""` at the start. */
export const matchIdOf = <M, A>(m: Memory<M, A>): string => {
  const own = ownId(m, m.shown.active)
  return Array.join(own === undefined ? m.beforeKeys : [...m.beforeKeys, own], ">")
}

/** The scene the match draws, the part held in it, and whether it stands in for a render still to land. */
interface Drawn {
  readonly scene: Scene.Scene
  readonly part: string
  readonly standIn: boolean
}

/**
 * The scene a frame shows before the spec's `during`, the part held in it, and whether it stands in for a render
 * still to land (the start's scene, or the scene a rebase keeps on screen: `kept`); and the parts whose marks are on
 * the pointer in it (`OnScreen`): a floating or varied part's, and those of the scene a render landing fades in over.
 */
export interface Framed extends Drawn {
  readonly follows: ReadonlyArray<string>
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

/** The scene the match shows and the part held in it: the start's (or `kept`) until a render lands. */
const sceneOf = <M, A>(m: Memory<M, A>, kept: Scene.Scene | undefined): Drawn => {
  const standIn: Drawn = { scene: kept ?? m.scene, part: m.part, standIn: true }
  const a = m.shown.active
  switch (a._tag) {
    case "Blended": {
      // The blend by the join, drawn, once a render of it has landed; the members' marks mixed till then, the start's
      // holding what they do not. After a rebase the scene on screen stays till the members' fresh renders carry the
      // blend whole (each landed, faded in): they are never drawn over the start's scene, as a shown state is not.
      const scenes = Array.flatMap(a.weights, ([member, w]) => {
        const sc = memberScene(member)
        return sc === undefined ? [] : [[sc, w * a.held] as const]
      })
      const whole = a.held >= 1 && scenes.length === a.weights.length
      if (kept !== undefined && a.blend?.scene === undefined && !whole) return standIn
      const scene = a.blend?.scene ?? blend(a.held < 1 ? [...scenes, [m.scene, 1 - a.held] as const] : scenes)
      const first = a.weights[0]?.[0]
      const part = first === undefined
        ? m.part
        : first._tag === "Leaf"
        ? first.leaf.part
        : partAfter(m, m.part, first.vary.choice)
      return scene === undefined ? standIn : { scene, part, standIn: false }
    }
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
 * The scene the match draws with a floating or varied part on the pointer: a floating part's grabbed point the press's
 * offset from it (`Memory.offset`), a vary's under it, where its solve puts it.
 */
const placedOf = <M, A>(m: Memory<M, A>, drawn: Drawn): Framed => {
  const s = m.shown
  const g = s.floating || s.active._tag === "Vary" ? grabIn(drawn.scene, drawn.part, m.grab) : undefined
  if (g === undefined || snappedOf(m, s)) return { ...drawn, follows: [] }
  const to = s.active._tag === "Vary" ? m.pointer : { x: m.pointer.x - m.offset.x, y: m.pointer.y - m.offset.y }
  return { ...drawn, scene: shift(drawn.scene, [drawn.part], { x: to.x - g.x, y: to.y - g.y }), follows: [drawn.part] }
}

/**
 * The scene the match shows, before the spec's `during` (`placedOf`); a render that landed under the pointer fading in
 * over the scene that was on screen then, whose parts on the pointer go on following it, so no mark jumps.
 */
export const framedOf = <M, A>(m: Memory<M, A>, kept?: Scene.Scene): Framed => {
  const drawn = sceneOf(m, kept)
  const placed = placedOf(m, drawn)
  const d = m.display
  if (d === undefined || drawn.standIn || d.to !== drawn.scene) return placed
  const from = shift(d.from.scene, d.from.follows, { x: m.pointer.x - d.from.at.x, y: m.pointer.y - d.from.at.y })
  return {
    ...placed,
    scene: d.fade <= 0 ? from : Morph.between(from, placed.scene, d.fade, { match: "id" }),
    follows: Array.union(d.from.follows, placed.follows)
  }
}

/**
 * Half a screen px: a landing that moves no mark this far is shown at once (`landsUnseen`), and a continuous state drawn
 * this near the start's scene lands nothing of its own (`choiceOf`).
 */
const UNSEEN_PX = 0.5

/** How far a box moved: the most any of its edges did. */
const boxMove = (a: Scene.Box, b: Scene.Box): number =>
  Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.x + a.width - b.x - b.width),
    Math.abs(a.y + a.height - b.y - b.height)
  )

/** A mark as a landing measures it: its box as drawn (every map on it applied), and its opacity as drawn. */
const drawnAs = (scene: Scene.Scene, mark: Scene.Mark) => ({
  box: Scene.bounds([placedMark(scene, mark)]),
  opacity: Scene.effectiveOpacity(scene, mark)
})

/**
 * Whether no mark changes `px` screen px from `a` to `b` at `zoom`, as the feel laws measure a mark: its box's largest
 * edge move, or its opacity's change with a whole fade counted as the scene's diagonal; a mark one lacks faded out.
 */
const changesUnder = (a: Scene.Scene, b: Scene.Scene, zoom: number, px: number): boolean => {
  const diag = Math.hypot(b.width, b.height) * zoom
  const was = new Map(Array.map(a.marks, (mark) => [mark.id, drawnAs(a, mark)] as const))
  for (const mark of b.marks) {
    const [now, old] = [drawnAs(b, mark), was.get(mark.id)]
    was.delete(mark.id)
    const change = old === undefined
      ? now.opacity * diag
      : Math.max(boxMove(old.box, now.box) * zoom, Math.abs(old.opacity - now.opacity) * diag)
    if (change >= px) return false
  }
  return Array.every(Array.fromIterable(was.values()), (old) => old.opacity * diag < px)
}

/** A vary's render at its newest numbers, once it has landed. */
const varyLanded = <A>(v: VaryMemory<A>): Scene.Scene | undefined => (v.sceneParams === v.params ? v.scene : undefined)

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
 * match whose state is drawn back within half a screen px of the start's scene (the current start's: a switch's, a
 * rebase's) lands nothing of its own: a solver comes back only as near as it converges, and a drag out and back is no
 * edit. Only a landed render is read: till the newest numbers are drawn, a drop lands them.
 */
export const choiceOf = <M, A>(m: Memory<M, A>): Choice<A> | undefined => {
  const landed = landedOf(m.shown.active)
  const back = landed !== undefined && changesUnder(m.scene, landed, 1 / m.feel.scale, UNSEEN_PX)
  const base = back ? undefined : landsOn(m.shown.active)
  return fromStart(m, base === undefined ? undefined : Array.reduce(m.shown.onDrop, base, (c, f) => f(c, m.model)))
}

/**
 * Whether the scene the match draws moves no mark half a screen px from the scene on screen (its parts on the pointer
 * following it there): a render landing with nothing to see fade in, shown at once. Read with no landing fading in.
 */
export const landsUnseen = <M, A>(m: Memory<M, A>, onScreen: OnScreen): boolean => {
  const was = shift(onScreen.scene, onScreen.follows, {
    x: m.pointer.x - onScreen.at.x,
    y: m.pointer.y - onScreen.at.y
  })
  return changesUnder(was, framedOf(m).scene, 1 / m.feel.scale, UNSEEN_PX)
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
    continuous: s.active._tag === "Vary" || s.active._tag === "Blended",
    scene,
    pointer: m.pointer,
    drawn: Array.filter(m.list, isDrawn).length +
      Array.filter(Array.fromIterable(m.varies.values()), (v) => v.scene !== undefined).length,
    states: m.list.length + m.varies.size
  }
  return Array.reduce(s.during, p, (q, f) => ({ ...q, scene: f(q.scene, q) }))
}

/** What the keyboard reads off a frame, plain and immutable: the targets on screen, or a vary's nudges. */
export interface Keyboard {
  /** Every target but the shown one's, on screen. */
  readonly targets: ReadonlyArray<Point>
  /** The shown vary's nudges, one step and five, each way along each number: how far each moves the grabbed point on screen. */
  readonly nudges: ReadonlyArray<Point> | undefined
  readonly bigNudges: ReadonlyArray<Point> | undefined
}

const leafCenter = <M, A>(l: Leaf<M, A>): Point | undefined => {
  const g = l.geom
  if (g._tag === "Point") return g.eff
  const b = g.effBox
  return b === undefined ? undefined : { x: b.x + b.width / 2, y: b.y + b.height / 2 }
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
  const targets = Array.flatMap(m.list, (l) => {
    const t = l.status._tag === "Bad" || l === shown ? undefined : leafCenter(l)
    return t === undefined ? [] : [toScreen(camera, t)]
  })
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

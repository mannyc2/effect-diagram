/**
 * What a drag shows on a frame: the shown state's render or a blend (by the target's join, drawn, where it has one;
 * else the states' marks mixed), a floating part at the pointer, and what a drop there does. Also where the keyboard
 * goes next. Plain.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type { Choice, Frame } from "./dragTypes.ts"
import { activeLeaf, heaviestOf, snappedOf } from "./match.ts"
import { type Active, grabIn, hyp, isDrawn, type Leaf, leafScene, type Memory, partAfter } from "./memory.ts"

type Point = Scene.Point
type Mark = Scene.Mark

/** Moves a part's marks (its labels and heads too) by a delta. */
const shift = (scene: Scene.Scene, part: string, d: Point): Scene.Scene =>
  d.x === 0 && d.y === 0
    ? scene
    : { ...scene, marks: Array.map(scene.marks, (mk) => (mk.part === part ? Scene.move(mk, d) : mk)) }

/** A blend of scenes, marks matched by id: numeric geometry & transform interpolate via `Motion.mixMarks`. */
export const blend = (weights: ReadonlyArray<readonly [Scene.Scene, number]>): Scene.Scene | undefined => {
  const heaviest = heaviestOf(weights)
  if (heaviest === undefined || weights.length === 1) return heaviest?.[0]
  const byId = Array.map(weights, ([s, w]) => [new Map(Array.map(s.marks, (mk) => [mk.id, mk] as const)), w] as const)
  const marks = Array.map(heaviest[0].marks, (mk): Mark => {
    const peers = Array.flatMap(byId, ([ids, w]) => {
      const o = ids.get(mk.id)
      return o === undefined ? [] : [[o, w] as const]
    })
    return Motion.mixMarks(mk, peers)
  })
  return { ...heaviest[0], marks }
}

/** The state a drop on the shown match lands on: a vary's newest, a blend's by the join, else the leaf's. */
const landsOn = <M>(a: Active<M>): Choice | undefined => {
  switch (a._tag) {
    case "Vary":
      return a.vary.choice
    case "Blended":
      return a.blend?.choice ?? a.leaf.choice
    case "Leaf":
      return a.leaf.choice
    case "Empty":
      return undefined
    default:
      return a satisfies never
  }
}

/** A state with the start a switch moved folded in; undefined is the start. */
const fromStart = <M>(m: Memory<M>, own: Choice | undefined): Choice | undefined => {
  if (m.before.length === 0) return own
  if (own === undefined) {
    return { key: Array.join(m.beforeKeys, ">"), gesture: "custom", label: "", patch: m.before, layout: [] }
  }
  return { ...own, key: Array.join([...m.beforeKeys, own.key], ">"), patch: [...m.before, ...own.patch] }
}

/** What a drop on the shown state does, with the start a switch moved folded in; undefined is the start. */
const choiceOf = <M>(m: Memory<M>): Choice | undefined => {
  const s = m.shown
  const base = landsOn(s.active)
  return fromStart(
    m,
    base === undefined || base.patch.length === 0 ? undefined : Array.reduce(s.onDrop, base, (c, f) => f(c, m.model))
  )
}

/** The state the scene stands for, before a drop's maps, with the start a switch moved folded in. */
const shownOf = <M>(m: Memory<M>): Choice | undefined => {
  const base = landsOn(m.shown.active)
  return fromStart(m, base === undefined || base.patch.length === 0 ? undefined : base)
}

const progressOf = <M>(m: Memory<M>): { readonly drawn: number; readonly settled: boolean } => {
  let drawn = 0
  let settled = true
  for (const l of m.list) {
    if (l.status._tag === "Bad") continue
    const done = isDrawn(l)
    if (done) drawn++
    const g = l.geom
    if (!done || l.penalty > 0 || (g._tag === "Point" ? g.eff !== g.target : g.effBox !== g.box)) settled = false
  }
  for (const v of m.varies.values()) if (v.wanted !== undefined) settled = false
  return { drawn, settled }
}

/** The frame the memory shows: the state's render (or the scene on screen until it lands), the part floating. */
export const frame = <M>(m: Memory<M>): Frame => {
  const s = m.shown
  let scene = m.scene
  let part = m.part
  switch (s.active._tag) {
    case "Blended": {
      // The blend by the join, drawn, once a render of it has landed; the states' marks mixed till then.
      const blended = s.active.blend?.scene ?? blend(
        Array.flatMap(s.active.weights, ([l, w]) => {
          const sc = leafScene(l)
          return sc === undefined ? [] : [[sc, w] as const]
        })
      )
      if (blended !== undefined) {
        scene = blended
        part = s.active.weights[0]?.[0].part ?? part
      }
      break
    }
    case "Leaf": {
      const sc = leafScene(s.active.leaf)
      if (sc !== undefined) {
        scene = sc
        part = s.active.leaf.part
      }
      break
    }
    case "Vary":
      if (s.active.vary.scene !== undefined) {
        scene = s.active.vary.scene
        part = partAfter(m.part, s.active.vary.choice, m.grab)
      }
      break
    case "Empty":
      break
    default:
      s.active satisfies never
  }
  if (s.floating || s.active._tag === "Vary") {
    const g = grabIn(scene, part, m.grab)
    if (g !== undefined && !snappedOf(m, s)) scene = shift(scene, part, { x: m.pointer.x - g.x, y: m.pointer.y - g.y })
  }
  const f: Frame = {
    choice: choiceOf(m),
    shown: shownOf(m),
    continuous: s.active._tag === "Vary" || s.active._tag === "Blended",
    scene,
    pointer: m.pointer,
    ...progressOf(m),
    states: m.list.length + m.varies.size
  }
  return s.during.length === 0 ? f : { ...f, scene: Array.reduce(s.during, scene, (sc, fn) => fn(sc, f)) }
}

const leafCenter = <M>(l: Leaf<M>): Point | undefined =>
  l.geom._tag === "Point"
    ? l.geom.eff
    : l.geom.effBox && { x: l.geom.effBox.x + l.geom.effBox.width / 2, y: l.geom.effBox.y + l.geom.effBox.height / 2 }

/**
 * The keyboard: from `from`, the nearest target in the arrow's direction (within 45° of it), or undefined. A vary
 * is nudged instead, by its step per axis (`step[1] ?? step[0]` for Y; five times with Shift).
 */
export const towards = <M>(m: Memory<M>, from: Point, dir: Point, big: boolean): Point | undefined => {
  const vary = m.shown.active._tag === "Vary"
    ? m.shown.active.vary
    : m.list.length <= 1
    ? m.varies.values().next().value
    : undefined
  if (vary !== undefined) {
    const [mult, s0] = [big ? 5 : 1, vary.node.step?.[0] ?? 8]
    return { x: from.x + dir.x * s0 * mult, y: from.y + dir.y * (vary.node.step?.[1] ?? s0) * mult }
  }
  const shown = activeLeaf(m.shown.active)
  let [best, bestD]: [Point | undefined, number] = [undefined, Infinity]
  for (const l of m.list) {
    const t = l.status._tag === "Bad" || l === shown ? undefined : leafCenter(l)
    if (t === undefined) continue
    const [along, d] = [(t.x - from.x) * dir.x + (t.y - from.y) * dir.y, hyp(t, from)]
    if (along > 0.5 && along >= d * Math.SQRT1_2 && d < bestD) [bestD, best] = [d, t]
  }
  return best
}

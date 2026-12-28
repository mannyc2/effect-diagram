/**
 * The hand-built engine's memory and its step: plain, owned by the actor (`./engine.ts`) alone. How it drags, by kind:
 *
 * - **stops, chain** (`a`, `d`): every listed state is known where it is before it is drawn (the knob at its value), so
 *   each is matched from the press; the nearest wins once it is `stickiness` screen px nearer than the shown one. The
 *   chain switches to each state it reaches (a new epoch, the state the new start) and pops back to a frame it
 *   returns to; its knob floats under the pointer. Stops under a far home (`Spec.far`) show the start past its
 *   `gapOut` from every stop, and the nearest again inside its `gapIn` of one; a far vary (`Far.vary`) shows the knob
 *   following the pointer along the rail there instead, continuous, its id the knob's.
 * - **vary** (`b`): the knob's value solved every sample so the grabbed point sits under the pointer, clamped to the rail.
 * - **between** (`c`): linear weights between the anchors either side of the pointer, each anchor's render faded in.
 *   A continuous drag shows its combinator's own state from its first move past `jitterPx` of the press on, even back
 *   at the press; a drop there lands nothing, as anywhere its state is drawn within half a screen px of the start's
 *   scene.
 * - **zones** (`e`): a zone is known only from its own render, and owes `admitPx` of travel once drawn; the pointer
 *   enters a drawn, admitted zone that holds it, and leaves the shown one once `stickiness` outside it.
 *
 * Moves under `jitterPx` are tremor: they make no first match (drag-semantics §1), switch no stop or zone, and pay
 * admission by time (`admitMs`); a continuous kind once matched follows them. A landed render the drag shows fades in
 * over `admitPx` of travel, a third at most per sample, or over `admitMs` while the pointer rests.
 */
import type * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type { Feel } from "../../../drag/src/internal/drag/feel/driver.ts"
import { isRect } from "../tags.ts"
import type { Kernel } from "./kernel.ts"
import {
  type Act,
  draw,
  type Far,
  type Knob,
  reach,
  ROW,
  SIDE,
  type Slider,
  type Spec,
  target,
  UNIT,
  X0,
  xOf
} from "./slider.ts"
import { blend, mix, type Passed, reflow, shiftPart, withoutPart } from "./view.ts"

/** A rebase's decisions' guards. */
const { $is: isDecision } = /*#__PURE__*/ Data.taggedEnum<Drag.RebaseDecision>()
const isAbort = /*#__PURE__*/ isDecision("Abort")
const isRebase = /*#__PURE__*/ isDecision("Rebase")

type Point = Scene.Point

/** How a knob is dragged. */
export type Kind = "stops" | "vary" | "between" | "chain" | "zones"

const KIND: Readonly<Record<Knob, Kind>> = { a: "stops", b: "vary", c: "between", d: "chain", e: "zones" }

/** A listed state: its action, its render once landed, what it still owes, and when its render was asked. */
export interface St {
  readonly act: Act
  readonly key: string
  scene: Scene.Scene | undefined
  penalty: number
  fade: number
  asked: number
  order: number
  askedIn: number
}

/** A state the chain switched to. */
export interface Frame {
  readonly key: string
  readonly act: Act
  readonly base: Slider
}

/** Everything the engine remembers. */
export interface Mem {
  readonly kernel: Kernel
  readonly feel: Feel
  readonly knob: Knob
  readonly kind: Kind
  /** The vary's knob is drawn on the pointer (`Spec.floating`), as `Drag.withFloating` draws a part. */
  readonly floating: boolean
  readonly part: string
  readonly zoom: number
  grip: { readonly u: number; readonly v: number }
  start: Slider
  startScene: Scene.Scene
  base: Slider
  baseScene: Scene.Scene
  oldScene: Scene.Scene | undefined
  epoch: number
  states: Array<St>
  /** The shown state's key; `""` is the base. */
  shown: string
  display: { from: Scene.Scene; fade: number }
  drawn: Scene.Scene
  composed: Scene.Scene
  pointer: Point
  anchor: Point
  seq: number
  t: number
  passed: Array<Passed>
  value: number
  weights: ReadonlyArray<number>
  /** The weights a between keeps once its first render has landed, under `weightsAtFirstLanding`. */
  kept: ReadonlyArray<number> | undefined
  frames: Array<Frame>
  /** The stops' far home, where the spec has one, and whether it has the match now. */
  readonly home: Far | undefined
  far: boolean
  /** The stops' values, where the spec gives its own. */
  readonly values: ReadonlyArray<number> | undefined
  firstChoice: Option.Option<Act>
  left: boolean
  reflowFrom: { readonly from: Scene.Scene; readonly t0: number } | undefined
  lastLanded: number
  switched: boolean
  asks: number
  ended: "" | "dropped" | "cancelled"
}

const hyp = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (x: number, minimum: number, maximum: number): number => Number.clamp(x, { minimum, maximum })

/** The scene point under a screen point: through the press's camera, read with a viewport of no size. */
export const toScene = (zoom: number, at: Point): Point => ({ x: at.x / zoom, y: at.y / zoom })

/** The memory of a press. */
export const make = (kernel: Kernel, feel: Feel, spec: Spec, options: Drag.StartOptions<Slider, Act>): Mem => {
  const knob = spec.knob ?? "a"
  const zoom = options.camera?.zoom ?? 1
  const pointer = toScene(zoom, options.pointer.at)
  const knobBox = Scene.box(xOf(options.state[knob]) - SIDE / 2, ROW[knob] - SIDE / 2, SIDE, SIDE)
  const states = Array.map(reach(spec), (act): St => ({
    act,
    key: target.keyOf?.(act) ?? "",
    scene: undefined,
    penalty: 0,
    fade: 0,
    asked: options.pointer.seq,
    order: 0,
    askedIn: -1
  }))
  return {
    kernel,
    feel,
    knob,
    kind: KIND[knob],
    floating: spec.floating,
    part: options.part,
    zoom,
    grip: { u: (pointer.x - knobBox.x) / SIDE, v: (pointer.y - knobBox.y) / SIDE },
    start: options.state,
    startScene: options.scene,
    base: options.state,
    baseScene: options.scene,
    oldScene: undefined,
    epoch: 0,
    states,
    shown: "",
    display: { from: options.scene, fade: 1 },
    drawn: options.scene,
    composed: options.scene,
    pointer,
    anchor: pointer,
    seq: options.pointer.seq,
    t: options.pointer.t,
    passed: [{ at: options.pointer.at, t: options.pointer.t }],
    value: options.state[knob],
    weights: [],
    kept: undefined,
    frames: [],
    home: spec.far,
    far: false,
    values: spec.values,
    firstChoice: Option.none(),
    left: false,
    reflowFrom: undefined,
    lastLanded: -1,
    switched: false,
    asks: 0,
    ended: ""
  }
}

/** Screen px per scene px, as the feel reads distances: the zoom, or 1 for an engine that feels in the scene. */
const scaleOf = (m: Mem): number => (m.kernel.screenPx ? m.zoom : 1)

/** Where the grabbed point sits when the knob holds `value`, in the scene. */
export const anchorOf = (m: Mem, value: number): Point => ({
  x: xOf(value) - SIDE / 2 + SIDE * m.grip.u,
  y: ROW[m.knob] - SIDE / 2 + SIDE * m.grip.v
})

const byKey = (m: Mem, key: string): St | undefined =>
  Option.getOrUndefined(Array.findFirst(m.states, (s) => s.key === key))
const isBase = (m: Mem, act: Act): boolean => Math.abs(act.value - m.base[m.knob]) < 1e-9

/** The box of zone `k` in a drawing. */
const zoneIn = (scene: Scene.Scene, k: number): Scene.Box | undefined => {
  const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (mk) => mk.id === `zone:${k}`))
  return isRect(mark) ? Scene.box(mark.x, mark.y, mark.width, mark.height) : undefined
}

const outside = (p: Point, b: Scene.Box): number =>
  Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.width), Math.max(b.y - p.y, 0, p.y - b.y - b.height))

/**
 * The shown state becomes `key`: its render at once where it has landed; else the start's scene until it lands
 * (drag-semantics §5), and then the render fading in from it.
 */
const switchTo = (m: Mem, key: string): void => {
  if (key === m.shown) return
  m.shown = key
  m.switched = true
  if (key !== "") m.left = true
  const st = byKey(m, key)
  const scene = key === "" ? m.baseScene : st?.scene
  m.display = scene === undefined ? { from: m.baseScene, fade: 0 } : { from: scene, fade: 1 }
  if (m.kind === "chain" && st !== undefined) chainTo(m, st)
}

/** The chain reaches a state: it becomes the start of a new epoch, popping back to a frame it returns to. */
const chainTo = (m: Mem, st: St): void => {
  const next = Option.getOrElse(target.apply(m.base, st.act), () => m.base)
  const back = Option.getOrElse(Array.findFirstIndex(m.frames, (f) => f.base[m.knob] === next[m.knob]), () => -1)
  if (!m.kernel.chainKeepsFirst && next[m.knob] === m.start[m.knob]) m.frames = []
  else if (!m.kernel.chainKeepsFirst && back >= 0) m.frames = m.frames.slice(0, back + 1)
  else m.frames.push({ key: st.key, act: st.act, base: next })
  m.base = next
  m.baseScene = st.scene ?? m.drawn
  m.epoch++
  m.shown = ""
  m.display = { from: m.baseScene, fade: 1 }
  if (m.kernel.regrips) {
    const box = Scene.box(xOf(next[m.knob]) - SIDE / 2, ROW[m.knob] - SIDE / 2, SIDE, SIDE)
    m.grip = { u: (m.pointer.x - box.x) / SIDE, v: (m.pointer.y - box.y) / SIDE }
  }
  for (const s of m.states) {
    s.scene = undefined
    s.penalty = 0
    s.fade = 0
  }
}

/** Whether a far vary has the match: the knob following the pointer along the rail. */
const farVary = (m: Mem): boolean => m.far && m.home?.vary === true

/**
 * Whether the far home has the match: it takes it past `gapOut` from every stop (the start shown again, or under a far
 * vary the knob following the pointer), and hands it back inside `gapIn` of one, to the nearest.
 */
const decideFar = (m: Mem, gapOf: (value: number) => number): boolean => {
  if (m.home === undefined) return false
  let near = { key: "", gap: Infinity }
  for (const s of m.states) {
    const gap = gapOf(s.act.value)
    if (gap < near.gap) near = { key: isBase(m, s.act) ? "" : s.key, gap }
  }
  if (!m.far) {
    if (near.gap <= m.home.gapOut) return false
    m.far = true
    switchTo(m, m.home.vary === true ? m.knob : "")
  } else if (near.gap < m.home.gapIn) {
    m.far = false
    switchTo(m, near.key)
    return true
  }
  if (farVary(m)) m.value = clamp(along(m), 0, 4)
  return true
}

/** The closest state, once it is `stickiness` nearer than the shown one (under a far home, once that lets go). */
const decideStops = (m: Mem): void => {
  const scale = scaleOf(m)
  const sticky = m.kernel.stickiness(m.feel)
  const gapOf = (value: number) => hyp(m.pointer, anchorOf(m, value)) * scale
  if (decideFar(m, gapOf)) return
  const shown = byKey(m, m.shown)
  const current = gapOf(shown === undefined ? m.base[m.knob] : shown.act.value)
  let best = { key: m.shown, gap: current }
  const consider = (key: string, gap: number) => {
    if (gap < best.gap) best = { key, gap }
  }
  if (!(m.kernel.leavesStart && m.left)) consider("", gapOf(m.base[m.knob]))
  for (const s of m.states) if (!isBase(m, s.act)) consider(s.key, gapOf(s.act.value))
  if (best.key !== m.shown && best.gap + sticky < current) switchTo(m, best.key)
}

/** The zone the pointer is in, kept while it is within `stickiness` of the shown one. */
const decideZones = (m: Mem): void => {
  const scale = scaleOf(m)
  const sticky = m.kernel.stickiness(m.feel)
  const boxOf = (s: St): Scene.Box | undefined =>
    m.kernel.zonesOnScreen ? zoneIn(m.drawn, s.act.value) : s.scene && zoneIn(s.scene, s.act.value)
  const shown = byKey(m, m.shown)
  const box = shown && boxOf(shown)
  if (box !== undefined && outside(m.pointer, box) * scale < sticky) return
  for (const s of m.states) {
    const b = boxOf(s)
    if (
      s.scene !== undefined && s.penalty <= 0 && b !== undefined && outside(m.pointer, b) === 0 && !isBase(m, s.act)
    ) {
      return switchTo(m, s.key)
    }
  }
  switchTo(m, "")
}

/** The value a vary or a between takes at the pointer, from the grabbed point's place along the rail. */
const along = (m: Mem): number => {
  const dx = m.kernel.keepsGrip ? (m.grip.u - 0.5) * SIDE : 0
  return (m.pointer.x - dx - X0) / UNIT
}

const decideContinuous = (m: Mem): void => {
  if (m.kind === "vary") m.value = clamp(along(m), 0, 4)
  else {
    const values = Array.map(m.states, (s) => s.act.value)
    const distances = Array.map(values, (v) => hyp(m.pointer, anchorOf(m, v)) * scaleOf(m))
    m.weights = m.kept ?? m.kernel.weights(along(m), values, distances)
    m.value = Array.reduce(m.weights, 0, (sum, w, i) => sum + w * (values[i] ?? 0))
  }
  m.shown = m.knob
}

/**
 * Matches the pointer: a continuous kind every sample once matched, the rest on moves (and on every sample when zones
 * are read off the screen). A tremor sample never makes the first match (drag-semantics §1).
 */
export const decide = (m: Mem, tremor: boolean): void => {
  if (m.kind === "vary" || m.kind === "between") {
    if (!tremor || m.shown !== "") decideContinuous(m)
    return
  }
  if (tremor && !(m.kind === "zones" && m.kernel.zonesOnScreen)) return
  if (m.kind === "zones") decideZones(m)
  else decideStops(m)
}

/** One point the pointer passed, on the screen: admission paid by travel (or by time under tremor), then the match. */
const pass = (m: Mem, at: Point, t: number): void => {
  const p = toScene(m.zoom, at)
  const dt = Math.max(0, t - m.t)
  m.pointer = p
  m.t = t
  const travel = hyp(p, m.anchor) * scaleOf(m)
  const tremor = travel < m.kernel.jitter(m.feel)
  if (!tremor) m.anchor = p
  admitBy(m, tremor ? (m.feel.admitPx * dt) / m.feel.admitMs : m.kernel.admit(travel, m.feel))
  decide(m, tremor)
}

/**
 * A sample: each point a host coalesced into it passed in turn where the kernel matches them (drag-semantics §8), then
 * its own; every one feeds the velocity. True when it switched epochs.
 */
export const step = (m: Mem, sample: Drag.PointerSample): boolean => {
  const coalesced = sample.coalesced ?? []
  for (const c of coalesced) m.passed.push({ at: c.at, t: c.t, coalesced: true })
  m.passed.push({ at: sample.at, t: sample.t })
  if (m.passed.length > 64) m.passed.splice(0, m.passed.length - 64)
  m.seq = sample.seq
  const epoch = m.epoch
  for (const c of m.kernel.matchesCoalesced ? coalesced : []) pass(m, c.at, c.t)
  pass(m, sample.at, sample.t)
  return m.epoch !== epoch
}

/** Pays `paid` px of admission: penalties down, fades up. */
const admitBy = (m: Mem, paid: number): void => {
  const share = paid / m.feel.admitPx
  for (const s of m.states) {
    if (s.scene === undefined) continue
    s.penalty = Math.max(0, s.penalty - paid)
    s.fade = Math.min(1, s.fade + share)
  }
  const shown = m.shown === "" ? m.baseScene : byKey(m, m.shown)?.scene
  if (shown !== undefined) m.display.fade = Math.min(1, m.display.fade + share)
}

/** A render landed: kept unless it is of an older epoch; an unguessed state owes admission, a shown one fades in. */
export const land = (m: Mem, epoch: number, key: string, scene: Scene.Scene, order: number): void => {
  const st = byKey(m, key)
  if (epoch !== m.epoch || st === undefined || st.scene !== undefined) return
  if (m.kernel.dropsLateLandings && order < m.lastLanded) return
  m.lastLanded = Math.max(m.lastLanded, order)
  st.scene = scene
  if (m.kind === "between" && m.kernel.weightsAtFirstLanding) m.kept ??= m.weights
  st.penalty = m.kind === "zones" && !m.kernel.decideOnLanding ? m.feel.admitPx : 0
  st.fade = m.kernel.popsIn ? 1 : 0
  if (key === m.shown) m.display = { from: m.drawn, fade: m.kernel.popsIn || m.kernel.landsWhole ? 1 : 0 }
  if (m.kernel.decideOnLanding) decide(m, false)
}

/** The scene the drag shows now, before the chain's float, a rebase's reflow, or a lost part. */
const drawnOf = (m: Mem): Scene.Scene => {
  switch (m.kind) {
    case "vary":
      return draw({ ...m.base, b: m.value })
    case "between": {
      const scenes: Array<Scene.Scene> = [m.baseScene]
      const weights: Array<number> = [1]
      for (let i = 0; i < m.states.length; i++) {
        const s = m.states[i]
        if (s?.scene === undefined) continue
        const w = (m.weights[i] ?? 0) * s.fade
        scenes.push(s.scene)
        weights.push(w)
        weights[0] = (weights[0] ?? 0) - w
      }
      return blend(scenes, weights)
    }
    default: {
      if (farVary(m)) return draw({ ...m.base, [m.knob]: m.value })
      const shown = m.shown === "" ? m.baseScene : byKey(m, m.shown)?.scene
      return shown === undefined ? m.display.from : mix(m.display.from, shown, m.display.fade, m.kernel.paintAtOnce)
    }
  }
}

/** The held knob moved so the grabbed point sits under the pointer. */
const float = (m: Mem, scene: Scene.Scene): Scene.Scene => {
  const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (mk) => mk.part === m.part))
  if (!isRect(mark)) return scene
  const g = { x: mark.x + m.grip.u * mark.width, y: mark.y + m.grip.v * mark.height }
  return shiftPart(scene, m.part, { x: m.pointer.x - g.x, y: m.pointer.y - g.y })
}

/** The scene a preview shows. */
export const compose = (m: Mem): Scene.Scene => {
  if (m.ended === "cancelled") return m.startScene
  m.drawn = drawnOf(m)
  const floats = m.kind === "chain" || (m.kind === "vary" && ((m.floating && m.kernel.floats) || m.kernel.floatsVary))
  let scene = floats ? float(m, m.drawn) : m.drawn
  if (m.reflowFrom !== undefined) {
    const t = m.kernel.rebaseJumps ? 1 : clamp((m.t - m.reflowFrom.t0) / 150, 0, 1)
    scene = reflow(m.reflowFrom.from, scene, m.part, t)
  }
  if (m.switched && m.kernel.losesHeld) scene = withoutPart(scene, m.part)
  return scene
}

/** Whether the drag is continuous where it shows a state: a vary, a between, or stops under a far vary that has it. */
const continuous = (m: Mem): boolean => m.kind === "vary" || m.kind === "between" || farVary(m)

/** The shown state, the chain's composed with it. */
const shownOf = (m: Mem): Option.Option<Act> => {
  if (m.ended === "cancelled") return Option.none()
  if (continuous(m)) {
    return m.shown === "" ? Option.none() : Option.some({ knob: m.knob, value: m.value })
  }
  if (m.kind === "chain") {
    const last = m.kernel.chainKeepsFirst ? m.frames[0] : m.frames[m.frames.length - 1]
    return last === undefined ? Option.none() : Option.some(last.act)
  }
  const st = byKey(m, m.shown)
  return st === undefined ? Option.none() : Option.some(st.act)
}

/** Whether no mark of `b` is half a screen px from its place in `a` (any edge of its box), none new or gone. */
const within = (m: Mem, a: Scene.Scene, b: Scene.Scene): boolean => {
  const was = new Map(Array.map(a.marks, (mk) => [mk.id, Scene.bounds([mk])] as const))
  return a.marks.length === b.marks.length && Array.every(b.marks, (mk) => {
    const old = was.get(mk.id)
    const now = Scene.bounds([mk])
    if (old === undefined) return false
    const x = Math.abs(old.x - now.x)
    const y = Math.abs(old.y - now.y)
    const w = Math.abs(old.x + old.width - now.x - now.width)
    const h = Math.abs(old.y + old.height - now.y - now.height)
    return Math.max(x, y, w, h) * scaleOf(m) < 0.5
  })
}

/**
 * What a drop lands on now: the shown state, but nothing where a continuous drag's state is drawn within half a screen
 * px of the start's scene (out and back, its numbers are the start's).
 */
export const choiceOf = (m: Mem): Option.Option<Act> => {
  const back = continuous(m) && m.kernel.backLandsNothing &&
    within(m, m.baseScene, draw({ ...m.base, [m.knob]: m.value }))
  return back ? Option.none() : shownOf(m)
}

/** The shown state's key: the chain's switches joined, a continuous state its combinator's own. */
export const matchIdOf = (m: Mem): string => {
  if (m.ended === "cancelled") return ""
  if (m.kind === "chain") return Array.join(Array.map(m.frames, (f) => f.key), ">")
  if (continuous(m)) return m.shown === "" ? "" : m.kernel.continuousId(m.knob, m.value)
  return m.shown
}

/** The preview the memory shows, stamped. */
export const preview = (m: Mem, stamp: number, pending: number): Drag.Preview<Act> => {
  const scene = compose(m)
  m.composed = scene
  const choice = choiceOf(m)
  if (Option.isNone(m.firstChoice)) m.firstChoice = choice
  const velocity = m.switched && m.kernel.resetsVelocity ? { x: 0, y: 0 } : m.kernel.velocity(m.passed, m.t)
  m.switched = false
  return {
    pointerSeq: stamp,
    epoch: m.epoch,
    matchId: matchIdOf(m),
    choice,
    label: "",
    shown: shownOf(m),
    continuous: continuous(m) && m.shown !== "" && m.ended !== "cancelled",
    scene,
    pointer: m.pointer,
    velocity,
    drawn: Array.filter(m.states, (s) => s.scene !== undefined).length,
    states: m.states.length,
    settled: pending === 0
  }
}

/**
 * What a drop lands on, checked from the start by the target's `apply` (unless the engine drops the pointer's own place
 * unchecked).
 */
export const dropOf = (m: Mem, apply: (state: Slider, act: Act) => Option.Option<Slider>): Option.Option<Act> => {
  if (m.kernel.drop === "raw") {
    return Option.some({ knob: m.knob, value: Number.round((m.pointer.x - X0) / UNIT, 2) })
  }
  const choice = m.kernel.drop === "first" ? m.firstChoice : choiceOf(m)
  return Option.filter(choice, (act) => Option.isSome(apply(m.start, act)))
}

/** An edit from elsewhere: decided on what the drag holds, then the drag goes on from the new state, reflowing. */
export const rebase = (
  m: Mem,
  nextState: Slider,
  nextScene: Scene.Scene,
  options: Drag.RebaseOptions<Act> | undefined,
  drawsHeld: boolean
): Drag.Rebased<Act> => {
  const held: Drag.Held<Act> = { shown: choiceOf(m), choices: Array.map(m.states, (s) => s.act) }
  const decided: Drag.RebaseDecision = options?.decide?.(held) ?? { _tag: "Regenerate" }
  const decision: Drag.RebaseDecision = drawsHeld ? decided : { _tag: "Abort" }
  if (isAbort(decision)) {
    m.ended = "dropped"
    return { held, decision, epoch: m.epoch }
  }
  const keep = isRebase(decision) ? decision.keep : Array.map(m.states, (_, i) => i)
  const kept = Array.filterMap(keep, (i) => Result.fromNullishOr(m.states[i], () => undefined))
  m.reflowFrom = { from: m.composed, t0: m.t }
  m.oldScene = m.baseScene
  m.start = nextState
  m.startScene = nextScene
  m.base = nextState
  m.baseScene = nextScene
  m.frames = []
  m.epoch++
  m.states = Array.map(kept, (s) => ({
    ...s,
    scene: Option.getOrUndefined(Option.map(target.apply(nextState, s.act), draw)),
    askedIn: -1
  }))
  if (byKey(m, m.shown) === undefined) m.shown = ""
  m.display = { from: m.shown === "" ? nextScene : (byKey(m, m.shown)?.scene ?? nextScene), fade: 1 }
  return { held, decision, epoch: m.epoch }
}

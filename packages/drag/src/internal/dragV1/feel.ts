/**
 * The drag fuzzer and the feel laws (U-drag-algebra), with no browser (`DragTesting.feel`). Each run grabs a random
 * part of a drawn model, walks the pointer in steps of at most 2 px with pauses, and lands the renders nearest first,
 * in a random order, or slower than the pointer moves. The laws are checked on every frame of the plain core, the code
 * the engine runs; `escape` runs the engine itself. A white-box test: it reads the drag's memory, so it lives beside
 * the code it tests.
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Catalog from "./catalog/generate.ts"
import type { Override, Target } from "./dragTypes.ts"
import * as Engine from "./engine.ts"
import * as Land from "./land.ts"
import * as Match from "./match.ts"
import * as Memory from "./memory.ts"
import * as Nodes from "./nodes.ts"
import * as View from "./view.ts"

type Point = Scene.Point

/** A feel law, by name. */
export type Law = "reach" | "still" | "small" | "follow" | "blend" | "order" | "escape"

/** One fuzzed drag's start: a model and the scene it is drawn as. */
export interface Case<M> {
  /** The model the drag starts from. */
  readonly model: M
  /** The model drawn: the scene on screen, a part of which the run grabs. */
  readonly scene: Scene.Scene
}

/** One law's result: how many times it was checked, and the first counterexample, if any. */
export interface Result {
  /** The law checked. */
  readonly law: Law
  /** The law held on every check. */
  readonly ok: boolean
  /** How many times the law was checked, over every case. */
  readonly checked: number
  /** The first check that failed: its run, the part grabbed and what the law saw. */
  readonly counterexample?: unknown
  /** Which law failed, when one did. */
  readonly message?: string | undefined
}

const LAWS: ReadonlyArray<Law> = ["reach", "still", "small", "follow", "blend", "order", "escape"]
const EPS = 1e-6

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** A path: a point per frame, or `undefined` for a pause. Steps are at most 2 px. */
const pathOf = (rng: () => number, at: Point, aims: ReadonlyArray<Point>, steps: number): Array<Point | undefined> => {
  const out: Array<Point | undefined> = []
  let [p, aim] = [at, at]
  for (let i = 0; i < steps; i++) {
    if (rng() < 0.15) {
      out.push(undefined)
      continue
    }
    const a = i % 60 === 0 ? aims[Math.floor(rng() * aims.length)] : undefined
    if (a !== undefined) aim = { x: a.x + (rng() - 0.5) * 40, y: a.y + (rng() - 0.5) * 40 }
    const [d, turn, len] = [Memory.hyp(aim, p), (rng() - 0.5) * 1.2, 0.25 + rng() * 1.75]
    const [ux, uy] = d < 1e-9 ? [1, 0] : [(aim.x - p.x) / d, (aim.y - p.y) / d]
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    p = { x: p.x + len * (ux * c - uy * s), y: p.y + len * (ux * s + uy * c) }
    out.push(p)
  }
  return out
}

interface Tally {
  readonly counts: Record<Law, number>
  readonly fails: Partial<Record<Law, unknown>>
}

const stickinessOf = <M>(s: Nodes.Node<M>): number =>
  s._tag === "Closest" ? s.stickiness : "node" in s ? stickinessOf(s.node) : 8

const leafEff = <M>(l: Memory.Leaf<M>): Point | undefined => (l.geom._tag === "Point" ? l.geom.eff : undefined)
const leafTarget = <M>(l: Memory.Leaf<M>): Point | undefined => (l.geom._tag === "Point" ? l.geom.target : undefined)
const leafOk = <M>(l: Memory.Leaf<M>): boolean => l.status._tag === "Checked" || l.status._tag === "Drawn"

const shownKey = <M>(m: Memory.Memory<M>): string | undefined => {
  const a = m.shown.active
  return a._tag === "Empty" ? undefined : a._tag === "Vary" ? a.vary.key : a.leaf.key
}

/** A blend's scene at a point under the targets in force, deciding nothing. */
const blendAt = <M>(m: Memory.Memory<M>, p: Point): Scene.Scene | undefined => {
  const a = Match.decide(m, p, false).active
  const weights = a._tag === "Blended" ? a.weights : []
  return View.blend(
    Array.flatMap(weights, ([l, w]) => {
      const sc = Memory.leafScene(l)
      return sc === undefined ? [] : [[sc, w] as const]
    })
  )
}

const maxMove = (a: Scene.Scene | undefined, b: Scene.Scene | undefined, part: string): number => {
  if (!a || !b) return 0
  const was = new Map(Array.map(a.marks, (mk) => [mk.id, mk] as const))
  let most = 0
  for (const mk of b.marks) {
    const o = was.get(mk.id)
    if (o && mk.part !== part && "x" in mk && "x" in o) most = Math.max(most, Math.hypot(mk.x - o.x, mk.y - o.y))
  }
  return most
}

type Fail = (law: Law, data: Record<string, unknown>) => void

type Step = {
  readonly from: Point
  readonly p: Point
  readonly was: string | undefined
  readonly farWas: string
  readonly gaps: ReadonlyArray<number>
  readonly eff: ReadonlyArray<Point | undefined>
}

/**
 * Each `whenFar`'s gap, by its path as the match names it (`Match.decide`'s `far`): a `closest`'s or a `between`'s
 * spec at `.i`, a `whenFar`'s own at `.s` and its background at `.b`. Outer first.
 */
const whenFarGaps = <M>(root: Nodes.Node<M>): ReadonlyMap<string, number> => {
  const gaps = new Map<string, number>()
  const walk = (s: Nodes.Node<M>, path: string): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch":
      case "DropTarget":
      case "Vary":
        return
      case "Closest":
      case "Between":
        return Array.forEach(s.nodes, (c, i) => walk(c, `${path}.${i}`))
      case "WhenFar":
        gaps.set(path, s.gap)
        walk(s.node, `${path}.s`)
        return walk(s.background, `${path}.b`)
      case "Chaining":
      case "Floating":
      case "OnDrop":
      case "During":
      case "Transition":
        return walk(s.node, path)
      default:
        return s satisfies never
    }
  }
  walk(root, "")
  return gaps
}

/** The paths of the `whenFar`s a match took to their background (`far`: each path, then `;`). */
const farSides = (far: string): ReadonlySet<string> => new Set(Array.dropRight(String.split(far, ";"), 1))

/**
 * The gap of the `whenFar` a step took across: the outermost whose side changed, since taking one to its background
 * starts or stops matching the `whenFar`s there. 48 px, the default, where none is known.
 */
const crossedGap = (gaps: ReadonlyMap<string, number>, far: string, was: string): number => {
  const [now, before] = [farSides(far), farSides(was)]
  return Option.match(Array.findFirst(gaps, ([path]) => now.has(path) !== before.has(path)), {
    onNone: () => 48,
    onSome: ([, gap]) => gap
  })
}

/**
 * `small`: a state changes only across a boundary of the spec (a `whenFar` at its own gap, wherever it sits), and a
 * blend's targets move at most as the pointer.
 */
const checkSmall = <M>(
  counts: Tally["counts"],
  fail: Fail,
  farGaps: ReadonlyMap<string, number>,
  sigma: number,
  m: Memory.Memory<M>,
  step: Step,
  s: number
) => {
  counts.small++
  Array.forEach(m.list, (l, i) => {
    const e0 = step.eff[i]
    const e1 = leafEff(l)
    if (l.blended && e0 && e1 && Memory.hyp(e0, e1) > s + EPS) {
      fail("small", { leaf: l.key, step: s, moved: Memory.hyp(e0, e1) })
    }
  })
  const a = m.shown.active
  if (shownKey(m) === step.was || a._tag !== "Leaf") return
  const now = a.leaf
  if (m.shown.far !== step.farWas) {
    const [g, gap] = [Number.ReducerMin.combineAll(step.gaps), crossedGap(farGaps, m.shown.far, step.farWas)]
    if (g !== Infinity && Math.abs(g - gap) > 2 * s + EPS) fail("small", { at: step.p, whenFar: g })
    return
  }
  const old = step.was === undefined ? undefined : m.leaves.get(step.was)
  if (!old || old.geom._tag === "Zone" || now.geom._tag === "Zone") return
  const margin = (step.gaps[m.list.indexOf(old)] ?? Infinity) - (step.gaps[m.list.indexOf(now)] ?? Infinity)
  // Two infinite gaps leave no margin (Infinity - Infinity is NaN), and between counts NaN as out of range.
  if (globalThis.Number.isNaN(margin)) return
  if (!Number.between(margin, { minimum: sigma - EPS, maximum: sigma + 4 * s + EPS })) {
    fail("small", { at: step.p, from: old.key, to: now.key, margin, step: s })
  }
}

/** `blend` and `follow`: smooth blended motion and accurate vary tracking. */
const checkSmooth = <M>(counts: Tally["counts"], fail: Fail, m: Memory.Memory<M>, from: Point, p: Point, s: number) => {
  const a = m.shown.active
  if (a._tag === "Blended" && a.weights.length >= 2 && s > 0) {
    counts.blend++
    const scenes = Array.makeBy(
      9,
      (k) => blendAt(m, { x: from.x + ((p.x - from.x) * k) / 8, y: from.y + ((p.y - from.y) * k) / 8 })
    )
    const moves = Array.map(scenes.slice(1), (sc, k) => maxMove(scenes[k], sc, m.part))
    if (Number.ReducerMax.combineAll(moves) > (3 / 8) * Number.sumAll(moves) + 0.5) {
      fail("blend", { moves, step: s })
    }
  }
  if (a._tag !== "Vary") return
  const v = a.vary
  if (!v.scene || v.sceneParams !== v.params || v.node.params.length < 2) return
  if (v.node.constraint && !Array.every(v.node.constraint(v.params), (c) => c < -1e-6)) return
  counts.follow++
  const g = Memory.grabIn(v.scene, Memory.partAfter(m.part, v.choice), m.grab)
  if (!g || Memory.hyp(g, p) > 1) fail("follow", { at: p, grab: g })
}

/** `still`: renders landed while the pointer was still; the same state shown, the match the same, nothing moved. */
const checkStill = <M>(
  counts: Tally["counts"],
  fail: Fail,
  m: Memory.Memory<M>,
  was: string | undefined,
  eff: ReadonlyArray<Point | undefined>,
  before: Scene.Scene
) => {
  counts.still++
  const again = Match.decide(m, m.pointer, false).active
  const cur = m.shown.active
  const blendMoved = Array.some(m.list, (l, i) => l.blended && eff[i] !== undefined && leafEff(l) !== eff[i])
  const sameActive = cur._tag === again._tag && (
    cur._tag === "Empty" ||
    (cur._tag === "Leaf" && again._tag === "Leaf" && cur.leaf === again.leaf) ||
    (cur._tag === "Vary" && again._tag === "Vary" && cur.vary === again.vary) ||
    cur._tag === "Blended"
  )
  const moved = shownKey(m) !== was || blendMoved || (cur._tag !== "Blended" && !sameActive)
  const part = cur._tag === "Leaf" || cur._tag === "Blended" ? cur.leaf.part : m.part
  const [g0, g1] = [Memory.grabIn(before, part, m.grab), Memory.grabIn(View.frame(m).scene, part, m.grab)]
  const grabMoved = m.shown.floating && g0 !== undefined && g1 !== undefined && Memory.hyp(g0, g1) > EPS
  if (moved || grabMoved) fail("still", { shown: shownKey(m), was, grabMoved })
}

const runOne = <M>(
  t: Tally,
  target: Target<M>,
  { model, scene }: Case<M>,
  n: number,
  rng: () => number,
  check: Memory.Check<M>,
  drag: Override<M> | undefined
) =>
  Effect.gen(function*() {
    const parts = [...Memory.mainMarks(scene).keys()]
    const key = parts[Math.floor(rng() * parts.length)]
    const isEdge = key !== undefined && Catalog.hasEnds(target.catalog, String.split(key, "/")[0])
    const at = key === undefined
      ? undefined
      : Memory.grabIn(
        scene,
        key,
        isEdge
          ? { _tag: "End", end: rng() < 0.5 ? "from" : "to" }
          : { _tag: "Body", u: 0.2 + rng() * 0.6, v: 0.2 + rng() * 0.6 }
      )
    if (key === undefined || at === undefined) return
    const grab = Memory.grabOf(scene, key, at, isEdge)
    const root = Engine.specFor(target, { drag }, grab, at)(model, scene, key)
    const [sigma, farGaps] = [stickinessOf(root), whenFarGaps(root)]
    const renders = new Map<string, Scene.Scene | undefined>()
    const draw = (next: M) => target.render(next, scene)
    const fail: Fail = (law, data) => {
      t.fails[law] ??= { run: n, part: key, ...data }
    }
    const press = () => Match.press({ model, scene, part: key, at, root, check, grab, blend: target.blend })
    /**
     * A leaf's render landed in one memory, drawn once for every memory of the run. Each checks its own leaf first, as
     * the engine does before it draws one, so a leaf under a `between` on a join keeps its model there to be mixed.
     */
    const render = (m: Memory.Memory<M>, leaf: Memory.Leaf<M>) =>
      Effect.gen(function*() {
        const next = Land.nextModel(m, leaf)
        if (!renders.has(leaf.key)) renders.set(leaf.key, next === undefined ? undefined : yield* draw(next))
        Land.land(m, leaf, renders.get(leaf.key))
      })
    /** Each vary's newest solution and each blend's newest state by the join, drawn and landed, as the engine does first. */
    const landWanted = (m: Memory.Memory<M>) =>
      Effect.gen(function*() {
        for (const v of m.varies.values()) {
          if (!v.wanted) continue
          const ok = check(m.model, v.node.state(v.wanted).patch)
          Land.landVary(m, v, v.wanted, ok ? yield* draw(ok.next) : undefined)
        }
        for (const b of m.blends.values()) {
          if (!b.wanted) continue
          const ok = check(m.model, b.wanted.patch)
          Land.landBlend(b, b.wanted, ok ? yield* draw(ok.next) : undefined)
        }
      })
    const drive = (
      m: Memory.Memory<M>,
      path: ReadonlyArray<Point | undefined>,
      order: "nearest" | "random",
      rate: number,
      checkLaws: boolean
    ) =>
      Effect.gen(function*() {
        for (const p of path) {
          const [was, farWas, eff, from, before] = [
            shownKey(m),
            m.shown.far,
            Array.map(m.list, leafEff),
            m.pointer,
            View.frame(m).scene
          ]
          if (p && Match.glide(m, p)) m.shown = Match.decide(m, p, true)
          const gaps = Array.map(m.list, (l) => Match.gapOf(l, m.pointer))
          if (p) {
            Match.adoptPending(m)
            yield* landWanted(m)
            if (checkLaws) {
              const s = Memory.hyp(p, from)
              checkSmall(t.counts, fail, farGaps, sigma, m, { from, p, was, farWas, gaps, eff }, s)
              checkSmooth(t.counts, fail, m, from, p, s)
            }
          }
          const landing = rate >= 1 ? (p ? (rng() < 0.5 ? 1 : 0) : 1 + Math.floor(rng() * 2)) : rng() < rate ? 1 : 0
          for (let k = 0; k < landing; k++) {
            const job = Land.next(m)
            const open = Array.filter(m.list, (l) => !Memory.isDrawn(l) && !Memory.isBad(l))
            const leaf = order === "nearest"
              ? (job && "leaf" in job ? job.leaf : undefined)
              : open[Math.floor(rng() * open.length)]
            if (leaf) yield* render(m, leaf)
          }
          if (checkLaws && !p) checkStill(t.counts, fail, m, was, eff, before)
        }
      })
    const m = press()
    const aims = Array.flatMap(m.list, (l) => {
      const e = leafEff(l)
      return e ? [e] : []
    })
    const wander = Array.map([0, 1, 2], () => ({ x: at.x + (rng() - 0.5) * 300, y: at.y + (rng() - 0.5) * 300 }))
    const path = pathOf(rng, at, [...aims, ...wander], 400)
    const regime = n % 3
    yield* drive(m, path, regime === 1 ? "random" : "nearest", regime === 2 ? 0.1 : 1, true)
    t.counts.reach++
    const drop = View.frame(m).choice
    // A vary's state and a blend by the join are reached by the pointer, not listed.
    const known = !drop || m.shown.active._tag === "Vary" ||
      (m.shown.active._tag === "Blended" && m.shown.active.blend !== undefined) ||
      Array.some(Nodes.reach(root), (c) => c.key === drop.key)
    if (drop && (!known || !check(model, drop.patch))) fail("reach", { drop: drop.key, known })
    const checkOrder = () =>
      Effect.gen(function*() {
        const b = press()
        yield* drive(b, path, "random", 1, false)
        for (const x of [m, b]) {
          for (let job = Land.next(x); job && "leaf" in job; job = Land.next(x)) yield* render(x, job.leaf)
        }
        const both = (p: Point) => {
          Match.step(m, p)
          Match.step(b, p)
        }
        const c = m.pointer
        for (let k = 0; k < 2000 && !(View.frame(m).settled && View.frame(b).settled); k++) {
          both({ x: c.x + 10 * Math.cos(k / 5), y: c.y + 10 * Math.sin(k / 5) })
        }
        const targets = Array.flatMap(m.list, (l) => {
          const pt = leafTarget(l)
          return pt && leafOk(l) ? [pt] : []
        })
        const goal = targets[Math.floor(rng() * targets.length)] ?? c
        for (let p = m.pointer, k = 0; Memory.hyp(p, goal) > 0 && k < 5000; k++) {
          const d = Memory.hyp(p, goal)
          p = d <= 2 ? goal : { x: p.x + (2 * (goal.x - p.x)) / d, y: p.y + (2 * (goal.y - p.y)) / d }
          both(p)
        }
        const gaps = Array.filter(Array.map(m.list, (l) => Match.gapOf(l, goal)), (g) => g !== Infinity).sort(
          Number.Order
        )
        if (
          !View.frame(m).settled || !View.frame(b).settled ||
          (gaps.length >= 2 && (gaps[1] ?? 0) - (gaps[0] ?? 0) <= sigma)
        ) return
        t.counts.order++
        const [ka, kb] = [View.frame(m).choice?.key, View.frame(b).choice?.key]
        if (ka !== kb) fail("order", { a: ka, b: kb })
      })
    const checkEscape = () =>
      Effect.scoped(Effect.gen(function*() {
        const ref = Part.fromKey(key)
        if (ref._tag === "None") return
        const session = yield* Engine.launch({ target, model, scene, part: ref.value, at, options: { drag } })
        for (const p of path.slice(0, 40)) {
          if (p) yield* session.move(p)
          yield* Effect.yieldNow
        }
        yield* session.cancel
        const frame = yield* SubscriptionRef.get(session.frame)
        const drawn = Array.countBy(session.memory().list, Memory.isDrawn)
        for (let k = 0; k < 20; k++) yield* Effect.yieldNow
        t.counts.escape++
        const after = Array.countBy(session.memory().list, Memory.isDrawn)
        if (frame.choice !== undefined || frame.scene !== scene || after !== drawn) {
          fail("escape", { choice: frame.choice?.key, sameScene: frame.scene === scene, drawn, after })
        }
      }))
    if (n % 2 === 0) yield* checkOrder()
    if (n % 4 === 0) yield* checkEscape()
  })

/**
 * Runs the fuzzer once per case, in turn, and checks the laws. Runs take turns: renders landing nearest first, in a
 * random order, and nearest first but slower than the pointer (one frame in ten).
 */
export const feel = <M>(
  target: Target<M>,
  cases: ReadonlyArray<Case<M>>,
  options?: { readonly drag?: Override<M> | undefined }
): Effect.Effect<ReadonlyArray<Result>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const rng = mulberry(7)
    const t: Tally = { counts: { reach: 0, still: 0, small: 0, follow: 0, blend: 0, order: 0, escape: 0 }, fails: {} }
    const check = Engine.checkOf(target)
    for (let n = 0; n < cases.length; n++) {
      const run = cases[n]
      if (run !== undefined) yield* runOne(t, target, run, n, rng, check, options?.drag)
    }
    return Array.map(LAWS, (law): Result => {
      const example = t.fails[law]
      return example === undefined
        ? { law, ok: true, checked: t.counts[law] }
        : { law, ok: false, checked: t.counts[law], counterexample: example, message: `${law} failed` }
    })
  })

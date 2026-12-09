/**
 * The drag fuzzer and the feel laws (U-drag-algebra), with no browser. Each run draws a model, grabs a random part,
 * walks the pointer in steps of at most 2 px with pauses, and lands the renders nearest first, in a random order, or
 * slower than the pointer moves. The laws are checked on every frame of the plain core, the code the engine runs;
 * `escape` runs the engine itself.
 */
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Diagram from "../Diagram.ts"
import type * as Drag from "../Drag.ts"
import * as Catalog from "../internal/drag/catalog/generate.ts"
import * as Engine from "../internal/drag/engine.ts"
import * as Land from "../internal/drag/land.ts"
import * as Match from "../internal/drag/match.ts"
import * as Memory from "../internal/drag/memory.ts"
import * as Nodes from "../internal/drag/nodes.ts"
import * as View from "../internal/drag/view.ts"
import * as Part from "../Part.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"
import type { LawResult } from "./law.ts"

type Point = Scene.Point
type Law = "reach" | "still" | "small" | "follow" | "blend" | "order" | "escape"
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
    weights.flatMap(([l, w]) => {
      const sc = Memory.leafScene(l)
      return sc === undefined ? [] : [[sc, w] as const]
    })
  )
}

const maxMove = (a: Scene.Scene | undefined, b: Scene.Scene | undefined, part: string): number => {
  if (!a || !b) return 0
  const was = new Map(a.marks.map((mk) => [mk.id, mk] as const))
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

/** `small`: a state changes only across a boundary of the spec, and a blend's targets move at most as the pointer. */
const checkSmall = <M>(
  counts: Tally["counts"],
  fail: Fail,
  root: Nodes.Node<M>,
  sigma: number,
  m: Memory.Memory<M>,
  step: Step,
  s: number
) => {
  counts.small++
  m.list.forEach((l, i) => {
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
    const [g, gap] = [Math.min(...step.gaps), root._tag === "WhenFar" ? root.gap : 48]
    if (g !== Infinity && Math.abs(g - gap) > 2 * s + EPS) fail("small", { at: step.p, whenFar: g })
    return
  }
  const old = step.was === undefined ? undefined : m.leaves.get(step.was)
  if (!old || old.geom._tag === "Zone" || now.geom._tag === "Zone") return
  const margin = (step.gaps[m.list.indexOf(old)] ?? Infinity) - (step.gaps[m.list.indexOf(now)] ?? Infinity)
  if (margin < sigma - EPS || margin > sigma + 4 * s + EPS) {
    fail("small", { at: step.p, from: old.key, to: now.key, margin, step: s })
  }
}

/** `blend` and `follow`: smooth blended motion and accurate vary tracking. */
const checkSmooth = <M>(counts: Tally["counts"], fail: Fail, m: Memory.Memory<M>, from: Point, p: Point, s: number) => {
  const a = m.shown.active
  if (a._tag === "Blended" && a.weights.length >= 2 && s > 0) {
    counts.blend++
    const scenes = Array.from(
      { length: 9 },
      (_, k) => blendAt(m, { x: from.x + ((p.x - from.x) * k) / 8, y: from.y + ((p.y - from.y) * k) / 8 })
    )
    const moves = scenes.slice(1).map((sc, k) => maxMove(scenes[k], sc, m.part))
    if (Math.max(...moves) > (3 / 8) * moves.reduce((acc, b) => acc + b, 0) + 0.5) fail("blend", { moves, step: s })
  }
  if (a._tag !== "Vary") return
  const v = a.vary
  if (!v.scene || v.sceneParams !== v.params || v.node.params.length < 2) return
  if (v.node.constraint && !v.node.constraint(v.params).every((c) => c < -1e-6)) return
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
  const blendMoved = m.list.some((l, i) => l.blended && eff[i] !== undefined && leafEff(l) !== eff[i])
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

const runOne = <M, E>(
  t: Tally,
  diagram: Diagram.Diagram<M, E>,
  target: Drag.Target<M>,
  model: M,
  n: number,
  rng: () => number,
  check: Memory.Check<M>,
  drag: Drag.Override<M> | undefined
) =>
  Effect.gen(function*() {
    const scene = (yield* Diagram.draw(diagram)(model)).scene
    const parts = [...Memory.mainMarks(scene).keys()]
    const key = parts[Math.floor(rng() * parts.length)]
    const isEdge = key !== undefined && Catalog.hasEnds(target.catalog, key.slice(0, key.indexOf("/")))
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
    const root = Engine.specFor(target, { drag }, grab)(model, scene, key)
    const sigma = stickinessOf(root)
    const renders = new Map<string, Scene.Scene | undefined>()
    const draw = (next: M) => target.render(next, scene)
    const fail: Fail = (law, data) => {
      t.fails[law] ??= { run: n, part: key, ...data }
    }
    const press = () => Match.press({ model, scene, part: key, at, root, check, grab })
    const render = (m: Memory.Memory<M>, leaf: Memory.Leaf<M>) =>
      Effect.gen(function*() {
        if (!renders.has(leaf.key)) {
          const next = Land.nextModel(m, leaf)
          renders.set(leaf.key, next === undefined ? undefined : yield* draw(next))
        }
        Land.land(m, leaf, renders.get(leaf.key))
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
            m.list.map(leafEff),
            m.pointer,
            View.frame(m).scene
          ]
          if (p && Match.glide(m, p)) m.shown = Match.decide(m, p, true)
          const gaps = m.list.map((l) => Match.gapOf(l, m.pointer))
          if (p) {
            Match.adoptPending(m)
            for (const v of m.varies.values()) {
              if (!v.wanted) continue
              const ok = check(m.model, v.node.state(v.wanted).patch)
              Land.landVary(m, v, v.wanted, ok ? yield* draw(ok.next) : undefined)
            }
            if (checkLaws) {
              const s = Memory.hyp(p, from)
              checkSmall(t.counts, fail, root, sigma, m, { from, p, was, farWas, gaps, eff }, s)
              checkSmooth(t.counts, fail, m, from, p, s)
            }
          }
          const landing = rate >= 1 ? (p ? (rng() < 0.5 ? 1 : 0) : 1 + Math.floor(rng() * 2)) : rng() < rate ? 1 : 0
          for (let k = 0; k < landing; k++) {
            const job = Land.next(m)
            const open = m.list.filter((l) => !Memory.isDrawn(l) && !Memory.isBad(l))
            const leaf = order === "nearest"
              ? (job && "leaf" in job ? job.leaf : undefined)
              : open[Math.floor(rng() * open.length)]
            if (leaf) yield* render(m, leaf)
          }
          if (checkLaws && !p) checkStill(t.counts, fail, m, was, eff, before)
        }
      })
    const m = press()
    const aims = m.list.flatMap((l) => {
      const e = leafEff(l)
      return e ? [e] : []
    })
    const wander = [0, 1, 2].map(() => ({ x: at.x + (rng() - 0.5) * 300, y: at.y + (rng() - 0.5) * 300 }))
    const path = pathOf(rng, at, [...aims, ...wander], 400)
    const regime = n % 3
    yield* drive(m, path, regime === 1 ? "random" : "nearest", regime === 2 ? 0.1 : 1, true)
    t.counts.reach++
    const drop = View.frame(m).choice
    const known = !drop || m.shown.active._tag === "Vary" || Nodes.reach(root).some((c) => c.key === drop.key)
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
        const targets = m.list.flatMap((l) => {
          const pt = leafTarget(l)
          return pt && leafOk(l) ? [pt] : []
        })
        const goal = targets[Math.floor(rng() * targets.length)] ?? c
        for (let p = m.pointer, k = 0; Memory.hyp(p, goal) > 0 && k < 5000; k++) {
          const d = Memory.hyp(p, goal)
          p = d <= 2 ? goal : { x: p.x + (2 * (goal.x - p.x)) / d, y: p.y + (2 * (goal.y - p.y)) / d }
          both(p)
        }
        const gaps = m.list.map((l) => Match.gapOf(l, goal)).filter((g) => g !== Infinity).sort((x, y) => x - y)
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
        const drawn = session.memory().list.filter(Memory.isDrawn).length
        for (let k = 0; k < 20; k++) yield* Effect.yieldNow
        t.counts.escape++
        const after = session.memory().list.filter(Memory.isDrawn).length
        if (frame.choice !== undefined || frame.scene !== scene || after !== drawn) {
          fail("escape", { choice: frame.choice?.key, sameScene: frame.scene === scene, drawn, after })
        }
      }))
    if (n % 2 === 0) yield* checkOrder()
    if (n % 4 === 0) yield* checkEscape()
  })

/**
 * Runs the fuzzer over `models` and checks the laws. Runs take turns: renders landing nearest first, in a random
 * order, and nearest first but slower than the pointer (one frame in ten).
 */
export const feel = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  models: ReadonlyArray<M>,
  options?: { readonly runs?: number | undefined; readonly drag?: Drag.Override<M> | undefined }
): Effect.Effect<ReadonlyArray<LawResult & { readonly checked: number }>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const rng = mulberry(7)
    const t: Tally = { counts: { reach: 0, still: 0, small: 0, follow: 0, blend: 0, order: 0, escape: 0 }, fails: {} }
    const target = Diagram.draggable(diagram)
    const check = Engine.checkOf(target)
    for (let n = 0; n < (options?.runs ?? 24) && models.length > 0; n++) {
      const model = models[n % models.length]
      if (model !== undefined) yield* runOne(t, diagram, target, model, n, rng, check, options?.drag)
    }
    return LAWS.map((law) => {
      const example = t.fails[law]
      return example === undefined
        ? { law, ok: true, checked: t.counts[law] }
        : { law, ok: false, checked: t.counts[law], counterexample: example, message: `${law} failed` }
    })
  })

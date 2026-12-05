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
import * as Core from "../internal/drag.ts"
import * as Gen from "../internal/dragGen.ts"
import * as Engine from "../internal/dragStart.ts"
import * as Part from "../Part.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"

type Point = Scene.Point
type Law = "reach" | "still" | "small" | "follow" | "blend" | "order" | "escape"
const LAWS: ReadonlyArray<Law> = ["reach", "still", "small", "follow", "blend", "order", "escape"]
const EPS = 1e-6

export interface FeelOptions<M> {
  readonly runs?: number | undefined
  readonly steps?: number | undefined
  readonly seed?: number | undefined
  readonly width?: number | undefined
  readonly drag?: Drag.Override<M> | undefined
}

export interface FeelResult {
  readonly law: string
  readonly ok: boolean
  readonly checked: number
  readonly counterexample?: unknown
  readonly message?: string | undefined
}

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** A path: a point per frame, or `undefined` for a pause. Steps are at most 2 px. */
const pathOf = (rng: () => number, at: Point, aims: ReadonlyArray<Point>, steps: number): Array<Point | undefined> => {
  const out: Array<Point | undefined> = []
  let p = at
  let aim = at
  for (let i = 0; i < steps; i++) {
    if (rng() < 0.15) {
      out.push(undefined)
      continue
    }
    const a = i % 60 === 0 ? aims[Math.floor(rng() * aims.length)] : undefined
    if (a !== undefined) aim = { x: a.x + (rng() - 0.5) * 40, y: a.y + (rng() - 0.5) * 40 }
    const d = Core.hyp(aim, p)
    const turn = (rng() - 0.5) * 1.2
    const [ux, uy] = d < 1e-9 ? [1, 0] : [(aim.x - p.x) / d, (aim.y - p.y) / d]
    const len = 0.25 + rng() * 1.75
    p = {
      x: p.x + len * (ux * Math.cos(turn) - uy * Math.sin(turn)),
      y: p.y + len * (ux * Math.sin(turn) + uy * Math.cos(turn))
    }
    out.push(p)
  }
  return out
}

interface Tally {
  readonly counts: Record<Law, number>
  readonly fails: Partial<Record<Law, unknown>>
}
const fail = (t: Tally, law: Law, example: unknown): void => {
  t.fails[law] ??= example
}

/** One run's fixed parts: the model, the scene, the grabbed part and the spec. */
interface Run<M> {
  readonly n: number
  readonly model: M
  readonly scene: Scene.Scene
  readonly key: string
  readonly at: Point
  readonly grab: Core.Grab
  readonly root: Core.Node<M>
  readonly check: Core.Check<M>
  readonly sigma: number
  readonly draw: (model: M) => Effect.Effect<Scene.Scene, never, Text.TextMetrics>
  readonly renders: Map<string, Scene.Scene | undefined>
}

const stickinessOf = <M>(s: Core.Node<M>): number =>
  s._tag === "Closest" ? s.stickiness : "node" in s ? stickinessOf(s.node) : 8

const render = <M>(r: Run<M>, m: Core.Memory<M>, leaf: Core.Leaf<M>) =>
  Effect.gen(function*() {
    if (!r.renders.has(leaf.key)) {
      const next = Core.nextModel(m, leaf)
      r.renders.set(leaf.key, next === undefined ? undefined : yield* r.draw(next))
    }
    Core.land(m, leaf, r.renders.get(leaf.key))
  })

const renderVary = <M>(r: Run<M>, m: Core.Memory<M>) =>
  Effect.gen(function*() {
    for (const v of m.varies.values()) {
      const params = v.wanted
      if (params === undefined) continue
      const ok = r.check(m.model, v.node.state(params).patch)
      Core.landVary(m, v, params, ok === undefined ? undefined : yield* r.draw(ok.next))
    }
  })

const shownKey = <M>(m: Core.Memory<M>) => m.shown.vary?.key ?? m.shown.leaf?.key

/** A blend's scene at a point under the targets in force, deciding nothing. */
const blendAt = <M>(m: Core.Memory<M>, p: Point): Scene.Scene | undefined =>
  Core.blend(
    (Core.decide(m, p, false).weights ?? []).flatMap(([l, w]) => (l.scene === undefined ? [] : [[l.scene, w] as const]))
  )

const maxMove = (a: Scene.Scene | undefined, b: Scene.Scene | undefined, part: string): number => {
  if (a === undefined || b === undefined) return 0
  const was = new Map(a.marks.map((mk) => [mk.id, mk] as const))
  let most = 0
  for (const mk of b.marks) {
    const o = was.get(mk.id)
    if (o !== undefined && mk.part !== part && "x" in mk && "x" in o) {
      most = Math.max(most, Math.hypot(mk.x - o.x, mk.y - o.y))
    }
  }
  return most
}

/** `small`: a state changes only across a boundary of the spec, and a blend's targets move at most as the pointer. */
const small = <M>(t: Tally, r: Run<M>, m: Core.Memory<M>, step: {
  readonly p: Point
  readonly s: number
  readonly was: string | undefined
  readonly farWas: string
  readonly gaps: ReadonlyArray<number>
  readonly eff: ReadonlyArray<Point | undefined>
}) => {
  t.counts.small++
  m.list.forEach((l, i) => {
    const e0 = step.eff[i]
    if (l.blended && e0 !== undefined && l.eff !== undefined && Core.hyp(e0, l.eff) > step.s + EPS) {
      fail(t, "small", { run: r.n, part: r.key, leaf: l.key, step: step.s, moved: Core.hyp(e0, l.eff) })
    }
  })
  const now = m.shown.leaf
  if (shownKey(m) === step.was || m.shown.vary !== undefined || m.shown.weights !== undefined) return
  if (m.shown.far !== step.farWas) {
    const g = Math.min(...step.gaps)
    const gap = r.root._tag === "WhenFar" ? r.root.gap : 48
    if (g !== Infinity && Math.abs(g - gap) > 2 * step.s + EPS) {
      fail(t, "small", { run: r.n, part: r.key, at: step.p, whenFar: g })
    }
    return
  }
  const old = step.was === undefined ? undefined : m.leaves.get(step.was)
  if (old === undefined || now === undefined || old.zone !== undefined || now.zone !== undefined) return
  const margin = (step.gaps[m.list.indexOf(old)] ?? Infinity) - (step.gaps[m.list.indexOf(now)] ?? Infinity)
  if (margin < r.sigma - EPS || margin > r.sigma + 4 * step.s + EPS) {
    fail(t, "small", { run: r.n, part: r.key, at: step.p, from: old.key, to: now.key, margin, step: step.s })
  }
}

/** `blend`: split the step in eight; no eighth holds more than three eighths of the whole move (a jump holds all). */
const blendLaw = <M>(t: Tally, r: Run<M>, m: Core.Memory<M>, from: Point, p: Point, s: number) => {
  if (m.shown.weights === undefined || m.shown.weights.length < 2 || s === 0) return
  t.counts.blend++
  const scenes = Array.from(
    { length: 9 },
    (_, k) => blendAt(m, { x: from.x + ((p.x - from.x) * k) / 8, y: from.y + ((p.y - from.y) * k) / 8 })
  )
  const moves = scenes.slice(1).map((sc, k) => maxMove(scenes[k], sc, m.part))
  const whole = moves.reduce((a, b) => a + b, 0)
  if (Math.max(...moves) > (3 / 8) * whole + 0.5) fail(t, "blend", { run: r.n, moves, step: s })
}

/**
 * `follow`: a vary's render at the solved numbers puts the grabbed point under the pointer. A vary of one number (a
 * value along a scale) moves the point along one curve, which the pointer leaves as it pleases, so the law holds for a
 * vary of two numbers or more (a pin, a point's x and y).
 */
const follow = <M>(t: Tally, r: Run<M>, m: Core.Memory<M>, p: Point) => {
  const v = m.shown.vary
  if (v?.scene === undefined || v.sceneParams !== v.params || v.node.params.length < 2) return
  if (v.node.constraint !== undefined && !v.node.constraint(v.params).every((c) => c < -1e-6)) return
  t.counts.follow++
  const g = Core.grabIn(v.scene, Core.partAfter(m.part, v.choice), m.grab)
  if (g === undefined || Core.hyp(g, p) > 1) fail(t, "follow", { run: r.n, part: r.key, at: p, grab: g })
}

/** `still`: renders landed while the pointer was still; the same state shown, the match the same, nothing moved. */
const still = <M>(
  t: Tally,
  r: Run<M>,
  m: Core.Memory<M>,
  was: string | undefined,
  eff: ReadonlyArray<Point | undefined>,
  before: Scene.Scene
) => {
  t.counts.still++
  const again = Core.decide(m, m.pointer, false)
  const blendMoved = m.list.some((l, i) => l.blended && eff[i] !== undefined && l.eff !== eff[i])
  const moved = shownKey(m) !== was || blendMoved ||
    (m.shown.weights === undefined && (again.leaf !== m.shown.leaf || again.vary !== m.shown.vary))
  const part = m.shown.leaf?.part ?? m.part
  const g0 = Core.grabIn(before, part, m.grab)
  const g1 = Core.grabIn(Core.frame(m).scene, part, m.grab)
  const grabMoved = m.shown.floating && g0 !== undefined && g1 !== undefined && Core.hyp(g0, g1) > EPS
  if (moved || grabMoved) fail(t, "still", { run: r.n, part: r.key, shown: shownKey(m), was, grabMoved })
}

/** Drives a memory along the path, landing renders by `order` at `rate` per frame; checks the laws when `laws`. */
const drive = <M>(
  t: Tally | undefined,
  r: Run<M>,
  m: Core.Memory<M>,
  path: ReadonlyArray<Point | undefined>,
  rng: () => number,
  order: "nearest" | "random",
  rate: number
) =>
  Effect.gen(function*() {
    for (const p of path) {
      const was = shownKey(m)
      const farWas = m.shown.far
      const eff = m.list.map((l) => l.eff)
      const from = m.pointer
      const before = Core.frame(m).scene
      // `Core.step` in its parts, so the laws see the match before gliding targets are adopted.
      if (p !== undefined && Core.glide(m, p)) m.shown = Core.decide(m, p, true)
      const gaps = m.list.map((l) => Core.gapOf(l, m.pointer))
      if (p !== undefined) {
        Core.adoptPending(m)
        yield* renderVary(r, m)
        if (t !== undefined) {
          const s = Core.hyp(p, from)
          small(t, r, m, { p, s, was, farWas, gaps, eff })
          blendLaw(t, r, m, from, p, s)
          follow(t, r, m, p)
        }
      }
      // Renders land: one or two while still, at most one while moving; or, slower than the pointer, now and then.
      const landing = rate >= 1
        ? (p === undefined ? 1 + Math.floor(rng() * 2) : rng() < 0.5 ? 1 : 0)
        : rng() < rate
        ? 1
        : 0
      for (let k = 0; k < landing; k++) {
        const job = Core.next(m)
        const open = m.list.filter((l) => !l.drawn && l.check !== "bad")
        const leaf = order === "nearest"
          ? (job !== undefined && "leaf" in job ? job.leaf : undefined)
          : open[Math.floor(rng() * open.length)]
        if (leaf !== undefined) yield* render(r, m, leaf)
      }
      if (t !== undefined && p === undefined) still(t, r, m, was, eff, before)
    }
  })

/** `order`: the same path with renders landing in another order; once both settle, the same drop. */
const orderLaw = <M>(
  t: Tally,
  r: Run<M>,
  a: Core.Memory<M>,
  path: ReadonlyArray<Point | undefined>,
  rng: () => number
) =>
  Effect.gen(function*() {
    const b = Core.press({
      model: r.model,
      scene: r.scene,
      part: r.key,
      at: r.at,
      root: r.root,
      check: r.check,
      grab: r.grab
    })
    yield* drive(undefined, r, b, path, rng, "random", 1)
    for (const m of [a, b]) {
      for (let job = Core.next(m); job !== undefined && "leaf" in job; job = Core.next(m)) yield* render(r, m, job.leaf)
    }
    const both = (p: Point) => (Core.step(a, p), Core.step(b, p))
    const c = a.pointer
    for (let k = 0; k < 2000 && !(Core.frame(a).settled && Core.frame(b).settled); k++) {
      both({ x: c.x + 10 * Math.cos(k / 5), y: c.y + 10 * Math.sin(k / 5) })
    }
    const targets = a.list.flatMap((l) => (l.target !== undefined && l.check === "ok" ? [l.target] : []))
    const goal = targets[Math.floor(rng() * targets.length)] ?? c
    for (let p = a.pointer, k = 0; Core.hyp(p, goal) > 0 && k < 5000; k++) {
      const d = Core.hyp(p, goal)
      p = d <= 2 ? goal : { x: p.x + (2 * (goal.x - p.x)) / d, y: p.y + (2 * (goal.y - p.y)) / d }
      both(p)
    }
    const gaps = a.list.map((l) => Core.gapOf(l, goal)).filter((g) => g !== Infinity).sort((x, y) => x - y)
    const clear = gaps.length < 2 || (gaps[1] ?? 0) - (gaps[0] ?? 0) > r.sigma
    if (!Core.frame(a).settled || !Core.frame(b).settled || !clear) return
    t.counts.order++
    const ka = Core.frame(a).choice?.key
    const kb = Core.frame(b).choice?.key
    if (ka !== kb) fail(t, "order", { run: r.n, part: r.key, a: ka, b: kb })
  })

/** `escape`: the engine's cancel gives back exactly the start, and no render lands after it. */
const escape = <M>(
  t: Tally,
  diagram: Drag.Draggable<M>,
  r: Run<M>,
  path: ReadonlyArray<Point | undefined>,
  drag: Drag.Override<M> | undefined
) =>
  Effect.scoped(Effect.gen(function*() {
    const ref = Part.fromKey(r.key)
    if (ref._tag === "None") return
    const session = yield* Engine.start(diagram, r.model, r.scene, ref.value, r.at, { drag })
    for (const p of path.slice(0, 40)) {
      if (p !== undefined) yield* session.move(p)
      yield* Effect.yieldNow
    }
    yield* session.cancel
    const frame = yield* SubscriptionRef.get(session.frame)
    const drawn = session.memory().list.filter((l) => l.drawn).length
    for (let k = 0; k < 20; k++) yield* Effect.yieldNow
    t.counts.escape++
    const after = session.memory().list.filter((l) => l.drawn).length
    if (frame.choice !== undefined || frame.scene !== r.scene || after !== drawn) {
      fail(t, "escape", {
        run: r.n,
        part: r.key,
        choice: frame.choice?.key,
        sameScene: frame.scene === r.scene,
        drawn,
        after
      })
    }
  }))

/**
 * Runs the fuzzer over `models` and checks the laws. Runs take turns: renders landing nearest first, in a random
 * order, and nearest first but slower than the pointer (one frame in ten).
 */
export const feel = <M>(
  diagram: Drag.Draggable<M>,
  models: ReadonlyArray<M>,
  options?: FeelOptions<M>
): Effect.Effect<ReadonlyArray<FeelResult>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const rng = mulberry(options?.seed ?? 7)
    const t: Tally = { counts: { reach: 0, still: 0, small: 0, follow: 0, blend: 0, order: 0, escape: 0 }, fails: {} }
    const check = Engine.checkOf(diagram)
    const runs = options?.runs ?? 24
    for (let n = 0; n < runs && models.length > 0; n++) {
      const model = models[n % models.length]
      if (model === undefined) continue
      const scene = (yield* Diagram.draw(diagram)(model, { width: options?.width })).scene
      const parts = [...Core.mainMarks(scene).keys()]
      const key = parts[Math.floor(rng() * parts.length)]
      const at = key === undefined
        ? undefined
        : Core.grabIn(scene, key, { u: 0.2 + rng() * 0.6, v: 0.2 + rng() * 0.6, end: rng() < 0.5 ? "from" : "to" })
      if (key === undefined || at === undefined) continue
      const grab = Core.grabOf(scene, key, at, Gen.hasEnds(diagram.catalog, key.slice(0, key.indexOf("/"))))
      const root = Engine.specFor(diagram, { drag: options?.drag }, grab)(model, scene, key)
      const draw = (next: M) =>
        Effect.map(Diagram.draw(diagram)(next, { width: scene.fit.given, previous: scene }), (d) => d.scene)
      const r: Run<M> = {
        n,
        model,
        scene,
        key,
        at,
        grab,
        root,
        check,
        sigma: stickinessOf(root),
        draw,
        renders: new Map()
      }
      const m = Core.press({ model, scene, part: key, at, root, check, grab })
      const aims = m.list.flatMap((l) => (l.eff === undefined ? [] : [l.eff]))
      const wander = [0, 1, 2].map(() => ({ x: at.x + (rng() - 0.5) * 300, y: at.y + (rng() - 0.5) * 300 }))
      const path = pathOf(rng, at, [...aims, ...wander], options?.steps ?? 400)
      const regime = n % 3
      yield* drive(t, r, m, path, rng, regime === 1 ? "random" : "nearest", regime === 2 ? 0.1 : 1)
      // Reach: the drop is a state the spec reaches, and it passes the check.
      t.counts.reach++
      const drop = Core.frame(m).choice
      const known = drop === undefined || m.shown.vary !== undefined || Core.reach(root).some((c) => c.key === drop.key)
      if (drop !== undefined && (!known || check(model, drop.patch) === undefined)) {
        fail(t, "reach", { run: n, part: key, drop: drop.key, known })
      }
      if (n % 2 === 0) {
        yield* orderLaw(t, r, m, path, rng)
      }
      if (n % 4 === 0) {
        yield* escape(t, diagram, r, path, options?.drag)
      }
    }
    return LAWS.map((law): FeelResult => {
      const example = t.fails[law]
      const checked = t.counts[law]
      return example === undefined
        ? { law, ok: true, checked }
        : { law, ok: false, checked, counterexample: example, message: `${law} failed` }
    })
  })

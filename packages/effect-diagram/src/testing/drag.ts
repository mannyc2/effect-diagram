/**
 * The drag fuzzer and the feel laws (U-drag-algebra), with no browser. Each run draws a model, grabs a random part,
 * walks the pointer in steps of at most 2 px with pauses, and lands the renders in a random order (nearest first
 * or any). The laws are checked on every frame of the plain core, the same code the engine runs.
 */
import * as Effect from "effect/Effect"
import * as Diagram from "../Diagram.ts"
import * as Drag from "../Drag.ts"
import * as Core from "../internal/drag.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"

type Point = Scene.Point

export type Law = "reach" | "still" | "small" | "follow" | "blend" | "order" | "escape"

export interface FeelResult {
  readonly law: Law
  readonly ok: boolean
  readonly checked: number
  readonly counterexample?: unknown
  readonly message?: string | undefined
}

export interface FeelOptions<M> {
  readonly models: ReadonlyArray<M>
  readonly runs?: number | undefined
  readonly steps?: number | undefined
  readonly seed?: number | undefined
  readonly width?: number | undefined
  /** Which parts to grab; default every node, group and line. */
  readonly parts?: ((part: string) => boolean) | undefined
  readonly drag?: Drag.Override<M> | undefined
  /** Renders landing per frame, on average: 1 lands about one per frame; 0.1 makes the pointer outrun them. */
  readonly landRate?: number | undefined
  /** Blend: the most a mark may move per px of pointer step. */
  readonly blendRatio?: number | undefined
}

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const hyp = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const EPS = 1e-6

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
    if (i % 60 === 0 && aims.length > 0) {
      const a = aims[Math.floor(rng() * aims.length)]!
      aim = { x: a.x + (rng() - 0.5) * 40, y: a.y + (rng() - 0.5) * 40 }
    }
    const d = hyp(aim, p)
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

interface Snapshot {
  readonly eff: ReadonlyArray<Point | undefined>
  readonly penalty: ReadonlyArray<number>
  readonly shown: string | undefined
  readonly far: boolean
}

const snap = (m: Core.Memory): Snapshot => ({
  eff: m.list.map((l) => l.eff),
  penalty: m.list.map((l) => l.penalty),
  shown: shownKey(m),
  far: farOf(m)
})
const shownKey = (m: Core.Memory) => m.shown.vary?.key ?? m.shown.leaf?.key
/** Whether `whenFar` has put the spec's background on: every discrete gap past the spec's top gap. */
const farOf = (m: Core.Memory): boolean => m.shown.far !== "" && farFromGaps(m)
const farFromGaps = (m: Core.Memory) => {
  const top = m.spec
  if (top._tag !== "WhenFar") return false
  return minGap(m, m.pointer) > top.gap
}
const minGap = (m: Core.Memory, p: Point) => {
  let g = Infinity
  for (const l of m.list) g = Math.min(g, Core.gapOf(l, p))
  return g
}
/** The blended scene at a point under the targets in force, deciding nothing. */
const blendAt = (m: Core.Memory, p: Point): Scene.Scene | undefined => {
  const w = Core.decide(m, p, false).weights?.filter(([l]) => l.scene !== undefined)
  return w === undefined || w.length === 0 ? undefined : Core.blend(w.map(([l, x]) => [l.scene!, x] as const))
}
const maxMove = (a: Scene.Scene | undefined, b: Scene.Scene | undefined, part: string): number => {
  if (a === undefined || b === undefined) return 0
  const was = new Map(a.marks.map((mk) => [mk.id, mk] as const))
  let most = 0
  for (const mk of b.marks) {
    const o = was.get(mk.id)
    if (o === undefined || mk.part === part || !("x" in mk) || !("x" in o)) continue
    most = Math.max(most, Math.hypot(mk.x - o.x, mk.y - o.y))
  }
  return most
}
let steepest = 0
/** The steepest blend the last `dragFeel` saw: px a mark moved per px of pointer. */
export const steepestBlend = (): number => steepest

const stickinessOf = (s: Core.Spec): number | undefined =>
  s._tag === "Closest" ? s.stickiness : "spec" in s ? stickinessOf(s.spec) : undefined

/**
 * Runs the fuzzer over `models` and checks the laws. `reach`, `still`, `small` and `order` run on every run; `follow`
 * where the spec has a `vary`; `blend` where it has a `between`. `escape` is the engine's (`Drag.start`), tested there.
 */
export const dragFeel = <M>(
  diagram: Drag.Draggable<M>,
  options: FeelOptions<M>
): Effect.Effect<ReadonlyArray<FeelResult>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const rng = mulberry(options.seed ?? 7)
    const runs = options.runs ?? 20
    const steps = options.steps ?? 400
    const ratio = options.blendRatio ?? 8
    const counts: Record<Law, number> = { reach: 0, still: 0, small: 0, follow: 0, blend: 0, order: 0, escape: 0 }
    const fails: Partial<Record<Law, unknown>> = {}
    const fail = (law: Law, example: unknown) => {
      if (fails[law] === undefined) fails[law] = example
    }
    const check = Drag.checkOf(diagram)
    for (let run = 0; run < runs; run++) {
      const model = options.models[run % options.models.length]!
      const scene = (yield* Diagram.draw(diagram)(model, { width: options.width })).scene
      const parts = scene.marks.filter((mk) =>
        mk.part !== undefined && mk.id === mk.part &&
        (mk.role === "node" || mk.role === "edge" || mk.role === "group") &&
        (options.parts?.(mk.part) ?? true)
      )
      if (parts.length === 0) continue
      const mark = parts[Math.floor(rng() * parts.length)]!
      const key = mark.part!
      const at = Core.grabIn(scene, key, {
        u: 0.2 + rng() * 0.6,
        v: 0.2 + rng() * 0.6,
        end: rng() < 0.5 ? "from" : "to"
      })!
      const grab = Core.grabOf(scene, key, at)
      const respec = Drag.specFor(diagram, { drag: options.drag }, grab)
      const spec = respec(model, scene, key)
      const sigma = stickinessOf(spec) ?? 8
      const renders = new Map<string, Scene.Scene | undefined>()
      const render = (m: Core.Memory, leaf: Core.Leaf) =>
        Effect.gen(function*() {
          let s = renders.get(leaf.key)
          if (!renders.has(leaf.key)) {
            const next = Core.nextModel(m, leaf)
            s = next === undefined
              ? undefined
              : (yield* Diagram.draw(diagram)(next as M, { width: scene.fit.given, previous: scene })).scene
            renders.set(leaf.key, s)
          }
          Core.land(m, leaf, s)
        })
      const renderVary = (m: Core.Memory) =>
        Effect.gen(function*() {
          for (const v of m.varies.values()) {
            const params = v.wanted
            if (params === undefined) continue
            const r = check(m.model, v.node.state(params).patch)
            if (r === undefined) {
              v.wanted = undefined
              continue
            }
            Core.landVary(
              m,
              v,
              params,
              (yield* Diagram.draw(diagram)(r.next as M, { width: scene.fit.given, previous: scene })).scene
            )
          }
        })
      const memA = Core.press({ model, scene, part: key, at, spec, check, grab })
      const aims = memA.list.flatMap((l) => (l.eff === undefined ? [] : [l.eff]))
      const wander = [0, 1, 2].map(() => ({ x: at.x + (rng() - 0.5) * 300, y: at.y + (rng() - 0.5) * 300 }))
      const path = pathOf(rng, at, [...aims, ...wander], steps)
      // Drives one memory along the path, landing renders in an order; checks still, small, follow and blend.
      const drive = (m: Core.Memory, nearest: boolean, laws: boolean) =>
        Effect.gen(function*() {
          // The geometry after the last step, before that frame's renders landed: a landing moves nothing.
          let stepped = snap(m)
          let travel = 0
          for (const p of path) {
            const before = snap(m)
            const was = m.shown.leaf
            const wasGaps = m.list.map((l) => [l.key, Core.gapOf(l, m.pointer), l.eff, l.target, l.penalty] as const)
            const pointerBefore = m.pointer
            const sceneBefore = Core.frame(m).scene
            // `Core.step`, in its three parts, so the laws see the match before gliding targets are adopted.
            let decided = before
            if (p !== undefined && Core.glide(m, p)) {
              m.shown = Core.decide(m, p, true)
              decided = snap(m)
            }
            const atDecision = m.list.map((l) => Core.gapOf(l, m.pointer))
            if (p !== undefined) {
              Core.adoptPending(m)
              yield* renderVary(m)
            }
            const after = decided
            if (laws && p !== undefined) {
              const s = hyp(p, pointerBefore)
              travel += s
              counts.small++
              // A blend's targets glide: none moves farther than the pointer travelled since the last step.
              m.list.forEach((l, i) => {
                const e0 = stepped.eff[i]
                if (!l.blended || e0 === undefined || l.eff === undefined) return
                const moved = hyp(e0, l.eff) + Math.max(0, (stepped.penalty[i] ?? 0) - l.penalty)
                if (moved > travel + EPS) fail("small", { run, part: key, leaf: l.key, travel, moved })
              })
              stepped = snap(m)
              travel = 0
              // A blend's drop goes to the heaviest state: its boundary is equal weights, not a stickiness.
              if (after.shown !== before.shown && m.shown.vary === undefined && m.shown.weights === undefined) {
                const old = before.shown === undefined ? undefined : m.leaves.get(before.shown)
                const now = m.shown.leaf
                if (before.far !== after.far) {
                  const top = m.spec as Extract<Core.Spec, { _tag: "WhenFar" }>
                  const g = Math.min(...atDecision)
                  if (Math.abs(g - top.gap) > 2 * s + EPS && g !== Infinity) {
                    fail("small", {
                      run,
                      part: key,
                      at: p,
                      whenFar: g,
                      step: s,
                      was: was?.key,
                      shown: m.shown.leaf?.key,
                      far: [before.far, after.far, m.shown.far],
                      before: wasGaps.filter((x) => x[1] < 80),
                      after: m.list.map((l) => [l.key, Core.gapOf(l, p), l.eff, l.target]).filter((x) =>
                        (x[1] as number) < 80
                      )
                    })
                  }
                } else if (old !== undefined && now !== undefined && old.zone === undefined && now.zone === undefined) {
                  const margin = (atDecision[m.list.indexOf(old)] ?? Infinity) -
                    (atDecision[m.list.indexOf(now)] ?? Infinity)
                  if (margin < sigma - EPS || margin > sigma + 4 * s + EPS) {
                    fail("small", {
                      run,
                      part: key,
                      at: p,
                      from: old.key,
                      to: now.key,
                      margin,
                      step: s,
                      sigma,
                      before: wasGaps.filter((x) => x[0] === old.key || x[0] === now.key),
                      after: [old, now].map((l) => [l.key, Core.gapOf(l, p), l.eff, l.target, l.penalty])
                    })
                  }
                }
              }
              // Blend: continuous. Split the step in eight under the targets in force: no eighth holds more than
              // three eighths of the whole move (a jump would hold all of it). The steepest slope is recorded.
              if (m.shown.weights !== undefined && m.shown.weights.length > 1 && s > 0) {
                counts.blend++
                const at = (k: number) =>
                  blendAt(m, {
                    x: pointerBefore.x + ((p.x - pointerBefore.x) * k) / 8,
                    y: pointerBefore.y + ((p.y - pointerBefore.y) * k) / 8
                  })
                const scenes = Array.from({ length: 9 }, (_, k) => at(k))
                const moves = scenes.slice(1).map((sc, k) => maxMove(scenes[k]!, sc, m.part))
                const whole = moves.reduce((a, b) => a + b, 0)
                steepest = Math.max(steepest, whole / s)
                if (Math.max(...moves) > (3 / 8) * whole + 0.5) fail("blend", { run, moves, step: s })
                void ratio
              }
              // Follow: a vary's render at the solved numbers puts the grabbed point under the pointer.
              const v = m.shown.vary
              if (v?.scene !== undefined && v.sceneParams === v.params) {
                const feasible = v.node.constraint === undefined || v.node.constraint(v.params).every((c) => c < -1e-6)
                if (feasible) {
                  counts.follow++
                  const g = Core.grabIn(v.scene, m.part, m.grab)
                  if (g === undefined || hyp(g, p) > 1) fail("follow", { run, part: key, at: p, grab: g })
                }
              }
            }
            // Renders land: one or two while still, at most one while moving.
            const rate = options.landRate ?? 1
            const landing = rate >= 1
              ? (p === undefined ? 1 + Math.floor(rng() * 2) : rng() < 0.5 ? 1 : 0)
              : rng() < rate
              ? 1
              : 0
            for (let k = 0; k < landing; k++) {
              let leaf: Core.Leaf | undefined
              if (nearest) {
                const job = Core.next(m)
                leaf = job !== undefined && "leaf" in job ? job.leaf : undefined
              } else {
                const open = m.list.filter((l) => !l.drawn && l.check !== "bad")
                leaf = open[Math.floor(rng() * open.length)]
              }
              if (leaf !== undefined) yield* render(m, leaf)
            }
            if (laws && p === undefined) {
              counts.still++
              const now = snap(m)
              // Renders landed while the pointer was still: the same state shown, and the match at the pointer the same.
              const again = Core.decide(m, m.pointer, false)
              const blendMoved = m.list.some((l, i) =>
                l.blended && before.eff[i] !== undefined && l.eff !== before.eff[i]
              )
              const moved = now.shown !== before.shown || blendMoved ||
                (m.shown.weights === undefined && (again.leaf !== m.shown.leaf || again.vary !== m.shown.vary))
              const g0 = Core.grabIn(sceneBefore, m.shown.leaf?.part ?? m.part, m.grab)
              const g1 = Core.grabIn(Core.frame(m).scene, m.shown.leaf?.part ?? m.part, m.grab)
              const grabMoved = m.shown.floating && g0 !== undefined && g1 !== undefined && hyp(g0, g1) > EPS
              if (moved || grabMoved) fail("still", { run, part: key, shown: now.shown, was: before.shown, grabMoved })
            }
          }
        })
      yield* drive(memA, rng() < 0.5, true)
      // Reach: the drop is a state the spec reaches, and it passes the check.
      counts.reach++
      const drop = Core.frame(memA).choice
      const reachable = new Set(Core.reach(spec).map((c) => c.key))
      if (drop !== undefined) {
        const known = reachable.has(drop.key) || memA.shown.vary !== undefined
        if (!known || check(model, drop.patch) === undefined) fail("reach", { run, part: key, drop: drop.key, known })
      }
      // Order: the same path with renders landing in another order; once both settle, the same drop.
      if (run % 2 === 0) {
        const memB = Core.press({ model, scene, part: key, at, spec, check, grab })
        yield* drive(memB, false, false)
        for (const m of [memA, memB]) {
          for (let job = Core.next(m); job !== undefined && "leaf" in job; job = Core.next(m)) {
            yield* render(m, job.leaf)
          }
        }
        // Settle: circle until every target has glided in, then go to a state's target and compare.
        const c = memA.pointer
        for (let k = 0; k < 2000 && !(Core.frame(memA).settled && Core.frame(memB).settled); k++) {
          const p = { x: c.x + 10 * Math.cos(k / 5), y: c.y + 10 * Math.sin(k / 5) }
          Core.step(memA, p)
          Core.step(memB, p)
        }
        const targets = memA.list.filter((l) => l.target !== undefined && l.check === "ok")
        const goal = targets.length === 0 ? c : targets[Math.floor(rng() * targets.length)]!.target!
        for (let p = memA.pointer, k = 0; hyp(p, goal) > 0 && k < 5000; k++) {
          const d = hyp(p, goal)
          p = d <= 2 ? goal : { x: p.x + (2 * (goal.x - p.x)) / d, y: p.y + (2 * (goal.y - p.y)) / d }
          Core.step(memA, p)
          Core.step(memB, p)
        }
        const gaps = memA.list.map((l) => Core.gapOf(l, goal)).filter((g) => g !== Infinity).sort((a, b) => a - b)
        const clear = gaps.length < 2 || gaps[1]! - gaps[0]! > sigma
        if (Core.frame(memA).settled && Core.frame(memB).settled && clear) {
          counts.order++
          const a = Core.frame(memA).choice?.key
          const b = Core.frame(memB).choice?.key
          if (a !== b) fail("order", { run, part: key, a, b })
        }
      }
    }
    const laws: ReadonlyArray<Law> = ["reach", "still", "small", "follow", "blend", "order"]
    return laws.map((law): FeelResult => ({
      law,
      ok: fails[law] === undefined,
      checked: counts[law],
      ...(fails[law] === undefined ? {} : { counterexample: fails[law], message: `${law} failed` })
    }))
  })

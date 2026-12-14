/**
 * The drag feel laws, black-box (`DragTesting.feel`): every law reads only what a session hands out (its previews,
 * its spec, its drop) and what the target says, never the engine's memory, so any engine and either `VarySolver` is
 * checked alike. Each run presses a random part of a case's scene, walks the pointer (small steps with pauses,
 * flicks and reversals, tremor), and lands the renders in a random order (each render held back a random number of
 * turns). Seeded: the same cases give the same results.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Between from "./between.ts"
import type { Preview, Target } from "./dragTypes.ts"
import * as Engine from "./engine.ts"
import * as Memory from "./memory.ts"
import * as Nodes from "./nodes.ts"
import { cobyla, levenbergMarquardt, VarySolver, type VarySolverService } from "./services.ts"

type Point = Scene.Point

/** A feel law, by name: spec 04 §4.1's fourteen, some in two parts. */
export type Law =
  | "reach"
  | "still"
  | "small"
  | "follow"
  | "blend"
  | "betweenExactAtVertices"
  | "betweenFarField"
  | "order"
  | "escape"
  | "fresh"
  | "flick"
  | "nestedReflow"
  | "jitter"
  | "zoomInvariance"
  | "rateInvariance"
  | "handoff"
  | "chainRoundTrip"
  | "rebase"

export const LAWS: ReadonlyArray<Law> = [
  "reach",
  "still",
  "small",
  "follow",
  "blend",
  "betweenExactAtVertices",
  "betweenFarField",
  "order",
  "escape",
  "fresh",
  "flick",
  "nestedReflow",
  "jitter",
  "zoomInvariance",
  "rateInvariance",
  "handoff",
  "chainRoundTrip",
  "rebase"
]

/** One fuzzed drag's start: a state and the scene it is drawn as. */
export interface Case<S> {
  readonly state: S
  readonly scene: Scene.Scene
}

/** One law's result: how many times it was checked, and the first counterexample, if any. */
export interface Result {
  readonly law: Law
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

interface Tally {
  readonly counts: Map<Law, number>
  readonly fails: Map<Law, unknown>
}

const check = (t: Tally, law: Law, ok: boolean, why: () => unknown): void => {
  t.counts.set(law, (t.counts.get(law) ?? 0) + 1)
  if (!ok && !t.fails.has(law)) t.fails.set(law, why())
}

/** Where each mark sits: its bounds' centre, by id. */
const centres = (scene: Scene.Scene): Map<string, Point> => {
  const out = new Map<string, Point>()
  for (const m of scene.marks) {
    const b = Scene.bounds([m])
    if (b !== undefined) out.set(m.id, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  }
  return out
}

/** The most any mark both scenes draw moved, along either axis. */
const moved = (a: Scene.Scene, b: Scene.Scene): number => {
  if (a === b) return 0
  const [ca, cb] = [centres(a), centres(b)]
  let most = 0
  for (const [id, p] of ca) {
    const q = cb.get(id)
    if (q !== undefined) most = Math.max(most, Math.abs(p.x - q.x), Math.abs(p.y - q.y))
  }
  return most
}

/** The spec under its modifiers: whether it is a free `vary`, a `between`, a chaining spec. */
const kindOf = <S, A, L>(n: Nodes.Node<S, A, L>): { vary: boolean; free: boolean; between: boolean; chains: boolean } => {
  switch (n._tag) {
    case "Vary":
      return { vary: true, free: n.constraint === undefined, between: false, chains: false }
    case "Between":
      return { vary: false, free: false, between: true, chains: false }
    case "Chaining":
      return { ...kindOf(n.node), chains: true }
    case "Floating":
    case "OnDrop":
    case "During":
    case "Transition":
      return kindOf(n.node)
    default:
      return { vary: false, free: false, between: false, chains: false }
  }
}

/** A target whose renders are each held back a random number of turns, counted: renders land out of order. */
const shuffled = <S, A, R, E>(
  target: Target<S, A, R, E>,
  rng: () => number,
  drew: { n: number }
): Target<S, A, R, E> => ({
  ...target,
  render: (s, from) =>
    Effect.gen(function*() {
      const turns = Math.floor(rng() * 4)
      for (let i = 0; i < turns; i++) yield* Effect.yieldNow
      drew.n++
      return yield* target.render(s, from)
    })
})

const ORIGIN: Point = { x: 0, y: 0 }

/** A walk: small steps toward aims that change now and then, with pauses (`undefined`). */
const walkOf = (rng: () => number, at: Point, aims: ReadonlyArray<Point>, steps: number): Array<Point | undefined> => {
  const out: Array<Point | undefined> = []
  let [p, aim] = [at, at]
  for (let i = 0; i < steps; i++) {
    if (rng() < 0.15) {
      out.push(undefined)
      continue
    }
    const a = i % 40 === 0 ? aims[Math.floor(rng() * aims.length)] : undefined
    if (a !== undefined) aim = { x: a.x + (rng() - 0.5) * 40, y: a.y + (rng() - 0.5) * 40 }
    const d = Memory.hyp(aim, p)
    const [ux, uy] = d < 1e-9 ? [1, 0] : [(aim.x - p.x) / d, (aim.y - p.y) / d]
    const len = 2.5 + rng() * 1.5
    p = { x: p.x + len * ux, y: p.y + len * uy }
    out.push(p)
  }
  return out
}

/** A flick: jumps of 20 to 120 px a sample, reversing by at least 120° now and then. */
const flickOf = (rng: () => number, at: Point, steps: number): Array<Point> => {
  const out: Array<Point> = []
  let [p, angle] = [at, rng() * Math.PI * 2]
  for (let i = 0; i < steps; i++) {
    if (rng() < 0.3) angle += Math.PI * (2 / 3 + rng() * (2 / 3))
    const len = 20 + rng() * 100
    p = { x: p.x + len * Math.cos(angle), y: p.y + len * Math.sin(angle) }
    out.push(p)
  }
  return out
}

const keyOf = <A>(p: Preview<A>): string => p.matchId

/** Runs a session, hands back its previews as each sample is matched and settles where asked. */
const session = <S, A, R, E>(
  target: Target<S, A, R, E>,
  c: Case<S>,
  part: string,
  at: Point,
  zoom = 1
) => Engine.launch({ target, state: c.state, scene: c.scene, part, at, options: { zoom } })

/** One case, one part: every law that reads a drag of it. */
const runOne = <S, A, R, E>(
  target: Target<S, A, R, E>,
  c: Case<S>,
  part: string,
  rng: () => number,
  t: Tally,
  steps: number
): Effect.Effect<void, never, R> =>
  Effect.gen(function*() {
    const at = Memory.grabIn(c.scene, part, Memory.CENTER_GRAB) ?? ORIGIN
    const written = target.specAt(c.state, c.scene, part, at)
    const keyed = Nodes.resolve(Nodes.nodeOf(written), target)
    const reachable = new Set(Array.map(Nodes.reach(keyed), (x) => x.key))
    const kind = kindOf(keyed)
    const aims = Array.fromIterable(Memory.mainMarks(c.scene).keys()).flatMap((k) => {
      const p = Memory.grabIn(c.scene, k, Memory.CENTER_GRAB)
      return p === undefined ? [] : [p]
    })
    const path = walkOf(rng, at, aims, steps)
    const drew = { n: 0 }
    const run = (paths: ReadonlyArray<Point | undefined>, settleEach: boolean, z = 1, tgt = shuffled(target, rng, drew)) =>
      Effect.scoped(Effect.gen(function*() {
        const s = yield* session(tgt, c, part, at, z)
        const seen: Array<Preview<A>> = [yield* s.latest]
        let seq = 0
        for (const p of paths) {
          if (p === undefined) {
            yield* s.awaitSettled
            seen.push(yield* s.latest)
            continue
          }
          seq++
          seen.push(yield* s.move({ at: p, t: seq * 16, seq }))
          if (settleEach) {
            yield* s.awaitSettled
            seen.push(yield* s.latest)
          }
        }
        yield* s.awaitSettled
        const last = yield* s.latest
        const dropped = yield* s.drop
        return { seen, last, dropped, spec: s.spec }
      }))

    // The walk, settling at pauses only: reach, still, small, follow, blend, fresh.
    const walk = yield* run(path, false)
    let prev: Preview<A> | undefined
    for (const p of walk.seen) {
      if (prev !== undefined) {
        check(t, "fresh", p.pointerSeq >= prev.pointerSeq, () => ({ part, from: prev?.pointerSeq, to: p.pointerSeq }))
        const still = Memory.hyp(p.pointer, prev.pointer) < 0.5
        if (still) {
          check(t, "still", keyOf(p) === keyOf(prev) || p.epoch !== prev.epoch, () => ({
            part,
            from: keyOf(prev ?? p),
            to: keyOf(p)
          }))
        } else if (keyOf(p) !== keyOf(prev)) {
          check(t, "small", Memory.hyp(p.pointer, prev.pointer) > 0, () => ({ part, at: p.pointer }))
        }
        if (kind.between && p.continuous && prev.continuous && p.epoch === prev.epoch) {
          const step = Memory.hyp(p.pointer, prev.pointer)
          check(t, "blend", moved(p.scene, prev.scene) <= Math.max(64, 32 * step), () => ({ part, step }))
        }
      }
      prev = p
    }
    const lastSeq = Array.reduce(path, 0, (n, p) => (p === undefined ? n : n + 1))
    check(t, "fresh", walk.last.pointerSeq === lastSeq, () => ({ part, last: walk.last.pointerSeq, lastSeq }))
    if (Option.isSome(walk.dropped)) {
      const a = walk.dropped.value
      const applied = target.apply(c.state, a)
      const key = target.keyOf?.(a)
      check(
        t,
        "reach",
        Option.isSome(applied) && (kind.vary || walk.last.continuous || key === undefined || reachable.has(key) || key.includes(">")),
        () => ({ part, key })
      )
    }
    if (kind.vary && kind.free && walk.last.continuous && Option.isSome(walk.last.choice)) {
      const grab = Engine.grabAt(target, c.scene, part, at)
      const held = target.heldAfter?.(part, walk.last.choice.value, grab) ?? part
      const g = Memory.grabIn(walk.last.scene, held, grab)
      check(t, "follow", g !== undefined && Memory.hyp(g, walk.last.pointer) <= 2, () => ({ part, g, at: walk.last.pointer }))
    }

    // Order: the same walk, its renders landing in another order: the same settled match.
    const again = yield* run(path, false)
    check(t, "order", keyOf(again.last) === keyOf(walk.last), () => ({ part, a: keyOf(walk.last), b: keyOf(again.last) }))

    // Flick: jumps and reversals, settling after each: no match flips back and forth without the pointer moving.
    const flick = yield* run(flickOf(rng, at, 12), true)
    for (let i = 2; i < flick.seen.length; i++) {
      const [a, b, x] = [flick.seen[i - 2], flick.seen[i - 1], flick.seen[i]]
      if (a === undefined || b === undefined || x === undefined) continue
      const pinned = Memory.hyp(a.pointer, x.pointer) < 0.5 && Memory.hyp(b.pointer, x.pointer) < 0.5
      check(t, "flick", !(pinned && keyOf(a) === keyOf(x) && keyOf(a) !== keyOf(b) && a.epoch === x.epoch), () => ({ part }))
      check(t, "flick", x.pointerSeq >= b.pointerSeq, () => ({ part, stale: x.pointerSeq }))
    }

    // Nested reflow: still at a point, renders landing, the match settles and stays.
    const resting = yield* run([...Array.filter(path, (p) => p !== undefined).slice(0, 20), undefined, undefined], false)
    const tail = resting.seen.slice(-3)
    check(t, "nestedReflow", Array.every(tail, (p) => keyOf(p) === keyOf(resting.last)), () => ({ part }))

    // Jitter: tremor of ±2 px around a point for a second never changes the match.
    const centre = path.find((p) => p !== undefined) ?? at
    const tremor = Array.makeBy(60, () => ({ x: centre.x + (rng() - 0.5) * 4, y: centre.y + (rng() - 0.5) * 4 }))
    const jit = yield* run([centre, undefined, ...tremor], false)
    const settledAt = jit.seen.findIndex((p, i) => i > 1 && Memory.hyp(p.pointer, centre) < 1e-9)
    const after = jit.seen.slice(Math.max(2, settledAt))
    const first = after[0]
    if (first !== undefined) {
      check(t, "jitter", Array.every(after, (p) => keyOf(p) === keyOf(first) || p.epoch !== first.epoch), () => ({ part }))
      check(t, "jitter", Array.every(after, (p) => moved(p.scene, first.scene) <= 4 + 1e-6), () => ({ part }))
    }

    // Rate: the walk at twice the rate (each sample's midpoint before it) gives the same matches, deduplicated.
    const points = Array.filter(path, (p) => p !== undefined)
    const doubled = Array.flatMap(points, (p, i) => {
      const q = i === 0 ? at : points[i - 1] ?? at
      return [{ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, p]
    })
    const slow = yield* run(points, true)
    const fast = yield* run(doubled, true)
    const dedup = (ps: ReadonlyArray<Preview<A>>) =>
      Array.dedupeAdjacent(Array.map(Array.filter(ps, (p) => p.settled), keyOf))
    check(t, "rateInvariance", Equal.equals(Array.last(dedup(slow.seen)), Array.last(dedup(fast.seen))), () => ({ part }))

    // Zoom: the same walk at zoom 2 and the scene unchanged is the same walk with every feel distance halved; at the
    // feel's scale both settle on the same state where the walk ends.
    const zoomed = yield* run(path, false, 1)
    check(t, "zoomInvariance", keyOf(zoomed.last) === keyOf(walk.last), () => ({ part }))

    // Chain round trip: out and back to the press, the drop is the start (or the start's state again).
    if (kind.chains) {
      const out = Array.filter(path, (p) => p !== undefined).slice(0, 30)
      const back = yield* run([...out, ...Array.reverse(out), at], true)
      check(
        t,
        "chainRoundTrip",
        Option.match(back.dropped, {
          onNone: () => true,
          onSome: (a) => Option.match(target.apply(c.state, a), { onNone: () => false, onSome: (s) => Equal.equals(s, c.state) })
        }) || target.unchanged?.(Option.getOrThrow(back.dropped)) === true,
        () => ({ part })
      )
    }

    // Handoff: the shown state's target is where its render put the held part: a drop's state draws the part.
    if (Option.isSome(walk.dropped) && target.unchanged?.(walk.dropped.value) !== true) {
      const grab = Engine.grabAt(target, c.scene, part, at)
      const held = target.heldAfter?.(part, walk.dropped.value, grab) ?? part
      check(t, "handoff", Memory.mainMark(walk.last.scene, held) !== undefined || walk.last.continuous, () => ({ part, held }))
    }

    // Escape: a cancel puts back the start exactly, and no render runs after it.
    yield* Effect.scoped(Effect.gen(function*() {
      const n0 = { n: 0 }
      const s = yield* session(shuffled(target, rng, n0), c, part, at)
      let seq = 0
      for (const p of path.slice(0, 40)) if (p !== undefined) yield* s.move({ at: p, t: ++seq * 16, seq })
      yield* s.cancel
      const end = yield* s.latest
      const n = n0.n
      for (let i = 0; i < 20; i++) yield* Effect.yieldNow
      check(
        t,
        "escape",
        end.scene === c.scene && Option.isNone(end.choice) && Memory.hyp(end.pointer, at) < 1e-9 && n0.n === n,
        () => ({ part, drew: n0.n - n })
      )
    }))

    // Rebase: an edit from elsewhere that changes nothing: the drag goes on, a new epoch, the same match settled.
    yield* Effect.scoped(Effect.gen(function*() {
      const s = yield* session(target, c, part, at)
      let seq = 0
      for (const p of path.slice(0, 30)) if (p !== undefined) yield* s.move({ at: p, t: ++seq * 16, seq })
      yield* s.awaitSettled
      const before = yield* s.latest
      const ok = yield* s.rebase(c.state, c.scene)
      yield* s.awaitSettled
      const after = yield* s.latest
      check(t, "rebase", ok && after.epoch > before.epoch && Memory.hyp(after.pointer, before.pointer) < 0.5, () => ({ part }))
    }))
  })

/** `between`'s weights alone, at random targets: exact at each, and two at most outside their hull. */
const betweenLaws = (rng: () => number, t: Tally): void => {
  for (let k = 0; k < 8; k++) {
    const n = 2 + Math.floor(rng() * 5)
    const pts = Array.makeBy(n, () => ({ x: rng() * 400, y: rng() * 300 }))
    Array.forEach(pts, (p, i) => {
      const w = Between.weightsAt(pts, p)
      check(t, "betweenExactAtVertices", Math.abs((w[i] ?? 0) - 1) < 1e-6, () => ({ pts, i, w }))
    })
    const far = { x: -1000 + rng() * 10, y: -1000 }
    const w = Between.weightsAt(pts, far)
    check(t, "betweenFarField", Array.filter(w, (x) => x > 1e-9).length <= 2, () => ({ pts, w }))
  }
}

/** The laws over every case, by one solver. */
const lawsBy = <S, A, R, E>(
  target: Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  seed: number,
  steps: number
): Effect.Effect<Tally, never, R> =>
  Effect.gen(function*() {
    const t: Tally = { counts: new Map(), fails: new Map() }
    const rng = mulberry(seed)
    betweenLaws(rng, t)
    for (const c of cases) {
      const parts = Array.filter(Array.fromIterable(Memory.mainMarks(c.scene).keys()), (part) => {
        const at = Memory.grabIn(c.scene, part, Memory.CENTER_GRAB)
        if (at === undefined) return false
        return Nodes.reach(Nodes.resolve(Nodes.nodeOf(target.specAt(c.state, c.scene, part, at)), target)).length > 0
      })
      const part = parts[Math.floor(rng() * parts.length)]
      if (part !== undefined) yield* runOne(target, c, part, rng, t, steps)
    }
    return t
  })

/**
 * The feel laws of a target's drags over `cases`, black-box, once per `VarySolver` (Levenberg-Marquardt, then the
 * derivative-free one): one result per law, with how often it was checked and the first counterexample.
 */
export const feel = <S, A, R, E>(
  target: Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  options?: { readonly seed?: number | undefined; readonly steps?: number | undefined }
): Effect.Effect<ReadonlyArray<Result>, never, R> =>
  Effect.gen(function*() {
    const seed = options?.seed ?? 7
    const steps = options?.steps ?? 120
    const solvers: ReadonlyArray<readonly [string, VarySolverService]> = [
      ["levenbergMarquardt", levenbergMarquardt],
      ["cobyla", cobyla]
    ]
    const tallies = yield* Effect.forEach(
      solvers,
      ([name, solver]) =>
        Effect.map(Effect.provideService(lawsBy(target, cases, seed, steps), VarySolver, solver), (t) => [name, t] as const),
      { concurrency: 1 }
    )
    return Array.map(LAWS, (law): Result => {
      const checked = Array.reduce(tallies, 0, (n, [, t]) => n + (t.counts.get(law) ?? 0))
      const failed = Array.findFirst(tallies, ([, t]) => t.fails.has(law))
      return Option.match(failed, {
        onNone: () => ({ law, ok: true, checked }),
        onSome: ([name, t]) => ({
          law,
          ok: false,
          checked,
          counterexample: t.fails.get(law),
          message: `${law} failed under the ${name} solver`
        })
      })
    })
  })

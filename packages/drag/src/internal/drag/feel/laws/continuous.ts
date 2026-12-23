/**
 * The laws on continuous states (a `vary`, a `between`'s blend), read off the previews marked `continuous`: `follow`
 * (the grabbed point is no farther from the pointer than the nearest listed state would put it), `blend` (marks glide
 * with the pointer, never jump, and no frame shows more than the pointer explains with the fade it pays for; the state
 * shown glides too), `betweenExactAtVertices` (at an anchor the preview is that state's render, at twins' either's) and
 * `betweenFarField` (far outside the anchors, a blend mixes at most two of the listed renders). The weights themselves
 * are not in a preview: the last two laws read them off the scene, which is as close as a black box gets.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type * as Drag from "../../../../Drag.ts"
import type { Ctx } from "../context.ts"
import { check, holds, HZ120, rest, type Run, type Seen, settledPreview } from "../drive.ts"
import { shownFrom, type Starts, startsOf, walkKeeping } from "../epochs.ts"
import {
  type Anchor,
  anchorPoints,
  arrive,
  heldGrip,
  heldIn,
  missOf,
  pressAt,
  readySession,
  screenAnchors,
  settleFrames
} from "../look.ts"
import { line, middleOf, shuffle, through, toSegment } from "../paths.ts"
import { isRated, leewayOf, type Near, type Outrun, outrunNear, ratesNear } from "../rate.ts"
import { type Drawn, drawnOf, hyp, idsOf, markChange, mostChanged, partMarks, type Point } from "../space.ts"
import { sameAction } from "./stamps.ts"

/** Two previews held to the rate, and the scene each is read by: the one it shows, or its state's own. */
interface Step<A> {
  readonly seen: readonly [Seen<A>, Seen<A>]
  readonly scenes: readonly [Scene.Scene, Scene.Scene]
}

/**
 * Each continuous preview, settled or not, with the last settled one before it in its epoch, none but continuous ones
 * between: the last whose scene stands for its state (an unsettled preview's need not yet: drag-semantics §5).
 */
const sinceSettled = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<Step<A>> => {
  const out: Array<Step<A>> = []
  let last: Seen<A> | undefined
  for (const b of seen) {
    const { continuous, epoch, scene, settled } = b.preview
    if (continuous && last?.preview.epoch === epoch) {
      out.push({ seen: [last, b], scenes: [last.preview.scene, scene] })
    }
    last = !continuous ? undefined : settled ? b : last
  }
  return out
}

/** Each settled continuous preview with the settled one before it in its epoch, none but continuous ones between. */
const settledPairs = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<Step<A>> =>
  Array.filter(sinceSettled(seen), ({ seen: [, b] }) => b.preview.settled)

/**
 * Holds each step to the rate: no mark changes more than twice what the listed states change per px of the pointer's
 * move, at the press or where either preview's state is (`near`), and half a px, and as much as two the pointer passes
 * and cannot tell apart change it (`rate.ts`), and `paid` px besides, by the pointer's move and its time. Where the
 * listed states give no rate, there is none to hold it to.
 */
const kept = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  near: Near<A, R>,
  steps: ReadonlyArray<Step<A>>,
  says: (most: Outrun, d: number) => string,
  paid: (d: number, dt: number) => number = () => 0
) =>
  Effect.forEach(steps.length > 0 && isRated(leewayOf(ctx)) ? steps : [], ({ scenes, seen }) =>
    Effect.gen(function*() {
      const [{ sample: from }, { preview, sample: to }] = seen
      const d = hyp(from.at, to.at)
      const most = yield* outrunNear(ctx, near, seen, scenes, d, paid(d, to.t - from.t))
      yield* holds(ctx, most.change <= most.allowed, says(most, d), () => ({
        allowed: most.allowed,
        at: to.at,
        matchId: preview.matchId,
        settled: preview.settled
      }))
    }), { concurrency: 1, discard: true })

/** Continuous previews glide: from one settled preview to the next in an epoch (`settledPairs`), as `kept` holds them. */
export const glides = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>, near: Near<A, R>) =>
  kept(
    ctx,
    near,
    settledPairs(run.seen),
    (most, d) => `mark ${most.id} jumped ${most.change.toFixed(2)} px as the pointer moved ${d.toFixed(2)} px`
  )

/**
 * How much of a whole fade the pointer pays for from one sample to another, `d` px and `dt` ms apart (spec 04 §3.1's
 * `FeelConfig`): moving, its travel over `admitPx`, a third a frame at most; within `jitterPx` of where it last moved,
 * by time, over `admitMs`. The larger of the two, since a preview does not say which a sample was, over a frame's time
 * at least.
 */
const admitted = <S, A, R, E>(ctx: Ctx<S, A, R, E>, d: number, dt: number): number => {
  const time = Math.max(dt, HZ120)
  const moving = Math.min(d / ctx.feel.admitPx, time / HZ120 / 3)
  const still = time / ctx.feel.admitMs
  return Math.max(moving, still)
}

/**
 * A frame shows no more than the pointer explains, with the fade it pays for: from the last settled continuous preview
 * in an epoch to each continuous preview after it, settled or not (`sinceSettled`), no mark changes more than `glides`
 * allows over the pointer's move (twice the listed rate, half a px, and what two it passes and cannot tell apart
 * change), which a continuous match may show at once, unfaded, as it tracks the pointer (JOIN_FADES), and the share of
 * a whole fade the pointer pays for over that move and its time (`admitted`), counted as the scene's diagonal as
 * `still` counts it. What moves marks further than the pointer explains fades in over the scene on screen as the
 * pointer pays (drag-semantics §5), and a frame that shows more of it, while its renders run too, jumps.
 */
const paced = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>, near: Near<A, R>) =>
  kept(
    ctx,
    near,
    sinceSettled(run.seen),
    (most, d) =>
      `mark ${most.id} moved ${most.change.toFixed(2)} px from the last settled frame, past the ${
        most.allowed.toFixed(2)
      } px the pointer's ${d.toFixed(2)} px move explains with the fade it pays for`,
    (d, dt) => admitted(ctx, d, dt) * ctx.diag
  )

/**
 * The state a preview shows, drawn by the law through the target's own `render` from its epoch's own start (the
 * press's, or a switch's: `epochs.ts`): what it shows applied to the start's state (to the press's where the target
 * chains, whose previews say their state from the press). None where it shows nothing, or what its epoch's spec lists.
 */
const drawShown = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  starts: Starts<S, A>,
  p: Drag.Preview<A>
): Effect.Effect<Result.Result<Option.Option<Scene.Scene>, string>, never, R> =>
  Effect.gen(function*() {
    if (Option.isNone(p.shown)) return Result.succeed(Option.none())
    const shown = p.shown.value
    const start = starts.get(p.epoch) ?? Result.fail(`its start is not known: epoch ${p.epoch} was never seen`)
    if (Result.isFailure(start)) return Result.fail(start.failure)
    if (Array.some(start.success.listed, (l) => sameAction(ctx, l, shown))) return Result.succeed(Option.none())
    return Result.map(yield* shownFrom(ctx, start.success, shown), (at) => Option.some(at.scene))
  })

/**
 * The state a continuous preview shows glides as its picture does, however that fades: where two settled continuous
 * previews in an epoch (`settledPairs`) each show a state its spec does not list (a vary's numbers, a blend by its
 * join; not a blend's heaviest member, listed, which stands for it till its join's render lands), each drawn from the
 * epoch's own start (`drawShown`), no mark changes from one to the next more than `glides` allows. A frame whose state
 * cannot be drawn so (its start not known, or the target refusing it or failing to render it there) is counted, and
 * fails the law: never skipped unseen.
 */
const statesGlide = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  run: Run<S, A, R, E>,
  starts: Starts<S, A>,
  near: Near<A, R>
) =>
  Effect.gen(function*() {
    const steps = settledPairs(run.seen)
    if (steps.length === 0 || !isRated(leewayOf(ctx))) return
    const drawings = new Map(
      yield* Effect.forEach(
        new Set(Array.flatMap(steps, (step) => step.seen)),
        (s) => Effect.map(drawShown(ctx, starts, s.preview), (drawing) => [s, drawing] as const),
        { concurrency: 1 }
      )
    )
    const drawn = (s: Seen<A>) =>
      Option.flatten(Option.flatMap(Option.fromUndefinedOr(drawings.get(s)), Result.getSuccess))
    const states = Array.flatMap(steps, ({ seen }): ReadonlyArray<Step<A>> =>
      Option.match(Option.all([drawn(seen[0]), drawn(seen[1])]), {
        onNone: () => [],
        onSome: (scenes) => [{ seen, scenes }]
      }))
    yield* kept(ctx, near, states, (most, d) =>
      `the state shown jumped: mark ${most.id} moved ${most.change.toFixed(2)} px as the pointer moved ${
        d.toFixed(2)
      } px`)
    // Every frame that shows a state its spec does not list, and those of them that cannot be drawn, with why.
    const frames = Array.filter([...drawings], ([, d]) =>
      Result.isFailure(d) || Option.isSome(d.success))
    const undrawn = Array.flatMap(frames, ([s, d]) => (Result.isFailure(d) ? [{ s, why: d.failure }] : []))
    const [first] = undrawn
    if (first === undefined) {
      return
    }
    yield* check(
      false,
      `${undrawn.length} of ${frames.length} frames show a state that cannot be drawn from its epoch's start (epoch ${first.s.preview.epoch}: ${first.why})`,
      () => ({ at: first.s.sample.at, matchId: first.s.preview.matchId })
    )
  })

/** The anchors on the screen, in a seeded order, with points `reach` px past the first and the last. */
const sweep = <S, A, R, E>(ctx: Ctx<S, A, R, E>, reach: number): ReadonlyArray<Point> => {
  const points = shuffle(ctx.random, anchorPoints(ctx))
  const m = middleOf(points)
  const out = (p: Point) => {
    const d = hyp(p, m)
    return d < 1
      ? { x: p.x + reach, y: p.y }
      : { x: p.x + ((p.x - m.x) * reach) / d, y: p.y + ((p.y - m.y) * reach) / d }
  }
  const past = (end: Option.Option<Point>) => Option.toArray(Option.map(end, out))
  return [...past(Array.head(points)), ...points, ...past(Array.last(points))]
}

/**
 * How far from `p` a listed state could put the grabbed point: the nearest anchor, or where two anchors lie under a px
 * apart, both within a px of `p`, the farther of them, the pointer telling the two apart no more than `glides` does
 * (feel/rate.ts `Twins`; spec 04 §4.1 item 4, M2).
 */
const twinReach = (anchors: ReadonlyArray<Point>, p: Point): number => {
  const by = Array.filter(anchors, (a) => hyp(a, p) <= 1)
  const twins = Array.filter(by, (a) => Array.some(by, (b) => b !== a && hyp(a, b) < 1))
  return Math.max(
    Number.ReducerMin.combineAll(Array.map(anchors, (a) => hyp(a, p))),
    ...Array.map(twins, (a) => hyp(a, p))
  )
}

/**
 * At rest `settleFrames` samples at each of `ends`, past the anchors, a settled continuous preview that shows a state
 * its epoch's spec does not list (a vary's numbers, a blend by its join) is that state's render, drawn from the
 * epoch's own start (`drawShown`), landed and faded in (drag-semantics §5): every mark within half a screen px of where
 * the render draws it, the held part too, which past the numbers' reach stays where they stop (§7). Read at rest, not
 * on every settled frame, which may still be fading a landing in (law 2); a state that cannot be drawn so is
 * `statesGlide`'s to count. A held part the engine floats (`Driver.floats`, `withFloating`) is drawn on the pointer
 * instead: its grabbed point within half a px of it, every other mark where the render draws it (spec 04 §4.1 item 4).
 */
const drawnAtRest = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  run: Run<S, A, R, E>,
  specs: Map<number, Drag.Spec<S, A>>,
  ends: ReadonlyArray<Point>
) =>
  Effect.gen(function*() {
    for (const end of ends) {
      for (const [e, spec] of yield* walkKeeping(run, line(run.sample.at, end, 6))) {
        if (!specs.has(e)) specs.set(e, spec)
      }
      yield* rest(run, settleFrames(ctx))
      const p = yield* settledPreview(run)
      if (!p.continuous) continue
      const drawing = yield* drawShown(ctx, yield* startsOf(ctx, run.seen, specs), p)
      if (Result.isFailure(drawing) || Option.isNone(drawing.success)) continue
      const floats = ctx.driver.floats?.(specs.get(p.epoch) ?? ctx.spec, p.matchId) ?? false
      const held = floats ? partMarks(p.scene, heldIn(ctx, p)) : undefined
      const most = mostChanged(ctx, p.scene, drawing.success.value, held)
      const miss = floats ? missOf(ctx, p, end) : 0
      const what = most.change > 0.5
        ? `mark ${most.id} is ${most.change.toFixed(2)} px from where the state shown draws it`
        : `the floating part's grabbed point is ${miss.toFixed(2)} px from the pointer`
      yield* holds(
        ctx,
        most.change <= 0.5 && miss <= 0.5,
        `at rest past the anchors, ${what}`,
        () => ({ pointer: end, matchId: p.matchId })
      )
    }
  })

/**
 * `follow`: in a settled continuous preview the grabbed point is no farther from the pointer than the pointer is from
 * the nearest listed state's anchor (and half a px): under it wherever a listed state could put it. Near two anchors
 * under a px apart, the farther of them (`twinReach`): an engine may show either. At rest at each end of the walk, past
 * the anchors, the preview is the state it shows, drawn (`drawnAtRest`).
 */
export const follow = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  readySession(ctx, function*(run) {
    const anchors = anchorPoints(ctx)
    if (anchors.length === 0) return
    const from = run.seen.length
    const swept = sweep(ctx, 40)
    const specs = yield* walkKeeping(run, through(run.sample.at, swept, 1.5))
    for (const { preview: p, sample: { at } } of run.seen.slice(from)) {
      if (!p.continuous || !p.settled) continue
      const reach = twinReach(anchors, at)
      const miss = missOf(ctx, p, at)
      yield* holds(
        ctx,
        miss <= reach + 0.5,
        `the grabbed point is ${miss.toFixed(2)} px from the pointer, ${reach.toFixed(2)} px from a listed state`,
        () => ({ pointer: at, grip: Option.getOrUndefined(heldGrip(ctx, p)), matchId: p.matchId })
      )
    }
    yield* drawnAtRest(ctx, run, specs, Array.getSomes([Array.last(swept), Array.head(swept)]))
  })

/**
 * `blend`: walking in 1.5 px steps through the anchors and well past them, settling at each, continuous previews glide
 * (`glides`), every continuous frame, settled or not, shows no more than the pointer explains with the fade it pays for
 * (`paced`), and the state each shows glides too (`statesGlide`).
 */
export const blend = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  readySession(ctx, function*(run) {
    const far = sweep(ctx, 2 * ctx.feel.farPx)
    const specs = yield* walkKeeping(run, through(run.sample.at, [...far, pressAt(ctx)], 1.5))
    const starts = yield* startsOf(ctx, run.seen, specs)
    const near = ratesNear(ctx, starts)
    yield* glides(ctx, run, near)
    yield* paced(ctx, run, near)
    yield* statesGlide(ctx, run, starts, near)
  })

/** How near a preview must come to a render to be it: a twentieth of a screen px. */
const EXACT = 0.05

/** The listed states at `a`'s twins: those whose anchors lie under a screen px from its (feel/rate.ts `Twins`). */
const twinsOf = <S, A>(anchors: ReadonlyArray<Anchor<S, A>>, a: Anchor<S, A>): ReadonlyArray<Scene.Scene> =>
  Array.flatMap(anchors, (b) => (b === a || hyp(a.at, b.at) >= 1 ? [] : [b.listed.scene]))

/** How far a mark lies past what a render, or a split between it and a twin, allows it. */
interface Past {
  readonly id: string
  /** Past what is allowed, px: the least over the render alone and each split with a twin. */
  readonly past: number
  /** How far off the render it lies, and off the twin of the split it lies nearest. */
  readonly change: number
  readonly twin?: number | undefined
  /** How far the two draw it apart; with the render alone, the most any twin does; 0 with no twin. */
  readonly apart: number
}

/**
 * The mark that lies furthest past what a listed state's render and its twins allow: within `EXACT` of the render
 * alone, or of a split between it and a twin, as far off each of the two as they draw it apart. A mark off the render by
 * the twins' split, away from the twin, lies past the twin's render by twice it.
 */
const mostPast = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  shown: Scene.Scene,
  render: Scene.Scene,
  twins: ReadonlyArray<Scene.Scene>
): Past => {
  const off = (a: Scene.Scene, b: Scene.Scene, id: string) => markChange(ctx, drawnOf(a).get(id), drawnOf(b).get(id))
  let most: Past = { id: "", past: 0, change: 0, apart: 0 }
  for (const id of new Set([...idsOf(shown, render), ...Array.flatMap(twins, (t) => [...drawnOf(t).keys()])])) {
    const change = off(shown, render, id)
    const splits = Array.map(twins, (t): Past => {
      const apart = off(render, t, id)
      const twin = off(shown, t, id)
      return { id, past: Math.max(change, twin) - apart, change, twin, apart }
    })
    const alone: Past = { id, past: change, change, apart: Math.max(0, ...Array.map(splits, (s) => s.apart)) }
    const best = Array.reduce(splits, alone, (least, s) => (s.past <= least.past ? s : least))
    if (best.past > most.past) most = best
  }
  return most
}

/**
 * `betweenExactAtVertices`: settled at a listed state's anchor, a continuous preview is that state's render, every mark
 * within `EXACT` px. At an anchor with twins, which the pointer cannot tell apart, it may show either twin's render or
 * any split between them: each mark as far off the render and off a twin's as the two draw it apart (`twinsOf`), and
 * `EXACT` px.
 */
export const betweenExactAtVertices = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  readySession(ctx, function*(run) {
    const anchors = screenAnchors(ctx)
    for (const a of shuffle(ctx.random, anchors)) {
      const p = yield* arrive(ctx, run, a.at)
      if (!p.continuous) continue
      const most = mostPast(ctx, p.scene, a.listed.scene, twinsOf(anchors, a))
      const twin = most.twin === undefined ? "" : ` and ${most.twin.toFixed(3)} px off its twin's`
      const twins = most.apart > 0 ? `, past the ${most.apart.toFixed(3)} px the twins draw it apart` : ""
      yield* holds(
        ctx,
        most.past <= EXACT,
        `at a listed state's anchor, mark ${most.id} is ${most.change.toFixed(3)} px off its render${twin}${twins}`,
        () => ({ anchor: a.at, matchId: p.matchId })
      )
    }
  })

// ── The far field ─────────────────────────────────────────────────────────────

const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/** Which way a path turns at its last point, going on to `p`: positive to the left, and where it has no two yet. */
const turn = ([o, a]: ReadonlyArray<Point>, p: Point): number => o === undefined || a === undefined ? 1 : cross(o, a, p)

/** The convex hull of some points, counter-clockwise (Andrew's monotone chain). */
const hullOf = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (sorted.length < 3) return sorted
  const chain = (ps: ReadonlyArray<Point>) => {
    const out: Array<Point> = []
    for (const p of ps) {
      while (turn(out.slice(-2), p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...chain(sorted), ...chain(sorted.reverse())]
}

/** How far a point lies outside a hull: zero inside it. */
const outsideHull = (hull: ReadonlyArray<Point>, p: Point): number => {
  const next = (i: number, a: Point): Point => hull[(i + 1) % hull.length] ?? a
  if (hull.length >= 3 && Array.every(hull, (a, i) => cross(a, next(i, a), p) >= 0)) return 0
  return Array.reduce(hull, Infinity, (best, a, i) => Math.min(best, toSegment(p, a, next(i, a))))
}

/** Points far outside the anchors: past each, away from their middle and across the line they make, 1.5 to 6 `farPx`. */
const farPoints = <S, A, R, E>(ctx: Ctx<S, A, R, E>, anchors: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  const m = middleOf(anchors)
  const sides = Array.flatMap(anchors, (a) => Array.map(anchors, (b) => ({ x: b.x - a.x, y: b.y - a.y })))
  const long = (v: Point) => Math.hypot(v.x, v.y)
  const unit = (v: Point): Point => ({ x: v.x / long(v), y: v.y / long(v) })
  const u = unit(Array.reduce(sides, { x: 1, y: 0 }, (w, v) => (long(v) > long(w) ? v : w)))
  return Array.flatMap(anchors, (a) => {
    const o = hyp(a, m) < 1 ? u : unit({ x: a.x - m.x, y: a.y - m.y })
    return Array.flatMap([1.5, 3, 6], (k) => {
      const r = k * ctx.feel.farPx
      return Array.map([o, { x: -u.y, y: u.x }, { x: u.y, y: -u.x }], (v) => ({ x: a.x + v.x * r, y: a.y + v.y * r }))
    })
  })
}

/** A box's edges. */
const edges = ({ box: b }: Drawn): ReadonlyArray<number> => [b.x, b.y, b.x + b.width, b.y + b.height]

/** How far a drawing lies from the mix of two, a share `t` of the way: the most any mark's edge or opacity does. */
const mixError = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  shown: ReadonlyMap<string, Drawn>,
  a: ReadonlyMap<string, Drawn>,
  b: ReadonlyMap<string, Drawn>,
  t: number
): number => {
  let worst = 0
  for (const [id, mark] of shown) {
    const p = a.get(id) ?? b.get(id)
    const q = b.get(id) ?? a.get(id)
    if (p === undefined || q === undefined) return Infinity
    const mixed = Array.zipWith(edges(p), edges(q), (x, y) => x * (1 - t) + y * t)
    const off = Array.zipWith(edges(mark), mixed, (x, y) => Math.abs(x - y) * ctx.zoom)
    const shows = (a.get(id)?.opacity ?? 0) * (1 - t) + (b.get(id)?.opacity ?? 0) * t
    worst = Math.max(worst, ...off, Math.abs(mark.opacity - shows) * ctx.diag)
  }
  return worst
}

/** Whether every mark of a drawing lies within what the candidates span: a blend of them, not a drag past them. */
const within = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  shown: ReadonlyMap<string, Drawn>,
  candidates: ReadonlyArray<ReadonlyMap<string, Drawn>>
): boolean => {
  const slack = 0.5 / ctx.zoom
  return Array.every([...shown], ([id, mark]) => {
    const spans = Array.flatMap(candidates, (c) => Option.toArray(Option.map(Option.fromUndefinedOr(c.get(id)), edges)))
    return spans.length > 0 && Array.every(edges(mark), (own, k) => {
      const at = Array.map(spans, (s) => s[k] ?? 0)
      return Number.between(own, {
        minimum: Number.ReducerMin.combineAll(at) - slack,
        maximum: Number.ReducerMax.combineAll(at) + slack
      })
    })
  })
}

/**
 * The nearest a drawing comes to a mix of two candidates (or one), in screen px: the best pair at its best share, or the
 * first found within half a px, past which none is looked for.
 */
const nearestMix = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  shown: ReadonlyMap<string, Drawn>,
  candidates: ReadonlyArray<ReadonlyMap<string, Drawn>>
): number => {
  const alone = Array.map(candidates, (a) => [a, a] as const)
  const pairs = Array.flatMap(candidates, (a, i) => Array.map(candidates.slice(i + 1), (b) => [a, b] as const))
  let best = Infinity
  for (const [a, b] of [...alone, ...pairs]) {
    let lo = 0
    let hi = a === b ? 0 : 1
    for (let k = 0; k < 32 && hi > lo; k++) {
      const third = (hi - lo) / 3
      if (mixError(ctx, shown, a, b, lo + third) <= mixError(ctx, shown, a, b, hi - third)) hi -= third
      else lo += third
    }
    best = Math.min(best, mixError(ctx, shown, a, b, (lo + hi) / 2))
    if (best <= 0.5) break
  }
  return best
}

/**
 * `betweenFarField`: `farPx` or more outside the anchors' hull, a settled continuous preview that blends the listed
 * renders (every mark within their span) is a mix of at most two of them (or the start), within half a px.
 */
export const betweenFarField = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  readySession(ctx, function*(run) {
    const anchors = anchorPoints(ctx)
    if (anchors.length < 2) return
    const hull = hullOf(anchors)
    const candidates = Array.map([ctx.scene, ...Array.map(screenAnchors(ctx), (a) => a.listed.scene)], drawnOf)
    for (const q of shuffle(ctx.random, farPoints(ctx, anchors))) {
      const p = yield* arrive(ctx, run, q, 12)
      if (!p.continuous || outsideHull(hull, run.sample.at) < ctx.feel.farPx) continue
      const shown = drawnOf(p.scene)
      if (!within(ctx, shown, candidates)) continue
      const error = nearestMix(ctx, shown, candidates)
      yield* holds(
        ctx,
        error <= 0.5,
        `far outside the anchors the blend is ${error.toFixed(2)} px from any mix of two listed states`,
        () => ({ pointer: run.sample.at, matchId: p.matchId })
      )
    }
  })

/**
 * The laws on continuous states (a `vary`, a `between`'s blend), read off the previews marked `continuous`: `follow`
 * (the grabbed point is no farther from the pointer than the nearest listed state would put it), `blend` (marks glide
 * with the pointer, never jump, and no frame shows more than the pointer explains with the fade it pays for; the state
 * shown glides too), `betweenExactAtVertices` (at an anchor the preview is that state's render, at twins' either's) and
 * `betweenFarField` (far outside the anchors, a blend mixes at most two of the listed renders). The weights themselves
 * are not in a preview: the last two laws read them off the scene, which is as close as a black box gets.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type * as Drag from "../../../../Drag.ts"
import type { Ctx } from "../context.ts"
import { check, HZ120, rest, type Run, type Seen, settledPreview, walk } from "../drive.ts"
import { shownFrom, type Starts, startsOf, walkKeeping } from "../epochs.ts"
import { type Anchor, anchorPoints, heldGrip, heldIn, pressAt, ready, screenAnchors, session } from "../look.ts"
import { line, middleOf, shuffle, through, toSegment } from "../paths.ts"
import { type Frame, frameOf, leewayOf, type Near, outrunNear, ratesNear } from "../rate.ts"
import { type Drawn, drawnOf, hyp, markChange, mostChanged, partMarks, type Point } from "../space.ts"
import { sameAction } from "./stamps.ts"

/** Samples enough for any fade to end by time: `2 · admitMs` at 120 Hz. */
export const settleFrames = <S, A, R, E>(ctx: Ctx<S, A, R, E>): number => Math.ceil((2 * ctx.feel.admitMs) / HZ120)

/**
 * Each continuous preview, settled or not, with the last settled one before it in its epoch, none but continuous ones
 * between: the last whose scene stands for its state (an unsettled preview's need not yet: drag-semantics §5).
 */
const sinceSettled = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<readonly [Seen<A>, Seen<A>]> => {
  const out: Array<readonly [Seen<A>, Seen<A>]> = []
  let last: Seen<A> | undefined
  for (const b of seen) {
    if (!b.preview.continuous) {
      last = undefined
      continue
    }
    if (last !== undefined && last.preview.epoch === b.preview.epoch) out.push([last, b])
    if (b.preview.settled) last = b
  }
  return out
}

/** Each settled continuous preview with the settled one before it in its epoch, none but continuous ones between. */
const settledPairs = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<readonly [Seen<A>, Seen<A>]> =>
  Array.filter(sinceSettled(seen), ([, b]) => b.preview.settled)

/**
 * Continuous previews glide: from one settled preview to the next in an epoch (`settledPairs`), no mark changes more
 * than twice what the listed states change per px of the pointer's move, at the press or where either preview's state
 * is (`near`), and half a px, and as much as two the pointer passes and cannot tell apart change it (`rate.ts`).
 */
export const glides = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>, near: Near<A, R>) =>
  Effect.gen(function*() {
    const pairs = settledPairs(run.seen)
    if (pairs.length === 0) return
    const leeway = leewayOf(ctx)
    if (Option.isNone(leeway)) return
    for (const [a, b] of pairs) {
      const d = hyp(a.sample.at, b.sample.at)
      const frames = [frameOf(a.preview.scene), frameOf(b.preview.scene)] as const
      const most = yield* outrunNear(ctx, leeway.value, near, [a, b], frames, d)
      yield* check(
        most.change <= most.allowed,
        `mark ${most.id} jumped ${most.change.toFixed(2)} px as the pointer moved ${d.toFixed(2)} px`,
        () => ({ allowed: most.allowed, at: b.sample.at, matchId: b.preview.matchId })
      )
      ctx.tally.checked += 1
    }
  })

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
  Effect.gen(function*() {
    const pairs = sinceSettled(run.seen)
    if (pairs.length === 0) return
    const leeway = leewayOf(ctx)
    if (Option.isNone(leeway)) return
    for (const [a, b] of pairs) {
      const d = hyp(a.sample.at, b.sample.at)
      const paid = admitted(ctx, d, b.sample.t - a.sample.t) * ctx.diag
      const frames = [frameOf(a.preview.scene), frameOf(b.preview.scene)] as const
      const most = yield* outrunNear(ctx, leeway.value, near, [a, b], frames, d, paid)
      yield* check(
        most.change <= most.allowed,
        `mark ${most.id} moved ${most.change.toFixed(2)} px from the last settled frame, past the ${
          most.allowed.toFixed(2)
        } px the pointer's ${d.toFixed(2)} px move explains with the fade it pays for`,
        () => ({ allowed: most.allowed, at: b.sample.at, matchId: b.preview.matchId, settled: b.preview.settled })
      )
      ctx.tally.checked += 1
    }
  })

/** A frame's state shown, drawn: none where its epoch's spec lists it; else why it cannot be drawn from its start. */
type Drawing = Result.Result<Option.Option<Frame>, string>

/**
 * The state a preview shows, drawn by the law through the target's own `render` from its epoch's own start (the
 * press's, or a switch's: `epochs.ts`): what it shows applied to the start's state (to the press's where the target
 * chains, whose previews say their state from the press). None where it shows nothing, or what its epoch's spec lists.
 */
const drawShown = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  starts: Starts<S, A>,
  p: Drag.Preview<A>
): Effect.Effect<Drawing, never, R> =>
  Effect.gen(function*() {
    const start = starts.get(p.epoch) ?? Result.fail(`its start is not known: epoch ${p.epoch} was never seen`)
    if (Option.isNone(p.shown)) return Result.succeed(Option.none())
    if (Result.isFailure(start)) return Result.fail(start.failure)
    const shown = p.shown.value
    const from = start.success
    if (Array.some(from.listed, (l) => sameAction(ctx, l, shown))) return Result.succeed(Option.none())
    return Result.map(yield* shownFrom(ctx, from, shown), (at) => Option.some(frameOf(at.scene)))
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
    const pairs = settledPairs(run.seen)
    if (pairs.length === 0) return
    const leeway = leewayOf(ctx)
    if (Option.isNone(leeway)) return
    const drawings = new Map<Seen<A>, Drawing>()
    const drawingOf = (s: Seen<A>) =>
      Effect.gen(function*() {
        const known = drawings.get(s) ?? (yield* drawShown(ctx, starts, s.preview))
        drawings.set(s, known)
        return Result.getOrElse(known, () => Option.none<Frame>())
      })
    for (const [a, b] of pairs) {
      const from = yield* drawingOf(a)
      const to = yield* drawingOf(b)
      if (Option.isNone(from) || Option.isNone(to)) continue
      const d = hyp(a.sample.at, b.sample.at)
      const most = yield* outrunNear(ctx, leeway.value, near, [a, b], [from.value, to.value], d)
      yield* check(
        most.change <= most.allowed,
        `the state shown jumped: mark ${most.id} moved ${most.change.toFixed(2)} px as the pointer moved ${
          d.toFixed(2)
        } px`,
        () => ({ allowed: most.allowed, at: b.sample.at, matchId: b.preview.matchId })
      )
      ctx.tally.checked += 1
    }
    // Every frame that shows a state its spec does not list, and those of them that cannot be drawn, with why.
    const undrawn: Array<readonly [Seen<A>, string]> = []
    let frames = 0
    for (const [s, d] of drawings) {
      if (Result.isSuccess(d) && Option.isNone(d.success)) continue
      frames += 1
      if (Result.isFailure(d)) undrawn.push([s, d.failure])
    }
    const [first] = undrawn
    if (first === undefined) return
    yield* check(
      false,
      `${undrawn.length} of ${frames} frames show a state that cannot be drawn from its epoch's start (epoch ${
        first[0].preview.epoch
      }: ${first[1]})`,
      () => ({ at: first[0].sample.at, matchId: first[0].preview.matchId })
    )
  })

/** The anchors on the screen, in a seeded order, with points `reach` px past the first and the last. */
const sweep = <S, A, R, E>(ctx: Ctx<S, A, R, E>, reach: number): ReadonlyArray<Point> => {
  const points = shuffle(ctx.random, anchorPoints(ctx))
  const first = points[0]
  const last = points[points.length - 1]
  if (first === undefined || last === undefined) return []
  const out = (p: Point) => {
    const m = middleOf(points)
    const d = hyp(p, m)
    return d < 1
      ? { x: p.x + reach, y: p.y }
      : { x: p.x + ((p.x - m.x) * reach) / d, y: p.y + ((p.y - m.y) * reach) / d }
  }
  return [out(first), ...points, out(last)]
}

/**
 * How far from `p` a listed state could put the grabbed point: the nearest anchor, or where two anchors lie under a px
 * apart, both within a px of `p`, the farther of them, the pointer telling the two apart no more than `glides` does
 * (feel/rate.ts `Twins`; spec 04 §4.1 item 4, M2).
 */
const twinReach = (anchors: ReadonlyArray<Point>, p: Point): number => {
  let most = Array.reduce(anchors, Infinity, (d, a) => Math.min(d, hyp(a, p)))
  Array.forEach(anchors, (a, i) => {
    for (const b of anchors.slice(i + 1)) {
      if (hyp(a, b) < 1 && hyp(a, p) <= 1 && hyp(b, p) <= 1) most = Math.max(most, hyp(a, p), hyp(b, p))
    }
  })
  return most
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
      for (const [e, spec] of yield* walkKeeping(run, line(run.sample.at, end, 6), HZ120)) {
        if (!specs.has(e)) specs.set(e, spec)
      }
      yield* rest(run, settleFrames(ctx), HZ120)
      const p = yield* settledPreview(run)
      const drawing = p.continuous ? yield* drawShown(ctx, yield* startsOf(ctx, run.seen, specs), p) : undefined
      if (drawing === undefined || Result.isFailure(drawing) || Option.isNone(drawing.success)) continue
      const floats = ctx.driver.floats?.(specs.get(p.epoch) ?? ctx.spec, p.matchId) ?? false
      const held = floats ? partMarks(p.scene, heldIn(ctx, p)) : new Set<string>()
      const most = mostChanged(drawnOf(p.scene), drawing.success.value.drawn, ctx.zoom, ctx.diag, (id) => held.has(id))
      const miss = floats ? Option.match(heldGrip(ctx, p), { onNone: () => Infinity, onSome: (g) => hyp(g, end) }) : 0
      const what = most.change > 0.5
        ? `mark ${most.id} is ${most.change.toFixed(2)} px from where the state shown draws it`
        : `the floating part's grabbed point is ${miss.toFixed(2)} px from the pointer`
      yield* check(
        most.change <= 0.5 && miss <= 0.5,
        `at rest past the anchors, ${what}`,
        () => ({ pointer: end, matchId: p.matchId })
      )
      ctx.tally.checked += 1
    }
  })

/**
 * `follow`: in a settled continuous preview the grabbed point is no farther from the pointer than the pointer is from
 * the nearest listed state's anchor (and half a px): under it wherever a listed state could put it. Near two anchors
 * under a px apart, the farther of them (`twinReach`): an engine may show either. At rest at each end of the walk, past
 * the anchors, the preview is the state it shows, drawn (`drawnAtRest`).
 */
export const follow = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, { opened: true }, (run) =>
    Effect.gen(function*() {
      yield* ready(ctx, run)
      const anchors = anchorPoints(ctx)
      if (anchors.length === 0) return
      const from = run.seen.length
      const swept = sweep(ctx, 40)
      const specs = new Map(yield* walkKeeping(run, through(run.sample.at, swept, 1.5), HZ120))
      for (const s of run.seen.slice(from)) {
        if (!s.preview.continuous || !s.preview.settled) continue
        const grip = heldGrip(ctx, s.preview)
        const reach = twinReach(anchors, s.sample.at)
        const miss = Option.match(grip, { onNone: () => Infinity, onSome: (g) => hyp(g, s.sample.at) })
        yield* check(
          miss <= reach + 0.5,
          `the grabbed point is ${miss.toFixed(2)} px from the pointer, ${reach.toFixed(2)} px from a listed state`,
          () => ({ pointer: s.sample.at, grip: Option.getOrUndefined(grip), matchId: s.preview.matchId })
        )
        ctx.tally.checked += 1
      }
      yield* drawnAtRest(ctx, run, specs, Array.getSomes([Array.last(swept), Array.head(swept)]))
    }))

/**
 * `blend`: walking in 1.5 px steps through the anchors and well past them, settling at each, continuous previews glide
 * (`glides`), every continuous frame, settled or not, shows no more than the pointer explains with the fade it pays for
 * (`paced`), and the state each shows glides too (`statesGlide`).
 */
export const blend = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, { opened: true }, (run) =>
    Effect.gen(function*() {
      yield* ready(ctx, run)
      const far = sweep(ctx, 2 * ctx.feel.farPx)
      const specs = yield* walkKeeping(run, through(run.sample.at, [...far, pressAt(ctx)], 1.5), HZ120)
      const starts = yield* startsOf(ctx, run.seen, specs)
      const near = ratesNear(ctx, Effect.succeed(starts))
      yield* glides(ctx, run, near)
      yield* paced(ctx, run, near)
      yield* statesGlide(ctx, run, starts, near)
    }))

/** How near a preview must come to a render to be it: a twentieth of a screen px. */
const EXACT = 0.05

/** A twin of a listed state: its render, and how far apart the two draw each mark, by id. */
interface Twin {
  readonly render: ReadonlyMap<string, Drawn>
  readonly apart: ReadonlyMap<string, number>
}

/**
 * The listed state at `a`'s twins: the listed states whose anchors lie under a screen px from its, which the pointer
 * cannot tell from it (feel/rate.ts `Twins`), each with how far apart the two draw each mark. Empty without twins.
 */
const twinsOf = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  anchors: ReadonlyArray<Anchor<S, A>>,
  a: Anchor<S, A>
): ReadonlyArray<Twin> => {
  const own = drawnOf(a.listed.scene)
  return Array.flatMap(anchors, (b) => {
    if (b === a || hyp(a.at, b.at) >= 1) return []
    const render = drawnOf(b.listed.scene)
    const apart = new Map<string, number>()
    for (const id of new Set([...own.keys(), ...render.keys()])) {
      apart.set(id, markChange(own.get(id), render.get(id), ctx.zoom, ctx.diag))
    }
    return [{ render, apart }]
  })
}

/** How far a mark lies past what a render, or a split between it and a twin, allows it. */
interface Past {
  readonly id: string
  /** Past what is allowed, px: the least over the render alone and each split with a twin. */
  readonly past: number
  /** How far off the render it lies, and off the twin of the split it lies nearest. */
  readonly change: number
  readonly twin: number | undefined
  /** How far the two draw it apart; with the render alone, the most any twin does; 0 with no twin. */
  readonly apart: number
}

/**
 * The mark that lies furthest past what `a`'s render and its twins allow: within `EXACT` of the render alone, or of a
 * split between it and a twin, as far off each of the two as they draw it apart. A mark off the render by the twins'
 * split, away from the twin, lies past the twin's render by twice it.
 */
const mostPast = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  shown: ReadonlyMap<string, Drawn>,
  render: ReadonlyMap<string, Drawn>,
  twins: ReadonlyArray<Twin>
): Past => {
  let most: Past = { id: "", past: 0, change: 0, twin: undefined, apart: 0 }
  const ids = new Set([...shown.keys(), ...render.keys(), ...Array.flatMap(twins, (t) => [...t.render.keys()])])
  for (const id of ids) {
    const change = markChange(shown.get(id), render.get(id), ctx.zoom, ctx.diag)
    const widest = Array.reduce(twins, 0, (w, t) => Math.max(w, t.apart.get(id) ?? 0))
    let best: Past = { id, past: change, change, twin: undefined, apart: widest }
    for (const t of twins) {
      const apart = t.apart.get(id) ?? 0
      const twin = markChange(shown.get(id), t.render.get(id), ctx.zoom, ctx.diag)
      const past = Math.max(change, twin) - apart
      if (past <= best.past) best = { id, past, change, twin, apart }
    }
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
  session(ctx, { opened: true }, (run) =>
    Effect.gen(function*() {
      yield* ready(ctx, run)
      const anchors = screenAnchors(ctx)
      for (const a of shuffle(ctx.random, anchors)) {
        yield* walk(run, line(run.sample.at, a.at, 6), HZ120)
        yield* rest(run, settleFrames(ctx), HZ120)
        const p = yield* settledPreview(run)
        if (!p.continuous) continue
        const most = mostPast(ctx, drawnOf(p.scene), drawnOf(a.listed.scene), twinsOf(ctx, anchors, a))
        const twin = most.twin === undefined ? "" : ` and ${most.twin.toFixed(3)} px off its twin's`
        const twins = most.apart > 0 ? `, past the ${most.apart.toFixed(3)} px the twins draw it apart` : ""
        yield* check(
          most.past <= EXACT,
          `at a listed state's anchor, mark ${most.id} is ${most.change.toFixed(3)} px off its render${twin}${twins}`,
          () => ({ anchor: a.at, matchId: p.matchId })
        )
        ctx.tally.checked += 1
      }
    }))

// ── The far field ─────────────────────────────────────────────────────────────

const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/** Which way the path `o → a → p` turns at `a`: positive to the left. */
const turn = (out: ReadonlyArray<Point>, p: Point): number => {
  const o = out[out.length - 2]
  const a = out[out.length - 1]
  return o === undefined || a === undefined ? 1 : cross(o, a, p)
}

/** The convex hull of some points, counter-clockwise (Andrew's monotone chain). */
const hullOf = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (sorted.length < 3) return sorted
  const chain = (ps: ReadonlyArray<Point>) => {
    const out: Array<Point> = []
    for (const p of ps) {
      while (out.length >= 2 && turn(out, p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...chain(sorted), ...chain([...sorted].reverse())]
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
  let ux = 1
  let uy = 0
  let longest = 1
  for (const a of anchors) {
    for (const b of anchors) {
      const d = hyp(a, b)
      if (d > longest) {
        ux = (b.x - a.x) / d
        uy = (b.y - a.y) / d
        longest = d
      }
    }
  }
  const out: Array<Point> = []
  for (const a of anchors) {
    const d = hyp(a, m)
    const [ox, oy] = d < 1 ? [ux, uy] : [(a.x - m.x) / d, (a.y - m.y) / d]
    for (const k of [1.5, 3, 6]) {
      const r = k * ctx.feel.farPx
      out.push({ x: a.x + ox * r, y: a.y + oy * r }, { x: a.x - uy * r, y: a.y + ux * r }, {
        x: a.x + uy * r,
        y: a.y - ux * r
      })
    }
  }
  return out
}

/** A mark as a share `t` of the way between two drawings would draw it: its box's edges and its opacity. */
const edges = (d: Drawn): ReadonlyArray<number> => [d.box.x, d.box.y, d.box.x + d.box.width, d.box.y + d.box.height]

const mixError = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  shown: ReadonlyMap<string, Drawn>,
  a: ReadonlyMap<string, Drawn>,
  b: ReadonlyMap<string, Drawn>,
  t: number
): number => {
  const s = 1 - t
  const zoom = ctx.zoom
  const diag = ctx.diag
  let worst = 0
  for (const [id, mark] of shown) {
    const qa = a.get(id)
    const qb = b.get(id)
    const p = qa ?? qb
    const q = qb ?? qa
    if (p === undefined || q === undefined) return Infinity
    const pb = p.box
    const qb2 = q.box
    const mb = mark.box
    const dx0 = Math.abs(mb.x - (pb.x * s + qb2.x * t)) * zoom
    const dy0 = Math.abs(mb.y - (pb.y * s + qb2.y * t)) * zoom
    const dx1 = Math.abs(mb.x + mb.width - ((pb.x + pb.width) * s + (qb2.x + qb2.width) * t)) * zoom
    const dy1 = Math.abs(mb.y + mb.height - ((pb.y + pb.height) * s + (qb2.y + qb2.height) * t)) * zoom
    const op = Math.abs(mark.opacity - ((qa?.opacity ?? 0) * s + (qb?.opacity ?? 0) * t)) * diag
    worst = Math.max(worst, dx0, dy0, dx1, dy1, op)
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
  for (const [id, mark] of shown) {
    const spans = Array.filterMap(candidates, (c) => Result.fromNullishOr(c.get(id), () => undefined))
    if (spans.length === 0) return false
    const own = edges(mark)
    for (let k = 0; k < own.length; k++) {
      const at = Array.map(spans, (d) => edges(d)[k] ?? 0)
      const lo = Array.reduce(at, Infinity, (m, v) => Math.min(m, v))
      const hi = Array.reduce(at, -Infinity, (m, v) => Math.max(m, v))
      if (!Number.between(own[k] ?? 0, { minimum: lo - slack, maximum: hi + slack })) return false
    }
  }
  return true
}

/**
 * The nearest a drawing comes to a mix of two candidates (or one), in screen px: the best pair at its best share.
 * Stops as soon as a candidate or pair meets `goal` (0.5 px), so passing points skip the remaining pairs while any
 * failing point still searches every pair to report its true distance.
 */
const nearestMix = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  shown: ReadonlyMap<string, Drawn>,
  candidates: ReadonlyArray<ReadonlyMap<string, Drawn>>,
  goal = 0.5
): number => {
  let best = Infinity
  for (const a of candidates) {
    best = Math.min(best, mixError(ctx, shown, a, a, 0))
    if (best <= goal) return best
  }
  for (let i = 0; i < candidates.length; i++) {
    const a = candidates[i]
    if (a === undefined) continue
    for (let j = i + 1; j < candidates.length; j++) {
      const b = candidates[j]
      if (b === undefined) continue
      let lo = 0
      let hi = 1
      for (let k = 0; k < 32; k++) {
        const m1 = lo + (hi - lo) / 3
        const m2 = hi - (hi - lo) / 3
        if (mixError(ctx, shown, a, b, m1) <= mixError(ctx, shown, a, b, m2)) hi = m2
        else lo = m1
      }
      best = Math.min(best, mixError(ctx, shown, a, b, (lo + hi) / 2))
      if (best <= goal) return best
    }
  }
  return best
}

/**
 * `betweenFarField`: `farPx` or more outside the anchors' hull, a settled continuous preview that blends the listed
 * renders (every mark within their span) is a mix of at most two of them (or the start), within half a px.
 */
export const betweenFarField = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, { opened: true }, (run) =>
    Effect.gen(function*() {
      const anchors = anchorPoints(ctx)
      if (anchors.length < 2) return
      yield* ready(ctx, run)
      const hull = hullOf(anchors)
      const candidates: ReadonlyArray<ReadonlyMap<string, Drawn>> = [
        drawnOf(ctx.scene),
        ...Array.map(screenAnchors(ctx), (a) => drawnOf(a.listed.scene))
      ]
      for (const q of shuffle(ctx.random, farPoints(ctx, anchors))) {
        yield* walk(run, line(run.sample.at, q, 12), HZ120)
        yield* rest(run, settleFrames(ctx), HZ120)
        const p = yield* settledPreview(run)
        if (!p.continuous || outsideHull(hull, run.sample.at) < ctx.feel.farPx) continue
        const shown = drawnOf(p.scene)
        if (!within(ctx, shown, candidates)) continue
        const error = nearestMix(ctx, shown, candidates)
        yield* check(
          error <= 0.5,
          `far outside the anchors the blend is ${error.toFixed(2)} px from any mix of two listed states`,
          () => ({
            pointer: run.sample.at,
            matchId: p.matchId
          })
        )
        ctx.tally.checked += 1
      }
    }))

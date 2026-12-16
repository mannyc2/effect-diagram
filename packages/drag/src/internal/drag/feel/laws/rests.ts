/**
 * The laws on a pointer at rest and in flight: `still` (at rest the match holds and marks settle at a bounded speed,
 * renders landing or not), `jitter` (tremor within `jitterPx` changes nothing for a second), `nestedReflow` (resting
 * by the edges of reflowing zones, no match flips back and forth) and `flick` (in flight: no period-2 flip at a rest,
 * no `pointerSeq` going back, and no frame paying more than a third of `admitPx`).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Drag from "../../../../Drag.ts"
import type { Ctx } from "../context.ts"
import {
  check,
  HZ120,
  HZ60,
  land,
  landWhere,
  move,
  rest,
  type Run,
  type Seen,
  settle,
  settledPreview,
  summary,
  walk
} from "../drive.ts"
import { startsOf } from "../epochs.ts"
import type { Job } from "../gate.ts"
import { type Anchor, anchorPoints, pressAt, screenAnchors, session } from "../look.ts"
import { around, flick as flickPath, line, middleOf, movedTo, shuffle, tremor } from "../paths.ts"
import { frameOf, marksNear, outrunEach } from "../rate.ts"
import { drawnOf, hyp, mostChanged, partMarks, type Point, repaintedPast, toScreen, toward } from "../space.ts"
import { settleFrames } from "./continuous.ts"
import { anyOf } from "./stamps.ts"

/** Rests at `at`: `n` samples within 0.4 px of it, a held render let through every other one. */
const restAt = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>, at: Point, n: number) =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) {
      yield* move(run, toward(at, ctx.random() * 2 * Math.PI, 0.4 * ctx.random()), HZ120)
      if (i % 2 === 1) yield* land(run, anyOf(ctx))
    }
  })

/** The previews seen in rests: each maximal stretch whose samples stay within 0.5 px of where it began. */
const restsOf = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<ReadonlyArray<Seen<A>>> => {
  const out: Array<Array<Seen<A>>> = []
  let group: Array<Seen<A>> = []
  for (const s of seen) {
    const first = group[0]
    if (first !== undefined && s.why !== "command" && hyp(s.sample.at, first.sample.at) < 0.5) group.push(s)
    else {
      if (group.length > 1) out.push(group)
      group = s.why === "command" ? [] : [s]
    }
  }
  if (group.length > 1) out.push(group)
  return out
}

/**
 * A rest's previews: the match held, every mark moving at most as fast as a whole fade over `admitMs` allows, with the
 * pointer's travel and half a px: its box, its opacity or its colours, where a colour may also be off by both frames'
 * rounding as written, half a byte in each channel of each (`repaintedPast`).
 */
const restHolds = <S, A, R, E>(ctx: Ctx<S, A, R, E>, group: ReadonlyArray<Seen<A>>) =>
  Effect.gen(function*() {
    const first = group[0]
    if (first === undefined) return
    for (let i = 1; i < group.length; i++) {
      const a = group[i - 1]
      const b = group[i]
      if (a === undefined || b === undefined) continue
      yield* check(b.preview.matchId === first.preview.matchId, "the match changed with the pointer at rest", () => ({
        from: summary(first.preview),
        to: summary(b.preview),
        after: b.why
      }))
      if (a.preview.scene === b.preview.scene) {
        ctx.tally.checked += 1
        continue
      }
      const dt = b.sample.t - a.sample.t
      const paced = (ctx.diag * dt) / ctx.feel.admitMs + hyp(a.sample.at, b.sample.at)
      const moved = mostChanged(drawnOf(a.preview.scene), drawnOf(b.preview.scene), ctx.zoom, ctx.diag)
      const painted = repaintedPast(a.preview.scene, b.preview.scene, ctx.diag, paced)
      const [most, allowed] = painted.change - painted.allowed > moved.change - paced - 0.5
        ? [painted, painted.allowed]
        : [moved, paced + 0.5]
      yield* check(most.change <= allowed, `mark ${most.id} jumped ${most.change.toFixed(2)} px at rest`, () => ({
        allowed,
        dt,
        after: b.why,
        preview: summary(b.preview)
      }))
      ctx.tally.checked += 1
    }
  })

/**
 * `still`: over any stretch with the pointer within half a px and no command, the match holds, and no mark changes
 * faster than a whole fade over `admitMs` (the scene's diagonal per `admitMs`), renders landing meanwhile: its box, its
 * opacity, or its fill's or stroke's colour (OKLab, its lightness as okhsl's toe reads it: `lightness`), a whole change
 * (black to white) counted as a whole fade, each frame's colour allowed its rounding to whole bytes (`restHolds`). The
 * first stop is reached by a move past the press's tremor radius (`movedTo`), so a rest holds a match a move has made,
 * never meets the first one (drag-semantics §1).
 */
export const still = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, {}, (run) =>
    Effect.gen(function*() {
      const press = pressAt(ctx)
      const anchors = shuffle(ctx.random, anchorPoints(ctx))
      const area = around([press, ...anchors], 40)
      const stops: Array<Point> = []
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i]
        const b = anchors[i + 1]
        if (a !== undefined) stops.push(a)
        if (a !== undefined && b !== undefined) stops.push(middleOf([a, b]))
      }
      for (let i = 0; i < 4; i++) {
        stops.push({ x: area.x0 + ctx.random() * (area.x1 - area.x0), y: area.y0 + ctx.random() * (area.y1 - area.y0) })
      }
      for (let i = 0; i < stops.length; i++) {
        const at = stops[i] ?? press
        yield* walk(run, i === 0 ? movedTo(press, at, ctx.feel.jitterPx) : line(run.sample.at, at, 6), HZ120)
        yield* restAt(ctx, run, at, 24)
      }
      for (const group of restsOf(run.seen)) yield* restHolds(ctx, group)
    }))

/** The still points tremor is tried at: each anchor, and points either side of the middle between two anchors. */
const stillPoints = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<Point> => {
  const anchors = anchorPoints(ctx)
  const out: Array<Point> = [...anchors]
  for (let i = 0; i + 1 < anchors.length; i++) {
    const a = anchors[i]
    const b = anchors[i + 1]
    if (a === undefined || b === undefined) continue
    const d = hyp(a, b)
    if (d === 0) continue
    const m = middleOf([a, b])
    const s = (ctx.feel.stickinessPx * 0.4) / d
    out.push({ x: m.x + (b.x - a.x) * s, y: m.y + (b.y - a.y) * s }, {
      x: m.x - (b.x - a.x) * s,
      y: m.y - (b.y - a.y) * s
    })
  }
  return shuffle(ctx.random, out).slice(0, 8)
}

/**
 * `jitter`: at a still point a move has matched (one inside the press's tremor radius reached from past it, `movedTo`:
 * drag-semantics §1), once settled, a second of tremor uniform in a `jitterPx` disk never changes the match and moves
 * no mark more than 4 px from where it was, twice the tremor's reach for a mark that moves with the pointer, times what
 * the listed renders move it per px of the pointer where it moves faster: read as `glides` reads it at the still point,
 * there and at the press, the larger, a mark at a time (`marksNear`), with no half px (`outrunEach`).
 */
export const jitter = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(stillPoints(ctx), (at) =>
    session(ctx, {}, (run) =>
      Effect.gen(function*() {
        yield* walk(run, movedTo(pressAt(ctx), at, ctx.feel.jitterPx), HZ120)
        for (let i = 0; i < 64 && run.gate.waiting().length > 0; i++) {
          yield* land(run, anyOf(ctx))
          yield* move(run, at, HZ120)
        }
        yield* settle(run)
        yield* rest(run, Math.ceil((2 * ctx.feel.admitMs) / HZ120), HZ120)
        const base = run.last
        const rates = yield* marksNear(ctx, yield* startsOf(ctx, run.seen, new Map()), base)
        const frame = frameOf(base.scene)
        for (const q of tremor(ctx.random, at, ctx.feel.jitterPx, Math.round(1000 / HZ120))) {
          const p = yield* move(run, q, HZ120)
          yield* check(p.matchId === base.matchId, "tremor changed the match", () => ({
            at,
            from: summary(base),
            to: summary(p)
          }))
          if (p.scene === base.scene) {
            ctx.tally.checked += 1
            continue
          }
          const most = outrunEach(ctx, frame, frameOf(p.scene), rates, 4)
          yield* check(
            most.change <= most.allowed + 1e-9,
            `tremor moved mark ${most.id} ${most.change.toFixed(2)} px, past the ${
              most.allowed.toFixed(2)
            } px its rate allows`,
            () => ({ at })
          )
          ctx.tally.checked += 1
        }
      })), { concurrency: 1, discard: true })

/** Where the segment from `a` to `b` crosses an edge of a box, as shares of the way. */
const crossings = (a: Point, b: Point, box: { x0: number; y0: number; x1: number; y1: number }): Array<number> => {
  const out: Array<number> = []
  const along = (from: number, to: number, at: number) => (to === from ? undefined : (at - from) / (to - from))
  for (const x of [box.x0, box.x1]) {
    const t = along(a.x, b.x, x)
    const y = t === undefined ? 0 : a.y + (b.y - a.y) * t
    if (t !== undefined && t > 0 && t < 1 && y >= box.y0 - 3 && y <= box.y1 + 3) out.push(t)
  }
  for (const y of [box.y0, box.y1]) {
    const t = along(a.y, b.y, y)
    const x = t === undefined ? 0 : a.x + (b.x - a.x) * t
    if (t !== undefined && t > 0 && t < 1 && x >= box.x0 - 3 && x <= box.x1 + 3) out.push(t)
  }
  return out
}

/** Every mark's box that does not draw the part, in the start scene and each listed render, on the screen. */
const unheldBoxes = <S, A, R, E>(ctx: Ctx<S, A, R, E>) => {
  const out: Array<{ x0: number; y0: number; x1: number; y1: number }> = []
  const scenes = [
    { scene: ctx.scene, held: ctx.part },
    ...Array.map(ctx.listed, (l) => ({ scene: l.scene, held: l.held }))
  ]
  for (const { scene, held } of scenes) {
    const skip = partMarks(scene, held)
    for (const [id, d] of drawnOf(scene)) {
      if (skip.has(id)) continue
      const p = toScreen(ctx.zoom, d.box)
      const q = toScreen(ctx.zoom, { x: d.box.x + d.box.width, y: d.box.y + d.box.height })
      out.push({ x0: p.x, y0: p.y, x1: q.x, y1: q.y })
    }
  }
  return out
}

/** No a, b, a in a row with the pointer pinned: a period-2 flip of the match in one epoch. */
const noPeriodTwo = <S, A, R, E>(ctx: Ctx<S, A, R, E>, group: ReadonlyArray<Seen<A>>) =>
  Effect.gen(function*() {
    for (let i = 2; i < group.length; i++) {
      const a = group[i - 2]
      const b = group[i - 1]
      const c = group[i]
      if (a === undefined || b === undefined || c === undefined) continue
      const pa = a.preview
      const pb = b.preview
      const pc = c.preview
      const flip = pa.matchId === pc.matchId && pa.matchId !== pb.matchId && pa.epoch === pc.epoch
      yield* check(
        !flip,
        `the match flipped ${pa.matchId} → ${pb.matchId} → ${pc.matchId} with the pointer still`,
        () => ({
          at: c.sample.at
        })
      )
      ctx.tally.checked += 1
    }
  })

/**
 * `nestedReflow`: resting a px or three either side of every edge of every mark that is not the held part's (at the
 * start and in every listed render), renders landing, the match never flips back and forth (a, b, a in one epoch).
 */
export const nestedReflow = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, {}, (run) =>
    Effect.gen(function*() {
      const boxes = unheldBoxes(ctx)
      for (const target of shuffle(ctx.random, anchorPoints(ctx))) {
        const from = run.sample.at
        const d = hyp(from, target)
        const ts = new Set<number>()
        for (const box of boxes) {
          for (const t of crossings(from, target, box)) {
            for (const off of [-3, -1, 1, 3]) ts.add(Number.round(t + off / Math.max(d, 1), 4))
          }
        }
        const rests = Array.take(Array.sort(Array.filter([...ts], (t) => t > 0 && t < 1), Number.Order), 48)
        for (const t of [...rests, 1]) {
          const at = { x: from.x + (target.x - from.x) * t, y: from.y + (target.y - from.y) * t }
          yield* walk(run, line(run.sample.at, at, 6), HZ120)
          yield* restAt(ctx, run, at, 12)
        }
      }
      for (const group of restsOf(run.seen)) yield* noPeriodTwo(ctx, group)
    }))

/** Where a listed state's render is let in: `at`, reached in one frame from `far` or from `near`. */
interface Entry<S> {
  readonly state: S
  readonly at: Point
  readonly far: Point
  readonly near: Point
}

/**
 * For each listed state with an anchor (four at most, in a seeded order): `at`, on the way to the nearest other anchor
 * where that one is `2 · stickinessPx` farther (midway, where they are closer), so what admission still owes decides
 * between the two; and two points square off the line there, `far` at `1.5 · admitPx` and `near` at a third of
 * `admitPx` and a px. Capped, admission pays the same for one frame from either.
 */
const entries = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<Entry<S>> => {
  const anchors = screenAnchors(ctx)
  const out: Array<Entry<S>> = []
  for (const b of shuffle(ctx.random, anchors).slice(0, 4)) {
    let other: Anchor<S, A> | undefined
    for (const a of anchors) {
      const d = hyp(a.at, b.at)
      if (d >= 1 && (other === undefined || d < hyp(other.at, b.at))) other = a
    }
    if (other === undefined) continue
    const o = other.at
    const d = hyp(other.at, b.at)
    const s = Math.max(0, d / 2 - ctx.feel.stickinessPx) / d
    const at = { x: b.at.x + (o.x - b.at.x) * s, y: b.at.y + (o.y - b.at.y) * s }
    const off = (k: number): Point => ({ x: at.x - ((b.at.y - o.y) / d) * k, y: at.y + ((b.at.x - o.x) / d) * k })
    out.push({ state: b.listed.state, at, far: off(1.5 * ctx.feel.admitPx), near: off(ctx.feel.admitPx / 3 + 1) })
  }
  return out
}

/** What one entry showed: just before the entering render landed, and settled after the frame. */
interface Entered<A> {
  readonly before: Drag.Preview<A>
  readonly after: Drag.Preview<A>
}

/**
 * One entry: the drag led to `far`, every render let through but the entering state's, and `2 · admitMs` at rest so
 * each is admitted; with `short`, on to `near` likewise. Then the entering render lands, one frame takes the pointer to
 * `at`, and the drag settles there. None where the entering render is not held at the gate by then.
 */
const enter = <S, A, R, E>(ctx: Ctx<S, A, R, E>, e: Entry<S>, short: boolean) =>
  session(ctx, {}, (run) =>
    Effect.gen(function*() {
      const entering = (job: Job<S>) => Equal.equals(job.state, e.state)
      for (const to of short ? [e.far, e.near] : [e.far]) {
        yield* walk(run, line(run.sample.at, to, 6), HZ120)
        for (let i = 0; i < 64 && (yield* landWhere(run, (job) => !entering(job))); i++) yield* move(run, to, HZ120)
        yield* rest(run, settleFrames(ctx), HZ120)
      }
      // The newest of its renders: one asked in an epoch since left lands for nothing.
      const newest = Array.findLastIndex(run.gate.waiting(), entering)
      if (Option.isNone(newest)) return Option.none<Entered<A>>()
      const before = run.last
      yield* land(run, () => newest.value)
      yield* move(run, e.at, HZ60)
      return Option.some({ before, after: yield* settledPreview(run) })
    }))

/** Whether two previews show one blend: continuous, the same match in the same epoch, with as many renders drawn. */
const sameBlend = <A>(a: Drag.Preview<A>, b: Drag.Preview<A>): boolean =>
  a.continuous && b.continuous && a.matchId === b.matchId && a.epoch === b.epoch && a.drawn === b.drawn

/**
 * A frame pays a third of `admitPx` at most (drag-semantics §10), so a flick never lets a landed render in whole: landed
 * just before one frame to `at` from `far` or from `near`, a blend's new member fades in alike, whatever its guess, and
 * wherever the drag showed the same blend just before, it settles the same there (its match, and every mark within 0.5
 * screen px). A blend only: the engine takes a landed leaf's target at once wherever that changes nothing shown, so
 * whether a frame still owes for it hangs on where the pointer was when it landed, which no preview says.
 */
const paysAThird = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(entries(ctx), (e) =>
    Effect.gen(function*() {
      const long = yield* enter(ctx, e, false)
      if (Option.isNone(long)) return
      const short = yield* enter(ctx, e, true)
      if (Option.isNone(short) || !sameBlend(long.value.before, short.value.before)) return
      const a = long.value.after
      const b = short.value.after
      const most = mostChanged(drawnOf(a.scene), drawnOf(b.scene), ctx.zoom, ctx.diag)
      const far = (1.5 * ctx.feel.admitPx).toFixed(2)
      const near = (ctx.feel.admitPx / 3 + 1).toFixed(2)
      yield* check(
        a.matchId === b.matchId && most.change <= 0.5,
        `a frame paid more than a third of admitPx: after one of ${far} px the drag ${
          a.matchId === b.matchId
            ? `drew mark ${most.id} ${most.change.toFixed(2)} px off where it drew it`
            : `showed "${a.matchId}" where it showed "${b.matchId}"`
        } after one of ${near} px`,
        () => ({ at: e.at, long: summary(a), short: summary(b) })
      )
      ctx.tally.checked += 1
    }), { concurrency: 1, discard: true })

/**
 * `flick`: under flicks of 20 to 120 px a frame with reversals of 120° or more, `pointerSeq` never goes back and no
 * match flips back and forth at a rest; and a frame pays a third of `admitPx` at most (`paysAThird`).
 */
export const flick = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.andThen(
    session(ctx, {}, (run) =>
      Effect.gen(function*() {
        const press = pressAt(ctx)
        const area = around([press, ...anchorPoints(ctx)], 60)
        for (const frame of flickPath(ctx.random, press, area, 40)) {
          yield* move(run, frame, HZ60)
          yield* land(run, anyOf(ctx))
          yield* rest(run, 3, HZ120)
        }
        let before = 0
        for (const s of run.seen) {
          yield* check(s.preview.pointerSeq >= before, `pointerSeq went back from ${before} to ${s.preview.pointerSeq}`)
          before = s.preview.pointerSeq
          ctx.tally.checked += 1
        }
        for (const group of restsOf(run.seen)) yield* noPeriodTwo(ctx, group)
      })),
    paysAThird(ctx)
  )

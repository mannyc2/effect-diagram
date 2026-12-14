/**
 * The laws on a pointer at rest and in flight: `still` (at rest the match holds and marks settle at a bounded speed,
 * renders landing or not), `jitter` (tremor within `jitterPx` changes nothing for a second), `nestedReflow` (resting
 * by the edges of reflowing zones, no match flips back and forth) and `flick` (in flight: no period-2 flip at a rest,
 * no `pointerSeq` going back, and no landed render shown whole in one frame).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import type * as Drag from "../../../../Drag.ts"
import type { Ctx } from "../context.ts"
import { check, HZ120, HZ60, land, move, rest, type Run, type Seen, settle, summary, walk } from "../drive.ts"
import { anchorPoints, pressAt, session, unheld } from "../look.ts"
import { around, flick as flickPath, line, middleOf, shuffle, tremor } from "../paths.ts"
import { boxMove, type Drawn, drawnOf, hyp, mostChanged, partMarks, type Point, toScreen, toward } from "../space.ts"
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

/** A rest's previews: the match held, every mark moving at most as fast as a whole fade over `admitMs` allows. */
const restHolds = <S, A, R, E>(ctx: Ctx<S, A, R, E>, group: ReadonlyArray<Seen<A>>) =>
  Effect.gen(function*() {
    const first = group[0]
    if (first === undefined) return
    for (let i = 1; i < group.length; i++) {
      const [a, b] = [group[i - 1], group[i]]
      if (a === undefined || b === undefined) continue
      yield* check(b.preview.matchId === first.preview.matchId, "the match changed with the pointer at rest", () => ({
        from: summary(first.preview),
        to: summary(b.preview),
        after: b.why
      }))
      const dt = b.sample.t - a.sample.t
      const allowed = (ctx.diag * dt) / ctx.feel.admitMs + hyp(a.sample.at, b.sample.at) + 0.5
      const most = mostChanged(drawnOf(a.preview.scene), drawnOf(b.preview.scene), ctx.zoom, ctx.diag)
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
 * faster than a whole fade over `admitMs` (the scene's diagonal per `admitMs`), renders landing meanwhile.
 */
export const still = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, {}, (run) =>
    Effect.gen(function*() {
      const press = pressAt(ctx)
      const anchors = shuffle(ctx.random, anchorPoints(ctx))
      const area = around([press, ...anchors], 40)
      const stops: Array<Point> = []
      for (let i = 0; i < anchors.length; i++) {
        const [a, b] = [anchors[i], anchors[i + 1]]
        if (a !== undefined) stops.push(a)
        if (a !== undefined && b !== undefined) stops.push(middleOf([a, b]))
      }
      for (let i = 0; i < 4; i++) {
        stops.push({ x: area.x0 + ctx.random() * (area.x1 - area.x0), y: area.y0 + ctx.random() * (area.y1 - area.y0) })
      }
      for (const at of stops) {
        yield* walk(run, line(run.sample.at, at, 6), HZ120)
        yield* restAt(ctx, run, at, 24)
      }
      for (const group of restsOf(run.seen)) yield* restHolds(ctx, group)
    }))

/** The still points tremor is tried at: each anchor, and points either side of the middle between two anchors. */
const stillPoints = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<Point> => {
  const anchors = anchorPoints(ctx)
  const out: Array<Point> = [...anchors]
  for (let i = 0; i + 1 < anchors.length; i++) {
    const [a, b] = [anchors[i], anchors[i + 1]]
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
 * `jitter`: at a still point, once settled, a second of tremor uniform in a `jitterPx` disk never changes the match
 * and moves no mark more than 4 px from where it was.
 */
export const jitter = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(stillPoints(ctx), (at) =>
    session(ctx, {}, (run) =>
      Effect.gen(function*() {
        yield* walk(run, line(pressAt(ctx), at, 6), HZ120)
        for (let i = 0; i < 64 && run.gate.waiting().length > 0; i++) {
          yield* land(run, anyOf(ctx))
          yield* move(run, at, HZ120)
        }
        yield* settle(run)
        yield* rest(run, Math.ceil((2 * ctx.feel.admitMs) / HZ120), HZ120)
        const base = run.last
        const marks = drawnOf(base.scene)
        for (const q of tremor(ctx.random, at, ctx.feel.jitterPx, Math.round(1000 / HZ120))) {
          const p = yield* move(run, q, HZ120)
          yield* check(p.matchId === base.matchId, "tremor changed the match", () => ({
            at,
            from: summary(base),
            to: summary(p)
          }))
          const most = mostChanged(marks, drawnOf(p.scene), ctx.zoom, ctx.diag)
          yield* check(
            most.change <= 4 + 1e-9,
            `tremor moved mark ${most.id} ${most.change.toFixed(2)} px`,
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
      const [p, q] = [
        toScreen(ctx.zoom, d.box),
        toScreen(ctx.zoom, { x: d.box.x + d.box.width, y: d.box.y + d.box.height })
      ]
      out.push({ x0: p.x, y0: p.y, x1: q.x, y1: q.y })
    }
  }
  return out
}

/** No a, b, a in a row with the pointer pinned: a period-2 flip of the match in one epoch. */
const noPeriodTwo = <S, A, R, E>(ctx: Ctx<S, A, R, E>, group: ReadonlyArray<Seen<A>>) =>
  Effect.gen(function*() {
    for (let i = 2; i < group.length; i++) {
      const [a, b, c] = [group[i - 2], group[i - 1], group[i]]
      if (a === undefined || b === undefined || c === undefined) continue
      const [pa, pb, pc] = [a.preview, b.preview, c.preview]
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

/** Whether two previews show the same discrete state in one epoch. */
const sameDiscrete = <A>(a: Drag.Preview<A>, b: Drag.Preview<A>): boolean =>
  a.matchId === b.matchId && a.epoch === b.epoch && !a.continuous && !b.continuous

/** The previews seen, cut where the discrete state shown changes: each stretch shows one. */
const stretchesOf = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<ReadonlyArray<Seen<A>>> => {
  const out: Array<ReadonlyArray<Seen<A>>> = []
  let start = 0
  for (let i = 1; i <= seen.length; i++) {
    const [a, b] = [seen[i - 1], seen[i]]
    if (a !== undefined && b !== undefined && sameDiscrete(a.preview, b.preview)) continue
    out.push(seen.slice(start, i))
    start = i
  }
  return out
}

/** One mark through a stretch: no step over a third of its whole move (and half a px), once it has come to rest. */
const settlesSlowly = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  id: string,
  marks: ReadonlyArray<ReadonlyMap<string, Drawn>>,
  rested: boolean
) =>
  Effect.gen(function*() {
    const [begin, end] = [marks[0]?.get(id), marks[marks.length - 1]?.get(id)]
    if (!rested || begin === undefined || end === undefined) return
    const total = boxMove(begin.box, end.box) * ctx.zoom
    if (total <= 1) return
    for (let k = 1; k < marks.length; k++) {
      const [p, q] = [marks[k - 1]?.get(id), marks[k]?.get(id)]
      if (p === undefined || q === undefined) continue
      const step = boxMove(p.box, q.box) * ctx.zoom
      yield* check(
        step <= total / 3 + 0.5,
        `mark ${id} popped ${step.toFixed(2)} of its ${total.toFixed(2)} px in one frame`
      )
    }
    ctx.tally.checked += 1
  })

/**
 * No pop: in a stretch showing one discrete state, a mark not of the held part that has come to rest (still between the
 * stretch's last two samples, where a fade still running would move it by time) got there over three frames at least,
 * no step over a third of its move: admission pays a third of `admitPx` at most a frame.
 */
const noPop = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>) =>
  Effect.gen(function*() {
    for (const stretch of stretchesOf(run.seen)) {
      const moves = Array.filter(stretch, (s) => s.why === "move")
      const [p, q] = [moves[moves.length - 2], moves[moves.length - 1]]
      if (stretch.length < 3 || p === undefined || q === undefined) continue
      const marks = Array.map(stretch, (s) => unheld(ctx, s.preview))
      const [before, after] = [unheld(ctx, p.preview), unheld(ctx, q.preview)]
      for (const [id, end] of after) {
        const prior = before.get(id)
        yield* settlesSlowly(ctx, id, marks, prior !== undefined && boxMove(prior.box, end.box) * ctx.zoom <= 0.01)
      }
    }
  })

/**
 * `flick`: under flicks of 20 to 120 px a frame with reversals of 120° or more, `pointerSeq` never goes back, no match
 * flips back and forth at a rest, and no landed render shows whole in one frame (a settling mark not of the held part
 * moves at most a third of its way in a step).
 */
export const flick = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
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
      yield* noPop(ctx, run)
    }))

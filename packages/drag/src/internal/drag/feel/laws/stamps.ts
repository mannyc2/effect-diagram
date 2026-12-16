/**
 * The laws on what a session answers: `fresh` (each preview names the sample it answers, never an older one, and the
 * last answers the last), `escape` (a cancel or a closed scope ends the drag on the start and leaves no render
 * running) and `reach` (a drop takes the move it races first and lands on its preview's choice, which the target takes
 * and the spec reaches).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import type * as Drag from "../../../../Drag.ts"
import type { Ctx } from "../context.ts"
import {
  begin,
  bounded,
  check,
  command,
  fail,
  HZ120,
  HZ60,
  land,
  move,
  type Run,
  sameOption,
  summary,
  turns,
  within
} from "../drive.ts"
import { anchorPoints, pressAt, screenAnchors, session } from "../look.ts"
import { around, flick, line, shuffle, through } from "../paths.ts"
import { hyp, type Point, toScene } from "../space.ts"

/** A pick among the held renders, by the run's generator. */
export const anyOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>) => (n: number): number => Math.floor(ctx.random() * n)

/** The listed anchor farthest from the press, or a point 80 px off when none is listed. */
export const farthest = <S, A, R, E>(ctx: Ctx<S, A, R, E>): Point => {
  const press = pressAt(ctx)
  let best = { x: press.x + 80, y: press.y }
  for (const a of screenAnchors(ctx)) if (hyp(a.at, press) > hyp(best, press)) best = a.at
  return best
}

/** Sends the points in turn, letting one held render through every `every` samples. */
export const walkLanding = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  run: Run<S, A, R, E>,
  points: ReadonlyArray<Point>,
  every: number,
  dt: number = HZ120
) =>
  Effect.gen(function*() {
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      if (p === undefined) continue
      yield* move(run, p, dt)
      if (i % every === every - 1) yield* land(run, anyOf(ctx))
    }
  })

/**
 * `fresh`: no preview answers an older sample than the one before it; a move's preview names that move's sample and
 * pointer; once input stops (the renders still landing), the last preview answers the last sample.
 */
export const fresh = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, {}, (run) =>
    Effect.gen(function*() {
      const stops = shuffle(ctx.random, anchorPoints(ctx))
      const path = through(pressAt(ctx), [...stops, farthest(ctx), pressAt(ctx)], 6)
      yield* walkLanding(ctx, run, path, 3)
      const last = run.sample
      // Input stops; the renders still held land one at a time.
      while (yield* land(run, anyOf(ctx))) yield* Effect.void
      let before = 0
      for (const seen of run.seen) {
        const p = seen.preview
        yield* check(p.pointerSeq >= before, `pointerSeq went back from ${before} to ${p.pointerSeq}`, () => ({
          after: seen.why,
          preview: summary(p)
        }))
        before = p.pointerSeq
        if (seen.why !== "move") continue
        yield* check(p.pointerSeq === seen.sample.seq, `sample ${seen.sample.seq} was answered as ${p.pointerSeq}`)
        const at = toScene(ctx.zoom, seen.sample.at)
        yield* check(
          hyp(p.pointer, at) <= 1e-6 * Math.max(1, Math.abs(at.x), Math.abs(at.y)),
          "a preview's pointer is not its sample's",
          () => ({ sample: seen.sample, pointer: p.pointer })
        )
      }
      yield* check(run.last.pointerSeq === last.seq, "the last preview does not answer the last sample", () => ({
        last: last.seq,
        preview: summary(run.last)
      }))
      ctx.tally.checked += path.length
    }))

const isLive = <S, A, R, E>(run: Run<S, A, R, E>) =>
  Effect.sync(() => (run.gate.live().length === 0 ? Option.some(true) : Option.none()))

/** A cancel mid-flight: the start again, exactly, and no render running or asked after. */
const cancelMidFlight = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  session(ctx, {}, (run) =>
    Effect.gen(function*() {
      const path = line(pressAt(ctx), farthest(ctx), 5)
      const stop = Math.max(1, Math.floor(path.length * (0.5 + 0.4 * ctx.random())))
      yield* walkLanding(ctx, run, path.slice(0, stop), 4)
      const asked = run.gate.jobs.length
      yield* command(run, "cancel", run.session.cancel)
      const after = run.last
      yield* check(
        after.matchId === "" && Option.isNone(after.choice) && Option.isNone(after.shown),
        "after cancel the drag still shows a state",
        () => summary(after)
      )
      yield* check(Equal.equals(after.scene, ctx.scene), "after cancel the scene is not the start scene")
      const ended = yield* within(isLive(run))
      yield* check(Option.isSome(ended), "renders still run after cancel", () => ({
        live: Array.map(run.gate.live(), (job) => job.id)
      }))
      yield* run.session.move({ at: pressAt(ctx), t: run.sample.t + HZ120, seq: run.sample.seq + 1 })
      yield* turns(50)
      yield* check(run.gate.jobs.length === asked, "a render was asked after cancel")
      ctx.tally.checked += 1
    }))

/** The session's scope closed mid-render: the held renders end, and `awaitSettled` returns rather than hang. */
const closeMidRender = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.gen(function*() {
    const scope = yield* Scope.make()
    const run = yield* Scope.provide(begin(ctx, {}), scope)
    for (const p of line(pressAt(ctx), farthest(ctx), 6).slice(0, 6)) yield* move(run, p, HZ120)
    yield* land(run, anyOf(ctx))
    const waiter = yield* Effect.forkChild(run.session.awaitSettled)
    yield* turns(20)
    const closed = yield* bounded(Scope.close(scope, Exit.void))
    if (Option.isNone(closed)) {
      run.gate.open()
      return yield* fail("closing the session's scope mid-render did not return")
    }
    const settled = yield* within(
      Effect.sync(() => (waiter.pollUnsafe() === undefined ? Option.none() : Option.some(true)))
    )
    const ended = yield* within(isLive(run))
    run.gate.open()
    yield* check(Option.isSome(settled), "awaitSettled hangs once the session's scope is closed")
    yield* check(Option.isSome(ended), "renders still run once the session's scope is closed")
    ctx.tally.checked += 1
  })

/**
 * `escape`: a cancel mid-flight shows the start exactly (no match, no choice, the start scene), stops every render and
 * asks none after; a scope closed mid-render ends the renders, and `awaitSettled` returns.
 */
export const escape = <S, A, R, E>(ctx: Ctx<S, A, R, E>) => Effect.andThen(cancelMidFlight(ctx), closeMidRender(ctx))

/** Whether two actions are one: by the target's key where it has one, else `Equal`. */
export const sameAction = <S, A, R, E>(ctx: Ctx<S, A, R, E>, a: A, b: A): boolean =>
  ctx.target.keyOf === undefined ? Equal.equals(a, b) : ctx.target.keyOf(a) === ctx.target.keyOf(b)

/** What a drop may land on: what the spec reached at the press and reaches now, and their chains. */
const reachable = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  now: Drag.Spec<S, A>,
  seen: ReadonlyArray<A>
): ReadonlyArray<A> => {
  const before = ctx.driver.reach(ctx.spec, ctx.target)
  const after = ctx.driver.reach(now, ctx.target)
  const chain = ctx.target.chain
  if (chain === undefined) return [...before, ...after]
  return [...before, ...after, ...Array.flatMap([...before, ...seen], (b) => Array.map(after, (x) => chain(b, x)))]
}

/**
 * A drop, checked against the preview it lands from: the latest once the drop has returned, which answers the newest
 * sample sent, a drop taking the move it races first (drag-semantics §9). It lands on that preview's choice, none where
 * the target refuses it; and the spec reaches what it lands on, unless that preview shows a continuous state, whose
 * numbers no list holds.
 */
const dropChecked = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>) =>
  Effect.gen(function*() {
    const dropped = yield* command(run, "drop", run.session.drop)
    const landed = run.last
    ctx.tally.checked += 1
    yield* check(landed.pointerSeq >= run.sample.seq, "the drop did not take the move it raced", () => ({
      sample: run.sample.seq,
      preview: summary(landed)
    }))
    const takes = Option.isSome(Option.flatMap(landed.choice, (a) => ctx.target.apply(ctx.state, a)))
    const expected = takes ? landed.choice : Option.none()
    yield* check(sameOption(dropped, expected), "the drop is not the latest preview's choice", () => ({
      dropped,
      choice: landed.choice
    }))
    if (Option.isNone(dropped) || landed.continuous) return
    const a = dropped.value
    const now = yield* run.session.spec
    const seen = Array.flatMap(run.seen, (s) => Option.toArray(s.preview.choice))
    yield* check(
      Array.some(reachable(ctx, now, seen), (b) => sameAction(ctx, a, b)),
      "the drop landed on a state the spec does not reach",
      () => ({ dropped: a })
    )
  })

/**
 * `reach`: a drop takes the move it races first and lands on the choice of the preview that answers it, the latest
 * once the drop has returned (none where the target refuses it); the spec reaches what it lands on, as listed at the
 * press or once the drop has landed, chained or not, unless that preview shows a continuous state, whose numbers no
 * list holds: after a walk to each anchor, after a flick, and racing a move.
 */
export const reach = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.gen(function*() {
    const press = pressAt(ctx)
    for (const a of screenAnchors(ctx)) {
      yield* session(ctx, {}, (run) =>
        Effect.gen(function*() {
          yield* walkLanding(ctx, run, line(press, a.at, 6), 3)
          yield* dropChecked(ctx, run)
        }))
    }
    const area = around([press, ...anchorPoints(ctx)], 60)
    yield* session(ctx, {}, (run) =>
      Effect.gen(function*() {
        yield* walkLanding(ctx, run, flick(ctx.random, press, area, 12), 2, HZ60)
        yield* dropChecked(ctx, run)
      }))
    yield* session(ctx, {}, (run) =>
      Effect.gen(function*() {
        const path = line(press, farthest(ctx), 6)
        const half = path.slice(0, Math.max(1, Math.floor(path.length / 2)))
        yield* walkLanding(ctx, run, half, 3)
        // A move sent and not waited for: the drop races it.
        run.sample = { at: path[half.length] ?? press, t: run.sample.t + HZ120, seq: run.sample.seq + 1 }
        yield* run.session.move(run.sample)
        yield* dropChecked(ctx, run)
      }))
  })

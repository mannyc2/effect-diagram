/**
 * The laws on what a drag carries through a change: `handoff` (through every switch the held part stays drawn and the
 * velocity is the pointer's: C¹, as a branch transition needs; no Motion runs in a law, so this is the drag's half of
 * the handoff), `chainRoundTrip` (out and back along one path: the start again, the grab where it was, a drop on the
 * start) and `rebase` (an edit from another part mid-drag: renders drawn from the new scene, the grab kept under the
 * pointer, the other marks reflowing over 150 ms, never in one frame).
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type * as Drag from "../../../../Drag.ts"
import { type Ctx, drawn } from "../context.ts"
import {
  check,
  command,
  holds,
  HZ120,
  rest,
  type Run,
  type Seen,
  settle,
  settledPreview,
  summary,
  turns
} from "../drive.ts"
import { anchorPoints, heldIn, missOf, pressAt, screenAnchors, session, settleFrames } from "../look.ts"
import { line, shuffle, through } from "../paths.ts"
import { drawnOf, hyp, lerp, markChange, mostChanged, partMarks, type Point } from "../space.ts"
import { walkLanding } from "./stamps.ts"

// ── handoff ───────────────────────────────────────────────────────────────────

/** How fast `handoff` walks: 3 px a frame at 120 Hz. */
const PACE = 3

/**
 * Whether the grab had been following the pointer before a preview at `here`: under it (within half a px) at the last
 * two places the pointer was, a px or more apart, in `before`.
 */
const following = <S, A, R, E>(ctx: Ctx<S, A, R, E>, before: ReadonlyArray<Seen<A>>, here: Point): boolean => {
  const places: Array<Seen<A>> = []
  for (const s of Array.reverse(before)) {
    if (places.length < 2 && hyp(s.sample.at, places.at(-1)?.sample.at ?? here) >= 1) places.push(s)
  }
  return places.length === 2 && Array.every(places, (s) => missOf(ctx, s.preview, s.sample.at) <= 0.5)
}

/**
 * Every preview draws the held part; a grab that has been following the pointer stays under it through a switch; and
 * the velocity is the pointer's, a switch's too. (Between switches a grab may leave the pointer: a vary at its end.)
 */
const carried = <S, A, R, E>(ctx: Ctx<S, A, R, E>, seen: ReadonlyArray<Seen<A>>, velocity: Point) =>
  Effect.gen(function*() {
    for (const [i, { preview: p, sample, why }] of seen.entries()) {
      yield* check(
        partMarks(p.scene, heldIn(ctx, p)).size > 0,
        "a preview does not draw the held part",
        () => summary(p)
      )
      const before = seen.slice(0, i)
      if (i > 0 && seen[i - 1]?.preview.matchId !== p.matchId && following(ctx, before, sample.at)) {
        const miss = missOf(ctx, p, sample.at)
        yield* check(miss <= 0.5, `the grab left the pointer by ${miss.toFixed(2)} px`, () => summary(p))
      }
      if (why === "start") continue
      const said = (v: Point) => `(${v.x.toFixed(3)}, ${v.y.toFixed(3)})`
      yield* holds(
        ctx,
        hyp(p.velocity, velocity) <= 0.1 * Math.hypot(velocity.x, velocity.y) + 0.01,
        `the velocity is ${said(p.velocity)}, the pointer's ${said(velocity)} px/ms`,
        () => ({ preview: summary(p), after: why })
      )
    }
  })

/**
 * `handoff`: walking straight through each anchor at a steady 3 px a frame, renders landing, every preview draws the
 * held part, a grab that was following the pointer stays under it through each switch, and the velocity is the
 * pointer's (within 10%) at every preview, a switch's too.
 */
export const handoff = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(shuffle(ctx.random, screenAnchors(ctx)).slice(0, 4), (a) =>
    session(ctx, {}, function*(run) {
      const press = pressAt(ctx)
      const d = hyp(press, a.at)
      if (d < 1) return
      const path = line(press, lerp(press, a.at, (d + 30) / d), PACE)
      const first = path[0] ?? press
      yield* walkLanding(ctx, run, path, 3)
      yield* carried(ctx, run.seen, { x: (first.x - press.x) / HZ120, y: (first.y - press.y) / HZ120 })
    }), { concurrency: 1, discard: true })

// ── chainRoundTrip ────────────────────────────────────────────────────────────

/** Whether a drop lands on the start: nothing, or an action that makes a state equal to it. */
const landsOnStart = <S, A, R, E>(ctx: Ctx<S, A, R, E>, dropped: Option.Option<A>): boolean =>
  Option.isNone(dropped) ||
  Option.exists(ctx.target.apply(ctx.state, dropped.value), (s) => Equal.equals(s, ctx.state))

/**
 * `chainRoundTrip`: out through one or two anchors and back along the same points to the press, settled, the scene is
 * the start's (the grab where it was) within half a px, and a drop lands on the start (nothing, or an equal state).
 * Where the drag ends continuous, the drop lands nothing at all: a continuous state's numbers come back only as near as
 * its solver comes, and a scene back within half a screen px of the start's is the start, not an edit.
 */
export const chainRoundTrip = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(shuffle(ctx.random, anchorPoints(ctx)).slice(0, 3), (at, i) =>
    session(ctx, {}, function*(run) {
      const press = pressAt(ctx)
      const others = anchorPoints(ctx)
      const stops = i % 2 === 0 ? [at] : [at, others[Math.floor(ctx.random() * others.length)] ?? at]
      const there = through(press, stops, 6)
      yield* walkLanding(ctx, run, there, 3)
      yield* walkLanding(ctx, run, [...there.slice(0, -1).reverse(), press], 3)
      yield* settle(run)
      yield* rest(run, settleFrames(ctx))
      const end = yield* settledPreview(run)
      const most = mostChanged(ctx, ctx.scene, end.scene)
      yield* check(
        most.change <= 0.5,
        `back at the press, mark ${most.id} is ${most.change.toFixed(2)} px from the start`,
        () => ({ stops, preview: summary(end) })
      )
      const dropped = yield* command(run, "drop", run.session.drop)
      yield* holds(
        ctx,
        end.continuous ? Option.isNone(dropped) : landsOnStart(ctx, dropped),
        `out and back along one path, the ${
          end.continuous ? "drag ends continuous and its drop lands something" : "drop does not land on the start"
        }`,
        () => ({ stops, dropped })
      )
    }), { concurrency: 1, discard: true })

// ── rebase ────────────────────────────────────────────────────────────────────

/** An edit from elsewhere: the state another part's action makes, and the scene the law draws it as. */
interface Edit<S> {
  readonly state: S
  readonly scene: Scene.Scene
}

/**
 * Up to two edits that change the scene somewhere by 5 screen px or more, in a seeded order. An edit whose scene no
 * longer draws the held part is left out: the contract aborts the drag there (`Rebased.decision`), and leaves nothing
 * to rebase.
 */
const editsOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.gen(function*() {
    const out: Array<Edit<S>> = []
    for (const action of shuffle(ctx.random, ctx.edits)) {
      if (out.length === 2) break
      const state = ctx.target.apply(ctx.state, action)
      if (Option.isNone(state) || Equal.equals(state.value, ctx.state)) continue
      const scene = yield* drawn(ctx.target, state.value, ctx.scene)
      if (Option.isNone(scene) || partMarks(scene.value, ctx.part).size === 0) continue
      if (mostChanged(ctx, ctx.scene, scene.value).change < 5) continue
      out.push({ state: state.value, scene: scene.value })
    }
    return out
  })

/** The renders asked from the rebase on are drawn from its scene. */
const drawnFromEdit = <S, A, R, E>(run: Run<S, A, R, E>, asked: number, edit: Edit<S>) =>
  Effect.gen(function*() {
    yield* turns(20)
    for (const job of run.gate.jobs.slice(asked)) {
      yield* check(
        Equal.equals(job.from, edit.scene),
        "a render asked after the rebase is drawn from another scene",
        () => ({ job: job.id })
      )
    }
  })

/** The grab stays within half a px of the pointer. */
const keptUnder = <S, A, R, E>(ctx: Ctx<S, A, R, E>, seen: ReadonlyArray<Seen<A>>) =>
  Effect.forEach(seen, ({ preview, sample }) => {
    const miss = missOf(ctx, preview, sample.at)
    return check(
      miss <= 0.5,
      `after the rebase the grab is ${miss.toFixed(2)} px from the pointer`,
      () => summary(preview)
    )
  }, { concurrency: 1, discard: true })

/** How many marks draw each part: a card's box and its words are two. */
const perPart = (scene: Scene.Scene): ReadonlyMap<string, number> => {
  const out = new Map<string, number>()
  for (const { part } of scene.marks) if (part !== undefined) out.set(part, (out.get(part) ?? 0) + 1)
  return out
}

/**
 * No frame of a reflow draws a part more times than the scenes it eases between draw it: a mark pairs with one of its
 * own part's, never with another part's, however the scenes number their marks (as `Visual` numbers them, by place).
 * Two marks for one part is one card drawn twice, each a mix of two cards.
 */
const pairsByPart = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  seen: ReadonlyArray<Seen<A>>,
  before: Drag.Preview<A>
) =>
  Effect.gen(function*() {
    const ends = Array.map([before, seen.at(-1)?.preview ?? before], (p) => perPart(p.scene))
    for (const s of seen) {
      for (const [part, n] of perPart(s.preview.scene)) {
        const most = Number.ReducerMax.combineAll(Array.map(ends, (end) => end.get(part) ?? 0))
        yield* check(
          n <= most,
          `${part} is drawn by ${n} marks in a reflow, ${most} at most either side of it`,
          () => ({ after: s.why, preview: summary(s.preview) })
        )
      }
      ctx.tally.checked += 1
    }
  })

/**
 * The other marks reflow: each mark that the rebase moves (not the held part) takes no frame's step over a quarter of
 * its move (and half a px), and has not arrived (within 1% of its move) 100 ms after the rebase.
 */
const reflows = <S, A, R, E>(ctx: Ctx<S, A, R, E>, seen: ReadonlyArray<Seen<A>>, before: Drag.Preview<A>, t0: number) =>
  Effect.gen(function*() {
    const last = seen.at(-1)?.preview ?? before
    const held = partMarks(last.scene, heldIn(ctx, last))
    const frames = [
      { t: t0, scene: before.scene },
      ...Array.map(seen, (s) => ({ t: s.sample.t, scene: s.preview.scene }))
    ]
    for (const [id, end] of drawnOf(last.scene)) {
      const way = (scene: Scene.Scene) => markChange(ctx, drawnOf(scene).get(id), end)
      const total = way(before.scene)
      if (held.has(id) || total < 2) continue
      const span = Number.ReducerMax.combineAll(Array.map(frames, (f) => way(f.scene)))
      for (const [a, b] of Array.window(frames, 2)) {
        const step = markChange(ctx, drawnOf(a.scene).get(id), drawnOf(b.scene).get(id))
        yield* check(
          step <= span / 4 + 0.5,
          `mark ${id} jumped ${step.toFixed(2)} of its ${total.toFixed(2)} px in one frame after a rebase`,
          () => ({ t: b.t - t0 })
        )
        yield* check(
          b.t > t0 + 100 || way(b.scene) > 0.01 * total,
          `mark ${id} reflowed in ${(b.t - t0).toFixed(1)} ms, under 150`,
          () => ({ total })
        )
      }
      ctx.tally.checked += 1
    }
  })

/** One rebase mid-drag, renders pending: decided as asked, then held still for 300 ms with renders landing. */
const rebaseOnce = <S, A, R, E>(ctx: Ctx<S, A, R, E>, edit: Edit<S>, keepAll: boolean) =>
  session(ctx, {}, function*(run) {
    const target = shuffle(ctx.random, anchorPoints(ctx))[0] ?? pressAt(ctx)
    const path = line(pressAt(ctx), target, 6)
    yield* walkLanding(ctx, run, path.slice(0, Math.max(1, Math.ceil(path.length * 0.6))), 3)
    const before = run.last
    const asked = run.gate.jobs.length
    const { at, t: t0 } = run.sample
    const under = missOf(ctx, before, at) <= 0.5
    const decide = keepAll
      ? (held: Drag.Held<A>): Drag.RebaseDecision => ({ _tag: "Rebase", keep: Array.map(held.choices, (_, i) => i) })
      : undefined
    const rebased = yield* command(run, "rebase", run.session.rebase(edit.state, edit.scene, { decide }))
    yield* check(
      Predicate.isTagged(rebased.decision, keepAll ? "Rebase" : "Regenerate"),
      `an edit by another part was decided ${rebased.decision._tag}`
    )
    yield* check(
      Equal.equals(rebased.held.shown, before.choice),
      "the rebase held a choice other than the latest preview's"
    )
    yield* check(
      rebased.epoch === before.epoch + 1 && run.last.epoch === rebased.epoch,
      "the rebase did not start the next epoch",
      () => ({ before: before.epoch, rebased: rebased.epoch, preview: run.last.epoch })
    )
    yield* drawnFromEdit(run, asked, edit)
    const from = run.seen.length - 1
    yield* walkLanding(ctx, run, Array.replicate(at, 36), 2)
    yield* settle(run)
    yield* rest(run, settleFrames(ctx))
    // The reflow ends where the drag settles: a settled preview's scene stands for what it shows.
    yield* settledPreview(run)
    const after = run.seen.slice(from)
    // From the rebase on, a preview's action applies to the edit's state: the held part's key is read from there.
    const edited = { ...ctx, state: edit.state }
    if (under) yield* keptUnder(edited, after)
    yield* pairsByPart(edited, after, before)
    yield* reflows(edited, after, before, t0)
    ctx.tally.checked += 1
  })

/**
 * `rebase`: an edit by another part mid-drag, renders pending, is decided as asked (`Regenerate`, or a `Rebase` keeping
 * all), holds the latest choice, and starts the next epoch; renders asked from then are drawn from the edit's scene; a
 * grab under the pointer stays under it; no frame of the reflow draws a part oftener than the scenes either side of it
 * (`pairsByPart`); and the other marks reflow (`reflows`).
 */
export const rebase = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.gen(function*() {
    const edits = yield* editsOf(ctx)
    yield* Effect.forEach(edits, (edit, i) => rebaseOnce(ctx, edit, i % 2 === 1), { concurrency: 1, discard: true })
  })

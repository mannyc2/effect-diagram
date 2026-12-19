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
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type * as Drag from "../../../../Drag.ts"
import { type Ctx, drawn } from "../context.ts"
import {
  check,
  command,
  HZ120,
  land,
  move,
  type Run,
  sameOption,
  type Seen,
  settle,
  settledPreview,
  summary,
  turns
} from "../drive.ts"
import { anchorPoints, heldGrip, heldIn, pressAt, screenAnchors, session } from "../look.ts"
import { line, shuffle, through } from "../paths.ts"
import { type Drawn, drawnOf, hyp, lerp, markChange, mostChanged, partMarks, type Point } from "../space.ts"
import { settleFrames } from "./continuous.ts"
import { anyOf, walkLanding } from "./stamps.ts"

// ── handoff ───────────────────────────────────────────────────────────────────

/** How fast `handoff` walks: 3 px a frame at 120 Hz. */
const PACE = 3

/** How far the grab is from the pointer in a preview, on the screen; infinite where the preview does not draw it. */
const missOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>, s: Seen<A>): number =>
  Option.match(heldGrip(ctx, s.preview), { onNone: () => Infinity, onSome: (g) => hyp(g, s.sample.at) })

/**
 * Whether the grab had been following the pointer before preview `i`: under it (within half a px) at the last two
 * places the pointer was, a px or more apart.
 */
const following = <S, A, R, E>(ctx: Ctx<S, A, R, E>, seen: ReadonlyArray<Seen<A>>, i: number): boolean => {
  const places: Array<Seen<A>> = []
  const here = seen[i]?.sample.at
  for (let j = i - 1; j >= 0 && places.length < 2 && here !== undefined; j--) {
    const s = seen[j]
    const last = places[places.length - 1]?.sample.at ?? here
    if (s !== undefined && hyp(s.sample.at, last) >= 1) places.push(s)
  }
  return places.length === 2 && Array.every(places, (s) => missOf(ctx, s) <= 0.5)
}

/**
 * Every preview draws the held part; a grab that has been following the pointer stays under it through a switch; and
 * the velocity is the pointer's, a switch's too. (Between switches a grab may leave the pointer: a vary at its end.)
 */
const carried = <S, A, R, E>(ctx: Ctx<S, A, R, E>, seen: ReadonlyArray<Seen<A>>, velocity: Point) =>
  Effect.gen(function*() {
    for (let i = 0; i < seen.length; i++) {
      const s = seen[i]
      if (s === undefined) continue
      const p = s.preview
      yield* check(
        partMarks(p.scene, heldIn(ctx, p)).size > 0,
        "a preview does not draw the held part",
        () => summary(p)
      )
      if (seen[i - 1] !== undefined && seen[i - 1]?.preview.matchId !== p.matchId && following(ctx, seen, i)) {
        const miss = missOf(ctx, s)
        yield* check(miss <= 0.5, `the grab left the pointer by ${miss.toFixed(2)} px`, () => summary(p))
      }
      if (s.why === "start") continue
      const gap = Math.hypot(p.velocity.x - velocity.x, p.velocity.y - velocity.y)
      yield* check(
        gap <= 0.1 * Math.hypot(velocity.x, velocity.y) + 0.01,
        `the velocity is (${p.velocity.x.toFixed(3)}, ${p.velocity.y.toFixed(3)}), the pointer's (${
          velocity.x.toFixed(3)
        }, ${velocity.y.toFixed(3)}) px/ms`,
        () => ({ preview: summary(p), after: s.why })
      )
      ctx.tally.checked += 1
    }
  })

/**
 * `handoff`: walking straight through each anchor at a steady 3 px a frame, renders landing, every preview draws the
 * held part, a grab that was following the pointer stays under it through each switch, and the velocity is the
 * pointer's (within 10%) at every preview, a switch's too.
 */
export const handoff = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(
    shuffle(ctx.random, screenAnchors(ctx)).slice(0, 4),
    (a) =>
      session(ctx, {}, (run) =>
        Effect.gen(function*() {
          const press = pressAt(ctx)
          const d = hyp(press, a.at)
          if (d < 1) return
          const path = line(press, lerp(press, a.at, (d + 30) / d), PACE)
          const first = path[0] ?? press
          yield* walkLanding(ctx, run, path, 3)
          yield* carried(ctx, run.seen, { x: (first.x - press.x) / HZ120, y: (first.y - press.y) / HZ120 })
        })),
    { concurrency: 1, discard: true }
  )

// ── chainRoundTrip ────────────────────────────────────────────────────────────

/** Whether a drop lands on the start: nothing, or an action that makes a state equal to it. */
const landsOnStart = <S, A, R, E>(ctx: Ctx<S, A, R, E>, dropped: Option.Option<A>): boolean =>
  Option.match(dropped, {
    onNone: () => true,
    onSome: (a) =>
      Option.match(ctx.target.apply(ctx.state, a), { onNone: () => false, onSome: (s) => Equal.equals(s, ctx.state) })
  })

/**
 * `chainRoundTrip`: out through one or two anchors and back along the same points to the press, settled, the scene is
 * the start's (the grab where it was) within half a px, and a drop lands on the start (nothing, or an equal state).
 * Where the drag ends continuous, the drop lands nothing at all: a continuous state's numbers come back only as near as
 * its solver comes, and a scene back within half a screen px of the start's is the start, not an edit.
 */
export const chainRoundTrip = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(
    shuffle(ctx.random, anchorPoints(ctx)).slice(0, 3),
    (at, i) =>
      session(ctx, {}, (run) =>
        Effect.gen(function*() {
          const press = pressAt(ctx)
          const others = anchorPoints(ctx)
          const stops = i % 2 === 0 ? [at] : [at, others[Math.floor(ctx.random() * others.length)] ?? at]
          const there = through(press, stops, 6)
          const back = [...there.slice(0, -1).reverse(), press]
          yield* walkLanding(ctx, run, there, 3)
          yield* walkLanding(ctx, run, back, 3)
          yield* settle(run)
          for (let k = 0; k < settleFrames(ctx); k++) yield* move(run, press, HZ120)
          const end = yield* settledPreview(run)
          const most = mostChanged(drawnOf(ctx.scene), drawnOf(end.scene), ctx.zoom, ctx.diag)
          yield* check(
            most.change <= 0.5,
            `back at the press, mark ${most.id} is ${most.change.toFixed(2)} px from the start`,
            () => ({
              stops,
              preview: summary(end)
            })
          )
          const dropped = yield* command(run, "drop", run.session.drop)
          yield* check(
            end.continuous ? Option.isNone(dropped) : landsOnStart(ctx, dropped),
            end.continuous
              ? "out and back along one path, the drag ends continuous and its drop lands something"
              : "out and back along one path, the drop does not land on the start",
            () => ({
              stops,
              dropped
            })
          )
          ctx.tally.checked += 1
        })),
    { concurrency: 1, discard: true }
  )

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
      if (mostChanged(drawnOf(ctx.scene), drawnOf(scene.value), ctx.zoom, ctx.diag).change < 5) continue
      out.push({ state: state.value, scene: scene.value })
    }
    return out
  })

/** Where the grab sits from the pointer in a preview, on the screen. */
const offsetOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>, p: Drag.Preview<A>, at: Point): Option.Option<Point> =>
  Option.map(heldGrip(ctx, p), (g) => ({ x: g.x - at.x, y: g.y - at.y }))

/** The renders asked from the rebase on are drawn from its scene. */
const drawnFromEdit = <S, A, R, E>(run: Run<S, A, R, E>, asked: number, edit: Edit<S>) =>
  Effect.gen(function*() {
    yield* turns(20)
    for (const job of run.gate.jobs.slice(asked)) {
      yield* check(
        Equal.equals(job.from, edit.scene),
        "a render asked after the rebase is drawn from another scene",
        () => ({
          job: job.id
        })
      )
    }
  })

/** A grab under the pointer before the rebase stays within half a px of it after. */
const keptUnder = <S, A, R, E>(ctx: Ctx<S, A, R, E>, seen: ReadonlyArray<Seen<A>>, under: Option.Option<Point>) =>
  Effect.gen(function*() {
    if (Option.isNone(under) || Math.hypot(under.value.x, under.value.y) > 0.5) return
    for (const s of seen) {
      const off = offsetOf(ctx, s.preview, s.sample.at)
      const miss = Option.match(off, { onNone: () => Infinity, onSome: (o) => Math.hypot(o.x, o.y) })
      yield* check(
        miss <= 0.5,
        `after the rebase the grab is ${miss.toFixed(2)} px from the pointer`,
        () => summary(s.preview)
      )
    }
  })

/** How many marks draw each part: a card's box and its words are two. */
const perPart = (marks: ReadonlyMap<string, Drawn>): ReadonlyMap<string, number> => {
  const out = new Map<string, number>()
  for (const { part } of marks.values()) {
    if (part === undefined) continue
    out.set(part, (out.get(part) ?? 0) + 1)
  }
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
    const last = seen[seen.length - 1]
    if (last === undefined) return
    const was = perPart(drawnOf(before.scene))
    const now = perPart(drawnOf(last.preview.scene))
    for (const s of seen) {
      for (const [part, n] of perPart(drawnOf(s.preview.scene))) {
        const most = Math.max(was.get(part) ?? 0, now.get(part) ?? 0)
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
    const last = seen[seen.length - 1]
    if (last === undefined) return
    const final = drawnOf(last.preview.scene)
    const held = partMarks(last.preview.scene, heldIn(ctx, last.preview))
    const start = drawnOf(before.scene)
    const frames = [
      { t: t0, marks: start },
      ...Array.map(seen, (s) => ({ t: s.sample.t, marks: drawnOf(s.preview.scene) }))
    ]
    for (const [id, end] of final) {
      if (held.has(id)) continue
      const way = (m: ReadonlyMap<string, Drawn>) => markChange(m.get(id), end, ctx.zoom, ctx.diag)
      const total = way(start)
      if (total < 2) continue
      const span = Array.reduce(frames, total, (most, f) => Math.max(most, way(f.marks)))
      for (let k = 1; k < frames.length; k++) {
        const a = frames[k - 1]
        const b = frames[k]
        if (a === undefined || b === undefined) continue
        const step = markChange(a.marks.get(id), b.marks.get(id), ctx.zoom, ctx.diag)
        yield* check(
          step <= span / 4 + 0.5,
          `mark ${id} jumped ${step.toFixed(2)} of its ${total.toFixed(2)} px in one frame after a rebase`,
          () => ({ t: b.t - t0 })
        )
        if (b.t <= t0 + 100) {
          yield* check(
            way(b.marks) > 0.01 * total,
            `mark ${id} reflowed in ${(b.t - t0).toFixed(1)} ms, under 150`,
            () => ({ total })
          )
        }
      }
      ctx.tally.checked += 1
    }
  })

/** One rebase mid-drag, renders pending: decided as asked, then held still for 300 ms with renders landing. */
const rebaseOnce = <S, A, R, E>(ctx: Ctx<S, A, R, E>, edit: Edit<S>, keepAll: boolean) =>
  session(ctx, {}, (run) =>
    Effect.gen(function*() {
      const target = shuffle(ctx.random, anchorPoints(ctx))[0] ?? pressAt(ctx)
      const path = line(pressAt(ctx), target, 6)
      yield* walkLanding(ctx, run, path.slice(0, Math.max(1, Math.ceil(path.length * 0.6))), 3)
      const before = run.last
      const asked = run.gate.jobs.length
      const t0 = run.sample.t
      const at = run.sample.at
      const under = offsetOf(ctx, before, at)
      const decide = keepAll
        ? (held: Drag.Held<A>): Drag.RebaseDecision => ({ _tag: "Rebase", keep: Array.map(held.choices, (_, i) => i) })
        : undefined
      const rebased = yield* command(run, "rebase", run.session.rebase(edit.state, edit.scene, { decide }))
      yield* check(
        Predicate.isTagged(rebased.decision, keepAll ? "Rebase" : "Regenerate"),
        `an edit by another part was decided ${rebased.decision._tag}`
      )
      yield* check(
        sameOption(rebased.held.shown, before.choice),
        "the rebase held a choice other than the latest preview's"
      )
      yield* check(
        rebased.epoch === before.epoch + 1 && run.last.epoch === rebased.epoch,
        "the rebase did not start the next epoch",
        () => ({
          before: before.epoch,
          rebased: rebased.epoch,
          preview: run.last.epoch
        })
      )
      yield* drawnFromEdit(run, asked, edit)
      const from = run.seen.length - 1
      for (let i = 0; i < 36; i++) {
        yield* move(run, at, HZ120)
        if (i % 2 === 1) yield* land(run, anyOf(ctx))
      }
      yield* settle(run)
      for (let i = 0; i < settleFrames(ctx); i++) yield* move(run, at, HZ120)
      // The reflow ends where the drag settles: a settled preview's scene stands for what it shows.
      yield* settledPreview(run)
      const after = run.seen.slice(from)
      // From the rebase on, a preview's action applies to the edit's state: the held part's key is read from there.
      const edited = { ...ctx, state: edit.state }
      yield* keptUnder(edited, after, under)
      yield* pairsByPart(edited, after, before)
      yield* reflows(edited, after, before, t0)
      ctx.tally.checked += 1
    }))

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

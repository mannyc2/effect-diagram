/**
 * The laws on what must not change the match: `small` (the match goes back only after `stickinessPx` of travel, and a
 * continuous state glides), `zoomInvariance` (at another zoom, every hysteresis band is as wide on the screen),
 * `rateInvariance` (60 Hz with the 120 Hz points coalesced shows the matches 120 Hz shows where a frame ends, and the
 * release velocity within 5%) and `order` (whenever and in whatever order the renders land, the settled match is the
 * same, and a continuous state's scene within half a screen px).
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Drag from "../../../../Drag.ts"
import type { Ctx } from "../context.ts"
import { check, fail, HZ120, land, move, moveAt, type Run, type Seen, settle, settledPreview, walk } from "../drive.ts"
import { startsOf, walkKeeping } from "../epochs.ts"
import { anchorPoints, atZoom, idsOf, pairsOf, pressAt, ready, session } from "../look.ts"
import { line, shuffle, through } from "../paths.ts"
import { ratesNear } from "../rate.ts"
import { drawnOf, hyp, lerp, mostChanged, type Point, rng, toScreen, toward } from "../space.ts"
import { glides, settleFrames } from "./continuous.ts"

// ── small ─────────────────────────────────────────────────────────────────────

/** A change of the match the run saw: where the pointer was, and the ids either side. */
interface Switch {
  readonly at: Point
  readonly from: string
  readonly to: string
}

const switchesOf = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<Switch> => {
  const out: Array<Switch> = []
  for (let i = 1; i < seen.length; i++) {
    const a = seen[i - 1]
    const b = seen[i]
    if (a === undefined || b === undefined || a.preview.matchId === b.preview.matchId) continue
    out.push({ at: b.sample.at, from: a.preview.matchId, to: b.preview.matchId })
  }
  return out
}

/** No chatter: the match goes back to what it showed before a switch only after `stickinessPx` of the pointer's travel. */
const noChatter = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>) =>
  Effect.gen(function*() {
    const switches = switchesOf(run.seen)
    for (let k = 1; k < switches.length; k++) {
      const a = switches[k - 1]
      const b = switches[k]
      if (a === undefined || b === undefined || b.to !== a.from) continue
      const d = hyp(a.at, b.at)
      yield* check(
        d >= ctx.feel.stickinessPx - 1e-6,
        `the match went ${a.from} → ${a.to} → ${b.to} in ${d.toFixed(2)} px`,
        () => ({
          there: a.at,
          back: b.at
        })
      )
      ctx.tally.checked += 1
    }
  })

/** Back and forth along `dir` across `at`, by a quarter of `sticky` up to two and a half times it, twice each. */
const sway = (at: Point, dir: Point, sticky: number): ReadonlyArray<Point> =>
  Array.flatMap([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5], (k) => {
    const back = toward(at, Math.atan2(-dir.y, -dir.x), k * sticky)
    const on = toward(at, Math.atan2(dir.y, dir.x), k * sticky)
    return [back, on, back, on]
  })

/**
 * `small`: the match goes back to what it showed before a switch only after `stickinessPx` of the pointer's travel
 * (swaying across every switch found between neighbouring anchors), and continuous states glide (`glides`, over the
 * scan from one anchor to the other, settled at each step).
 */
export const small = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(pairsOf(ctx), ([a, b]) =>
    session(ctx, { opened: true }, (run) =>
      Effect.gen(function*() {
        yield* ready(ctx, run)
        const from = toScreen(ctx.zoom, a)
        const to = toScreen(ctx.zoom, b)
        const step = ctx.feel.jitterPx + 0.5
        yield* walk(run, line(run.sample.at, from, 6), HZ120)
        const start = run.seen.length - 1
        const specs = yield* walkKeeping(run, line(from, to, step), HZ120)
        const d = hyp(from, to)
        const dir = { x: (to.x - from.x) / d, y: (to.y - from.y) / d }
        for (const s of switchesOf(run.seen.slice(start)).slice(0, 4)) {
          yield* walk(run, through(run.sample.at, sway(s.at, dir, ctx.feel.stickinessPx), step), HZ120)
        }
        yield* noChatter(ctx, run)
        yield* glides(ctx, run, ratesNear(ctx, startsOf(ctx, run.seen, specs)))
      })), { concurrency: 1, discard: true })

// ── zoomInvariance ────────────────────────────────────────────────────────────

/** The resolution a switch point is found to, in screen px. */
const FINE = 0.25

/** Leads the pointer from the press along `lead` once every render has landed and been admitted; what shows there. */
const led = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>, lead: ReadonlyArray<Point>) =>
  Effect.gen(function*() {
    yield* ready(ctx, run)
    yield* walk(run, lead, HZ120)
    return run.last
  })

/** Whether the match changed from one preview to the next: a continuous state's own id moving on is not a switch. */
const switched = <A>(from: Drag.Preview<A>, to: Drag.Preview<A>): boolean =>
  to.matchId !== from.matchId && !(from.continuous && to.continuous)

/** Where the match first changes on a line, in screen px from its start, and the matches either side. */
interface Change {
  readonly d: number
  readonly from: string
  readonly to: string
}

/**
 * How far from `from` toward `to` the match first changes, in screen px, the pointer led to `from` along `lead`, and
 * what it changes from and to: found in steps a little over `jitterPx`, then to `FINE` in a second session, each probe
 * a move from `jitterPx` back.
 */
const firstChange = <S, A, R, E>(ctx: Ctx<S, A, R, E>, lead: ReadonlyArray<Point>, from: Point, to: Point) =>
  Effect.gen(function*() {
    const len = hyp(from, to)
    const coarse = ctx.feel.jitterPx + 0.5
    const at = (d: number) => lerp(from, to, Number.clamp(d, { minimum: 0, maximum: len }) / len)
    const found = yield* session(ctx, { opened: true }, (run) =>
      Effect.gen(function*() {
        const shown = yield* led(ctx, run, lead)
        for (let d = coarse; d < len + coarse; d += coarse) {
          const p = yield* move(run, at(d), HZ120)
          if (switched(shown, p)) return Option.some({ d: Math.min(d, len), from: shown.matchId, to: p.matchId })
        }
        return Option.none<Change>()
      }))
    if (Option.isNone(found)) return found
    const end = found.value
    return yield* session(ctx, { opened: true }, (run) =>
      Effect.gen(function*() {
        const shown = yield* led(ctx, run, lead)
        for (let d = coarse; d <= end.d - coarse + 1e-9; d += coarse) yield* move(run, at(d), HZ120)
        for (let d = end.d - coarse + FINE; d < end.d + 1e-9; d += FINE) {
          yield* move(run, at(d - coarse), HZ120)
          const p = yield* move(run, at(d), HZ120)
          if (switched(shown, p)) return Option.some({ d, from: shown.matchId, to: p.matchId })
        }
        return Option.some(end)
      }))
  })

/**
 * Whether a match names one listed state: any but the start's `""`, and that one unless two or more listed states equal
 * the start (its own place and a `whenFar` home, say), each shown as the start.
 */
const namesOne = <S, A, R, E>(ctx: Ctx<S, A, R, E>, id: string): boolean =>
  id !== "" || Array.filter(ctx.listed, (l) => Equal.equals(l.state, ctx.state)).length < 2

/**
 * The hysteresis band between two anchors, in screen px: where the match changes going there, less where it changes
 * back. Only where their states hand over to each other directly: with another state between them, or none, where the
 * match changes says where that one starts (a drop zone's edge, drawn in the scene's px), not where a hold lets go. A
 * handover is shown direct only by matches that name one listed state each: where one stands for several, the way may
 * pass through another of them unseen (from the start's own place through a far home equal to it).
 */
const band = <S, A, R, E>(ctx: Ctx<S, A, R, E>, a: Point, b: Point) =>
  Effect.gen(function*() {
    const press = pressAt(ctx)
    const from = toScreen(ctx.zoom, a)
    const to = toScreen(ctx.zoom, b)
    const there = yield* firstChange(ctx, line(press, from, 6), from, to)
    if (Option.isNone(there) || !namesOne(ctx, there.value.from) || !namesOne(ctx, there.value.to)) {
      return Option.none<number>()
    }
    const back = yield* firstChange(ctx, through(press, [from, to], 6), to, from)
    return Option.flatMap(back, (bk) =>
      bk.to === there.value.from && there.value.to === bk.from
        ? Option.some(there.value.d + bk.d - hyp(from, to))
        : Option.none())
  })

const sameIds = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  a.length === b.length && Array.every(a, (x, i) => x === b[i])

/**
 * `zoomInvariance`: every feel distance is screen px (drag-semantics §7), so at every zoom but 1, each hysteresis band
 * between an anchor and its neighbour, where the matches show their states hand over directly (`band`), is as wide on
 * the screen as at zoom 1, to `3 · FINE` px. One scene path's matches are not held equal: where a screen-px gap decides
 * them (`whenFar`'s), the path crosses it at one zoom and rightly not at another. At zoom 1 alone it has nothing to
 * compare: it checks nothing.
 */
export const zoomInvariance = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.gen(function*() {
    if (ctx.zoom === 1) return
    const one = atZoom(ctx, 1)
    for (const [a, b] of pairsOf(ctx)) {
      const wide = yield* band(ctx, a, b)
      const wide1 = yield* band(one, a, b)
      if (Option.isNone(wide) || Option.isNone(wide1)) continue
      yield* check(
        Math.abs(wide.value - wide1.value) <= 3 * FINE,
        `a band is ${wide.value.toFixed(2)} screen px wide at zoom ${ctx.zoom}, ${wide1.value.toFixed(2)} at zoom 1`,
        () => ({ between: [a, b] })
      )
      ctx.tally.checked += 1
    }
  })

// ── rateInvariance ────────────────────────────────────────────────────────────

/**
 * A path at 120 Hz, an even number of points: through the anchors in a seeded order, two frames at each (a stop is a
 * sample at 60 Hz too), then on past the last in a run that speeds up to the end, its last 60 Hz frames travelling
 * past a third of `admitPx`, the most admission pays a point, up to the whole of it. A coalesced point is matched in
 * turn and pays its own admission (drag-semantics §8), so however fast a frame goes the two rates pay alike.
 */
const ratePath = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<Point> => {
  const press = pressAt(ctx)
  const stops = shuffle(ctx.random, anchorPoints(ctx)).slice(0, 4)
  const out: Array<Point> = []
  let from = press
  for (const stop of stops) {
    out.push(...line(from, stop, 3), stop)
    from = stop
  }
  const before = out.length > 2 ? out[out.length - 3] ?? press : press
  let at = from
  let step = 1.5
  const angle = hyp(before, from) < 1e-6 ? ctx.random() * 2 * Math.PI : Math.atan2(from.y - before.y, from.x - before.x)
  for (let i = 0; i < 9; i++) {
    at = toward(at, angle, step)
    out.push(at)
    step *= 1.5
  }
  return out.length % 2 === 0 ? out : [press, ...out]
}

/**
 * The path at 120 Hz, or at 60 Hz with every other point coalesced into the sample after it: matches and velocity, and
 * the match each preview showed, the first at the press.
 */
const atRate = <S, A, R, E>(ctx: Ctx<S, A, R, E>, path: ReadonlyArray<Point>, sixty: boolean) =>
  session(ctx, { opened: true }, (run) =>
    Effect.gen(function*() {
      yield* ready(ctx, run)
      const from = run.seen.length - 1
      if (!sixty) yield* walk(run, path, HZ120)
      for (let i = 1; sixty && i < path.length; i += 2) {
        const merged = path[i - 1]
        const p = path[i]
        if (merged === undefined || p === undefined) continue
        // The times the 120 Hz run sends, to the bit: a fit's window edge falls on a sample's time.
        const t = run.sample.t + HZ120
        yield* moveAt(run, p, t + HZ120, [{ at: merged, t }])
      }
      const seen = run.seen.slice(from)
      return { ids: idsOf(seen), matches: Array.map(seen, (s) => s.preview.matchId), velocity: run.last.velocity }
    }))

/**
 * The path cut where its 120 Hz samples first change the match at a step under `stickinessPx`, `matches` theirs from
 * the press on, and sent back a step: up to the point before the change, the point it changed at, and back at the point
 * before. At 60 Hz the point it changed at is coalesced into the frame that ends back a step (the point before
 * repeated where it would be coalesced itself), so that frame shows the state its coalesced point alone crossed into,
 * held there by the stickiness (`small`), as the 120 Hz samples show it. None where no step changes the match so.
 */
const backOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>, path: ReadonlyArray<Point>, matches: ReadonlyArray<string>) => {
  const points = [pressAt(ctx), ...path]
  for (let k = 0; k < path.length; k++) {
    const back = points[k]
    const at = points[k + 1]
    const to = matches[k + 1]
    if (back === undefined || at === undefined || to === undefined || to === matches[k]) continue
    if (hyp(back, at) >= ctx.feel.stickinessPx) continue
    return Option.some({ to, path: [...path.slice(0, k), ...(k % 2 === 0 ? [] : [back]), at, back] })
  }
  return Option.none()
}

const speed = (v: Point): number => Math.hypot(v.x, v.y)

/**
 * The matches a 120 Hz run showed where a 60 Hz frame of its path ends, each run of one match once: `matches` are its
 * own from the press on, so the press and every second point after it. A frame shows one preview, its end's. A state
 * the pointer enters at the point a frame coalesces and leaves by that frame's end is matched in turn (drag-semantics
 * §8) and never shown at 60 Hz, whatever the engine: stops 15 px apart on the screen, in a frame that travels 28 px.
 */
const atFrameEnds = (matches: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.dedupeAdjacent(Array.filter(matches, (_, i) => i % 2 === 0))

/**
 * `rateInvariance`: one path sent at 120 Hz and at 60 Hz with every other point coalesced shows the same deduplicated
 * matches at the points both sample (`atFrameEnds`) and gives a release velocity within 5%; and sent back a step where
 * its match first changes (`backOf`), so a coalesced point alone crosses into a state, the same deduplicated matches
 * there too.
 */
export const rateInvariance = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.gen(function*() {
    const path = ratePath(ctx)
    const fast = yield* atRate(ctx, path, false)
    const slow = yield* atRate(ctx, path, true)
    const ends = atFrameEnds(fast.matches)
    yield* check(sameIds(ends, slow.ids), "one path matches differently at 120 Hz and at 60 Hz", () => ({
      at120: ends,
      at60: slow.ids
    }))
    const gap = speed({ x: fast.velocity.x - slow.velocity.x, y: fast.velocity.y - slow.velocity.y })
    const allowed = 0.05 * Math.max(speed(fast.velocity), speed(slow.velocity)) + 1e-3
    yield* check(
      gap <= allowed,
      `the release velocity differs by ${gap.toFixed(4)} px/ms between 120 Hz and 60 Hz`,
      () => ({
        at120: fast.velocity,
        at60: slow.velocity
      })
    )
    ctx.tally.checked += 1
    const back = backOf(ctx, path, fast.matches)
    if (Option.isNone(back)) return
    const there = yield* atRate(ctx, back.value.path, false)
    const coalesced = yield* atRate(ctx, back.value.path, true)
    const to = back.value.to === "" ? "the start" : back.value.to
    const held = atFrameEnds(there.matches)
    yield* check(
      sameIds(held, coalesced.ids),
      `a path crossing into ${to} at a coalesced point alone, and back, matches differently at 120 Hz and at 60 Hz`,
      () => ({ at120: held, at60: coalesced.ids })
    )
    ctx.tally.checked += 1
  })

// ── order ─────────────────────────────────────────────────────────────────────

/**
 * When the renders land: each as soon as it is asked, or every one held from the press till the pointer is at the
 * stop, let through there one at a time as `pick` says (`name`d for a counterexample), and held again through the
 * tour till the drag settles.
 */
type Landing =
  | { readonly _tag: "AsAsked" }
  | { readonly _tag: "AtStop"; readonly name: string; readonly pick: (waiting: number) => number }

/** How a landing lets the renders through, told apart by tag. */
const { $is: isLanding, $match: matchLanding } = /*#__PURE__*/ Data.taggedEnum<Landing>()

/** Renders landing as the drag asks for them. */
const isAsAsked = /*#__PURE__*/ isLanding("AsAsked")

/** Renders held till the stop, let through there one at a time. */
const isAtStop = /*#__PURE__*/ isLanding("AtStop")

/** How a landing lets the renders through, for a counterexample. */
const howOf = /*#__PURE__*/ matchLanding({
  AsAsked: () => "landing as asked",
  AtStop: (landing) => `held till the stop and let through ${landing.name}`
})

/**
 * Lets the renders held till the stop `at` through there one at a time, as `pick` says, a sample at the stop after
 * each, till none waits. With the pointer at rest a sample asks for no render (drag-semantics §7), so a drag that asks
 * for another each time one lands, `settleFrames` times in a row, never runs them out: the law fails there.
 */
const landAtStop = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  run: Run<S, A, R, E>,
  at: Point,
  pick: (waiting: number) => number
) =>
  Effect.gen(function*() {
    let asked = run.gate.jobs.length
    let inRow = 0
    while (yield* land(run, pick)) {
      yield* move(run, at, HZ120)
      inRow = run.gate.jobs.length > asked ? inRow + 1 : 0
      asked = run.gate.jobs.length
      if (inRow < settleFrames(ctx)) continue
      const each = "the drag asked for another render each time one landed there"
      return yield* fail(`the pointer resting at the stop, ${each}, ${inRow} times in a row`, { at, asked })
    }
  })

/**
 * One arrival: the drag led to `at`, a tour and back, and `2 · admitMs` at rest, its renders landing as `landing`
 * says. The settled preview, and the most renders that waited at once when one was let through at the stop.
 */
const arrival = <S, A, R, E>(ctx: Ctx<S, A, R, E>, at: Point, tour: Point, landing: Landing) =>
  session(ctx, { opened: isAsAsked(landing) }, (run) =>
    Effect.gen(function*() {
      let most = 0
      const pick = (waiting: number) => {
        most = Math.max(most, waiting)
        return isAtStop(landing) ? landing.pick(waiting) : 0
      }
      yield* walk(run, line(pressAt(ctx), at, 6), HZ120)
      yield* landAtStop(ctx, run, at, pick)
      yield* walk(run, through(at, [tour, at], 6), HZ120)
      yield* settle(run)
      for (let i = 0; i < settleFrames(ctx); i++) yield* move(run, at, HZ120)
      return { end: yield* settledPreview(run), most }
    }))

/** An arrival's settled preview, with how its renders landed, for a counterexample. */
type Arrived<A> = readonly [how: string, end: Drag.Preview<A>]

/** Two arrivals agree: the same match, and where both are continuous, every mark within half a px. */
const agree = <S, A, R, E>(ctx: Ctx<S, A, R, E>, at: Point, [how, end]: Arrived<A>, [other, first]: Arrived<A>) =>
  Effect.gen(function*() {
    yield* check(
      end.matchId === first.matchId,
      `the renders ${how} settled the match on ${end.matchId}, not on ${first.matchId} as the renders ${other} do`,
      () => ({ at })
    )
    if (end.continuous && first.continuous) {
      const most = mostChanged(drawnOf(first.scene), drawnOf(end.scene), ctx.zoom, ctx.diag)
      yield* check(
        most.change <= 0.5,
        `the renders ${how} moved mark ${most.id} ${most.change.toFixed(2)} px from where the renders ${other} put it`,
        () => ({ at })
      )
    }
    ctx.tally.checked += 1
  })

/**
 * `order`: whenever and in whatever order the renders land (each as soon as it is asked; or held from the press till
 * the pointer is at a stop, let through there first-asked first, last-asked first, or in three seeded orders, and held
 * again through a tour and back till the drag settles), every two arrivals settle alike: the same match, and a
 * continuous state's scene within half a px. An engine that renders one at a time lands them in the order it asks
 * them whatever the gate picks, so the landings as asked, each under the pointer where it was asked, are what tell its
 * arrivals apart; and where no render waited with another at the stop, every pick lets them through alike, and the
 * first held arrival stands for the rest, which would replay it. A drag that asks for another render each time one
 * lands at the stop, the pointer resting there, never runs them out, and fails (`landAtStop`).
 */
export const order = <S, A, R, E>(ctx: Ctx<S, A, R, E>) =>
  Effect.forEach(shuffle(ctx.random, anchorPoints(ctx)).slice(0, 3), (at) =>
    Effect.gen(function*() {
      const tour = toward(at, ctx.random() * 2 * Math.PI, 1.2 * ctx.feel.admitPx)
      const seeds = Array.makeBy(3, () => Math.floor(ctx.random() * 2 ** 32))
      const landings: ReadonlyArray<Landing> = [
        { _tag: "AsAsked" },
        { _tag: "AtStop", name: "first-asked first", pick: () => 0 },
        { _tag: "AtStop", name: "last-asked first", pick: (n) => n - 1 },
        ...Array.map(seeds, (seed): Landing => {
          const random = rng(seed)
          return { _tag: "AtStop", name: `in the order seed ${seed} picks`, pick: (n) => Math.floor(random() * n) }
        })
      ]
      const ends: Array<Arrived<A>> = []
      for (const landing of landings) {
        const { end, most } = yield* arrival(ctx, at, tour, landing)
        for (const before of ends) yield* agree(ctx, at, [howOf(landing), end], before)
        ends.push([howOf(landing), end])
        if (isAtStop(landing) && most <= 1) break
      }
    }), { concurrency: 1, discard: true })

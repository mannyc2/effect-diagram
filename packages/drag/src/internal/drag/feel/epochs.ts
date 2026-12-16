/**
 * Each epoch's start, as a law reads it off the previews (drag-semantics §3 and §4): the press's at epoch 0; after a
 * switch or a chain step, the state the spec before it reaches that the epoch's `matchId` names next, the keys of the
 * starts passed through coming first, joined by `>`; after going back through a chain, the start passed through that
 * the `matchId` names. Each start is drawn by the law, through the target's own `render`, from the start before it, as
 * the engine draws the state a switch goes on from. A law walking the drag keeps the spec each epoch goes on with
 * (`Session.spec`, read settled in that epoch); a start whose epoch, or one before it, it never saw settled is not
 * known, nor one past the press where the target keys no state. Plain, apart from the renders it draws.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import type * as Drag from "../../../Drag.ts"
import { type Ctx, drawn } from "./context.ts"
import { move, type Run, type Seen, settledPreview } from "./drive.ts"
import { heldKey, type Point } from "./space.ts"

/** Where an epoch's states are drawn from. */
export interface Start<S, A> {
  /** The keys of the starts passed through to it, joined by `>`: `""` at the press. */
  readonly path: string
  readonly state: S
  readonly scene: Scene.Scene
  /**
   * What a drop on the start itself lands (drag-semantics §5): the switch's action, after those before it where the
   * target chains (`Target.chain`); none at the press.
   */
  readonly before: Option.Option<A>
  /** What the epoch's spec reaches, as a preview names it: chained after `before` where the target chains. */
  readonly listed: ReadonlyArray<A>
  /** The spec the drag goes on with from here. */
  readonly spec: Drag.Spec<S, A>
  /** The start before it, which going back through the chain returns to. */
  readonly up: Option.Option<Start<S, A>>
}

/** Each epoch's start by its number, or why it is not known. */
export type Starts<S, A> = ReadonlyMap<number, Result.Result<Start<S, A>, string>>

/** Each epoch's spec, read once a preview of it settles. */
export type Specs<S, A> = ReadonlyMap<number, Drag.Spec<S, A>>

/**
 * Sends samples at each point in turn, `dt` ms apart, letting the drag settle after each (`walkSettled`), and keeps
 * the spec each epoch goes on with, read once it settles there.
 */
export const walkKeeping = <S, A, R, E>(run: Run<S, A, R, E>, points: ReadonlyArray<Point>, dt: number) =>
  Effect.gen(function*() {
    const specs = new Map<number, Drag.Spec<S, A>>()
    for (const p of points) {
      yield* move(run, p, dt)
      const settled = yield* settledPreview(run)
      if (!specs.has(settled.epoch)) specs.set(settled.epoch, yield* run.session.spec)
    }
    const kept: Specs<S, A> = specs
    return kept
  })

/** A start's path with `key` after it. */
const join = (path: string, key: string): string => (path === "" ? key : `${path}>${key}`)

/** Whether a `matchId` names the start at `path` (not the press's), or a state shown from it. */
const names = (id: string, path: string): boolean => id === path || String.startsWith(`${path}>`)(id)

/** Whether a `matchId` is of the start at `path`: named by it, or the press's, which adds no key. */
const under = (id: string, path: string): boolean => path === "" || names(id, path)

/** What `spec` reaches, as a preview names it from a start reached by `before`. */
const listedOf = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  spec: Drag.Spec<S, A>,
  before: Option.Option<A>
): ReadonlyArray<A> => {
  const own = ctx.driver.reach(spec, ctx.target)
  const chain = ctx.target.chain
  return chain === undefined || Option.isNone(before) ? own : Array.map(own, (a) => chain(before.value, a))
}

/** The state `from`'s spec reaches whose key `id` names next, the longest where two would: none where none is. */
const nextKey = <S, A, R, E>(ctx: Ctx<S, A, R, E>, from: Start<S, A>, id: string) => {
  const keyOf = ctx.target.keyOf
  let best: { readonly action: A; readonly path: string } | undefined
  if (keyOf === undefined) return best
  for (const action of ctx.driver.reach(from.spec, ctx.target)) {
    const path = join(from.path, keyOf(action))
    if (names(id, path) && path.length > (best?.path.length ?? -1)) best = { action, path }
  }
  return best
}

/** The start passed through that `id` names, the deepest from `from` up: the press's at last. */
const wentBack = <S, A>(from: Start<S, A>, id: string): Start<S, A> => {
  let at = from
  while (!under(id, at.path) && Option.isSome(at.up)) at = at.up.value
  return at
}

/** A start as the drag goes on from it, not yet drawn: its path, state, the action to it and the start before it. */
interface Next<S, A> {
  readonly path: string
  readonly state: S
  readonly before: Option.Option<A>
  readonly up: Option.Option<Start<S, A>>
}

/** The state `next` names, reached from `from` by its action: chained after `from`'s where the target chains. */
const switchedTo = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  from: Start<S, A>,
  next: { readonly action: A; readonly path: string },
  state: S
): Next<S, A> => {
  const chain = ctx.target.chain
  const before = Option.match(from.before, {
    onNone: () => next.action,
    onSome: (b) => (chain === undefined ? next.action : chain(b, next.action))
  })
  return { path: next.path, state, before: Option.some(before), up: Option.some(from) }
}

/** A start passed through, gone back to: its own path, state and action, the stack popped to it. */
const goneBackTo = <S, A>(back: Start<S, A>): Next<S, A> => ({
  path: back.path,
  state: back.state,
  before: back.before,
  up: back.up
})

/**
 * The start epoch `e` goes on from, after `from`'s: the state `from`'s spec reaches that its `matchId` names next,
 * applied to `from`'s state; else the start passed through that it names, gone back to. Either drawn from `from`'s
 * scene, as the engine draws the state it switches to.
 */
const nextStart = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  from: Start<S, A>,
  e: number,
  id: string,
  spec: Drag.Spec<S, A>
): Effect.Effect<Result.Result<Start<S, A>, string>, never, R> =>
  Effect.gen(function*() {
    if (ctx.target.keyOf === undefined) return Result.fail(`its start is not known: the target keys no state`)
    const to = Option.match(Option.fromUndefinedOr(nextKey(ctx, from, id)), {
      onNone: () => Option.some(goneBackTo(wentBack(from, id))),
      onSome: (next) =>
        Option.map(ctx.target.apply(from.state, next.action), (state) => switchedTo(ctx, from, next, state))
    })
    if (Option.isNone(to)) {
      return Result.fail(`its start is not known: the target refuses the state epoch ${e} goes on from`)
    }
    const scene = yield* drawn(ctx.target, to.value.state, from.scene)
    return Option.match(scene, {
      onNone: () => Result.fail(`its start is not known: the state epoch ${e} goes on from fails to render`),
      onSome: (onScreen) =>
        Result.succeed({ ...to.value, scene: onScreen, spec, listed: listedOf(ctx, spec, to.value.before) })
    })
  })

/** Each epoch's `matchId`: its first continuous preview's, which names a combinator after its start, else its first. */
const idsOf = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyMap<number, string> => {
  const out = new Map<number, string>()
  const continuous = new Set<number>()
  for (const s of seen) {
    const p = s.preview
    if (continuous.has(p.epoch) || (out.has(p.epoch) && !p.continuous)) continue
    out.set(p.epoch, p.matchId)
    if (p.continuous) continuous.add(p.epoch)
  }
  return out
}

/** Each epoch's start, from the press's on: what a law reads off `seen`, the previews of a walk that kept `specs`. */
export const startsOf = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  seen: ReadonlyArray<Seen<A>>,
  specs: Specs<S, A>
): Effect.Effect<Starts<S, A>, never, R> =>
  Effect.gen(function*() {
    const press: Start<S, A> = {
      path: "",
      state: ctx.state,
      scene: ctx.scene,
      before: Option.none(),
      listed: Array.map(ctx.listed, (l) => l.action),
      spec: ctx.spec,
      up: Option.none()
    }
    const out = new Map<number, Result.Result<Start<S, A>, string>>([[0, Result.succeed(press)]])
    const ids = idsOf(seen)
    const last = Array.reduce([...ids.keys()], 0, (m, e) => Math.max(m, e))
    for (let e = 1; e <= last; e++) {
      const from = out.get(e - 1)
      const id = ids.get(e)
      const spec = specs.get(e)
      if (from === undefined || Result.isFailure(from)) {
        out.set(e, from ?? Result.fail(`its start is not known: the drag went through epoch ${e - 1} unseen`))
      } else if (id === undefined || spec === undefined) {
        out.set(e, Result.fail(`its start is not known: the drag went through epoch ${e} unseen`))
      } else out.set(e, yield* nextStart(ctx, from.success, e, id, spec))
    }
    return out
  })

/** A state a preview shows, drawn by the target from its epoch's start, and the key its held part goes by there. */
export interface Shown<S> {
  readonly state: S
  readonly scene: Scene.Scene
  readonly key: string
}

/**
 * The state `shown` makes from `start` (from the press's where the target chains, whose previews say their state from
 * the press), drawn by the target from the start's scene, with the key the held part goes by there (`heldKey`); or why
 * it cannot be drawn so.
 */
export const shownFrom = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  start: Start<S, A>,
  shown: A
): Effect.Effect<Result.Result<Shown<S>, string>, never, R> =>
  Effect.gen(function*() {
    const from = ctx.target.chain === undefined ? start.state : ctx.state
    const next = ctx.target.apply(from, shown)
    if (Option.isNone(next)) return Result.fail("the target refuses it there")
    const scene = yield* drawn(ctx.target, next.value, start.scene)
    const key = heldKey(ctx.target, ctx.part, ctx.grab, Option.some(shown), from)
    return Option.match(scene, {
      onNone: () => Result.fail("its render fails there"),
      onSome: (onScreen) => Result.succeed({ state: next.value, scene: onScreen, key })
    })
  })

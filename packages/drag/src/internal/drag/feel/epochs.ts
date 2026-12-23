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
import { type Ctx, drawn, heldKey } from "./context.ts"
import { move, type Run, type Seen, settledPreview } from "./drive.ts"
import type { Point } from "./space.ts"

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
 * Sends samples at each point in turn, a frame at 120 Hz apart, letting the drag settle after each, and keeps the spec
 * each epoch goes on with, read once it settles there.
 */
export const walkKeeping = <S, A, R, E>(run: Run<S, A, R, E>, points: ReadonlyArray<Point>) =>
  Effect.gen(function*() {
    const specs = new Map<number, Drag.Spec<S, A>>()
    for (const p of points) {
      yield* move(run, p)
      const { epoch } = yield* settledPreview(run)
      if (!specs.has(epoch)) specs.set(epoch, yield* run.session.spec)
    }
    return specs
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
const nextKey = <S, A, R, E>(ctx: Ctx<S, A, R, E>, from: Start<S, A>, keyOf: (action: A) => string, id: string) => {
  let best: { readonly action: A; readonly path: string } | undefined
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

/**
 * The start epoch `e` goes on from, after `from`'s: the state `from`'s spec reaches that its `matchId` names next,
 * applied to `from`'s state, its action chained after `from`'s where the target chains; else the start passed through
 * that it names, gone back to, the stack popped to it. Either drawn from `from`'s scene, as the engine draws the state
 * it switches to.
 */
const nextStart = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  from: Start<S, A>,
  e: number,
  id: string,
  spec: Drag.Spec<S, A>
): Effect.Effect<Result.Result<Start<S, A>, string>, never, R> =>
  Effect.gen(function*() {
    const { chain, keyOf } = ctx.target
    if (keyOf === undefined) return Result.fail(`its start is not known: the target keys no state`)
    const next = nextKey(ctx, from, keyOf, id)
    let to: Omit<Start<S, A>, "scene" | "spec" | "listed"> = wentBack(from, id)
    if (next !== undefined) {
      const state = ctx.target.apply(from.state, next.action)
      if (Option.isNone(state)) {
        return Result.fail(`its start is not known: the target refuses the state epoch ${e} goes on from`)
      }
      const before = chain === undefined || Option.isNone(from.before)
        ? next.action
        : chain(from.before.value, next.action)
      to = { path: next.path, state: state.value, before: Option.some(before), up: Option.some(from) }
    }
    const scene = yield* drawn(ctx.target, to.state, from.scene)
    return Option.match(scene, {
      onNone: () => Result.fail(`its start is not known: the state epoch ${e} goes on from fails to render`),
      onSome: (drawing) => Result.succeed({ ...to, scene: drawing, spec, listed: listedOf(ctx, spec, to.before) })
    })
  })

/** Each epoch's `matchId`: its first continuous preview's, which names a combinator after its start, else its first. */
const idsOf = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyMap<number, string> => {
  const first = new Map<number, Drag.Preview<A>>()
  for (const { preview: p } of seen) {
    if (p.continuous && !first.get(p.epoch)?.continuous || !first.has(p.epoch)) first.set(p.epoch, p)
  }
  return new Map(Array.map([...first], ([e, p]) => [e, p.matchId] as const))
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
    const last = Math.max(0, ...ids.keys())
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
  readonly part: string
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
    const key = heldKey(ctx, ctx.part, shown, from)
    return Option.match(scene, {
      onNone: () => Result.fail("its render fails there"),
      onSome: (drawing) => Result.succeed({ state: next.value, scene: drawing, part: key })
    })
  })

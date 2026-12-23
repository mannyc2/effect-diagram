/**
 * How a law reads a preview and the listed states on the screen: anchors, the held part and its grab, and a
 * session run start to end with its renders let go after. Plain, apart from `session`.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import type * as Drag from "../../../Drag.ts"
import { anchors, type Ctx, heldAt, heldKey, type Listed } from "./context.ts"
import {
  type Begin,
  begin,
  bounded,
  fail,
  type Failure,
  goTo,
  HZ120,
  rest,
  type Run,
  settle,
  settledPreview
} from "./drive.ts"
import { hyp, partMarks, type Point, toScreen } from "./space.ts"

/** The press on the screen. */
export const pressAt = <S, A, R, E>(ctx: Ctx<S, A, R, E>): Point => toScreen(ctx.zoom, ctx.press)

/** A listed state and where the pointer finds it on the screen. */
export interface Anchor<S, A> {
  readonly listed: Listed<S, A>
  readonly at: Point
}

/** The listed states that have anchors, with each anchor on the screen. */
export const screenAnchors = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<Anchor<S, A>> =>
  Array.getSomes(
    Array.map(ctx.listed, (listed) => Option.map(listed.anchor, (p) => ({ listed, at: toScreen(ctx.zoom, p) })))
  )

/** Where the pointer finds each listed state, on the screen. */
export const anchorPoints = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<Point> =>
  Array.map(screenAnchors(ctx), (a) => a.at)

/**
 * The key the held part goes by in a preview: the shown state's word for it, its action applied to `held.state` (the
 * case's, or after a rebase the edit's). Until the shown state's render lands (drag-semantics §5) an unsettled preview
 * may still show the start's scene, which draws the part under the press's key.
 */
export const heldIn = <S, A, R, E>(
  held: Pick<Ctx<S, A, R, E>, "target" | "part" | "grab" | "state">,
  preview: Drag.Preview<A>
): string => {
  if (Option.isNone(preview.shown)) return held.part
  const key = heldKey(held, held.part, preview.shown.value, held.state)
  return preview.settled || partMarks(preview.scene, key).size > 0 ? key : held.part
}

/** Where the pointer holds the grab in a preview, on the screen (`heldAt`); none when it does not draw the part. */
export const heldGrip = <S, A, R, E>(ctx: Ctx<S, A, R, E>, preview: Drag.Preview<A>): Option.Option<Point> =>
  Option.map(heldAt(ctx, preview.scene, heldIn(ctx, preview)), (p) => toScreen(ctx.zoom, p))

/** How far the grab is from the point `at` in a preview, on the screen; infinite where it does not draw the part. */
export const missOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>, preview: Drag.Preview<A>, at: Point): number =>
  Option.match(heldGrip(ctx, preview), { onNone: () => Infinity, onSome: (g) => hyp(g, at) })

/**
 * Runs `body` on a session pressed as `options` says, in a scope of its own; every held render is let go after, and a
 * scope that does not close within the budget fails the law rather than hang it.
 */
export const session = <S, A, R, E, X>(
  ctx: Ctx<S, A, R, E>,
  options: Begin<S>,
  body: (run: Run<S, A, R, E>) => Effect.gen.Return<X, Failure, R>
): Effect.Effect<X, Failure, R> =>
  Effect.gen(function*() {
    const scope = yield* Scope.make()
    const exit = yield* Effect.exit(
      Effect.flatMap(
        Scope.provide(begin(ctx, options), scope),
        (run) => Effect.ensuring(Effect.gen(() => body(run)), Effect.sync(() => run.gate.open()))
      )
    )
    const closed = yield* bounded(Scope.close(scope, exit))
    if (Option.isNone(closed)) return yield* fail("the session's scope did not close")
    return yield* exit
  })

/** Samples enough for any fade to end by time: `2 · admitMs` at 120 Hz. */
export const settleFrames = <S, A, R, E>(ctx: Ctx<S, A, R, E>): number => Math.ceil((2 * ctx.feel.admitMs) / HZ120)

/**
 * `session` with every render let through as it is asked, handed over once the drag has settled and rested at the press
 * for `settleFrames`: every render asked so far has landed and been admitted, so what follows depends on the pointer
 * alone.
 */
export const readySession = <S, A, R, E, X>(
  ctx: Ctx<S, A, R, E>,
  body: (run: Run<S, A, R, E>) => Effect.gen.Return<X, Failure, R>
): Effect.Effect<X, Failure, R> =>
  session(ctx, { opened: true }, function*(run) {
    yield* settle(run)
    yield* rest(run, settleFrames(ctx))
    return yield* body(run)
  })

/** Walks to `at`, `step` px a sample, and rests there till any fade has ended by time: the settled preview. */
export const arrive = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>, at: Point, step = 6) =>
  Effect.andThen(Effect.andThen(goTo(run, at, step), rest(run, settleFrames(ctx))), settledPreview(run))

/** The same law run at another zoom (its tally and generator shared). */
export const atZoom = <S, A, R, E>(ctx: Ctx<S, A, R, E>, zoom: number): Ctx<S, A, R, E> => ({
  ...ctx,
  zoom,
  diag: (ctx.diag / ctx.zoom) * zoom
})

/** Of `among`, what lies nearest `p`, `least` away or more: the first of several. */
export const nearest = <P>(among: ReadonlyArray<P>, at: (x: P) => Point, p: Point, least: number): Option.Option<P> => {
  const away = (x: P) => hyp(at(x), p)
  return Array.head(Array.sortWith(Array.filter(among, (x) => away(x) >= least), away, Number.Order))
}

/** Each listed anchor with the nearest other one, in the scene's space, each pair once. */
export const pairsOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<readonly [Point, Point]> => {
  const points = anchors(ctx.listed)
  const pairs = Array.flatMap(
    points,
    (p) => Array.map(Option.toArray(nearest(points, (q) => q, p, 1e-6)), (q) => [p, q] as const)
  )
  return Array.dedupeWith(pairs, ([a, b], [c, d]) => a === d && b === c)
}

/**
 * How a law reads a preview and the listed states on the screen: anchors, the held part and its grab, and a
 * session run start to end with its renders let go after. Plain, apart from `session`.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import type * as Drag from "../../../Drag.ts"
import { anchors, type Ctx, heldFrom, type Listed } from "./context.ts"
import { type Begin, begin, bounded, fail, type Failure, HZ120, rest, type Run, type Seen, settle } from "./drive.ts"
import { gripIn, heldKey, hyp, partMarks, type Point, toScreen } from "./space.ts"

/** The press on the screen. */
export const pressAt = <S, A, R, E>(ctx: Ctx<S, A, R, E>): Point => toScreen(ctx.zoom, ctx.press)

/** A listed state and where the pointer finds it on the screen. */
export interface Anchor<S, A> {
  readonly listed: Listed<S, A>
  readonly at: Point
}

/** The listed states that have anchors, with each anchor on the screen. */
export const screenAnchors = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<Anchor<S, A>> => {
  const out: Array<Anchor<S, A>> = []
  for (const listed of ctx.listed) {
    if (Option.isSome(listed.anchor)) out.push({ listed, at: toScreen(ctx.zoom, listed.anchor.value) })
  }
  return out
}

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
  const key = heldKey(held.target, held.part, held.grab, preview.shown, held.state)
  return preview.settled || partMarks(preview.scene, key).size > 0 ? key : held.part
}

/**
 * Where the pointer holds the grab in a preview, on the screen: where the grab sits on the held part, and the press's
 * offset from it (`Pressed.offset`), so it is under the pointer where the engine holds it; none when the preview does
 * not draw the part.
 */
export const heldGrip = <S, A, R, E>(ctx: Ctx<S, A, R, E>, preview: Drag.Preview<A>): Option.Option<Point> =>
  Option.map(
    gripIn(ctx.driver, preview.scene, heldIn(ctx, preview), ctx.grab),
    (p) => toScreen(ctx.zoom, heldFrom(p, ctx.offset))
  )

/**
 * Runs `body` on a session pressed as `options` says, in a scope of its own; every held render is let go after, and a
 * scope that does not close within the budget fails the law rather than hang it.
 */
export const session = <S, A, R, E, X>(
  ctx: Ctx<S, A, R, E>,
  options: Begin<S>,
  body: (run: Run<S, A, R, E>) => Effect.Effect<X, Failure, R>
): Effect.Effect<X, Failure, R> =>
  Effect.gen(function*() {
    const scope = yield* Scope.make()
    const exit = yield* Effect.exit(
      Effect.flatMap(
        Scope.provide(begin(ctx, options), scope),
        (run) => Effect.ensuring(body(run), Effect.sync(() => run.gate.open()))
      )
    )
    const closed = yield* bounded(Scope.close(scope, exit))
    if (Option.isNone(closed)) return yield* fail("the session's scope did not close")
    return yield* exit
  })

/**
 * Lets every render through, waits for the drag to settle, and rests at the pointer for `2 · admitMs`: every render
 * asked so far has landed and been admitted, so what follows depends on the pointer alone.
 */
export const ready = <S, A, R, E>(ctx: Ctx<S, A, R, E>, run: Run<S, A, R, E>) =>
  Effect.andThen(settle(run), rest(run, Math.ceil((2 * ctx.feel.admitMs) / HZ120), HZ120))

/** The same law run at another zoom (its tally and generator shared). */
export const atZoom = <S, A, R, E>(ctx: Ctx<S, A, R, E>, zoom: number): Ctx<S, A, R, E> => ({
  ...ctx,
  zoom,
  diag: (ctx.diag / ctx.zoom) * zoom
})

/** Each listed anchor with the nearest other one, in the scene's space, each pair once. */
export const pairsOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyArray<readonly [Point, Point]> => {
  const points = anchors(ctx.listed)
  const out: Array<readonly [Point, Point]> = []
  const taken = new Set<string>()
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (p === undefined) continue
    let best = -1
    let gap = Infinity
    for (let j = 0; j < points.length; j++) {
      const q = points[j]
      const d = q === undefined ? Infinity : hyp(p, q)
      if (j !== i && d > 1e-6 && d < gap) {
        best = j
        gap = d
      }
    }
    const q = points[best]
    const key = i < best ? `${i}:${best}` : `${best}:${i}`
    if (q === undefined || taken.has(key)) continue
    taken.add(key)
    out.push([p, q])
  }
  return out
}

/** The matchIds a run saw, each run of one id once. */
export const idsOf = <A>(seen: ReadonlyArray<Seen<A>>): ReadonlyArray<string> => {
  const out: Array<string> = []
  for (const s of seen) if (out[out.length - 1] !== s.preview.matchId) out.push(s.preview.matchId)
  return out
}

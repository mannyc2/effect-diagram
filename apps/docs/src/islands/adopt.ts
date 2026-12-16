/**
 * What every island's `start` does once islands/load.ts hands it its place and server state: read the state as the
 * server wrote it, hydrate the component over the server's markup, call `live` once it has adopted the page, and run
 * on. Each island says only how it hydrates and what it provides.
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type { Renderer } from "effect/ui"

/** The server state islands/load.ts fetched: the server wrote it with `serializeState`. */
// oxlint-disable-next-line typescript/consistent-type-assertions -- the server wrote it with serializeState
export const stateOf = (state: unknown): Renderer.State => state as Renderer.State

/** An island hydrating: once its root has adopted the page, `live` is called, and it runs until the page goes. */
export const adopt = <Model, Msg, Props, E, R>(
  hydrating: Effect.Effect<Renderer.Root<Model, Msg, Props>, E, R>,
  live: () => void
): Effect.Effect<never, E, Exclude<R, Scope.Scope>> =>
  Effect.gen(function*() {
    const root = yield* hydrating
    yield* root.adopted
    live()
    return yield* Effect.never
  }).pipe(Effect.scoped)

/**
 * The preview kept fresh (spec 07 §2.4): a build as a layer, kept in a `LayerRef`. A reader takes the build through
 * `LayerRef.contextEffect`, never a context captured once, so the reads between two changes share one build and the
 * first read after a change waits for the next. A change invalidates the build, which is released (its finalizers
 * run) once no read holds it, and builds again at once.
 */
import * as Array from "effect/Array"
import type * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import type * as Layer from "effect/Layer"
import * as LayerRef from "effect/LayerRef"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

/** The folders of apps/docs a build reads. What it writes (dist, .build) and scratch (exp) are not among them. */
export const SOURCES = ["guides", "examples", "src", "tours", "scripts"] as const

/** How long the sources stay quiet before a change counts: a save, or a formatter's pass, is several writes. */
const QUIET = /*#__PURE__*/ Duration.millis(150)

/** One change for each burst of writes to a file anywhere under the sources of `root`, apps/docs. */
export const changes = (
  root: string
): Stream.Stream<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Stream.unwrap(Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const watched = Array.map(SOURCES, (folder) => fs.watch(path.join(root, folder), { recursive: true }))
    // A watcher a folder, all at once.
    return Stream.mergeAll(watched, { concurrency: SOURCES.length }).pipe(
      Stream.debounce(QUIET),
      Stream.map((): void => undefined)
    )
  }))

/** A build kept fresh. */
export interface Fresh<ROut, E> {
  /** The build there is, held for as long as the scope: it waits for a build under way, and never starts a second. */
  readonly read: Effect.Effect<Context.Context<ROut>, E, Scope.Scope>
}

/**
 * `layer`'s build kept fresh. The build is kept in a `LayerRef`, idle or held, and is made at once and again after
 * each of `changes`: the change interrupts a build under way, invalidates the one there is, which is released once no
 * read holds it, and builds afresh. `built` hears how each build ended.
 */
export const fresh = <ROut, E, RIn, CR>(
  layer: Layer.Layer<ROut, E, RIn>,
  changes: Stream.Stream<void, never, CR>,
  built: (exit: Exit.Exit<Context.Context<ROut>, E>) => Effect.Effect<void>
): Effect.Effect<Fresh<ROut, E>, never, Scope.Scope | RIn | CR> =>
  Effect.gen(function*() {
    const ref = yield* LayerRef.make(layer, { idleTimeToLive: Duration.infinity })
    const build = (changed: boolean) =>
      Effect.andThen(changed ? ref.invalidate : Effect.void, Effect.scoped(ref.contextEffect)).pipe(
        Effect.exit,
        Effect.flatMap(built)
      )
    // The first build invalidates nothing: a read that came before it started the same build, and shares it.
    const runs = Stream.merge(Stream.succeed(false), Stream.map(changes, () => true))
    yield* Effect.forkScoped(Stream.runDrain(Stream.switchMap(runs, (changed) => Stream.fromEffect(build(changed)))))
    return { read: ref.contextEffect }
  })

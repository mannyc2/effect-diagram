/**
 * `--watch` (spec 07 §2.4): a command run again on each change, on layers kept in a `LayerRef`. Each run reads them
 * through `LayerRef.contextEffect`, never a context captured once, so the runs between two changes share one build,
 * and the run after a change builds them afresh. A change interrupts the run in flight and invalidates the build,
 * which is released, its finalizers run, once that run has let go of it.
 */
import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as Layer from "effect/Layer"
import * as LayerRef from "effect/LayerRef"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Stream from "effect/Stream"

/** How long a file stays quiet before its change counts: an editor's save may be more than one write. */
const QUIET = /*#__PURE__*/ Duration.millis(100)

/**
 * The first run, as soon as `file` is watched, then one for each change to it. Its folder is watched, not the file, so
 * a file an editor replaces whole as it saves, or one written where there was none, is seen too.
 */
export const runs = (
  file: string
): Stream.Stream<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Stream.unwrap(Effect.gen(function*() {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const ready = yield* Deferred.make<void>()
    const name = path.basename(file)
    const changes = fs.watch(path.dirname(path.resolve(file)), {
      onReady: () => {
        Deferred.doneUnsafe(ready, Effect.void)
      }
    }).pipe(
      Stream.filter((event) => path.basename(event.path) === name),
      Stream.debounce(QUIET),
      Stream.map((): void => undefined)
    )
    return Stream.merge(Stream.fromEffect(Deferred.await(ready)), changes)
  }))

/**
 * `run` on what `layer` builds, once for each of `runs`, until interrupted. The build is kept in a `LayerRef`, idle
 * builds kept too, so the runs between two changes share it; each later run first interrupts the run in flight and
 * invalidates the build, which is released once nothing holds it, and builds afresh. A run that fails, or whose build
 * fails, is handed to `report`, and the next change runs it again.
 */
export const loop = <E, R, ROut, LE, LR, WE, WR>(
  run: Effect.Effect<void, E, R>,
  layer: Layer.Layer<ROut, LE, LR>,
  runs: Stream.Stream<void, WE, WR>,
  report: (cause: Cause.Cause<E | LE>) => Effect.Effect<void>
): Effect.Effect<void, WE, Exclude<R, ROut> | LR | WR> =>
  Effect.scoped(Effect.gen(function*() {
    const ref = yield* LayerRef.make(layer, { idleTimeToLive: Duration.infinity })
    const once = Effect.scoped(Effect.flatMap(ref.contextEffect, (built) => Effect.provideContext(run, built))).pipe(
      Effect.catchCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.interrupt : report(cause)))
    )
    yield* Stream.runDrain(Stream.switchMap(runs, () => Stream.fromEffect(Effect.andThen(ref.invalidate, once))))
  }))

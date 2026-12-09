/**
 * The bench's host: a script's program on Bun's services (files, paths, child processes, stdio) and SHA-256 digests,
 * run by `BunRuntime.runMain` with its log lines on stderr. A script that has said why it stops (a gate's failures, a
 * usage line) fails with `Stop`, which nothing logs again and whose code the process exits with.
 */
import * as BunCrypto from "@effect/platform-bun/BunCrypto"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Cause from "effect/Cause"
import type * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Runtime from "effect/Runtime"
import * as Schema from "effect/Schema"

/** What a bench script runs on. */
export type Services = BunServices.BunServices | Digest.Digest

/** Bun's services, SHA-256 digests, and log lines on stderr, so a script's report on stdout stays its own. */
export const layer: Layer.Layer<Services> = Layer.mergeAll(
  BunServices.layer,
  BunCrypto.layerDigest,
  Layer.succeed(Logger.LogToStderr, true)
)

/** The script stops with `code`, having said why itself. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class Stop extends Schema.TaggedError<Stop>()("Stop", { code: Schema.Int }) {
  override readonly [Runtime.errorReported] = false
  override get [Runtime.errorExitCode](): number {
    return this.code
  }
}

/**
 * What `runMain` would report on its own, a failure nothing has said yet or a defect, logged inside the host, where
 * log lines go to stderr. (`runMain` logs outside the program's services, on stdout.)
 */
const logUnreported = (cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(Cause.squash(cause))
    ? Effect.void
    : Effect.logError(cause)

/** Runs a script's program as the process's main. */
export const main = <A, E>(program: Effect.Effect<A, E, Services>): void =>
  program.pipe(
    Effect.tapCause(logUnreported),
    Effect.provide(layer),
    BunRuntime.runMain({ disableErrorReporting: true })
  )

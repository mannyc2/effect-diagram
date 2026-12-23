/**
 * The bench's host: a script's program on Bun's services (files, paths, child processes, stdio) and SHA-256 digests,
 * run by `BunRuntime.runMain` with its log lines on stderr. A script that has said why it stops (a gate's failures, a
 * usage line) fails with `Stop`, which nothing logs again and whose code the process exits with.
 *
 * A script's spans, metrics and logs go where the dev knobs say (`apps/cli/src/dev/telemetry.ts`: `ED_OTLP_URL`, `ED_DEVTOOLS_URL`,
 * `ED_SPAN_LOG`, `ED_METRICS`, `ED_OBSERVE`, `ED_BUNDLE`, …), as the service `effect-diagram-bench`; with none set,
 * nowhere, at no cost. The telemetry is loaded only when a knob asks for it: it reads the library's own modules
 * (`@effect-diagram/doc/Observe`), which a script run without the source condition (`bun bench/gates/pure.ts`, before
 * a build) cannot resolve, so a traced script runs as `bun --conditions=@effect-diagram/source bench/<script>.ts`.
 */
import * as BunCrypto from "@effect/platform-bun/BunCrypto"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import type * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Runtime from "effect/Runtime"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** What a bench script runs on. */
export type Services = BunServices.BunServices | Digest.Digest

/** Bun's services, SHA-256 digests, and log lines on stderr, so a script's report on stdout stays its own. */
export const layer: Layer.Layer<Services> = Layer.mergeAll(
  BunServices.layer,
  BunCrypto.layerDigest,
  Layer.succeed(Logger.LogToStderr, true)
)

/** The script stops with `code`, having said why itself. */
export class Stop extends Schema.TaggedError<Stop, { readonly "~effect-diagram/bench/Stop": unique symbol }>()("Stop", {
  code: Schema.Int
}) {
  override readonly [Runtime.errorReported] = false
  override get [Runtime.errorExitCode](): number {
    return this.code
  }
  override get message(): string {
    return `stopped with ${this.code}`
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

/** The script this process runs, as its telemetry names it: `soak`, for `bun bench/soak.ts`. */
const script = (): string => String.replace(String.replace(process.argv[1] ?? "bench", /^.*\//, ""), /\.ts$/, "")

/** The dev knobs that ask for telemetry (`apps/cli/src/dev/telemetry.ts`): with none set, none is loaded. */
const KNOBS = [
  "ED_OTLP_URL",
  "ED_DEVTOOLS_URL",
  "ED_SPAN_LOG",
  "ED_METRICS",
  "ED_OBSERVE",
  "ED_BUNDLE",
  "ED_FIBERS",
  "ED_WATCHDOG_MS",
  "ED_SCHEMA_JIT"
] as const

/** Whether a knob asks for telemetry. */
const asked = (): boolean => Array.some(KNOBS, (knob) => (process.env[knob] ?? "") !== "")

/**
 * The host's services, and over them the telemetry the dev knobs ask for (`Telemetry.layer`), named for the script,
 * loaded only when a knob asks.
 */
const layerTold: Layer.Layer<Services> = asked()
  ? Layer.provideMerge(
    Layer.orDie(Layer.unwrap(Effect.map(
      Effect.promise(() => import("../../apps/cli/src/dev/telemetry.ts")),
      (Telemetry) => Telemetry.layer({ name: "effect-diagram-bench", attributes: { script: script() } })
    ))),
    layer
  )
  : layer

/**
 * The program as telemetry sees it, when a knob asks for any: its failures handed to the error reporters the telemetry
 * installs (the flight recorder's tail and the reproducer: `runMain` reports to none), and run in a fiber of its own,
 * forked under the supervisor the telemetry installs (`ED_FIBERS`, `ED_WATCHDOG_MS`), which sees only fibers forked
 * after it. With none asked, the program as it is.
 */
const watched = <A, E, R>(program: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  asked() ? Effect.withErrorReporting(Effect.flatMap(Effect.forkChild(program), Fiber.join)) : program

/** Runs a script's program as the process's main. */
export const main = <A, E>(program: Effect.Effect<A, E, Services>): void =>
  watched(program).pipe(
    Effect.tapCause(logUnreported),
    Effect.provide(layerTold),
    BunRuntime.runMain({ disableErrorReporting: true })
  )

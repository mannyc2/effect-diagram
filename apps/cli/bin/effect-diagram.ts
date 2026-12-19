#!/usr/bin/env bun
/**
 * The `effect-diagram` bin: the CLI (`effect-diagram/Cli`) on its host (`../src/host.ts`). `--devtools[=url]` sends
 * traces to Effect DevTools (ws://localhost:34437 by default), as `ED_DEVTOOLS_URL=<url>` does when the flag is
 * absent, `--otlp[=url]` sends traces, metrics and logs as OTLP JSON (http://localhost:4318 by default), as
 * `ED_OTLP_URL=<url>` does (`config`: the OTEL_EXPORTER_OTLP_* variables; `ED_OTLP_FORMAT=protobuf` for protobuf),
 * `ED_LOG_LEVEL` sets the least level logged and `ED_LOG_FORMAT=json|logfmt|pretty` prints each line with its trace
 * context; `ED_METRICS=<file>` writes every metric as OpenMetrics text with exemplars (`ED_OTLP_EXEMPLARS=0` disables
 * posting histogram exemplars to `--otlp`), `ED_FREEZE_ON_{LINT,JANK_MS,SKEW_MS,LATENCY_MS,P99}` configure
 * flight-recorder tail triggers, and `ED_RUNTIME_METRICS=1` adds
 * the runtime's own. `--observe[=categories]` keeps the run's trace and writes it when the program ends, however it
 * ends: as a bundle (`--flight-recorder=<file>`, `effect-diagram.trace.ndjson` unless named) and as a Chrome trace for
 * Perfetto (`--perfetto=<file>`, which alone writes that alone); a failure the command reports there is kept in it and
 * freezes it (`Effect.withErrorReporting`), and a category it does not know is an error. `ED_WORKERS`
 * and `ED_FFMPEG` choose PNG workers and the ffmpeg to run (the host's knobs, read through `effect/Config`).
 * `--watch` runs the command again whenever its config file, a diagram file it reads, or a module beside either changes,
 * until it is stopped (`Host.watching`); `mcp` it runs once. A failure is one line on stderr, as is an invalid
 * invocation, which prints no help on stdout, where the answer goes; a defect is logged on stderr too.
 */
import * as Cli from "@effect-diagram/cli/Cli"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as Array from "effect/Array"
import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import pkg from "../package.json" with { type: "json" }
import * as Host from "../src/host.ts"
import * as Telemetry from "../src/telemetry.ts"

const { args: rest, devtools } = Host.devtools(process.argv.slice(2))
const { args: flagged, otlp } = Host.otlp(rest)
const { args: unobserved, ...observeFlags } = Host.observeFlags(flagged)
const { args, watch } = Host.watch(unobserved)
const observed = Telemetry.observing(observeFlags, { argv: Array.join(args, " ") })
// `dev`: the dev tools, in the repository alone. Their folder is not in the package's `files`, so the published
// command has no `dev`, and loads nothing for it.
const dev = args[0] === "dev" && (await Bun.file(`${import.meta.dirname}/../src/dev/command.ts`).exists())
  ? (await import("../src/dev/command.ts")).command
  : undefined
const command = dev === undefined
  ? Command.runWith(Cli.command, { version: pkg.version })(args)
  : Command.runWith(dev, { version: pkg.version })(args.slice(1))

/**
 * The command, run under the host's services; observed, a failure it reports is kept in the trace and freezes it. An
 * `--observe` it cannot read is said in one line, and nothing runs.
 */
Effect.gen(function*() {
  const observing = yield* Effect.tapError(
    Effect.fromResult(observed),
    (error) => Console.error(`effect-diagram: ${error.message}`)
  )
  const run = Option.isSome(observing) ? Effect.withErrorReporting(command) : command
  if (watch) {
    return yield* Host.watching(run, Host.configFile(args), Host.inputs(args)).pipe(
      Effect.tapCause(Host.logUnreported),
      Effect.provide(Host.layerWatching(devtools, otlp, observing))
    )
  }
  return yield* run.pipe(Effect.tapCause(Host.logUnreported), Effect.provide(Host.layerWith(devtools, otlp, observing)))
}).pipe(BunRuntime.runMain({ disableErrorReporting: true }))

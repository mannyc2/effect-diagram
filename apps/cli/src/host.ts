/**
 * The bin's host: the command (`effect-diagram/Cli`) on Bun, serving every type (`effect-diagram/Types`), with the
 * default face measured and embedded in its SVG files and PNGs, PNGs through resvg in WASM, modules imported by Bun,
 * and every log line on stderr, so a warning never lands in an answer on stdout or in the MCP stream.
 *
 * Of the command's optional capabilities (`Cli.capabilities`, which `effect-diagram doctor` says), it promises `png`:
 * the rasterizer, which reads `@resvg/resvg-wasm`, an optional peer dependency, on the first PNG. It holds no assets and
 * no faces beyond the default face, which a config file adds, and finds ffmpeg where PATH has it.
 *
 * The host's own knobs (`knobs`) are read through `effect/Config` from the `ConfigProvider` in context, the environment
 * by default, and never from `process.env`: the library under `packages/` reads no environment at all, and a flag or a
 * file sets every option of the command itself.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Cli from "@effect-diagram/cli/Cli"
import * as Png from "@effect-diagram/render/Png"
import type * as Video from "@effect-diagram/render/Video"
import * as Text from "@effect-diagram/text/Text"
import * as Types from "@effect-diagram/types/Types"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as DevTools from "effect/devtools/DevTools"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import type * as LogLevel from "effect/LogLevel"
import * as Otlp from "effect/observability/Otlp"
import * as Option from "effect/Option"
import * as References from "effect/References"
import * as Runtime from "effect/Runtime"
import * as String from "effect/String"
import { layerFfmpeg, layerFfmpegFirst } from "./video.ts"

/** What the host runs on, with the rasterizer and the video encoder it was given. */
const layerOf = (
  rasterizer: Layer.Layer<Png.Rasterizer, Png.PngError, BunServices.BunServices>,
  encoder: Layer.Layer<Video.Encoder, never, BunServices.BunServices>
): Layer.Layer<Cli.CliRequirements | Png.Rasterizer | Video.Encoder | BunServices.BunServices, Png.PngError> =>
  Layer.mergeAll(
    Agent.refs(),
    Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
    rasterizer,
    encoder,
    Types.layer,
    Layer.succeed(Cli.ConfigImport, (url: string) => import(url)),
    Layer.succeed(Logger.LogToStderr, true),
    Cli.layerOutput
  ).pipe(Layer.provideMerge(BunServices.layer))

/**
 * What the command runs on: the verbs' services, a rasterizer, a video encoder (ffmpeg on PATH, `layerFfmpeg`), the
 * platform's, the import, the output, and logs on stderr.
 */
export const layer: Layer.Layer<
  Cli.CliRequirements | Png.Rasterizer | Video.Encoder | BunServices.BunServices,
  Png.PngError
> = /*#__PURE__*/ layerOf(Png.layerWasm, layerFfmpeg)

/**
 * What `runMain` reports on its own, logged where this host logs: a failure nothing said yet (a defect), on stderr.
 * The bin runs `runMain` with its reporting off, since it logs outside the host's services, on stdout.
 */
export const logUnreported = (cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(Cause.squash(cause))
    ? Effect.void
    : Effect.logError(cause)

/** `--<name>[=value]` taken out of the arguments, when it comes before any `--`: the arguments left, and its value. */
const takeFlag = (name: string) =>
(argv: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>
  readonly value: Option.Option<string | undefined>
} => {
  const head = Option.getOrElse(Array.findFirstIndex(argv, (arg) => arg === "--"), () => argv.length)
  const at = Array.findFirstIndex(
    argv,
    (arg, i) => i < head && (arg === `--${name}` || String.startsWith(`--${name}=`)(arg))
  )
  if (Option.isNone(at)) return { args: argv, value: Option.none() }
  const flag = argv[at.value] ?? ""
  const value = Option.map(String.indexOf(flag, "="), (eq) => String.slice(flag, eq + 1))
  return { args: Array.remove(argv, at.value), value: Option.some(Option.getOrUndefined(value)) }
}

/**
 * `--devtools[=url]` taken out of the arguments, when it comes before any `--`: the arguments left, and the DevTools
 * URL, `undefined` for the default one (ws://localhost:34437).
 */
export const devtools = (argv: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>
  readonly devtools: Option.Option<string | undefined>
} => {
  const { args, value } = takeFlag("devtools")(argv)
  return { args, devtools: value }
}

/**
 * `--otlp[=url]` taken out of the arguments, when it comes before any `--`: the arguments left, and the collector's
 * URL, `undefined` for the default one (`OTLP_URL`, http://localhost:4318).
 */
export const otlp = (argv: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>
  readonly otlp: Option.Option<string | undefined>
} => {
  const { args, value } = takeFlag("otlp")(argv)
  return { args, otlp: value }
}

/** Where an OpenTelemetry collector listens for OTLP over HTTP by default. */
export const OTLP_URL = "http://localhost:4318"

/** The host's knobs, as `knobs` reads them: each none when unset. */
export interface Knobs {
  /** `EFFECT_DIAGRAM_DEVTOOLS`: send traces to Effect DevTools at this URL (`--devtools[=url]` wins over it). */
  readonly devtools: Option.Option<string>
  /** `EFFECT_DIAGRAM_LOG_LEVEL`: the least level logged on stderr (`Info`, Effect's default, unless set). */
  readonly logLevel: Option.Option<LogLevel.LogLevel>
  /** `EFFECT_DIAGRAM_OTLP`: send traces, metrics and logs as OTLP JSON to this collector (`--otlp[=url]` wins). */
  readonly otlp: Option.Option<string>
  /** `EFFECT_DIAGRAM_WORKERS`: draw PNG frames on this many worker threads (`Png.layerWasmPool`); 0 or less, in place. */
  readonly workers: Option.Option<number>
  /** `EFFECT_DIAGRAM_FFMPEG`: the ffmpeg to run, tried before PATH's (`layerFfmpegFirst`). */
  readonly ffmpeg: Option.Option<string>
}

/**
 * The host's knobs, read through `effect/Config` from the `ConfigProvider` in context (the environment, by default).
 * A knob that is set but malformed (a log level Effect doesn't know, workers that are not a whole number)
 * fails with a `Config.ConfigError`.
 */
export const knobs: Config.Config<Knobs> = /*#__PURE__*/ Config.all({
  devtools: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.String("EFFECT_DIAGRAM_DEVTOOLS")),
  logLevel: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.LogLevel("EFFECT_DIAGRAM_LOG_LEVEL")),
  otlp: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.String("EFFECT_DIAGRAM_OTLP")),
  workers: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.Int("EFFECT_DIAGRAM_WORKERS")),
  ffmpeg: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.String("EFFECT_DIAGRAM_FFMPEG"))
})

/**
 * Where DevTools listens, if anywhere: the `--devtools[=url]` flag first (`undefined`, the default URL), then
 * `EFFECT_DIAGRAM_DEVTOOLS`.
 */
export const devtoolsUrl = (flag: Option.Option<string | undefined>, read: Knobs): Option.Option<string | undefined> =>
  Option.orElse(flag, () => read.devtools)

/**
 * Where OTLP goes, if anywhere: the `--otlp[=url]` flag first (`OTLP_URL` when it names none), then
 * `EFFECT_DIAGRAM_OTLP`.
 */
export const otlpUrl = (flag: Option.Option<string | undefined>, read: Knobs): Option.Option<string> =>
  Option.orElse(Option.map(flag, (url) => url ?? OTLP_URL), () => read.otlp)

/**
 * Traces, metrics and logs as OTLP JSON to the collector at `url`, over fetch (`Otlp.layerJson`), as the command
 * `effect-diagram`; flushed when the program ends.
 */
export const layerOtlp = (url: string): Layer.Layer<never> =>
  Otlp.layerJson({ baseUrl: url, resource: { serviceName: "effect-diagram" } }).pipe(
    Layer.provide(FetchHttpClient.layer)
  )

/**
 * What the bin runs on: the host's services, with PNG frames on `EFFECT_DIAGRAM_WORKERS` workers when set, the
 * ffmpeg `EFFECT_DIAGRAM_FFMPEG` names tried before PATH's, DevTools when the flag or `EFFECT_DIAGRAM_DEVTOOLS` asks,
 * OTLP when `--otlp` or `EFFECT_DIAGRAM_OTLP` does, and logs from the level `EFFECT_DIAGRAM_LOG_LEVEL` sets. The knobs
 * are read once, as the layer builds (`Layer.unwrap`); a malformed one is said on stderr, in one line, and fails the
 * layer.
 */
export const layerWith = (
  flag: Option.Option<string | undefined>,
  otlpFlag: Option.Option<string | undefined> = Option.none()
): Layer.Layer<
  Cli.CliRequirements | Png.Rasterizer | Video.Encoder | BunServices.BunServices,
  Png.PngError | Config.ConfigError
> =>
  Layer.unwrap(
    Effect.map(
      Effect.tapError(knobs, (error) =>
        Console.error(`effect-diagram: ${String.replace(error.message, /\s*\n\s*/g, " ")}`)),
      (read) => {
        const rasterizer = Option.match(
          Option.filter(read.workers, (n) =>
            n > 0),
          {
            onNone: () => Png.layerWasm,
            onSome: (size) => Png.layerWasmPool({ size })
          }
        )
        const encoder = Option.match(read.ffmpeg, {
          onNone: () => layerFfmpeg,
          onSome: (path) => layerFfmpegFirst([path, "ffmpeg"])
        })
        const extras = [
          ...Option.toArray(Option.map(devtoolsUrl(flag, read), (url) => DevTools.layer(url))),
          ...Option.toArray(Option.map(otlpUrl(otlpFlag, read), layerOtlp)),
          ...Option.toArray(Option.map(read.logLevel, (level) => Layer.succeed(References.MinimumLogLevel, level)))
        ]
        return Array.reduce(extras, layerOf(rasterizer, encoder), (all, extra) => Layer.merge(all, extra))
      }
    )
  )

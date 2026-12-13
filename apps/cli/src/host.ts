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
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import type * as LogLevel from "effect/LogLevel"
import * as Option from "effect/Option"
import * as References from "effect/References"
import * as Runtime from "effect/Runtime"
import * as String from "effect/String"
import { layerFfmpeg } from "./video.ts"

/**
 * What the command runs on: the verbs' services, a rasterizer, a video encoder (ffmpeg on PATH, `layerFfmpeg`), the
 * platform's, the import, the output, and logs on stderr.
 */
export const layer: Layer.Layer<
  Cli.CliRequirements | Png.Rasterizer | Video.Encoder | BunServices.BunServices,
  Png.PngError
> = /*#__PURE__*/ Layer
  .mergeAll(
    /*#__PURE__*/ Agent.refs(),
    /*#__PURE__*/ Text.layerTables.pipe(/*#__PURE__*/ Layer.provideMerge(Text.layerFontsBuiltin)),
    Png.layerWasm,
    layerFfmpeg,
    Types.layer,
    /*#__PURE__*/ Layer.succeed(Cli.ConfigImport, (url: string) => import(url)),
    /*#__PURE__*/ Layer.succeed(Logger.LogToStderr, true),
    Cli.layerOutput
  ).pipe(/*#__PURE__*/ Layer.provideMerge(BunServices.layer))

/**
 * What `runMain` reports on its own, logged where this host logs: a failure nothing said yet (a defect), on stderr.
 * The bin runs `runMain` with its reporting off, since it logs outside the host's services, on stdout.
 */
export const logUnreported = (cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(Cause.squash(cause))
    ? Effect.void
    : Effect.logError(cause)

/**
 * `--devtools[=url]` taken out of the arguments, when it comes before any `--`: the arguments left, and the DevTools
 * URL, `undefined` for the default one (ws://localhost:34437).
 */
export const devtools = (argv: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>
  readonly devtools: Option.Option<string | undefined>
} => {
  const head = Option.getOrElse(Array.findFirstIndex(argv, (arg) => arg === "--"), () => argv.length)
  const at = Array.findFirstIndex(argv, (arg, i) => i < head && /^--devtools(?:=|$)/.test(arg))
  if (Option.isNone(at)) return { args: argv, devtools: Option.none() }
  const flag = argv[at.value] ?? ""
  const url = Option.map(String.indexOf(flag, "="), (eq) => String.slice(flag, eq + 1))
  return { args: Array.remove(argv, at.value), devtools: Option.some(Option.getOrUndefined(url)) }
}

/** The host's knobs, as `knobs` reads them: each none when unset. */
export interface Knobs {
  /** `EFFECT_DIAGRAM_DEVTOOLS`: send traces to Effect DevTools at this URL (`--devtools[=url]` wins over it). */
  readonly devtools: Option.Option<string>
  /** `EFFECT_DIAGRAM_LOG_LEVEL`: the least level logged on stderr (`Info`, Effect's default, unless set). */
  readonly logLevel: Option.Option<LogLevel.LogLevel>
}

/**
 * The host's knobs, read through `effect/Config` from the `ConfigProvider` in context (the environment, by default).
 * A knob that is set but malformed (a log level Effect doesn't know) fails with a `Config.ConfigError`.
 */
export const knobs: Config.Config<Knobs> = /*#__PURE__*/ Config.all({
  devtools: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.String("EFFECT_DIAGRAM_DEVTOOLS")),
  logLevel: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.LogLevel("EFFECT_DIAGRAM_LOG_LEVEL"))
})

/**
 * Where DevTools listens, if anywhere: the `--devtools[=url]` flag first (`undefined`, the default URL), then
 * `EFFECT_DIAGRAM_DEVTOOLS`.
 */
export const devtoolsUrl = (flag: Option.Option<string | undefined>, read: Knobs): Option.Option<string | undefined> =>
  Option.orElse(flag, () => read.devtools)

/**
 * What the bin runs on: `layer`, with DevTools when the flag or `EFFECT_DIAGRAM_DEVTOOLS` asks for it, and logs from
 * the level `EFFECT_DIAGRAM_LOG_LEVEL` sets. The knobs are read once, as the layer builds (`Layer.unwrap`); a malformed
 * one is said on stderr, in one line, and fails the layer.
 */
export const layerWith = (
  flag: Option.Option<string | undefined>
): Layer.Layer<
  Cli.CliRequirements | Png.Rasterizer | Video.Encoder | BunServices.BunServices,
  Png.PngError | Config.ConfigError
> =>
  Layer.unwrap(
    Effect.map(
      Effect.tapError(knobs, (error) =>
        Console.error(`effect-diagram: ${String.replace(error.message, /\s*\n\s*/g, " ")}`)),
      (read) => {
        const traced = Option.match(devtoolsUrl(flag, read), {
          onNone: () =>
            layer,
          onSome: (url) => Layer.merge(layer, DevTools.layer(url))
        })
        return Option.match(read.logLevel, {
          onNone: () => traced,
          onSome: (level) => Layer.merge(traced, Layer.succeed(References.MinimumLogLevel, level))
        })
      }
    )
  )

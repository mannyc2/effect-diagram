/**
 * The bin's host: the command (`effect-diagram/Cli`) on Bun, serving every type (`effect-diagram/Types`), with the
 * default face measured and embedded in its SVG files and PNGs, PNGs through resvg in WASM, modules imported by Bun,
 * and every log line on stderr, so a warning never lands in an answer on stdout or in the MCP stream.
 *
 * Of the command's optional capabilities (`Cli.capabilities`, which `effect-diagram doctor` says), it promises `png`:
 * the rasterizer, which reads `@resvg/resvg-wasm`, an optional peer dependency, on the first PNG. It holds no assets and
 * no faces beyond the default face, which a config file adds, and finds ffmpeg where PATH has it. A config's pictures
 * by address go over the host's own client (`./http.ts`), each request pinned to an address resolved and checked here.
 *
 * The host's own knobs (`knobs`) are read through `effect/Config` from the `ConfigProvider` in context, the environment
 * by default, and never from `process.env`: the library under `packages/` reads no environment at all, and a flag or a
 * file sets every option of the command itself. The two that say where telemetry goes, and the exporters they turn on,
 * are `./telemetry.ts`'s, which the repo's dev runtimes read too; the one that names the folder `draw` keeps its
 * pictures in, `ED_CACHE_DIR`, is `./cache.ts`'s, as `--cache-dir` names one for a run.
 *
 * Under `--watch` (`watching`), the command runs again whenever its config file, a diagram file it reads, or a module
 * beside either changes: the command's services and the config's layers over them, the rasterizer among them, are kept
 * in a `LayerRef` (`./watch.ts`) and built afresh after each change, the config and the modules it imports imported
 * anew. `mcp` is never run again mid-session: under `--watch` it runs once.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Cli from "@effect-diagram/cli/Cli"
import * as Png from "@effect-diagram/render/Png"
import * as Video from "@effect-diagram/render/Video"
import * as Text from "@effect-diagram/text/Text"
import * as Types from "@effect-diagram/types/Types"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as CliError from "effect/cli/CliError"
import * as CommandSpec from "effect/cli/CommandSpec"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import type * as LogLevel from "effect/LogLevel"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as References from "effect/References"
import * as Runtime from "effect/Runtime"
import * as String from "effect/String"
import * as RenderCache from "./cache.ts"
import * as Http from "./http.ts"
import * as Telemetry from "./telemetry.ts"
import * as Watch from "./watch.ts"

/** What the command runs on, given by the host: the verbs' services, a rasterizer, a video encoder, a web client. */
type Services = Cli.CliRequirements | Png.Rasterizer | Video.Encoder | HttpClient.HttpClient

/** The command's services on Bun's platform, with the rasterizer, the video encoder and the import given. */
const servicesOf = (
  rasterizer: Layer.Layer<Png.Rasterizer, Png.PngError, BunServices.BunServices>,
  encoder: Layer.Layer<Video.Encoder, never, BunServices.BunServices>,
  importer: Layer.Layer<Cli.ConfigImport>
) =>
  Layer.mergeAll(
    Agent.refs(),
    Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
    rasterizer,
    encoder,
    Types.layer,
    importer,
    Http.layer,
    RenderCache.layer,
    Cli.layerOutput
  )

/** Bun's platform, with every log line on stderr. */
const platform: Layer.Layer<BunServices.BunServices> = /*#__PURE__*/ Layer.merge(
  BunServices.layer,
  /*#__PURE__*/ Layer.succeed(Logger.LogToStderr, true)
)

/** Modules imported by Bun, each once. */
const layerImport: Layer.Layer<Cli.ConfigImport> = /*#__PURE__*/ Layer.succeed(
  Cli.ConfigImport,
  (url: string) => import(url)
)

/** Whether Bun's module `key` (a path, a query after it) lies in one of `folders` and outside any `node_modules`. */
const isLocal = (folders: ReadonlyArray<string>) => (key: string): boolean => {
  const file = Array.headNonEmpty(String.split(key, "?"))
  return !String.includes("/node_modules/")(file) &&
    Array.some(folders, (folder) => String.startsWith(`${folder}/`)(file))
}

/**
 * Modules imported afresh on each build of the layer, as `--watch` needs: Bun keeps a module once imported, by its
 * path, so each build first lets go of every module it keeps from `folders` (the config's and the diagram files',
 * never a dependency in `node_modules`), and asks for the file's path with a query of its own, which Bun takes for
 * another module: the config and the modules it imports from there are read again.
 */
const layerImportFresh = (folders: ReadonlyArray<string>): Layer.Layer<Cli.ConfigImport> => {
  let builds = 0
  return Layer.sync(Cli.ConfigImport, () => {
    builds += 1
    const kept: Record.ReadonlyRecord<string, unknown> = require.cache
    for (const key of Array.filter(Record.keys(kept), isLocal(folders))) Reflect.deleteProperty(kept, key)
    const query = `?build=${builds}`
    return (url: string) => import(`${Bun.fileURLToPath(url)}${query}`)
  })
}

/** What the host runs on, with the rasterizer and the video encoder it was given. */
const layerOf = (
  rasterizer: Layer.Layer<Png.Rasterizer, Png.PngError, BunServices.BunServices>,
  encoder: Layer.Layer<Video.Encoder, never, BunServices.BunServices>
): Layer.Layer<Services | BunServices.BunServices, Png.PngError | Config.ConfigError> =>
  Layer.provideMerge(servicesOf(rasterizer, encoder, layerImport), platform)

/**
 * What the command runs on: the verbs' services, a rasterizer, a video encoder (ffmpeg on PATH,
 * `Video.layerFfmpeg`), a web client that pins each request (`Http.layer`), the platform's, the import, the output, and logs on stderr.
 */
export const layer: Layer.Layer<Services | BunServices.BunServices, Png.PngError | Config.ConfigError> =
  /*#__PURE__*/ layerOf(Png.layerWasm, Video.layerFfmpeg)

/**
 * What `runMain` reports on its own, said where this host speaks: a failure nothing said yet, in one line on stderr
 * when it carries the command's words (`CliError.userMessage`: a config that fails to build under `--watch`), else (a
 * defect) logged on stderr. The bin runs `runMain` with its reporting off, since it logs outside the host's services,
 * on stdout.
 */
export const logUnreported = (cause: Cause.Cause<unknown>): Effect.Effect<void> => {
  if (Cause.hasInterruptsOnly(cause)) return Effect.void
  const failure = Cause.squash(cause)
  if (!Runtime.getErrorReported(failure)) return Effect.void
  const said = Predicate.isObject(failure) ? CliError.getUserMessage(failure) : undefined
  return said === undefined ? Effect.logError(cause) : Console.error(`effect-diagram: ${said}`)
}

/** Where the command's own arguments end: at the first `--`, else at the last. */
const headOf = (argv: ReadonlyArray<string>): number =>
  Option.getOrElse(Array.findFirstIndex(argv, (arg) => arg === "--"), () => argv.length)

/**
 * Every `--<name>[=value]` taken out of the arguments before any `--`: the arguments left, and the last occurrence's
 * value. A flag that `takesValue` takes the word after it too, as `--config <file>`, unless written `--config=<file>`.
 */
const takeFlag =
  (name: string, options?: { readonly takesValue?: boolean | undefined }) =>
  (argv: ReadonlyArray<string>): {
    readonly args: ReadonlyArray<string>
    readonly value: Option.Option<string | undefined>
  } => {
    const head = headOf(argv)
    const exact = `--${name}`
    const prefix = `--${name}=`
    const args: Array<string> = []
    let value: Option.Option<string | undefined> = Option.none()
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i] ?? ""
      if (i < head && (arg === exact || String.startsWith(prefix)(arg))) {
        const inline = Option.map(String.indexOf(arg, "="), (eq) => String.slice(arg, eq + 1))
        const next = options?.takesValue === true && Option.isNone(inline) && i + 1 < head ? argv[++i] : undefined
        value = Option.some(next ?? Option.getOrUndefined(inline))
        continue
      }
      args.push(arg)
    }
    return { args, value }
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

/** Whether a flag is a boolean, which takes no word after it. */
const isBoolean = /*#__PURE__*/ Data.taggedEnum<CommandSpec.Type>().$is("Boolean")

/**
 * The names of the flags of `Cli.command` (its root's, or a subcommand's with those it inherits) that take the word
 * after them as their value: every flag but a boolean (`--fix`, `--write`) and one whose value is optional.
 */
const valuedFlags = (path: ReadonlyArray<string>): ReadonlySet<string> => {
  const flags = Option.match(CommandSpec.resolve(Cli.command, [Cli.command.name, ...path]), {
    onNone: (): ReadonlyArray<CommandSpec.Flag> => [],
    onSome: (spec) => spec.flags
  })
  return new Set(Array.flatMap(
    Array.filter(flags, (f) => !isBoolean(f.type) && f.optionalValue === undefined),
    (f: CommandSpec.Flag) => [`--${f.name}`, ...Array.map(f.aliases, (a) => (a.length === 1 ? `-${a}` : `--${a}`))]
  ))
}

/** Where `words` is: the words so far, the flags that take a value, and whether the next argument is one's value. */
interface Scan {
  readonly words: ReadonlyArray<string>
  readonly valued: ReadonlySet<string>
  readonly taken: boolean
}

/**
 * The positional words of the arguments, the subcommand first: each before `--` that is no flag nor the value after
 * one, plus every argument after `--` (which POSIX treats as positional). A flag takes the word after it as its value
 * only when `Cli.command` says it takes one (`--png out.png`) and it is not written `--png=out.png`, so a boolean flag
 * never takes a file (`check --fix a.mmd`). `-` is a word.
 */
const words = (argv: ReadonlyArray<string>): ReadonlyArray<string> => {
  const head = headOf(argv)
  const before = Array.reduce(
    Array.take(argv, head),
    { words: [], valued: valuedFlags([]), taken: false } satisfies Scan,
    (s: Scan, arg): Scan => {
      if (s.taken) return { ...s, taken: false }
      if (arg !== "-" && String.startsWith("-")(arg)) {
        return { ...s, taken: !String.includes("=")(arg) && s.valued.has(arg) }
      }
      return { words: [...s.words, arg], valued: s.words.length === 0 ? valuedFlags([arg]) : s.valued, taken: false }
    }
  ).words
  return [...before, ...Array.drop(argv, head + 1)]
}

/** The files a command reads, as its arguments name them: the words after the subcommand, but `-` (stdin). */
export const inputs = (argv: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.filter(Array.drop(words(argv), 1), (word) => word !== "-")

const watchEnabled = (value: Option.Option<string | undefined>): boolean =>
  Option.exists(value, (v) => v === undefined || /^(true|1|yes|y|on)$/i.test(v))

/**
 * Every `--watch[=bool]` taken out of the arguments, before any `--`: the arguments left, and whether to watch (the
 * last occurrence wins; `--watch=false` disables watch). `mcp` is never watched: run again on a change, it would end
 * the session its client holds.
 */
export const watch = (argv: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>
  readonly watch: boolean
} => {
  const { args, value } = takeFlag("watch")(argv)
  return { args, watch: watchEnabled(value) && Array.head(words(args)).pipe(Option.getOrUndefined) !== "mcp" }
}

/**
 * `--observe[=categories]`, `--perfetto[=file]` and `--flight-recorder[=file]` taken out of the arguments, before any
 * `--`: the arguments left, and what each said (`Telemetry.observing` reads them).
 */
export const observeFlags = (argv: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>
  readonly observe: Option.Option<string | undefined>
  readonly perfetto: Option.Option<string | undefined>
  readonly flightRecorder: Option.Option<string | undefined>
} => {
  const observe = takeFlag("observe")(argv)
  const perfetto = takeFlag("perfetto")(observe.args)
  const flightRecorder = takeFlag("flight-recorder")(perfetto.args)
  return {
    args: flightRecorder.args,
    observe: observe.value,
    perfetto: perfetto.value,
    flightRecorder: flightRecorder.value
  }
}

/** The file `--config` names, as `--config <file>` or `--config=<file>` before any `--`; none when it names none. */
export const configFile = (argv: ReadonlyArray<string>): Option.Option<string> =>
  Option.flatMap(takeFlag("config", { takesValue: true })(argv).value, Option.fromUndefinedOr)

/** Where an OpenTelemetry collector listens for OTLP over HTTP by default (`Telemetry.OTLP_URL`). */
export const OTLP_URL = Telemetry.OTLP_URL

/** The host's knobs, as `knobs` reads them: each none when unset. */
export interface Knobs {
  /** `ED_DEVTOOLS_URL`: send traces to Effect DevTools at this URL (`--devtools[=url]` wins over it). */
  readonly devtools: Option.Option<string>
  /** `ED_LOG_LEVEL`: the least level logged on stderr (`Info`, Effect's default, unless set). */
  readonly logLevel: Option.Option<LogLevel.LogLevel>
  /** `ED_OTLP_URL`: send traces, metrics and logs as OTLP to this collector (`--otlp[=url]` wins); `config` for OTEL_*. */
  readonly otlp: Option.Option<string>
  /** `ED_OTLP_FORMAT`: OTLP as `json` (unless set) or `protobuf`. */
  readonly otlpFormat: Telemetry.OtlpFormat
  /** `ED_LOG_FORMAT`: each log line on stderr as `json`, `logfmt` or `pretty`, with its trace context. */
  readonly logFormat: Option.Option<Telemetry.LogFormat>
  /** `ED_RUNTIME_METRICS`: the fiber runtime's own metrics. */
  readonly runtimeMetrics: boolean
  /** `ED_METRICS`: every metric as OpenMetrics text, with exemplars, in this file when the program ends. */
  readonly metrics: Option.Option<string>
  /** `ED_WORKERS`: draw PNG frames on this many worker threads (`Png.layerWasmPool`); 0 or less, in place. */
  readonly workers: Option.Option<number>
  /** `ED_FFMPEG`: the ffmpeg to run, tried before PATH's (`layerFfmpegFirst`). */
  readonly ffmpeg: Option.Option<string>
}

/**
 * The host's knobs, read through `effect/Config` from the `ConfigProvider` in context (the environment, by default).
 * A knob that is set but malformed (a log level Effect doesn't know, workers that are not a whole number)
 * fails with a `Config.ConfigError`.
 */
export const knobs: Config.Config<Knobs> = /*#__PURE__*/ Config.all({
  devtools: Telemetry.devtools,
  logLevel: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.LogLevel("ED_LOG_LEVEL")),
  otlp: Telemetry.otlp,
  otlpFormat: Telemetry.otlpFormat,
  logFormat: Telemetry.logFormat,
  runtimeMetrics: Telemetry.runtimeMetrics,
  metrics: Telemetry.metricsFile,
  workers: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.Int("ED_WORKERS")),
  ffmpeg: /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.String("ED_FFMPEG"))
})

/**
 * Where DevTools listens, if anywhere: the `--devtools[=url]` flag first (`undefined`, the default URL), then
 * `ED_DEVTOOLS_URL`.
 */
export const devtoolsUrl = (flag: Option.Option<string | undefined>, read: Knobs): Option.Option<string | undefined> =>
  Option.orElse(flag, () => read.devtools)

/**
 * Where OTLP goes, if anywhere: the `--otlp[=url]` flag first (`OTLP_URL` when it names none), then
 * `ED_OTLP_URL`.
 */
export const otlpUrl = (flag: Option.Option<string | undefined>, read: Knobs): Option.Option<string> =>
  Option.orElse(Option.map(flag, (url) => url ?? OTLP_URL), () => read.otlp)

/**
 * Traces, metrics and logs as OTLP JSON to the collector at `url`, as the command `effect-diagram`
 * (`Telemetry.layerOtlp`); flushed when the program ends.
 */
export const layerOtlp = (url: string): Layer.Layer<never> => Telemetry.layerOtlp(url)

/** The knobs, a malformed one said on stderr in one line. */
const readKnobs = /*#__PURE__*/ Effect.tapError(
  knobs,
  (error) => Console.error(`effect-diagram: ${String.replace(error.message, /\s*\n\s*/g, " ")}`)
)

/** The rasterizer the knobs ask for: on `ED_WORKERS` workers when set above 0, else in place. */
const rasterizerOf = (read: Knobs) =>
  Option.match(Option.filter(read.workers, (n) => n > 0), {
    onNone: () => Png.layerWasm,
    onSome: (size) => Layer.provide(Png.layerWasmPool({ size }), Png.layerWebWorkers)
  })

/** The encoder the knobs ask for: the ffmpeg `ED_FFMPEG` names tried before PATH's. */
const encoderOf = (read: Knobs) =>
  Option.match(read.ffmpeg, {
    onNone: () => Video.layerFfmpeg,
    onSome: (path) => Video.layerFfmpegFirst([path, "ffmpeg"])
  })

/**
 * `base`, with the least level logged, the log format and the runtime's metrics where the knobs ask for them; over
 * them the exporters the flags or the knobs ask for (`Telemetry.layerExporters`: DevTools over OTLP), so OTLP's logger
 * joins the log format's in place of replacing it, and DevTools' tracer wraps OTLP's; over those the metrics file, then
 * the run observed (`--observe`), so each wraps the tracer under it and sees the log lines in the format asked for.
 */
const withExtras = <A, E>(
  base: Layer.Layer<A, E>,
  read: Knobs,
  flag: Option.Option<string | undefined>,
  otlpFlag: Option.Option<string | undefined>,
  observing: Option.Option<Telemetry.Observing>
): Layer.Layer<A, E> => {
  const under = Array.reduce(
    [
      ...Option.toArray(Option.map(read.logLevel, (level) => Layer.succeed(References.MinimumLogLevel, level))),
      ...Option.toArray(Option.map(read.logFormat, Telemetry.layerLogs)),
      ...(read.runtimeMetrics ? [Metric.enableRuntimeMetricsLayer] : [])
    ],
    base,
    (all, extra) => Layer.merge(all, extra)
  )
  const exported = Layer.provideMerge(
    Telemetry.layerExporters({ devtools: devtoolsUrl(flag, read), otlp: otlpUrl(otlpFlag, read) }, {
      format: read.otlpFormat
    }),
    under
  )
  const over = [
    ...Option.toArray(Option.map(read.metrics, Telemetry.layerMetricsFile)),
    ...Option.toArray(Option.map(observing, Telemetry.layerObserve))
  ]
  return Array.reduce(over, exported, (all, extra) => Layer.provideMerge(Layer.provide(extra, platform), all))
}

/**
 * What the bin runs on: the host's services, with PNG frames on `ED_WORKERS` workers when set, the
 * ffmpeg `ED_FFMPEG` names tried before PATH's, DevTools when the flag or `ED_DEVTOOLS_URL` asks,
 * OTLP when `--otlp` or `ED_OTLP_URL` does (as `ED_OTLP_FORMAT` says), logs from the level `ED_LOG_LEVEL` sets in the
 * format `ED_LOG_FORMAT` names, the runtime's metrics when `ED_RUNTIME_METRICS` is set, every metric in the file
 * `ED_METRICS` names, and the run observed and written as `observing` says (`--observe`, `--perfetto`,
 * `--flight-recorder`). The knobs are read once, as the layer builds (`Layer.unwrap`); a malformed one is said on
 * stderr, in one line, and fails the layer.
 */
export const layerWith = (
  flag: Option.Option<string | undefined>,
  otlpFlag: Option.Option<string | undefined> = Option.none(),
  observing: Option.Option<Telemetry.Observing> = Option.none()
): Layer.Layer<Services | BunServices.BunServices, Png.PngError | Config.ConfigError> =>
  Layer.unwrap(
    Effect.map(
      readKnobs,
      (read) => withExtras(layerOf(rasterizerOf(read), encoderOf(read)), read, flag, otlpFlag, observing)
    )
  )

/**
 * What `watching` runs on, built once for the whole watch: Bun's platform, logs on stderr, and DevTools, OTLP and the
 * least level logged as `layerWith` reads them from the flags and the knobs.
 */
export const layerWatching = (
  flag: Option.Option<string | undefined>,
  otlpFlag: Option.Option<string | undefined>,
  observing: Option.Option<Telemetry.Observing> = Option.none()
): Layer.Layer<BunServices.BunServices, Config.ConfigError> =>
  Layer.unwrap(Effect.map(readKnobs, (read) => withExtras(platform, read, flag, otlpFlag, observing)))

/**
 * `run` under `--watch`: run once, then again whenever the config file (`given`, else `./effect-diagram.config.ts`),
 * one of the diagram files it reads (`files`), or a module beside one of them changes. The command's services, by the
 * knobs, and the config file's layers over them are kept in a `LayerRef` (`Watch.loop`): built once for the runs
 * between two changes, built afresh after each, the config and the modules beside it imported anew, and the build
 * before released. A failure is said as `logUnreported` says it, and the watch goes on.
 */
export const watching = <E, R>(
  run: Effect.Effect<void, E, R>,
  given: Option.Option<string>,
  files: ReadonlyArray<string>
) =>
  Effect.gen(function*() {
    const read = yield* knobs
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const watched = [Option.getOrElse(given, () => "effect-diagram.config.ts"), ...files]
    // As Bun keeps its modules: by their real paths.
    const folders = yield* Effect.forEach(
      Array.dedupe(Array.map(watched, (file) => path.dirname(path.resolve(file)))),
      (folder) => Effect.orElseSucceed(fs.realPath(folder), () => folder),
      { concurrency: 1 }
    )
    const kept = Layer.provideMerge(
      Cli.layerConfig(given),
      servicesOf(rasterizerOf(read), encoderOf(read), layerImportFresh(folders))
    )
    return yield* Watch.loop(run, kept, Watch.runs(watched), logUnreported)
  })

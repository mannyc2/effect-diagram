/**
 * Video from frames through an `Encoder` service: the contract a host fills, with no platform in it. `encode` hands
 * the encoder a stream of `Frames.Frame` (raw RGBA unless the frames were drawn as PNG) and what to write (`format`,
 * `fps`, size, `out`), and the encoder answers how many frames it wrote, how many bytes, and how long the video runs.
 * The encoder gives each frame's buffer back (`Frame.release`) once it has written the frame's bytes, so the frames
 * can be drawn into it again.
 *
 * One encoder ships here: ffmpeg, found on PATH (or at a path) and never a dependency, spawned through the
 * platform's `process/ChildProcess` (`layerFfmpeg`, `layerFfmpegAt`, and `layerFfmpegFirst`, which falls back from
 * one ffmpeg to the next); the command's host provides it. A page may provide one through WebCodecs, and a program
 * may provide its own in a few lines (`Layer.succeed(Video.Encoder, Video.Encoder.of({ encode }))`). A program that
 * encodes without one fails to build: `Encoder` is in what `encode` requires.
 *
 *   Frames.stream(timeline, { fps: 30 }).pipe(Video.encode({ format: "mp4", fps: 30, width, height, out }))
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as ExecutionPlan from "effect/ExecutionPlan"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import type * as Frames from "./Frames.ts"

/** Why a video was not written: the encoder's reason, and what it failed on. */
export class VideoError extends /*#__PURE__*/ Schema.TaggedError<
  VideoError,
  { readonly "~effect-diagram/render/VideoError": unique symbol }
>()("VideoError", {
  reason: Schema.String,
  cause: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Defect())
}) {
  override get message(): string {
    return this.reason
  }
}

/** The containers an encoder may write: MP4 (no alpha), WebM and MOV (alpha kept), GIF. */
export type Format = "mp4" | "webm" | "mov" | "gif"

/** What to write: the container, the rate the frames were drawn at, their size in device pixels, and where. */
export interface EncodeOptions {
  readonly format: Format
  /** Frames a second, as the frames were drawn: a whole number, or a ratio (`[30000, 1001]`). */
  readonly fps: Units.Fps
  readonly width: number
  readonly height: number
  /** Where the video goes: a path, or whatever names a destination to the encoder. */
  readonly out: string
  /** From 0 (smallest) to 1 (best), where the encoder can say; its own default otherwise. */
  readonly quality?: number | undefined
}

/** What an encoder wrote: where, how many frames, how many bytes, and how long the video runs in ms. */
export interface EncodeReport {
  readonly out: string
  readonly frames: number
  readonly bytes: number
  readonly durationMs: number
}

/**
 * Writes a video from frames. `encode` runs the stream once, in order, writes each frame's bytes, gives each frame
 * back once written (`Frame.release`), and fails with `VideoError` when the video cannot be written; a frame's own
 * failure is the failure.
 * @stability unstable
 */
export class Encoder extends /*#__PURE__*/ Context.Service<Encoder, {
  readonly encode: <E, R>(
    frames: Stream.Stream<Frames.Frame, E, R>,
    options: EncodeOptions
  ) => Effect.Effect<EncodeReport, VideoError | E, R>
}>()("effect-diagram/Video/Encoder") {}

/**
 * A layer that provides the `Encoder`, failing with `E` and needing `R` as it builds: a host's (`layerFfmpeg`, a page's
 * WebCodecs) or a program's own, swapped in where the program is run (`Effect.provide(videoLayer)`).
 * @stability unstable
 */
export type EncoderLayer<E = never, R = never> = Layer.Layer<Encoder, E, R>

/** The length of `frames` frames at a rate, in ms. */
export const durationOf = (frames: number, fps: Units.Fps): number =>
  Option.isSome(Units.fpsRatio(fps)) ? Units.frameTime(frames, fps) : 0

/** A rate in frames a second. */
const perSecond = (fps: Units.Fps): number => (typeof fps === "number" ? fps : fps[0] / fps[1])

/** The span a video is encoded in. */
const spanOf = (options: EncodeOptions) =>
  Effect.withSpan("effect-diagram/Video/encode", { attributes: { format: options.format, out: options.out } })

/** The frames through the program's `Encoder`, in the span a video is encoded in, telling nothing. */
const encodeVia = <E, R>(
  frames: Stream.Stream<Frames.Frame, E, R>,
  options: EncodeOptions
): Effect.Effect<EncodeReport, VideoError | E, R | Encoder> =>
  Encoder.use((encoder) => encoder.encode(frames, options)).pipe(spanOf(options))

/**
 * The frames through the program's `Encoder`, told to `sink` as one wide event (`video`) once the encoder answers: its
 * ms by the fiber's clock (its monotonic time, which no wall clock set back moves), whether it wrote the video, what
 * it was asked (container, rate, size), and what it wrote (frames, bytes, length in ms).
 */
const observedEncode = <E, R>(
  sink: Observe.Sink,
  frames: Stream.Stream<Frames.Frame, E, R>,
  options: EncodeOptions
): Effect.Effect<EncodeReport, VideoError | E, R | Encoder> =>
  Effect.clockWith((clock) => {
    const start = clock.monotonicTimeNanosUnsafe()
    return Effect.onExit(
      Encoder.use((encoder) => encoder.encode(frames, options)),
      (exit) =>
        Effect.sync(() => {
          const report = Exit.isSuccess(exit) ? exit.value : undefined
          sink.emit({
            _tag: "WideEvent",
            unit: "video",
            ms: globalThis.Number(clock.monotonicTimeNanosUnsafe() - start) / 1_000_000,
            ok: report !== undefined,
            fields: {
              format: options.format,
              fps: perSecond(options.fps),
              width: options.width,
              height: options.height,
              ...(report !== undefined &&
                { frames: report.frames, bytes: report.bytes, durationMs: report.durationMs })
            }
          })
        })
    )
  })

/**
 * The frames as a video, through the program's `Encoder`: data-last for a pipe
 * (`Frames.stream(t).pipe(Video.encode(options))`), or data-first. Under a sink that takes `WIDE` (`Observe.Current`),
 * each video is one wide event, `video`.
 * @stability unstable
 */
export const encode: {
  (
    options: EncodeOptions
  ): <E, R>(frames: Stream.Stream<Frames.Frame, E, R>) => Effect.Effect<EncodeReport, VideoError | E, R | Encoder>
  <E, R>(
    frames: Stream.Stream<Frames.Frame, E, R>,
    options: EncodeOptions
  ): Effect.Effect<EncodeReport, VideoError | E, R | Encoder>
} = /*#__PURE__*/ dual(
  2,
  <E, R>(
    frames: Stream.Stream<Frames.Frame, E, R>,
    options: EncodeOptions
  ): Effect.Effect<EncodeReport, VideoError | E, R | Encoder> =>
    Effect.flatMap(Observe.bound(Observe.WIDE), (sink) =>
      sink === undefined
        ? Encoder.use((encoder) => encoder.encode(frames, options))
        : observedEncode(sink, frames, options)).pipe(spanOf(options))
)

// ── ffmpeg ──────────────────────────────────────────────────────────────────────────────────────────────────────────
//
// The encoder the command's host gives: ffmpeg, found on PATH and never a dependency, spawned through
// `process/ChildProcess`, reading raw RGBA on its stdin. Each container takes the codec probing chose: MP4 as H.264
// (padded to even sizes, which x264 needs), WebM as VP9 and MOV as ProRes 4444 (both keep the alpha channel), GIF with
// its own palette. A frame is given back (`Frame.release`) once ffmpeg has taken its bytes: when the pipe asks for
// the next frame, which it does only once the last is written through.

/** Each container's muxer and codec. */
const CODECS: Readonly<Record<Format, ReadonlyArray<string>>> = {
  // x264 at 4:2:0 refuses odd sizes ("width not divisible by 2", exit 187): padded to even.
  mp4: [
    "-f",
    "mp4",
    "-vf",
    "pad=ceil(iw/2)*2:ceil(ih/2)*2",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart"
  ],
  // VP9 keeps the alpha channel (alpha_mode=1).
  webm: ["-f", "webm", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p"],
  // ProRes 4444 keeps it too.
  mov: ["-f", "mov", "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le"],
  gif: ["-f", "gif", "-vf", "split[a][b];[a]palettegen[p];[b][p]paletteuse"]
}

/** A quality from 0 to 1 as x264's and VP9's constant rate factor (51 worst, 0 lossless); none for the others. */
const qualityArgs = (format: Format, quality: number | undefined): ReadonlyArray<string> => {
  if (quality === undefined || !globalThis.Number.isFinite(quality)) return []
  const crf = `${Math.round(51 * (1 - Number.clamp(quality, { minimum: 0, maximum: 1 })))}`
  return format === "mp4" ? ["-crf", crf] : format === "webm" ? ["-crf", crf, "-b:v", "0"] : []
}

/** A rate as ffmpeg reads it: `30`, or `30000/1001`. */
const rateArg = (
  fps: EncodeOptions["fps"]
): string => (typeof fps === "number" ? `${fps}` : `${fps[0]}/${fps[1]}`)

const failed = (reason: string, cause?: unknown) => new VideoError(cause === undefined ? { reason } : { reason, cause })

/** What an ffmpeg encoder needs from the platform: a process spawner, and files to stat what it wrote. */
type Platform = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem

/**
 * The ffmpeg at `executable` (a path, or a name PATH finds; `ffmpeg` by default) as an `Encoder`: the frames piped
 * in as raw RGBA at their rate and size, the video written to `out`. Frames drawn as PNG are refused: ffmpeg is
 * handed raw pixels. `layerFfmpegAt` provides it.
 * @stability unstable
 */
export const makeFfmpeg = (executable = "ffmpeg"): Effect.Effect<Encoder["Service"], never, Platform> =>
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const fs = yield* FileSystem.FileSystem
    const encode = <E, R>(frames: Stream.Stream<Frames.Frame, E, R>, options: EncodeOptions) =>
      Effect.gen(function*() {
        const args = [
          ...["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba"],
          ...["-s", `${options.width}x${options.height}`, "-r", rateArg(options.fps), "-i", "pipe:0"],
          ...CODECS[options.format],
          ...qualityArgs(options.format, options.quality),
          "-y",
          options.out
        ]
        const ffmpeg = yield* spawner.spawn(
          ChildProcess.make(executable, args, { stdin: "pipe", stdout: "ignore", stderr: "pipe" })
        ).pipe(
          Effect.catchReason(
            "PlatformError",
            "NotFound",
            (_, e) => Effect.fail(failed(`${executable} is not there: install ffmpeg to write videos`, e)),
            (_, e) => Effect.fail(failed(`ffmpeg did not start: ${e.message}`, e))
          )
        )
        const said = yield* Effect.forkScoped(Stream.mkString(Stream.decodeText(ffmpeg.stderr)))
        // Each frame is given back when the pipe asks for the next: ffmpeg's stdin has written the last through.
        let count: number = 0
        let before: Frames.Frame | undefined = undefined
        const size = options.width * options.height * 4
        const releaseBefore = Effect.suspend(() => {
          const prev = before
          before = undefined
          return prev === undefined ? Effect.void : prev.release
        })
        const bytes = frames.pipe(
          Stream.rechunk(1),
          Stream.mapEffect((f) =>
            Effect.gen(function*() {
              yield* releaseBefore
              if (f.data.byteLength !== size) {
                yield* f.release
                return yield* failed(
                  `frame ${f.index} holds ${f.data.byteLength} bytes, not ${options.width}x${options.height} RGBA`
                )
              }
              before = f
              count++
              return f.data
            })
          ),
          Stream.ensuring(releaseBefore)
        )
        const wrote = yield* Effect.result(Stream.run(bytes, ffmpeg.stdin))
        if (Result.isFailure(wrote) && !PlatformError.isPlatformError(wrote.failure)) {
          return yield* Effect.fail(wrote.failure)
        }
        const code = yield* Effect.mapError(ffmpeg.exitCode, (e) => failed(`ffmpeg did not finish: ${e.message}`, e))
        if (code !== 0) {
          const stderr = yield* Effect.orElseSucceed(Fiber.join(said), () => "")
          return yield* failed(`ffmpeg exited with ${code}: ${String.trim(stderr)}`)
        }
        if (Result.isFailure(wrote)) return yield* failed("ffmpeg stopped reading frames", wrote.failure)
        const info = yield* Effect.mapError(
          fs.stat(options.out),
          (e) => failed(`the video is not there: ${e.message}`, e)
        )
        return {
          out: options.out,
          frames: count,
          bytes: globalThis.Number(info.size),
          durationMs: durationOf(count, options.fps)
        }
      }).pipe(Effect.scoped)
    return Encoder.of({ encode })
  })

/**
 * The ffmpeg at `executable` (a path, or a name PATH finds) as the program's `Encoder` (`makeFfmpeg`).
 * @stability unstable
 */
export const layerFfmpegAt = (executable: string): Layer.Layer<Encoder, never, Platform> =>
  Layer.effect(Encoder, makeFfmpeg(executable))

/**
 * ffmpeg on PATH as the program's `Encoder` (`layerFfmpegAt("ffmpeg")`).
 * @stability unstable
 */
export const layerFfmpeg: Layer.Layer<Encoder, never, Platform> = /*#__PURE__*/ layerFfmpegAt("ffmpeg")

const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<ExecutionPlan.Event<unknown>>()
const isAttemptStart = /*#__PURE__*/ eventIs("AttemptStart")
const isAttemptSuccess = /*#__PURE__*/ eventIs("AttemptSuccess")

/**
 * Each try of a plan of ffmpegs, once it settles, told to `sink` as a wide event (`video/attempt`): the step (its
 * index and the ffmpeg it runs), the try in all and within the step, how it came out (`success`, `failure` or
 * `interrupt`), and its ms.
 */
const attemptsTo = (sink: Observe.Sink, executables: ReadonlyArray<string>) =>
<E>(
  event: ExecutionPlan.Event<E>
): Effect.Effect<void> =>
  isAttemptStart(event) ? Effect.void : Effect.sync(() =>
    sink.emit({
      _tag: "WideEvent",
      unit: "video/attempt",
      ms: Duration.toMillis(event.duration),
      ok: isAttemptSuccess(event),
      fields: {
        step: event.stepIndex,
        executable: executables[event.stepIndex] ?? "",
        attempt: event.attempt,
        stepAttempt: event.stepAttempt,
        outcome: isAttemptSuccess(event)
          ? "success"
          : Cause.hasInterruptsOnly(event.cause)
          ? "interrupt"
          : "failure"
      }
    })
  )

/**
 * The ffmpeg programs at `executables`, tried in turn as one `Encoder` (an `ExecutionPlan` of their layers): a
 * video the first cannot write (not there, or failing) is written by the next, from the first frame again, so the
 * frames must be a stream that runs again (`Frames.stream` is): the command host's `ED_FFMPEG`, then PATH's. Under a
 * sink that takes `WIDE` (`Observe.Current`), each try is a wide event, `video/attempt`.
 * @stability unstable
 */
export const layerFfmpegFirst = (
  executables: Array.NonEmptyReadonlyArray<string>
): Layer.Layer<Encoder, never, Platform> =>
  Layer.effect(
    Encoder,
    Effect.map(Effect.context<Platform>(), (built) => {
      // Only the platform is taken from where the layer is built: the caller's Scope, span and References stand.
      const platform = Context.pick(ChildProcessSpawner.ChildProcessSpawner, FileSystem.FileSystem)(built)
      const [first, ...rest] = executables
      const plan = ExecutionPlan.make(
        { provide: layerFfmpegAt(first) },
        ...Array.map(rest, (executable) => ({ provide: layerFfmpegAt(executable) }))
      )
      return Encoder.of({
        encode: (frames, options) =>
          Effect.flatMap(Observe.bound(Observe.WIDE), (sink) =>
            encodeVia(frames, options).pipe(
              sink === undefined
                ? Effect.withExecutionPlan(plan)
                : Effect.withExecutionPlan(plan, { onEvent: attemptsTo(sink, executables) })
            )).pipe(Effect.provideContext(platform))
      })
    })
  )

/**
 * The command host's `Video.Encoder`: ffmpeg, found on PATH and never a dependency, spawned through
 * `process/ChildProcess`, reading raw RGBA on its stdin. Each container takes the codec probing chose: MP4 as H.264
 * (padded to even sizes, which x264 needs), WebM as VP9 and MOV as ProRes 4444 (both keep the alpha channel), GIF with
 * its own palette. A frame is given back (`Frame.release`) once ffmpeg has taken its bytes: when the pipe asks for
 * the next frame, which it does only once the last is written through.
 */
import type * as Frames from "@effect-diagram/render/Frames"
import * as Video from "@effect-diagram/render/Video"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as ExecutionPlan from "effect/ExecutionPlan"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

/** Each container's muxer and codec. */
const CODECS: Readonly<Record<Video.Format, ReadonlyArray<string>>> = {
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
const qualityArgs = (format: Video.Format, quality: number | undefined): ReadonlyArray<string> => {
  if (quality === undefined || !globalThis.Number.isFinite(quality)) return []
  const crf = `${Math.round(51 * (1 - Number.clamp(quality, { minimum: 0, maximum: 1 })))}`
  return format === "mp4" ? ["-crf", crf] : format === "webm" ? ["-crf", crf, "-b:v", "0"] : []
}

/** A rate as ffmpeg reads it: `30`, or `30000/1001`. */
const rateArg = (
  fps: Video.EncodeOptions["fps"]
): string => (typeof fps === "number" ? `${fps}` : `${fps[0]}/${fps[1]}`)

const failed = (reason: string, cause?: unknown) =>
  new Video.VideoError(cause === undefined ? { reason } : { reason, cause })

/** What an ffmpeg encoder needs from the platform: a process spawner, and files to stat what it wrote. */
type Platform = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem

/**
 * The ffmpeg at `executable` (a path, or a name PATH finds) as the program's `Video.Encoder`: the frames piped in as
 * raw RGBA at their rate and size, the video written to `out`. Frames drawn as PNG are refused: ffmpeg is handed raw
 * pixels.
 * @stability unstable
 */
export const layerFfmpegAt = (executable: string): Layer.Layer<Video.Encoder, never, Platform> =>
  Layer.effect(
    Video.Encoder,
    Effect.gen(function*() {
      const [spawner, fs] = [yield* ChildProcessSpawner.ChildProcessSpawner, yield* FileSystem.FileSystem]
      const encode = <E, R>(frames: Stream.Stream<Frames.Frame, E, R>, options: Video.EncodeOptions) =>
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
            Effect.mapError((e) =>
              e.reason._tag === "NotFound"
                ? failed(`${executable} is not there: install ffmpeg to write videos`, e)
                : failed(`ffmpeg did not start: ${e.message}`, e)
            )
          )
          const said = yield* Effect.forkScoped(Stream.mkString(Stream.decodeText(ffmpeg.stderr)))
          // Each frame is given back when the pipe asks for the next: ffmpeg's stdin has written the last through.
          let [count, before]: [number, Frames.Frame | undefined] = [0, undefined]
          const size = options.width * options.height * 4
          const bytes = frames.pipe(
            Stream.rechunk(1),
            Stream.mapEffect((f) =>
              Effect.gen(function*() {
                if (before !== undefined) yield* before.release
                if (f.data.byteLength !== size) {
                  return yield* failed(
                    `frame ${f.index} holds ${f.data.byteLength} bytes, not ${options.width}x${options.height} RGBA`
                  )
                }
                before = f
                count++
                return f.data
              })
            ),
            Stream.ensuring(Effect.suspend(() => before?.release ?? Effect.void))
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
            durationMs: Video.durationOf(count, options.fps)
          }
        }).pipe(Effect.scoped)
      return Video.Encoder.of({ encode })
    })
  )

/**
 * ffmpeg on PATH as the program's `Video.Encoder` (`layerFfmpegAt("ffmpeg")`).
 * @stability unstable
 */
export const layerFfmpeg: Layer.Layer<Video.Encoder, never, Platform> = /*#__PURE__*/ layerFfmpegAt("ffmpeg")

/**
 * The ffmpeg programs at `executables`, tried in turn as one `Video.Encoder` (an `ExecutionPlan` of their layers): a
 * video the first cannot write (not there, or failing) is written by the next, from the first frame again, so the
 * frames must be a stream that runs again (`Frames.stream` is). The host's `EFFECT_DIAGRAM_FFMPEG`, then PATH's.
 * @stability unstable
 */
export const layerFfmpegFirst = (
  executables: Array.NonEmptyReadonlyArray<string>
): Layer.Layer<Video.Encoder, never, Platform> =>
  Layer.effect(
    Video.Encoder,
    Effect.map(Effect.context<Platform>(), (built) => {
      // Only the platform is taken from where the layer is built: the caller's Scope, span and References stand.
      const platform = Context.pick(ChildProcessSpawner.ChildProcessSpawner, FileSystem.FileSystem)(built)
      const [first, ...rest] = executables
      const plan = ExecutionPlan.make(
        { provide: layerFfmpegAt(first) },
        ...Array.map(rest, (executable) => ({ provide: layerFfmpegAt(executable) }))
      )
      return Video.Encoder.of({
        encode: (frames, options) =>
          Video.encode(frames, options).pipe(
            Effect.withExecutionPlan(plan),
            Effect.provideContext(platform)
          )
      })
    })
  )

/**
 * Video from frames through an `Encoder` service: the contract a host fills, with no platform in it. `encode` hands
 * the encoder a stream of `Frames.Frame` (raw RGBA unless the frames were drawn as PNG) and what to write (`format`,
 * `fps`, size, `out`), and the encoder answers how many frames it wrote, how many bytes, and how long the video runs.
 * The encoder gives each frame's buffer back (`Frame.release`) once it has written the frame's bytes, so the frames
 * can be drawn into it again.
 *
 * The library ships no encoder: the command's host provides one through ffmpeg (`effect-diagram-cli`'s
 * `layerFfmpeg`), a page may provide one through WebCodecs, and a program may provide its own in a few lines
 * (`Layer.succeed(Video.Encoder, Video.Encoder.of({ encode }))`). A program that encodes without one fails to build:
 * `Encoder` is in what `encode` requires.
 *
 *   Frames.stream(timeline, { fps: 30 }).pipe(Video.encode({ format: "mp4", fps: 30, width, height, out }))
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Units from "@effect-diagram/scene/Units"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import type * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type * as Frames from "./Frames.ts"

/** Why a video was not written: the encoder's reason, and what it failed on. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off -- tagged error class discriminated by _tag
export class VideoError extends /*#__PURE__*/ Schema.TaggedError<VideoError>()("VideoError", {
  reason: Schema.String,
  cause: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Defect())
}) {}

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

/**
 * The frames as a video, through the program's `Encoder`: data-last for a pipe
 * (`Frames.stream(t).pipe(Video.encode(options))`), or data-first.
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
    Encoder.use((encoder) => encoder.encode(frames, options)).pipe(
      Effect.withSpan("effect-diagram/Video/encode", { attributes: { format: options.format, out: options.out } })
    )
)

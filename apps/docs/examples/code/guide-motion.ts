// The reel's entry point: the one place that names providers, here with an encoder that keeps what it is handed.
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Layers from "effect-diagram/Layers"
import * as Video from "effect-diagram/Video"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import { film, findings, timeline } from "../../guides/motion/reel.ts"

/** What the encoder below tells of each frame: its place, its time, its size and how many bytes of RGBA it holds. */
export interface Captured {
  readonly index: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly bytes: number
}

// An encoder is one function, `encode(frames, options)`. It runs the stream once, in order, runs each frame's
// `release` once it has what it wants of it, and answers with a report. This one writes nothing and tells `seen` of
// each frame; a host's writes them to ffmpeg, and a page's to WebCodecs.
export const layerCapturing = (seen: (frame: Captured) => void): Video.EncoderLayer =>
  Layer.succeed(
    Video.Encoder,
    Video.Encoder.of({
      encode: (frames, options) =>
        frames.pipe(
          Stream.mapEffect((frame) => {
            seen({
              index: frame.index,
              timeMs: frame.timeMs,
              width: frame.width,
              height: frame.height,
              bytes: frame.data.length
            })
            return frame.release
          }),
          Stream.runCount,
          Effect.map((count) => ({
            out: options.out,
            frames: count,
            bytes: 0,
            durationMs: Video.durationOf(count, options.fps)
          }))
        )
    })
  )

// A film asks for a rasterizer and an encoder. `Layers.render` is the measure, the fonts, the solver and the fastest
// rasterizer the host has, which reads its files through the host's `FileSystem` and `Path`: Bun's here.
export const host = (encoder: Video.EncoderLayer) =>
  Layer.merge(encoder, Layer.provide(Layers.render, BunServices.layer))

// Filmed. A script ends with `Effect.runPromise(filmed("reel.mp4", 30, console.log))`.
export const filmed = (out: string, fps: number, seen: (frame: Captured) => void) =>
  film(out, fps).pipe(Effect.provide(host(layerCapturing(seen))))

// What needs no rasterizer runs under `Layers.headless`: the audit, and the scene at any time. `timeline.at(time)` is
// plain, so a test looks at any moment of the film without filming it.
export const audited = (minText: number) => findings(minText).pipe(Effect.provide(Layers.headless))
export const sceneAt = (ms: number) => Effect.map(timeline, (reel) => reel.at(ms)).pipe(Effect.provide(Layers.headless))

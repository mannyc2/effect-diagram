/** Video ffmpeg encoder: releases every pooled frame buffer exactly once, even on size mismatch. */
import { BunFileSystem } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import type * as Frames from "effect-diagram/Frames"
import * as Video from "effect-diagram/Video"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import { type Spawned, withFfmpeg } from "./cliHost.ts"

const frame = (index: number, bytes: number, releases: Array<number>): Frames.Frame => ({
  index,
  timeMs: index * 100,
  width: 2,
  height: 2,
  data: new Uint8Array(bytes),
  repeat: false,
  release: Effect.sync(() => {
    releases[index] = (releases[index] ?? 0) + 1
  })
})

const options: Video.EncodeOptions = {
  format: "mp4",
  fps: 10,
  width: 2,
  height: 2,
  out: "/tmp/effect-diagram-video-test.mp4"
}

describe("Video.layerFfmpeg frame release discipline (M11)", () => {
  it.effect("releases every frame exactly once on a normal encode", () =>
    Effect.gen(function*() {
      const spawned: Array<Spawned> = []
      const releases = [0, 0]
      const frames = Stream.make(frame(0, 16, releases), frame(1, 16, releases))
      const report = yield* frames.pipe(
        Video.encode(options),
        Effect.provide(Video.layerFfmpeg),
        withFfmpeg(spawned),
        Effect.provide(BunFileSystem.layer)
      )
      expect(report.frames).toBe(2)
      expect(releases).toEqual([1, 1])
    }))

  it.effect("releases the previous frame once and does not leak the mismatched frame on byteLength mismatch", () =>
    Effect.gen(function*() {
      const spawned: Array<Spawned> = []
      const releases = [0, 0]
      // Frame 0 is valid (2x2x4 = 16 bytes), Frame 1 is mismatched (8 bytes).
      const frames = Stream.make(frame(0, 16, releases), frame(1, 8, releases))
      const outcome = yield* Effect.result(
        frames.pipe(
          Video.encode(options),
          Effect.provide(Video.layerFfmpeg),
          withFfmpeg(spawned),
          Effect.provide(BunFileSystem.layer)
        )
      )
      expect(Result.isFailure(outcome)).toBe(true)
      if (Result.isFailure(outcome)) expect(outcome.failure.reason).toContain("frame 1 holds 8 bytes")
      expect(releases).toEqual([1, 1])
    }))

  it.effect("releases frame 0 once when the very first frame has a mismatched byteLength", () =>
    Effect.gen(function*() {
      const spawned: Array<Spawned> = []
      const releases = [0]
      const frames = Stream.make(frame(0, 4, releases))
      const outcome = yield* Effect.result(
        frames.pipe(
          Video.encode(options),
          Effect.provide(Video.layerFfmpeg),
          withFfmpeg(spawned),
          Effect.provide(BunFileSystem.layer)
        )
      )
      expect(Result.isFailure(outcome)).toBe(true)
      expect(releases).toEqual([1])
    }))
})

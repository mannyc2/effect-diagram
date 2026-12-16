/** The host's `Video.Encoder`: ffmpeg on PATH writes a video from frames and gives each frame back once written. */
import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { expect, layer } from "@effect/vitest"
import type * as Frames from "effect-diagram/Frames"
import * as Video from "effect-diagram/Video"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"
import { layerFfmpeg, layerFfmpegAt, layerFfmpegFirst } from "../src/video.ts"

const platform = BunChildProcessSpawner.layer.pipe(Layer.provideMerge(Layer.merge(BunFileSystem.layer, BunPath.layer)))
/** Whether ffmpeg runs here: the tests that need it pass without a word where it does not. */
const hasFfmpeg = Effect.gen(function*() {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const child = yield* spawner.spawn(ChildProcess.make("ffmpeg", ["-version"], { stdout: "ignore", stderr: "ignore" }))
  return (yield* child.exitCode) === 0
}).pipe(Effect.scoped, Effect.orElseSucceed(() => false))

/** Where a stream runs: the layer's build or the caller's encode, each setting it its own way. */
class Where extends Context.Reference<string>("test/Where", { defaultValue: () => "nowhere" }) {}

/** `n` frames of `w` by `h` solid colour, counting the frames given back. */
const frames = (n: number, w: number, h: number, released: { count: number }) =>
  Stream.range(0, n - 1).pipe(Stream.map((i): Frames.Frame => ({
    index: i,
    timeMs: (i * 1000) / 30,
    width: w,
    height: h,
    data: new Uint8Array(w * h * 4).fill(i * 20),
    repeat: false,
    release: Effect.sync(() => {
      released.count++
    })
  })))

layer(Layer.provideMerge(layerFfmpeg, platform))("Video.layerFfmpeg", (it) => {
  it.effect("writes the frames as a video and gives every frame back", () =>
    Effect.gen(function*() {
      if (!(yield* hasFfmpeg)) return
      const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-video-" })
      for (const format of ["mp4", "webm", "mov"] as const) {
        const released = { count: 0 }
        const out = path.join(dir, `a.${format}`)
        const report = yield* frames(12, 64, 48, released).pipe(
          Video.encode({ format, fps: [30000, 1001], width: 64, height: 48, out })
        )
        expect([report.out, report.frames, released.count]).toEqual([out, 12, 12])
        expect(report.bytes).toBeGreaterThan(0)
        expect(report.durationMs).toBeCloseTo((12 * 1000 * 1001) / 30000, 6)
      }
    }).pipe(Effect.scoped))

  it.effect("refuses frames of another size, naming the frame", () =>
    Effect.gen(function*() {
      if (!(yield* hasFfmpeg)) return
      const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-video-" })
      const err = yield* Effect.flip(
        frames(3, 64, 48, { count: 0 }).pipe(
          Video.encode({ format: "mp4", fps: 30, width: 32, height: 48, out: path.join(dir, "b.mp4") })
        )
      )
      expect(err._tag).toBe("VideoError")
      expect(err._tag === "VideoError" ? err.reason : "").toContain("frame 0")
    }).pipe(Effect.scoped))

  it.effect("a missing ffmpeg says so; ffmpeg tried in turn falls back to the next (an ExecutionPlan)", () =>
    Effect.gen(function*() {
      const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-video-" })
      const options = { format: "mp4", fps: 30, width: 64, height: 48 } as const
      const missing = yield* Effect.flip(
        frames(3, 64, 48, { count: 0 }).pipe(
          Video.encode({ ...options, out: path.join(dir, "c.mp4") }),
          Effect.provide(layerFfmpegAt("/no/such/ffmpeg"))
        )
      )
      expect(missing._tag === "VideoError" ? missing.reason : "").toContain("/no/such/ffmpeg is not there")
      if (!(yield* hasFfmpeg)) return
      const released = { count: 0 }
      const report = yield* frames(6, 64, 48, released).pipe(
        Video.encode({ ...options, out: path.join(dir, "d.mp4") }),
        Effect.provide(layerFfmpegFirst(["/no/such/ffmpeg", "ffmpeg"]))
      )
      expect([report.frames, released.count]).toEqual([6, 6])
    }).pipe(Effect.scoped))

  it.effect("ffmpeg tried in turn takes only the platform from its build: the caller's own context stands", () =>
    Effect.gen(function*() {
      if (!(yield* hasFfmpeg)) return
      const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-video-" })
      const seen: Array<string> = []
      const encoder = layerFfmpegFirst(["ffmpeg"]).pipe(Layer.provide(Layer.succeed(Where, "the build")))
      const report = yield* frames(2, 16, 16, { count: 0 }).pipe(
        Stream.tap(() => Effect.map(Effect.service(Where), (where) => void seen.push(where))),
        Video.encode({ format: "mp4", fps: 30, width: 16, height: 16, out: path.join(dir, "e.mp4") }),
        Effect.provide(encoder),
        Effect.provideService(Where, "the caller")
      )
      // Two frames, each read where the caller runs the encode, never the layer's build.
      expect([report.frames, seen]).toEqual([2, ["the caller", "the caller"]])
    }).pipe(Effect.scoped))
})

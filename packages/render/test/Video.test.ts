/**
 * `Video.encode` through ffmpeg, over programs of the tests' own: how it is started for each kind of file, what it is
 * piped, when each frame is given back, what is said of each way it fails, and the next one tried. And an encoder of
 * the host's own.
 */
import type * as Frames from "@effect-diagram/render/Frames"
import * as Video from "@effect-diagram/render/Video"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import * as Tracer from "effect/Tracer"
import { type Behaviour, platform } from "./spawned.ts"

const OUT = "/films/a film.out"
const OPTIONS: Video.EncodeOptions = { format: "mp4", fps: 25, width: 3, height: 2, out: OUT }

/** Three by two pixels are 24 bytes. */
const SIZE = 24

/** A frame of `size` bytes, all its number; `released` is told each time it is given back. */
const frame = (index: number, released: Array<number>, size = SIZE): Frames.Frame => ({
  index,
  timeMs: index * 40,
  width: 3,
  height: 2,
  data: new Uint8Array(size).fill(index + 1),
  repeat: false,
  release: Effect.sync(() => void released.push(index))
})

/** Three frames encoded with one ffmpeg that behaves as told. */
const encoded = (
  options: Partial<Video.EncodeOptions> = {},
  behaviour: Behaviour = {},
  files: Readonly<Record<string, number>> = { [OUT]: 4321 },
  sizes: ReadonlyArray<number> = [SIZE, SIZE, SIZE]
) => {
  const released: Array<number> = []
  const { layer, programs } = platform(files, { ffmpeg: behaviour })
  return Video.encode(Stream.fromIterable(Array.map(sizes, (size, i) => frame(i, released, size))), {
    ...OPTIONS,
    ...options
  }).pipe(
    Effect.exit,
    Effect.provide(Layer.provide(Video.layerFfmpeg, layer)),
    Effect.map((exit) => ({ exit, released, programs, program: programs[0] }))
  )
}

/** Why an encode failed, in its own words. */
const reasonOf = Effect.fnUntraced(function*(exit: Exit.Exit<Video.EncodeReport, Video.VideoError>) {
  const why = yield* Effect.flip(exit)
  expect(why).toBeInstanceOf(Video.VideoError)
  expect(why.message).toBe(why.reason)
  return why
})

describe("how ffmpeg is started", () => {
  const head = ["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba"]
  /** What follows the input, by the kind of file. */
  const MP4 = [
    ...["-f", "mp4", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p"],
    ...["-movflags", "+faststart"]
  ]
  const WEBM = ["-f", "webm", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p"]
  const MOV = ["-f", "mov", "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le"]
  const GIF = ["-f", "gif", "-vf", "split[a][b];[a]palettegen[p];[b][p]paletteuse"]
  const cases: ReadonlyArray<readonly [string, Partial<Video.EncodeOptions>, string, ReadonlyArray<string>]> = [
    ["an MP4", {}, "25", MP4],
    ["a WebM", { format: "webm" }, "25", WEBM],
    ["a MOV", { format: "mov" }, "25", MOV],
    ["a GIF", { format: "gif" }, "25", GIF],
    ["a rate that is a ratio", { fps: [30000, 1001] }, "30000/1001", MP4],
    // The factor runs from 51, the worst, to 0: a quarter of the way up is 38.25.
    ["an MP4 of low quality", { quality: 0.25 }, "25", [...MP4, "-crf", "38"]],
    ["an MP4 of the best quality", { quality: 1 }, "25", [...MP4, "-crf", "0"]],
    ["an MP4 of more than the best", { quality: 7 }, "25", [...MP4, "-crf", "0"]],
    ["an MP4 of less than the worst", { quality: -1 }, "25", [...MP4, "-crf", "51"]],
    ["a quality that is no number", { quality: Number.NaN }, "25", MP4],
    ["a WebM of some quality", { format: "webm", quality: 0.8 }, "25", [...WEBM, "-crf", "10", "-b:v", "0"]],
    ["a MOV, which takes no quality", { format: "mov", quality: 0.8 }, "25", MOV],
    ["a GIF, which takes no quality", { format: "gif", quality: 0.8 }, "25", GIF]
  ]
  it.effect.each(cases)("for %s", ([, options, rate, codec]) =>
    Effect.gen(function*() {
      const { program, programs } = yield* encoded(options)
      expect(programs).toHaveLength(1)
      expect(program?.command).toBe("ffmpeg")
      expect(program?.args).toEqual([...head, "-s", "3x2", "-r", rate, "-i", "pipe:0", ...codec, "-y", OUT])
      expect(program?.stdio).toEqual(["pipe", "ignore", "pipe"])
    }))

  it.effect("at the path given", () =>
    Effect.gen(function*() {
      const { layer, programs } = platform({ [OUT]: 1 })
      yield* Video.encode(Stream.make(frame(0, [])), OPTIONS).pipe(
        Effect.provide(Layer.provide(Video.layerFfmpegAt("/opt/ffmpeg 7"), layer))
      )
      expect(Array.map(programs, (p) => p.command)).toEqual(["/opt/ffmpeg 7"])
    }))
})

describe("what ffmpeg is piped", () => {
  it.effect("is each frame's bytes, in order; the report counts them and reads the file's size", () =>
    Effect.gen(function*() {
      const { exit, program, released } = yield* encoded({ fps: [30000, 1001] })
      expect(Array.map(program?.piped ?? [], (chunk) => [...chunk])).toEqual(
        Array.map([1, 2, 3], (n) => Array.makeBy(SIZE, () => n))
      )
      // Three frames of 1001/30 ms.
      expect(yield* exit).toEqual({ out: OUT, frames: 3, bytes: 4321, durationMs: 100.1 })
      expect(released).toEqual([0, 1, 2])
      expect(program?.closed).toBe(true)
    }))

  it.effect("is given back when ffmpeg has taken it, before the next frame is taken", () =>
    Effect.gen(function*() {
      const events: Array<string> = []
      const { layer, programs } = platform({ [OUT]: 1 })
      const frames = Stream.fromIterable(Array.map([0, 1, 2], (i): Frames.Frame => ({
        ...frame(i, []),
        release: Effect.sync(() => void events.push(`${i} given back after ${programs[0]?.piped.length}`))
      })))
      // The frames come as one chunk, and are piped one by one all the same.
      yield* Video.encode(frames, OPTIONS).pipe(Effect.provide(Layer.provide(Video.layerFfmpeg, layer)))
      expect(events).toEqual(["0 given back after 1", "1 given back after 2", "2 given back after 3"])
    }))

  it.effect("is nothing for no frames: a video of no length", () =>
    Effect.gen(function*() {
      const { exit, program } = yield* encoded({}, {}, { [OUT]: 7 }, [])
      expect(yield* exit).toEqual({ out: OUT, frames: 0, bytes: 7, durationMs: 0 })
      expect(program?.piped).toEqual([])
    }))
})

describe("why a video was not written", () => {
  const cases: ReadonlyArray<
    readonly [string, Behaviour, Readonly<Record<string, number>>, string | RegExp, ReadonlyArray<number>]
  > = [
    ["ffmpeg is not there", { refuses: "NotFound" }, {}, "ffmpeg is not there: install ffmpeg to write videos", []],
    ["ffmpeg may not be run", { refuses: "PermissionDenied" }, {}, /^ffmpeg did not start: PermissionDenied/, []],
    [
      "ffmpeg fails",
      { code: 187, stderr: "  no such codec\\n" },
      { [OUT]: 9 },
      "ffmpeg exited with 187: no such codec",
      [
        0,
        1,
        2
      ]
    ],
    // It says why, so that is what is told, not that its input closed.
    ["ffmpeg fails early", { code: 1, stderr: "disk full", takes: 1 }, {}, "ffmpeg exited with 1: disk full", [0, 1]],
    ["ffmpeg stops reading, and says all is well", { takes: 1 }, { [OUT]: 9 }, "ffmpeg stopped reading frames", [0, 1]],
    ["ffmpeg is lost", { lost: true }, { [OUT]: 9 }, /^ffmpeg did not finish: /, [0, 1, 2]],
    ["the file is not there", {}, {}, /^the video is not there: /, [0, 1, 2]]
  ]
  it.effect.each(cases)(
    "is said when %s, each frame taken given back once",
    ([, behaviour, files, reason, given]) =>
      Effect.gen(function*() {
        const { exit, released } = yield* encoded({}, behaviour, files)
        const why = yield* reasonOf(exit)
        expect(why.reason).toMatch(reason)
        expect(released).toEqual(given)
        // A program's own end is no error beneath; all else keeps what failed.
        expect(why.cause === undefined).toBe(behaviour.code !== undefined)
      })
  )

  it.effect.each(
    [[8, "frame 1 holds 8 bytes, not 3x2 RGBA"], [SIZE + 1, "frame 1 holds 25 bytes, not 3x2 RGBA"]] as const
  )(
    "is said of a frame of %d bytes, given back as the one before it is",
    ([size, reason]) =>
      Effect.gen(function*() {
        const { exit, program, released } = yield* encoded({}, {}, { [OUT]: 9 }, [SIZE, size, SIZE])
        expect((yield* reasonOf(exit)).reason).toBe(reason)
        expect(released).toEqual([0, 1])
        expect(program?.piped).toHaveLength(1)
        expect(program?.closed).toBe(true)
      })
  )

  it.effect("is the frames' own failure when they fail", () =>
    Effect.gen(function*() {
      const released: Array<number> = []
      const { layer, programs } = platform({ [OUT]: 9 })
      const why = yield* Stream.concat(Stream.make(frame(0, released)), Stream.fail("no such picture" as const)).pipe(
        Video.encode(OPTIONS),
        Effect.flip,
        Effect.provide(Layer.provide(Video.layerFfmpeg, layer))
      )
      expect(why).toBe("no such picture")
      expect(released).toEqual([0])
      expect(programs[0]?.closed).toBe(true)
    }))
})

describe("Video.layerFfmpegFirst", () => {
  it.effect("writes with the next what the first can't, from the first frame again", () =>
    Effect.gen(function*() {
      const released: Array<number> = []
      const { layer, programs } = platform({ [OUT]: 77 }, {
        "/a/ffmpeg": { refuses: "NotFound" },
        "/b/ffmpeg": { code: 3, takes: 2 }
      })
      const report = yield* Video.encode(Stream.make(frame(0, released), frame(1, released)), OPTIONS).pipe(
        Effect.provide(Layer.provide(Video.layerFfmpegFirst(["/a/ffmpeg", "/b/ffmpeg", "ffmpeg", "never"]), layer))
      )
      expect(report).toEqual({ out: OUT, frames: 2, bytes: 77, durationMs: 80 })
      expect(Array.map(programs, (p) => [p.command, p.piped.length])).toEqual([
        ["/a/ffmpeg", 0],
        ["/b/ffmpeg", 2],
        ["ffmpeg", 2]
      ])
      expect(released).toEqual([0, 1, 0, 1])
    }))

  it.effect("fails as the last does when none can", () =>
    Effect.gen(function*() {
      const { layer } = platform({}, { a: { refuses: "NotFound" }, b: { code: 9, stderr: "too old" } })
      const why = yield* Video.encode(Stream.make(frame(0, [])), OPTIONS).pipe(
        Effect.flip,
        Effect.provide(Layer.provide(Video.layerFfmpegFirst(["a", "b"]), layer))
      )
      expect(why.reason).toBe("ffmpeg exited with 9: too old")
    }))
})

describe("Video.encode", () => {
  const rates: ReadonlyArray<readonly [Video.EncodeOptions["fps"], number]> = [[[25, 2], 12.5], [24, 24]]
  it.effect.each(rates)(
    "hands the host's own encoder all it is given, and tells its span: %o a second",
    ([fps, a]) =>
      Effect.gen(function*() {
        const spans: Array<Tracer.Span> = []
        const tracer = Tracer.make({
          span: (options) => {
            const span = Tracer.nativeTracer.span(options)
            spans.push(span)
            return span
          }
        })
        const asked: Array<Video.EncodeOptions> = []
        const own = Layer.succeed(
          Video.Encoder,
          Video.Encoder.of({
            encode: (frames, options) =>
              Effect.map(Stream.runCount(frames), (count) => {
                asked.push(options)
                return { out: "memory", frames: count, bytes: 5, durationMs: 6 }
              })
          })
        )
        const options: Video.EncodeOptions = { ...OPTIONS, format: "gif", fps }
        const report = yield* Stream.make(frame(0, []), frame(1, [])).pipe(
          Video.encode(options),
          Effect.provide(own),
          Effect.withTracer(tracer)
        )
        expect(report).toEqual({ out: "memory", frames: 2, bytes: 5, durationMs: 6 })
        expect(asked).toEqual([options])
        const span = Array.filter(spans, (s) => s.name === "effect-diagram/Video/encode")[0]
        expect(Record.fromEntries(span?.attributes ?? [])).toEqual({
          ...{ format: "gif", out: OUT, fps: a, width: 3, height: 2 },
          ...{ frames: 2, bytes: 5, durationMs: 6 }
        })
      })
  )
})

describe("Video.durationOf", () => {
  it.each<readonly [number, Video.EncodeOptions["fps"], number]>([
    [30, 25, 1200],
    [3, [30000, 1001], 100.1],
    [0, 25, 0],
    [30, 0, 0],
    [30, [30, 0], 0],
    [30, Number.NaN, 0]
  ])("is how long %d frames run at a rate of %o", (frames, fps, ms) => {
    expect(Video.durationOf(frames, fps)).toBe(ms)
  })
})

/**
 * Cli's render: an animation's frames as PNG files in a folder, raw RGBA on stdout, or a video through ffmpeg. ffmpeg
 * is a fake spawner here: what it is asked to run, and the bytes piped into it, a W × H × 4 block a frame. Without a
 * rasterizer, which is optional, render fails before it reads anything.
 */
import { expect, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import type * as Frames from "effect-diagram/Frames"
import * as Video from "effect-diagram/Video"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Sink from "effect/Sink"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { answer, environment, folder, modules, run, type Spawned, withFfmpeg } from "./cliHost.ts"
import { host, isPng, noPng, sizeOf } from "./host.ts"

/** Modules for the command to import: on disk, and served by their URL. */
const imports = modules()

const absent = ChildProcessSpawner.make(() =>
  Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }))
)

/** Standard I/O whose stdout counts the bytes written to it. */
const counting = (terminal: boolean, count: { bytes: number }) =>
  Stdio.make({
    args: Effect.succeed([]),
    stdin: Stream.empty,
    stdout: () => Sink.forEach((chunk: string | Uint8Array) => Effect.sync(() => void (count.bytes += chunk.length))),
    stderr: () => Sink.drain,
    stdoutIsTerminal: Effect.succeed(terminal)
  })

const FLOW = "flowchart LR\n  A[Start] --> B[End]\n"
const SMALL = ["--fps", "5", "--scale", "0.25"]

layer(Layer.merge(host, environment(imports.importer)))("Cli render", (it) => {
  it.effect("PNG frames go into a folder beside the diagram, written whole; a folder of other files is refused", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-render-")
      const flow = yield* put("flow.mmd", FLOW)
      const target = at("flow-frames")
      const { exit, printed } = yield* run("render", flow, ...SMALL)
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      expect(answered).toEqual({
        problems: [],
        to: "png",
        frames: expect.any(Number),
        width: expect.any(Number),
        height: expect.any(Number),
        fps: 5,
        wrote: target
      })
      const files = yield* fs.readDirectory(target)
      expect(files).toEqual(
        globalThis.Array.from(
          { length: answered.frames },
          (_, i) => `frame-${String.padStart(globalThis.String(i + 1), 6, "0")}.png`
        )
      )
      for (const file of files) {
        const png = yield* fs.readFile(at("flow-frames", file))
        expect([isPng(png), sizeOf(png)]).toEqual([true, [answered.width, answered.height]])
      }
      // A folder of its own frames is replaced whole, and keeps its mode.
      yield* fs.chmod(target, 0o700)
      const again = yield* run("render", flow, "--fps", "10", "--scale", "0.25")
      expect(again.exit._tag).toBe("Success")
      expect((yield* fs.readDirectory(target)).length).toBe((yield* answer(again.printed)).frames)
      expect((yield* fs.stat(target)).mode & 0o777).toBe(0o700)
      // A folder holding anything else, or a file, is not render's to replace.
      yield* fs.writeFileString(at("flow-frames", "notes.txt"), "mine")
      expect((yield* run("render", flow, ...SMALL)).said).toEqual([
        `effect-diagram: ${target} holds notes.txt: render replaces only a folder of its own frames`
      ])
      expect(yield* fs.readFileString(at("flow-frames", "notes.txt"))).toBe("mine")
      const file = yield* put("frames.txt", "mine")
      expect((yield* run("render", flow, ...SMALL, "--out", file)).said).toEqual([
        `effect-diagram: ${file} is a file, and PNG frames go into a folder`
      ])
      expect(yield* staged).toEqual([])
    }))

  it.effect("a video goes through the host's Video.Encoder when it has one, and its failure is said", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-render-encoder-")
      const flow = yield* put("flow.mmd", FLOW)
      const seen: Array<{ readonly options: Video.EncodeOptions; readonly frames: number; readonly bytes: number }> = []
      const encoder = Video.Encoder.of({
        encode: (frames, options) =>
          Effect.gen(function*() {
            const all = yield* Stream.runCollect(frames)
            seen.push({ options, frames: all.length, bytes: all[0]?.data.byteLength ?? 0 })
            yield* fs.writeFileString(options.out, "a video")
            return { out: options.out, frames: all.length, bytes: 7, durationMs: 0 }
          }).pipe(Effect.orDie)
      })
      const { exit, printed } = yield* run("render", flow, "--to", "webm", ...SMALL).pipe(
        Effect.provideService(Video.Encoder, encoder)
      )
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      expect(answered).toMatchObject({ problems: [], to: "webm", fps: 5, wrote: at("flow.webm") })
      expect(seen).toEqual([{
        options: expect.objectContaining({ format: "webm", fps: 5, width: answered.width, height: answered.height }),
        frames: answered.frames,
        bytes: answered.width * answered.height * 4
      }])
      expect(yield* fs.readFileString(at("flow.webm"))).toBe("a video")
      const refusing = Video.Encoder.of({
        encode: () => Effect.fail(new Video.VideoError({ reason: "the disk is full" }))
      })
      const failed = yield* run("render", flow, "--to", "mp4", ...SMALL).pipe(
        Effect.provideService(Video.Encoder, refusing)
      )
      expect(failed.said).toEqual(["effect-diagram: the video was not written: the disk is full"])
      expect(yield* staged).toEqual([])
    }))

  it.effect("an encoder that falls back runs the frames again from the first, all of them, counted once", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put } = yield* folder("cli-render-again-")
      const flow = yield* put("flow.mmd", FLOW)
      const runs: Array<ReadonlyArray<number>> = []
      // As an `ExecutionPlan` does: its first step takes a frame and fails, the next runs the frames whole.
      const again = Video.Encoder.of({
        encode: (frames, options) =>
          Effect.gen(function*() {
            const indices = Stream.map(frames, (f) => f.index)
            runs.push(yield* Stream.runCollect(Stream.take(indices, 1)))
            const all = yield* Stream.runCollect(indices)
            runs.push(all)
            yield* fs.writeFileString(options.out, "a video")
            return { out: options.out, frames: all.length, bytes: 7, durationMs: 0 }
          }).pipe(Effect.orDie)
      })
      const { exit, printed } = yield* run("render", flow, "--to", "webm", ...SMALL).pipe(
        Effect.provideService(Video.Encoder, again)
      )
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      expect(answered).toMatchObject({ problems: [], to: "webm", wrote: at("flow.webm") })
      // The second run is every frame from the first, and the answer counts them once.
      expect(answered.frames).toBeGreaterThan(1)
      expect(runs).toEqual([[0], Array.makeBy(answered.frames, (i) => i)])
    }))

  it.effect("a video is piped through ffmpeg: its arguments, and W × H × 4 bytes a frame", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-render-")
      const flow = yield* put("video.mmd", FLOW)
      const spawned: Array<Spawned> = []
      const { exit, printed } = yield* run("render", flow, "--to", "mp4", ...SMALL).pipe(withFfmpeg(spawned))
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      expect(answered).toMatchObject({ problems: [], to: "mp4", fps: 5, wrote: at("video.mp4") })
      expect(spawned).toEqual([{
        command: "ffmpeg",
        args: [
          ...["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba"],
          ...["-s", `${answered.width}x${answered.height}`, "-r", "5", "-i", "pipe:0"],
          ...["-f", "mp4", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p"],
          ...["-movflags", "+faststart", "-y", expect.stringMatching(/\/\.effect-diagram-[^/]+\/video\.mp4$/)]
        ],
        bytes: answered.width * answered.height * 4 * answered.frames
      }])
      expect(yield* fs.readFileString(at("video.mp4"))).toBe("a video")
      // webm and mov keep the alpha channel.
      for (const [to, codec] of [["webm", "libvpx-vp9"], ["mov", "prores_ks"]] as const) {
        const more: Array<Spawned> = []
        const out = at(`out.${to}`)
        const made = yield* run("render", flow, "--to", to, "--out", out, ...SMALL).pipe(withFfmpeg(more))
        expect([made.exit._tag, (yield* answer(made.printed)).wrote]).toEqual(["Success", out])
        expect(more[0]?.args).toEqual(expect.arrayContaining(["-f", to, "-c:v", codec]))
      }
      expect(yield* staged).toEqual([])
    }))

  it.effect("no ffmpeg, or a failing one, is one line, and nothing is written", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-render-")
      const flow = yield* put("broken.mmd", FLOW)
      const missing = yield* run("render", flow, "--to", "webm", ...SMALL).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, absent)
      )
      expect([missing.exit._tag, missing.printed, missing.said]).toEqual(["Failure", "", [
        "effect-diagram: ffmpeg is not on PATH: install ffmpeg, or write PNG frames with --to png"
      ]])
      const failing = withFfmpeg([], 1, "Unknown encoder 'libx264'\nConversion failed!\n")
      const failed = yield* run("render", flow, "--to", "mp4", ...SMALL).pipe(failing)
      expect(failed.said).toEqual([
        "effect-diagram: ffmpeg exited with code 1: Unknown encoder 'libx264'; Conversion failed!"
      ])
      expect([yield* fs.exists(at("broken.mp4")), yield* fs.exists(at("broken.webm")), yield* staged]).toEqual([
        false,
        false,
        []
      ])
    }))

  it.effect("raw RGBA goes to stdout for a pipe, the answer to stderr; never to a terminal", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("cli-render-")
      const flow = yield* put("raw.mmd", FLOW)
      const count = { bytes: 0 }
      const piped = yield* run("render", flow, "--to", "rgba", ...SMALL).pipe(
        Effect.provideService(Stdio.Stdio, counting(false, count))
      )
      expect([piped.exit._tag, piped.printed]).toEqual(["Success", ""])
      const answered = yield* answer(Array.join(piped.said, "\n"))
      expect(answered).toMatchObject({ problems: [], to: "rgba", fps: 5 })
      expect(count.bytes).toBe(answered.width * answered.height * 4 * answered.frames)
      const terminal = yield* run("render", flow, "--to", "rgba", ...SMALL).pipe(
        Effect.provideService(Stdio.Stdio, counting(true, { bytes: 0 }))
      )
      expect([terminal.exit._tag, terminal.said]).toEqual(["Failure", [
        "effect-diagram: --to rgba writes raw frames for a pipe, and stdout is a terminal: pipe it into a program, or use --to png"
      ]])
    }))

  it.effect("a module's default export is filmed when it is a Frames.Seekable", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at } = yield* folder("cli-render-")
      const drawn = yield* Agent.draw({ diagram: FLOW, as: "scene" })
      if (drawn._tag !== "Scene") return expect.fail("no scene")
      const seekable: Frames.Seekable = { durationMs: 400, sample: () => drawn.scene }
      const anim = yield* imports.add(at("anim.ts"), () => Promise.resolve({ default: seekable }))
      const filmed = yield* run("render", anim, ...SMALL)
      expect(filmed.exit._tag).toBe("Success")
      const answered = yield* answer(filmed.printed)
      expect(answered).toMatchObject({ problems: [], to: "png", wrote: at("anim-frames") })
      expect((yield* fs.readDirectory(at("anim-frames"))).length).toBe(answered.frames)
      const plain = yield* imports.add(at("plain.ts"), () => Promise.resolve({ default: { duration: 400 } }))
      expect((yield* run("render", plain, ...SMALL)).said).toEqual([
        `effect-diagram: ${plain}: its default export is no Frames.Seekable: a length in ms (durationMs), and sample(ms), the scene then`
      ])
      const throws = yield* imports.add(at("throws.ts"), () => Promise.reject(new Error("Cannot find module 'x'")))
      expect((yield* run("render", throws, ...SMALL)).said).toEqual([
        `effect-diagram: ${throws}: cannot import it: Cannot find module 'x'`
      ])
    }))

  it.effect("--fps and --scale must be positive", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put } = yield* folder("cli-render-")
      const flow = yield* put("bad.mmd", FLOW)
      const failed = yield* run("render", flow, "--fps", "0")
      expect([failed.exit._tag, failed.said]).toEqual(["Failure", [
        "effect-diagram: 1 error, the first wrong-value at /: --fps must be a positive number"
      ]])
      expect((yield* run("render", flow, "--scale", "-1")).exit._tag).toBe("Failure")
      expect(yield* fs.exists(at("bad-frames"))).toBe(false)
    }))
})

layer(Layer.merge(noPng, environment(imports.importer)))("Cli render without a rasterizer", (it) => {
  it.effect("fails with NoRasterizer, one line naming the layers to provide, before it reads or writes anything", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-render-")
      const flow = yield* put("unrasterized.mmd", FLOW)
      for (const to of ["png", "rgba", "mp4"]) {
        const failed = yield* run("render", flow, "--to", to, ...SMALL)
        expect([failed.exit._tag, failed.printed, failed.said]).toEqual(["Failure", "", [
          "effect-diagram: no rasterizer to film frames with: provide Png.layerWasm, Png.layerWasmPool or Png.layerNative (a config's rasterizer slot holds one)"
        ]])
        const error = Exit.isFailure(failed.exit) ? Cause.squash(failed.exit.cause) : undefined
        expect(error).toMatchObject({ cause: { _tag: "RenderError", reason: { _tag: "NoRasterizer" } } })
      }
      // Not even a missing input is read first.
      const missing = yield* run("render", at("nowhere.mmd"), ...SMALL)
      expect(missing.said).toEqual([expect.stringContaining("no rasterizer to film frames with")])
      expect([
        yield* fs.exists(at("unrasterized-frames")),
        yield* fs.exists(at("unrasterized.mp4")),
        yield* staged
      ]).toEqual([false, false, []])
    }))
})

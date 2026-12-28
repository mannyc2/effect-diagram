/**
 * Cli's render: an animation's frames as PNG files in a folder, raw RGBA on stdout, or a video through ffmpeg. ffmpeg
 * is a fake spawner here: what it is asked to run, and the bytes piped into it, a W × H × 4 block a frame. Without a
 * rasterizer, which is optional, render fails before it reads anything. A story's JSON (`Story.SpecSchema`) is filmed
 * entry by entry (spec 05 §2.4: a film verb takes a story).
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Story from "@effect-diagram/core/Story"
import type * as Frames from "@effect-diagram/render/Frames"
import * as Video from "@effect-diagram/render/Video"
import * as Flowchart from "@effect-diagram/types/types/flowchart"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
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
import { answer, environment, folder, helpOf, modules, run, type Spawned, toJson, withFfmpeg } from "./cliHost.ts"
import { host, isPng, noPng, sizeOf } from "./host.ts"

const isScene = /*#__PURE__*/ Data.taggedEnum<Agent.DrawResult>().$is("Scene")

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
      const files = Array.sort(yield* fs.readDirectory(target), String.Order)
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

  it.effect("a video draws each frame once: the first, which gives the video its size, is not drawn again", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at } = yield* folder("cli-render-once-")
      const drawn = yield* Agent.draw({ diagram: FLOW, as: "scene" })
      if (!isScene(drawn)) return expect.fail("no scene")
      const sampled: Array<number> = []
      const seekable: Frames.Seekable = {
        durationMs: 400,
        sample: (time) => {
          sampled.push(time)
          return drawn.scene
        }
      }
      const anim = yield* imports.add(at("once.ts"), () => Promise.resolve({ default: seekable }))
      const collecting = Video.Encoder.of({
        encode: (frames, options) =>
          Effect.gen(function*() {
            const n = yield* Stream.runCount(frames)
            yield* fs.writeFileString(options.out, "a video")
            return { out: options.out, frames: n, bytes: 7, durationMs: 0 }
          }).pipe(Effect.orDie)
      })
      const { exit, printed } = yield* run("render", anim, "--to", "webm", ...SMALL).pipe(
        Effect.provideService(Video.Encoder, collecting)
      )
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      expect(answered.frames).toBeGreaterThan(1)
      expect(sampled).toEqual(Array.makeBy(answered.frames, (i) => (i * 1000) / 5))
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
})

layer(Layer.merge(host, environment(imports.importer)))("Cli render", (it) => {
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
        "effect-diagram: the video was not written: ffmpeg exited with 1: Unknown encoder 'libx264'; Conversion failed!"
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
      if (!isScene(drawn)) return expect.fail("no scene")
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

  it.effect("a story's JSON is filmed entry by entry: 1000 ms at 5 fps is 6 frames, the step's node in the last", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-render-story-")
      const base: Flowchart.Flowchart = {
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
        edges: [{ id: "e1", from: "a", to: "b" }]
      }
      // The base is shown at 0 ms and rests 400; "more" moves in by the default 200 ms and rests 400: 1000 ms in all.
      const story = Story.make(Flowchart.Flowchart, base, { hold: 400 }).pipe(
        Story.step("more", (m: Flowchart.Flowchart): Flowchart.Flowchart => ({
          ...m,
          nodes: [...m.nodes, { id: "c", label: "C" }],
          edges: [...m.edges, { id: "e2", from: "b", to: "c" }]
        }), { hold: 400 })
      )
      const file = yield* put("story.json", yield* toJson(Story.toSpec(story)))
      const { exit, printed } = yield* run("render", file, ...SMALL)
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      // Frames at 0, 200, … 1000 ms: six, the end itself the last.
      expect(answered).toMatchObject({ to: "png", frames: 6, fps: 5, wrote: at("story-frames") })
      const frames = yield* Effect.forEach(
        yield* fs.readDirectory(at("story-frames")),
        (name) => fs.readFile(at("story-frames", name)),
        { concurrency: 1 }
      )
      expect(Array.map(frames, isPng)).toEqual([true, true, true, true, true, true])
      // The base rests through 400 ms, so frames 1 to 3 are one picture; the last holds the step's node, so it differs.
      const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
        a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i])
      expect([same(frames[0], frames[1]), same(frames[1], frames[2]), same(frames[0], frames[5])]).toEqual([
        true,
        true,
        false
      ])
      // A key that a story does not have is said first, and the story is filmed as it was without it.
      const titled = yield* put("titled.json", yield* toJson({ ...Story.toSpec(story), title: "Growth" }))
      const { problems } = yield* answer((yield* run("render", titled, ...SMALL)).printed)
      expect(problems).toMatchObject([
        { code: "unknown-field", severity: "warning", at: "/title", message: "title is not a field" },
        ...answered.problems
      ])
      // A story of a type that is not served is refused at /type, and nothing is written.
      const other = yield* put("other.json", yield* toJson({ ...Story.toSpec(story), type: "nope" }))
      const refused = yield* run("render", other, ...SMALL)
      expect([refused.exit._tag, refused.said]).toEqual(["Failure", [
        `effect-diagram: ${other}: 1 error, the first wrong-value at /type: the story is of type "nope", which is not served`
      ]])
      expect(yield* fs.exists(at("other-frames"))).toBe(false)
      expect(yield* staged).toEqual([])
    }))

  it.effect("a story whose entries differ in size is filmed in one frame, the widest's width by the tallest's height", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-render-story-sizes-")
      // A one-letter node is drawn 38 by 40, 16 px in from the edges, 48 px from the next. Left to right (the
      // default), A → B is 16 + 38 + 48 + 38 + 16 = 156 wide and 16 + 40 + 16 = 72 tall, and A → B → C is 48 + 38
      // wider: 242 by 72. Top to bottom, A → B is 16 + 38 + 16 = 70 wide and 16 + 40 + 48 + 40 + 16 = 160 tall.
      const base: Flowchart.Flowchart = {
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
        edges: [{ id: "e1", from: "a", to: "b" }]
      }
      const tall: Flowchart.Flowchart = { ...base, layout: { direction: "TB" } }
      const story = Story.make(Flowchart.Flowchart, base, { hold: 400 }).pipe(
        Story.step("more", (m: Flowchart.Flowchart): Flowchart.Flowchart => ({
          ...m,
          nodes: [...m.nodes, { id: "c", label: "C" }],
          edges: [...m.edges, { id: "e2", from: "b", to: "c" }]
        }), { hold: 400 }),
        Story.layer("tall", tall, { hold: 400 })
      )
      const file = yield* put("story.json", yield* toJson(Story.toSpec(story)))
      // So the one frame is 242 by 160, the size of no entry. The base rests 400 ms, and "more" and "tall" each move
      // in by the default 200 ms and rest 400: 1600 ms, at 5 fps the nine frames at 0, 200, … 1600 ms.
      const spawned: Array<Spawned> = []
      const video = yield* run("render", file, "--to", "mp4", "--fps", "5").pipe(withFfmpeg(spawned))
      expect([video.exit._tag, video.said]).toEqual(["Success", []])
      expect(yield* answer(video.printed)).toMatchObject({ to: "mp4", frames: 9, width: 242, height: 160 })
      expect(spawned[0]?.args).toEqual(expect.arrayContaining(["-s", "242x160", "-r", "5"]))
      // Raw RGBA is 4 bytes a pixel: 242 × 160 × 4 × 9 frames.
      expect(spawned[0]?.bytes).toBe(1_393_920)
      // The PNG frames are that one size too, the 156 by 72 base's among them.
      const pictures = yield* run("render", file, "--fps", "5")
      expect(pictures.exit._tag).toBe("Success")
      const names = Array.sort(yield* fs.readDirectory(at("story-frames")), String.Order)
      const sizes = yield* Effect.forEach(names, (name) => Effect.map(fs.readFile(at("story-frames", name)), sizeOf), {
        concurrency: 1
      })
      expect(sizes).toEqual(Array.makeBy(9, () => [242, 160]))
      expect(yield* staged).toEqual([])
    }))

  it.effect("the root command's help names the bin's own flags: --watch, --devtools and --otlp", () =>
    Effect.gen(function*() {
      const description = (yield* helpOf())?.description ?? ""
      expect(Array.map(["--watch", "--devtools[=url]", "--otlp[=url]"], (flag) => String.includes(flag)(description)))
        .toEqual([true, true, true])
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
  it.effect("fails with no-rasterizer, one line naming the layers to provide, before it reads or writes anything", () =>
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
        expect(error).toMatchObject({ cause: { _tag: "CliFailure", code: "no-rasterizer" } })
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

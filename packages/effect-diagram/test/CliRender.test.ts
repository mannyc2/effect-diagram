/**
 * Cli's render: an animation's frames as PNG files in a folder, raw RGBA on stdout, or a video through ffmpeg. ffmpeg
 * is a fake spawner here: what it is asked to run, and the bytes piped into it, a W × H × 4 block a frame. Without a
 * rasterizer, which is optional, render fails before it reads anything.
 */
import { expect, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import type * as Frames from "effect-diagram/Frames"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Sink from "effect/Sink"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { environment, modules, run } from "./cliHost.ts"
import { host, isPng, noPng, sizeOf } from "./host.ts"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-render-"))
const at = (name: string, text?: string) => {
  const file = path.join(dir, name)
  if (text !== undefined) fs.writeFileSync(file, text)
  return file
}
/** The staging folders atomic writes leave behind: none, whether a write went through or not. */
const staged = () => fs.readdirSync(dir).filter((name) => name.startsWith(".effect-diagram-"))

/** A module for the command to import: on disk, and served by its URL. */
const imports = modules()
const module = (name: string, mod: () => Promise<unknown>) => imports.add(at(name), mod)

/** What a fake ffmpeg was asked to run, and the bytes piped into it. */
interface Spawned {
  readonly command: string
  readonly args: ReadonlyArray<string>
  bytes: number
}

/** ffmpeg as a fake: it counts what it is piped, then exits with `code`, writing its output file only on a 0. */
const ffmpeg = (spawned: Array<Spawned>, code = 0, stderr = "") =>
  ChildProcessSpawner.make((command) =>
    Effect.sync(() => {
      const args = command._tag === "StandardCommand" ? command.args.map(String) : []
      const call: Spawned = { command: command._tag === "StandardCommand" ? command.command : "", args, bytes: 0 }
      spawned.push(call)
      const exited = Effect.sync(() => {
        if (code === 0) fs.writeFileSync(args.at(-1) ?? "", "a video")
        return ChildProcessSpawner.ExitCode(code)
      })
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: exited,
        exitStatus: Effect.map(exited, (c) => ({ _tag: "Exited", code: c }) as const),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        stdin: Sink.forEach((chunk: Uint8Array) => Effect.sync(() => void (call.bytes += chunk.length))),
        stdout: Stream.empty,
        stderr: Stream.encodeText(Stream.make(stderr)),
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void)
      })
    })
  )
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
      const flow = at("flow.mmd", FLOW)
      const target = at("flow-frames")
      const { exit, printed } = yield* run("render", flow, ...SMALL)
      expect(exit._tag).toBe("Success")
      const answer = JSON.parse(printed)
      expect(answer).toEqual({
        problems: [],
        to: "png",
        frames: expect.any(Number),
        width: expect.any(Number),
        height: expect.any(Number),
        fps: 5,
        wrote: target
      })
      const files = fs.readdirSync(target)
      expect(files).toEqual(
        Array.from({ length: answer.frames }, (_, i) => `frame-${String(i + 1).padStart(6, "0")}.png`)
      )
      for (const file of files) {
        const png = new Uint8Array(fs.readFileSync(path.join(target, file)))
        expect([isPng(png), sizeOf(png)]).toEqual([true, [answer.width, answer.height]])
      }
      // A folder of its own frames is replaced whole, and keeps its mode.
      fs.chmodSync(target, 0o700)
      const again = yield* run("render", flow, "--fps", "10", "--scale", "0.25")
      expect(again.exit._tag).toBe("Success")
      expect(fs.readdirSync(target).length).toBe(JSON.parse(again.printed).frames)
      expect(fs.statSync(target).mode & 0o777).toBe(0o700)
      // A folder holding anything else, or a file, is not render's to replace.
      fs.writeFileSync(path.join(target, "notes.txt"), "mine")
      expect((yield* run("render", flow, ...SMALL)).said).toEqual([
        `effect-diagram: ${target} holds notes.txt: render replaces only a folder of its own frames`
      ])
      expect(fs.readFileSync(path.join(target, "notes.txt"), "utf8")).toBe("mine")
      const file = at("frames.txt", "mine")
      expect((yield* run("render", flow, ...SMALL, "--out", file)).said).toEqual([
        `effect-diagram: ${file} is a file, and PNG frames go into a folder`
      ])
      expect(staged()).toEqual([])
    }))

  it.effect("a video is piped through ffmpeg: its arguments, and W × H × 4 bytes a frame", () =>
    Effect.gen(function*() {
      const flow = at("video.mmd", FLOW)
      const spawned: Array<Spawned> = []
      const { exit, printed } = yield* run("render", flow, "--to", "mp4", ...SMALL).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, ffmpeg(spawned))
      )
      expect(exit._tag).toBe("Success")
      const answer = JSON.parse(printed)
      expect(answer).toMatchObject({ problems: [], to: "mp4", fps: 5, wrote: at("video.mp4") })
      expect(spawned).toEqual([{
        command: "ffmpeg",
        args: [
          ...["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba"],
          ...["-s", `${answer.width}x${answer.height}`, "-r", "5", "-i", "pipe:0"],
          ...["-f", "mp4", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p"],
          ...["-movflags", "+faststart", "-y", expect.stringMatching(/\/\.effect-diagram-[^/]+\/video\.mp4$/)]
        ],
        bytes: answer.width * answer.height * 4 * answer.frames
      }])
      expect(fs.readFileSync(at("video.mp4"), "utf8")).toBe("a video")
      // webm and mov keep the alpha channel.
      for (const [to, codec] of [["webm", "libvpx-vp9"], ["mov", "prores_ks"]] as const) {
        const more: Array<Spawned> = []
        const out = at(`out.${to}`)
        const made = yield* run("render", flow, "--to", to, "--out", out, ...SMALL).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, ffmpeg(more))
        )
        expect([made.exit._tag, JSON.parse(made.printed).wrote]).toEqual(["Success", out])
        expect(more[0]?.args).toEqual(expect.arrayContaining(["-f", to, "-c:v", codec]))
      }
      expect(staged()).toEqual([])
    }))

  it.effect("no ffmpeg, or a failing one, is one line, and nothing is written", () =>
    Effect.gen(function*() {
      const flow = at("broken.mmd", FLOW)
      const missing = yield* run("render", flow, "--to", "webm", ...SMALL).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, absent)
      )
      expect([missing.exit._tag, missing.printed, missing.said]).toEqual(["Failure", "", [
        "effect-diagram: ffmpeg is not on PATH: install ffmpeg, or write PNG frames with --to png"
      ]])
      const failing = ffmpeg([], 1, "Unknown encoder 'libx264'\nConversion failed!\n")
      const failed = yield* run("render", flow, "--to", "mp4", ...SMALL).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, failing)
      )
      expect(failed.said).toEqual([
        "effect-diagram: ffmpeg exited with code 1: Unknown encoder 'libx264'; Conversion failed!"
      ])
      expect([fs.existsSync(at("broken.mp4")), fs.existsSync(at("broken.webm")), staged()]).toEqual([false, false, []])
    }))

  it.effect("raw RGBA goes to stdout for a pipe, the answer to stderr; never to a terminal", () =>
    Effect.gen(function*() {
      const flow = at("raw.mmd", FLOW)
      const count = { bytes: 0 }
      const piped = yield* run("render", flow, "--to", "rgba", ...SMALL).pipe(
        Effect.provideService(Stdio.Stdio, counting(false, count))
      )
      expect([piped.exit._tag, piped.printed]).toEqual(["Success", ""])
      const answer = JSON.parse(piped.said.join("\n"))
      expect(answer).toMatchObject({ problems: [], to: "rgba", fps: 5 })
      expect(count.bytes).toBe(answer.width * answer.height * 4 * answer.frames)
      const terminal = yield* run("render", flow, "--to", "rgba", ...SMALL).pipe(
        Effect.provideService(Stdio.Stdio, counting(true, { bytes: 0 }))
      )
      expect([terminal.exit._tag, terminal.said]).toEqual(["Failure", [
        "effect-diagram: --to rgba writes raw frames for a pipe, and stdout is a terminal: pipe it into a program, or use --to png"
      ]])
    }))

  it.effect("a module's default export is filmed when it is a Frames.Seekable", () =>
    Effect.gen(function*() {
      const drawn = yield* Agent.draw({ diagram: FLOW, as: "scene" })
      if (drawn._tag !== "Scene") return expect.fail("no scene")
      const seekable: Frames.Seekable = { duration: 400, at: () => drawn.scene }
      const anim = module("anim.ts", () => Promise.resolve({ default: seekable }))
      const filmed = yield* run("render", anim, ...SMALL)
      expect(filmed.exit._tag).toBe("Success")
      const answer = JSON.parse(filmed.printed)
      expect(answer).toMatchObject({ problems: [], to: "png", wrote: at("anim-frames") })
      expect(fs.readdirSync(at("anim-frames")).length).toBe(answer.frames)
      const plain = module("plain.ts", () => Promise.resolve({ default: { duration: 400 } }))
      expect((yield* run("render", plain, ...SMALL)).said).toEqual([
        `effect-diagram: ${plain}: its default export is no Frames.Seekable: a duration in ms, and at(time), the scene then`
      ])
      const throws = module("throws.ts", () => Promise.reject(new Error("Cannot find module 'x'")))
      expect((yield* run("render", throws, ...SMALL)).said).toEqual([
        `effect-diagram: ${throws}: cannot import it: Cannot find module 'x'`
      ])
    }))

  it.effect("--fps and --scale must be positive", () =>
    Effect.gen(function*() {
      const flow = at("bad.mmd", FLOW)
      const failed = yield* run("render", flow, "--fps", "0")
      expect([failed.exit._tag, failed.said]).toEqual(["Failure", [
        "effect-diagram: 1 error, the first wrong-value at /: --fps must be a positive number"
      ]])
      expect((yield* run("render", flow, "--scale", "-1")).exit._tag).toBe("Failure")
      expect(fs.existsSync(at("bad-frames"))).toBe(false)
    }))
})

layer(Layer.merge(noPng, environment(imports.importer)))("Cli render without a rasterizer", (it) => {
  it.effect("fails with NoRasterizer, one line naming the layers to provide, before it reads or writes anything", () =>
    Effect.gen(function*() {
      const flow = at("unrasterized.mmd", FLOW)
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
      expect([fs.existsSync(at("unrasterized-frames")), fs.existsSync(at("unrasterized.mp4")), staged()]).toEqual([
        false,
        false,
        []
      ])
    }))
})

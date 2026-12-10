/**
 * `effect-diagram render`: an animation filmed with `Frames.stream`. The animation is a diagram file's build (its
 * drawing revealed part by part, `Motion.build`), or a `.ts`/`.js` module whose default export is a `Frames.Seekable`,
 * imported through the host's `ConfigImport`. The frames go:
 * - `--to png`, the default: numbered PNG files in a folder, written whole or not at all;
 * - `--to rgba`: raw RGBA on stdout for the user's own pipe, never to a terminal; the answer then goes to stderr;
 * - `--to mp4|webm|mov`: through ffmpeg, found on PATH and never a dependency, with the codec arguments probing chose.
 *
 * Every frame goes through a rasterizer, which render finds with `Effect.serviceOption` (PAT-03) and hands to the
 * frames: without one, it fails at once (`NoRasterizer`), so the command asks its host for none.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Sink from "effect/Sink"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import {
  ConfigImport,
  EncoderFailed,
  messageOf,
  NoEncoder,
  NoFrames,
  NoRasterizer,
  NotAnimation,
  OutTaken,
  RenderError,
  ToTerminal
} from "./cliTypes.ts"
import { beside, pretty, readDiagram, writeAtomic } from "./files.ts"
import { invalid, refuse, sayAt, wrongValue } from "./said.ts"

const TO = ["png", "rgba", "mp4", "webm", "mov"] as const
type Video = "mp4" | "webm" | "mov"

/** Each container's muxer and codec, as probing found them. */
const CODECS: Readonly<Record<Video, ReadonlyArray<string>>> = {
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
  mov: ["-f", "mov", "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le"]
}

/** The frames of an animation, as `Frames.stream` films them through the rasterizer render found. */
type Film = Stream.Stream<Frames.Still, Png.PngError | Text.FontError, Text.Fonts>

/** What the frames came to: how many, and their size in device pixels. */
interface Shape {
  readonly frames: number
  readonly width: number
  readonly height: number
}
const counted = (shape: Ref.Ref<Shape>) => (still: Frames.Still) =>
  Ref.update(shape, (s) => ({ frames: s.frames + 1, width: still.width, height: still.height }))

/** A frame's file: `frame-000001.png` for the first. */
const FRAME = /^frame-\d{6}\.png$/
const frameName = (index: number): string => `frame-${String.padStart(globalThis.String(index + 1), 6, "0")}.png`

/** A module's problems: none, since it is no diagram. */
const NONE: ReadonlyArray<Problem.Problem> = []

/** A module: its default export is filmed, not read as a diagram. */
const MODULE = /\.[cm]?[jt]s$/i

/** Whether a value can be filmed: a duration, and the scene at any time in it. */
const isSeekable = (u: unknown): u is Frames.Seekable =>
  Predicate.hasProperty(u, "duration") && Predicate.isNumber(u.duration) && Predicate.hasProperty(u, "at") &&
  Predicate.isFunction(u.at)

/** A module's default export, imported through the host's `ConfigImport`. */
const fromModule = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const [path, importer] = [yield* Path.Path, yield* ConfigImport]
  const fail = (why: string) => new RenderError({ reason: new NotAnimation({ file, why }) })
  const url = yield* Effect.mapError(path.toFileUrl(path.resolve(file)), (e) => fail(e.message))
  const mod = yield* Effect.tryPromise({
    try: () => importer(url.href),
    catch: (e) => fail(`cannot import it: ${messageOf(e)}`)
  })
  const timeline = Predicate.hasProperty(mod, "default") ? mod.default : undefined
  if (!isSeekable(timeline)) {
    return yield* fail("its default export is no Frames.Seekable: a duration in ms, and at(time), the scene then")
  }
  return { timeline, problems: NONE }
})

/** A diagram file's build: its drawing, revealed part by part. */
const fromDiagram = /*#__PURE__*/ Effect.fnUntraced(function*(file: string, type: string | undefined) {
  const read = yield* readDiagram(file, type)
  const drawn = yield* Agent.draw({ diagram: read.input, as: "scene" })
  if (drawn._tag !== "Scene") {
    yield* refuse(drawn.problems)
    return yield* invalid([wrongValue("nothing was drawn")])
  }
  return { timeline: Motion.build(drawn.scene), problems: drawn.problems }
})

/** The folder frames may go into: none there yet, or one of render's own frames, which it replaces. */
const vacant = /*#__PURE__*/ Effect.fnUntraced(function*(target: string) {
  const fs = yield* FileSystem.FileSystem
  const info = yield* fs.stat(target).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone)
  )
  if (Option.isNone(info)) return
  const taken = (why: string) => new RenderError({ reason: new OutTaken({ path: target, why }) })
  if (info.value.type !== "Directory") return yield* taken("is a file, and PNG frames go into a folder")
  const other = Array.findFirst(yield* fs.readDirectory(target), (name) => !FRAME.test(name))
  if (Option.isSome(other)) return yield* taken(`holds ${other.value}: render replaces only a folder of its own frames`)
})

/** PNG frames into a folder, written whole or not at all. */
const toFolder = /*#__PURE__*/ Effect.fnUntraced(function*(frames: Film, target: string) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  yield* vacant(target)
  const shape = yield* Ref.make<Shape>({ frames: 0, width: 0, height: 0 })
  const write = (folder: string) =>
    Effect.andThen(
      fs.makeDirectory(folder),
      Stream.runForEach(frames, (still) =>
        Effect.andThen(fs.writeFile(path.join(folder, frameName(still.index)), still.data), counted(shape)(still)))
    )
  yield* writeAtomic(target, write, true)
  return yield* Ref.get(shape)
})

/** Raw RGBA on stdout, for the user's own pipe: never to a terminal. */
const toStdout = /*#__PURE__*/ Effect.fnUntraced(function*(frames: Film) {
  const stdio = yield* Stdio.Stdio
  if (yield* stdio.stdoutIsTerminal) return yield* new RenderError({ reason: new ToTerminal() })
  const shape = yield* Ref.make<Shape>({ frames: 0, width: 0, height: 0 })
  yield* Stream.run(Stream.map(Stream.tap(frames, counted(shape)), (s) => s.data), stdio.stdout())
  return yield* Ref.get(shape)
})

/**
 * ffmpeg reads the raw frames on stdin and writes `staged`. Its stderr is drained as it runs. When our write fails
 * because ffmpeg stopped reading, its exit code and stderr say why, so they are read before the write's failure; a
 * frame that failed is the failure, and ffmpeg ends with the scope.
 */
const encode = /*#__PURE__*/ Effect.fnUntraced(function*(
  bytes: Stream.Stream<Uint8Array, Png.PngError | Text.FontError, Text.Fonts>,
  staged: string,
  o: { readonly width: number; readonly height: number; readonly fps: number; readonly to: Video }
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const args = [
    ...["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba"],
    ...["-s", `${o.width}x${o.height}`, "-r", `${o.fps}`, "-i", "pipe:0", ...CODECS[o.to], "-y", staged]
  ]
  const ffmpeg = yield* spawner.spawn(
    ChildProcess.make("ffmpeg", args, { stdin: "pipe", stdout: "ignore", stderr: "pipe" })
  ).pipe(
    Effect.catchReason(
      "PlatformError",
      "NotFound",
      () => Effect.fail(new RenderError({ reason: new NoEncoder({ program: "ffmpeg" }) }))
    )
  )
  const said = yield* Effect.forkScoped(Stream.mkString(Stream.decodeText(ffmpeg.stderr)))
  const wrote = yield* Effect.result(Stream.run(bytes, ffmpeg.stdin))
  if (Result.isFailure(wrote) && !PlatformError.isPlatformError(wrote.failure)) return yield* wrote.failure
  const code = yield* ffmpeg.exitCode
  if (code !== 0) {
    const stderr = yield* Fiber.join(said)
    return yield* new RenderError({ reason: new EncoderFailed({ program: "ffmpeg", code, stderr }) })
  }
  if (Result.isFailure(wrote)) return yield* wrote.failure
}, Effect.scoped)

/** A video through ffmpeg: the first frame gives its size, then every frame is piped in. */
const toVideo = /*#__PURE__*/ Effect.fnUntraced(function*(frames: Film, target: string, to: Video, fps: number) {
  const [first, rest] = yield* Stream.peel(frames, Sink.head<Frames.Still>())
  if (Option.isNone(first)) return yield* new RenderError({ reason: new NoFrames() })
  const shape = yield* Ref.make<Shape>({ frames: 0, width: 0, height: 0 })
  const all = Stream.make(first.value).pipe(Stream.concat(rest), Stream.tap(counted(shape)))
  const size = { width: first.value.width, height: first.value.height, fps, to }
  yield* writeAtomic(target, (staged) => encode(Stream.map(all, (s) => s.data), staged, size))
  return yield* Ref.get(shape)
}, Effect.scoped)

const positive = (n: number): boolean => Number.isFinite(n) && n > 0

/** `render`: an animation's frames as PNG files, raw RGBA or a video, with the answer as JSON. */
export const command = () =>
  Command.make(
    "render",
    {
      input: Argument.withDescription(
        Argument.String("input"),
        "A diagram file, or a .ts or .js module whose default export is a Frames.Seekable"
      ),
      to: Flag.withDefault(
        Flag.withDescription(
          Flag.Literals("to", TO),
          "PNG frames in a folder, raw RGBA on stdout, or a video (ffmpeg)"
        ),
        "png"
      ),
      out: Flag.optional(
        Flag.withDescription(
          Flag.String("out"),
          "Where to write (by default beside the input: a.mmd to a-frames, a.mp4)"
        )
      ),
      fps: Flag.withDefault(Flag.withDescription(Flag.Finite("fps"), "Frames a second"), 30),
      scale: Flag.withDefault(Flag.withDescription(Flag.Finite("scale"), "Device pixels per CSS pixel"), 1),
      background: Flag.optional(
        Flag.withDescription(
          Flag.String("background"),
          "What shows behind the marks: a colour, canvas or transparent (the default, but canvas for mp4)"
        )
      ),
      type: Flag.optional(Flag.withDescription(Flag.String("type"), "A JSON model's type, when it names none"))
    },
    Effect.fn("effect-diagram/Cli/render")(function*({ input, to, out, fps, scale, background, type }) {
      if (!positive(fps)) return yield* invalid([wrongValue("--fps must be a positive number")])
      if (!positive(scale)) return yield* invalid([wrongValue("--scale must be a positive number")])
      const rasterizer = yield* Effect.serviceOption(Png.Rasterizer)
      if (Option.isNone(rasterizer)) return yield* new RenderError({ reason: new NoRasterizer() })
      const path = yield* Path.Path
      const { timeline, problems } = MODULE.test(input)
        ? yield* sayAt(input)(fromModule(input))
        : yield* sayAt(input)(fromDiagram(input, Option.getOrUndefined(type)))
      // mp4 holds no alpha: a transparent canvas would come out black.
      const behind = Option.getOrElse(background, () => (to === "mp4" ? "canvas" : "transparent"))
      const frames = Stream.provideService(
        Frames.stream(timeline, { fps, scale, format: to === "png" ? "png" : "rgba", background: behind }),
        Png.Rasterizer,
        rasterizer.value
      )
      const answer = (shape: Shape, wrote: string | undefined) => pretty({ problems, to, ...shape, fps, wrote })
      if (to === "rgba") return yield* Console.error(yield* answer(yield* toStdout(frames), undefined))
      const { dir, name } = path.parse(input)
      const target = Option.getOrElse(
        out,
        () => (to === "png" ? path.join(dir, `${name}-frames`) : beside(path, input, `.${to}`))
      )
      const shape = to === "png" ? yield* toFolder(frames, target) : yield* toVideo(frames, target, to, fps)
      yield* Console.log(yield* answer(shape, target))
    }, sayAt(undefined))
  ).pipe(
    Command.withDescription(
      "Films a diagram's build, or a module's animation: PNG frames, raw RGBA on stdout, or a video through ffmpeg."
    )
  )

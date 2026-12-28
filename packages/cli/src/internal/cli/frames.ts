/**
 * What `render` and `film` share: a module's default export, imported through the host's `ConfigImport`, how frames are
 * drawn, and where they go once filmed:
 * - numbered files in a folder (PNG, or `film`'s SVG), written whole or not at all;
 * - raw RGBA on stdout for the user's own pipe, never to a terminal, the answer then on stderr;
 * - a video through the host's `Video.Encoder`, else ffmpeg on PATH (`Video.makeFfmpeg`).
 */
import type * as Frames from "@effect-diagram/render/Frames"
import * as Video from "@effect-diagram/render/Video"
import type * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Ref from "effect/Ref"
import * as Sink from "effect/Sink"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { type CliFailure, failure, importFile } from "./cliTypes.ts"
import { beside, writeAtomic } from "./files.ts"

/** Where frames go: files in a folder (`png`, `svg`), raw RGBA on stdout (`rgba`), or a video. */
export const TO = ["png", "svg", "rgba", "mp4", "webm", "mov"] as const
export type To = typeof TO[number]

/** What the frames came to: how many, and their size in device pixels. */
export interface Shape {
  readonly frames: number
  readonly width: number
  readonly height: number
}
/** No frames filmed. */
export const NOTHING: Shape = { frames: 0, width: 0, height: 0 }

/** A frame's file: `frame-000001.png` for the first. */
const FRAME = /^frame-\d{6}\.(?:png|svg)$/

/** A module: its default export is filmed, not read as a diagram or a film's JSON. */
export const MODULE = /\.[cm]?[jt]s$/i

/** A module's default export, imported through the host's `ConfigImport`. */
export const defaultExport = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const mod = yield* importFile(file, "not-animation")
  return Predicate.hasProperty(mod, "default") ? mod.default : undefined
})

/** A module that holds nothing the command films, and why. */
export const notAnimation = (file: string, why: string): CliFailure => failure("not-animation", `${file}: ${why}`)

/** The folder frames may go into: none there yet, or one of the command's own frames, which it replaces. */
const vacant = /*#__PURE__*/ Effect.fnUntraced(function*(target: string, ext: "png" | "svg", command: string) {
  const fs = yield* FileSystem.FileSystem
  const info = yield* fs.stat(target).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone)
  )
  if (Option.isNone(info)) return
  const taken = (why: string) => failure("out-taken", `${target} ${why}`)
  if (info.value.type !== "Directory") {
    return yield* taken(`is a file, and ${String.toUpperCase(ext)} frames go into a folder`)
  }
  const other = Array.findFirst(yield* fs.readDirectory(target), (name) => !FRAME.test(name))
  if (Option.isSome(other)) {
    return yield* taken(`holds ${other.value}: ${command} replaces only a folder of its own frames`)
  }
})

/** Frames as files in a folder, written whole or not at all. */
const toFolder = /*#__PURE__*/ Effect.fnUntraced(function*<E, R>(
  frames: Stream.Stream<Frames.Frame, E, R>,
  target: string,
  ext: "png" | "svg",
  command: string
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* vacant(target, ext, command)
  const name = (index: number) => `frame-${String.padStart(globalThis.String(index + 1), 6, "0")}.${ext}`
  const write = (folder: string) =>
    Effect.andThen(
      fs.makeDirectory(folder),
      Stream.runForEach(frames, (frame) => fs.writeFile(path.join(folder, name(frame.index)), frame.data))
    )
  yield* writeAtomic(target, write, true)
})

/** Raw RGBA on stdout, for the user's own pipe: never to a terminal. */
const toStdout = /*#__PURE__*/ Effect.fnUntraced(function*<E, R>(frames: Stream.Stream<Frames.Frame, E, R>) {
  const stdio = yield* Stdio.Stdio
  if (yield* stdio.stdoutIsTerminal) {
    return yield* failure(
      "to-terminal",
      "--to rgba writes raw frames for a pipe, and stdout is a terminal: pipe it into a program, or use --to png"
    )
  }
  yield* Stream.run(Stream.map(frames, (frame) => frame.data), stdio.stdout())
})

/** Why the host's encoder wrote no video: ffmpeg not there is said as such. */
const videoFailed = (e: Video.VideoError): CliFailure =>
  PlatformError.isPlatformError(e.cause) && Predicate.isTagged(e.cause.reason, "NotFound")
    ? failure("no-encoder", "ffmpeg is not on PATH: install ffmpeg, or write PNG frames with --to png", e)
    : failure("video-failed", `the video was not written: ${e.reason}`, e)

/**
 * A video: the first frame gives its size, then every frame goes to the host's `Video.Encoder` (the bin's is ffmpeg),
 * else to ffmpeg on PATH (`Video.makeFfmpeg`), at `fps`. The first frame is drawn once: the encoder's first run of
 * the frames goes on from it. An encoder may run them again from the first (an `ExecutionPlan` falling back), which
 * draws them all again.
 */
const toVideo = /*#__PURE__*/ Effect.fnUntraced(function*<E, R>(
  frames: Stream.Stream<Frames.Frame, E, R>,
  target: string,
  format: Video.Format,
  fps: Units.Fps
) {
  const [first, rest] = yield* Stream.peel(frames, Sink.head())
  if (Option.isNone(first)) return yield* failure("no-frames", "the animation has no frames")
  const { height, width } = first.value
  const fresh = yield* Ref.make(true)
  const again = Stream.unwrap(
    Effect.map(Ref.getAndSet(fresh, false), (isFirst) => (isFirst ? Stream.prepend(rest, [first.value]) : frames))
  )
  const encoder = yield* Option.match(yield* Effect.serviceOption(Video.Encoder), {
    onNone: () => Video.makeFfmpeg(),
    onSome: Effect.succeed
  })
  yield* writeAtomic(target, (out) =>
    Video.encode(again, { format, fps, width, height, out }).pipe(
      Effect.catchIf(
        (e): e is Video.VideoError => Predicate.isTagged(e, "VideoError"),
        (e) => Effect.fail(videoFailed(e))
      ),
      Effect.asVoid,
      Effect.provideService(Video.Encoder, encoder)
    ))
}, Effect.scoped)

/** No rasterizer is provided, and the frames asked for need one. */
export const noRasterizer = (): CliFailure =>
  failure(
    "no-rasterizer",
    "no rasterizer to film frames with: provide Png.layerWasm, Png.layerWasmPool or Png.layerNative " +
      "(a config's rasterizer slot holds one)"
  )

/** Whether a flag's number can be a rate or a scale: finite, and above 0. */
export const positive = (n: number): boolean => Number.isFinite(n) && n > 0

/** The flags that say how frames are drawn. */
export const drawingFlags = () => ({
  scale: Flag.withDefault(Flag.withDescription(Flag.Finite("scale"), "Device pixels per CSS pixel"), 1),
  background: Flag.optional(
    Flag.withDescription(
      Flag.String("background"),
      "What shows behind the marks: a colour, canvas or transparent (the default, but canvas for mp4)"
    )
  )
})

/** How frames are drawn for where they go: as PNG for a folder, as raw pixels for a pipe or an encoder. */
export const drawnFor = (to: To, scale: number, background: Option.Option<string>): Frames.Options => ({
  scale,
  format: to === "png" ? "png" : "rgba",
  // An mp4 holds no alpha: what is transparent would come out black in it.
  background: Option.getOrElse(background, () => (to === "mp4" ? "canvas" : "transparent"))
})

/** Where the frames go, and what the command is called in what it says about a folder it won't replace. */
export interface Delivery {
  /** The file the frames were filmed from: they go beside it unless `out` says where. */
  readonly input: string
  readonly to: To
  readonly out: Option.Option<string>
  readonly fps: Units.Fps
  readonly command: string
}

/**
 * Frames sent where `to` says, and what they came to: raw RGBA on stdout, files into a folder (by default beside the
 * input: `a.mmd` to `a-frames`), or a video (`a.mp4`); `wrote` names the folder or the video.
 */
export const deliver = /*#__PURE__*/ Effect.fnUntraced(function*<E, R>(
  all: Stream.Stream<Frames.Frame, E, R>,
  o: Delivery
) {
  const { fps, input, to } = o
  const shape = yield* Ref.make(NOTHING)
  // Counted afresh each time the frames are run: an encoder may run them again.
  const frames = all.pipe(
    Stream.onStart(Ref.set(shape, NOTHING)),
    Stream.tap(({ height, width }) => Ref.update(shape, (s) => ({ frames: s.frames + 1, width, height })))
  )
  if (to === "rgba") {
    yield* toStdout(frames)
    return { shape: yield* Ref.get(shape), wrote: undefined }
  }
  const path = yield* Path.Path
  if (to === "png" || to === "svg") {
    const { dir, name } = path.parse(input)
    const wrote = Option.getOrElse(o.out, () => path.join(dir, `${name}-frames`))
    yield* toFolder(frames, wrote, to, o.command)
    return { shape: yield* Ref.get(shape), wrote }
  }
  const wrote = Option.getOrElse(o.out, () => beside(path, input, `.${to}`))
  yield* toVideo(frames, wrote, to, fps)
  return { shape: yield* Ref.get(shape), wrote }
})

/** The answer, on stdout; on stderr when stdout carried the frames. */
export const say = (to: To, answer: string): Effect.Effect<void> =>
  to === "rgba" ? Console.error(answer) : Console.log(answer)

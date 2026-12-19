/**
 * What `render` and `film` share: a module's default export, imported through the host's `ConfigImport`, and where
 * the frames go once filmed:
 * - numbered files in a folder (PNG, or `film`'s SVG), written whole or not at all;
 * - raw RGBA on stdout for the user's own pipe, never to a terminal, the answer then on stderr;
 * - a video through the host's `Video.Encoder`, else ffmpeg on PATH (`Video.makeFfmpeg`).
 */
import type * as Frames from "@effect-diagram/render/Frames"
import * as VideoModule from "@effect-diagram/render/Video"
import type * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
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
import {
  ConfigImport,
  messageOf,
  NoEncoder,
  NoFrames,
  NotAnimation,
  OutTaken,
  RenderError,
  ToTerminal,
  VideoFailed
} from "./cliTypes.ts"
import { beside, writeAtomic } from "./files.ts"

/** The videos the command writes. */
export type Video = "mp4" | "webm" | "mov"

/** Where frames go: files in a folder (`png`, `svg`), raw RGBA on stdout (`rgba`), or a video. */
export type To = "png" | "svg" | "rgba" | Video

/** A frame as it goes out: its place, its size in device pixels, and its bytes. */
export interface Picture {
  readonly index: number
  readonly width: number
  readonly height: number
  readonly data: Uint8Array
}

/** What the frames came to: how many, and their size in device pixels. */
export interface Shape {
  readonly frames: number
  readonly width: number
  readonly height: number
}
const counted = (shape: Ref.Ref<Shape>) => (picture: Picture) =>
  Ref.update(shape, (s) => ({ frames: s.frames + 1, width: picture.width, height: picture.height }))

/** A frame's file: `frame-000001.png` for the first. */
const FRAME = /^frame-\d{6}\.(?:png|svg)$/
const frameName = (index: number, ext: "png" | "svg"): string =>
  `frame-${String.padStart(globalThis.String(index + 1), 6, "0")}.${ext}`

/** A module: its default export is filmed, not read as a diagram or a film's JSON. */
export const MODULE = /\.[cm]?[jt]s$/i

/** A module's default export, imported through the host's `ConfigImport`: `NotAnimation` when it does not import. */
export const defaultExport = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const path = yield* Path.Path
  const importer = yield* ConfigImport
  const url = yield* Effect.mapError(path.toFileUrl(path.resolve(file)), (e) => notAnimation(file, e.message))
  const mod = yield* Effect.tryPromise({
    try: () => importer(url.href),
    catch: (e) => notAnimation(file, `cannot import it: ${messageOf(e)}`)
  })
  return Predicate.hasProperty(mod, "default") ? mod.default : undefined
})

/** A module that holds nothing the command films, and why. */
export const notAnimation = (file: string, why: string): RenderError =>
  new RenderError({ reason: new NotAnimation({ file, why }) })

/** The folder frames may go into: none there yet, or one of the command's own frames, which it replaces. */
const vacant = /*#__PURE__*/ Effect.fnUntraced(function*(target: string, ext: "png" | "svg", command: string) {
  const fs = yield* FileSystem.FileSystem
  const info = yield* fs.stat(target).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone)
  )
  if (Option.isNone(info)) return
  const taken = (why: string) => new RenderError({ reason: new OutTaken({ path: target, why }) })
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
  frames: Stream.Stream<Picture, E, R>,
  target: string,
  ext: "png" | "svg",
  command: string
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* vacant(target, ext, command)
  const shape = yield* Ref.make<Shape>({ frames: 0, width: 0, height: 0 })
  const write = (folder: string) =>
    Effect.andThen(
      fs.makeDirectory(folder),
      Stream.runForEach(frames, (picture) =>
        Effect.andThen(
          fs.writeFile(path.join(folder, frameName(picture.index, ext)), picture.data),
          counted(shape)(picture)
        ))
    )
  yield* writeAtomic(target, write, true)
  return yield* Ref.get(shape)
})

/** Raw RGBA on stdout, for the user's own pipe: never to a terminal. */
const toStdout = /*#__PURE__*/ Effect.fnUntraced(function*<E, R>(frames: Stream.Stream<Picture, E, R>) {
  const stdio = yield* Stdio.Stdio
  if (yield* stdio.stdoutIsTerminal) return yield* new RenderError({ reason: new ToTerminal() })
  const shape = yield* Ref.make<Shape>({ frames: 0, width: 0, height: 0 })
  yield* Stream.run(Stream.map(Stream.tap(frames, counted(shape)), (s) => s.data), stdio.stdout())
  return yield* Ref.get(shape)
})

/** A rate as ffmpeg reads it (`30`, `30000/1001`) as `Units.Fps`. */
const fpsOf = (rate: string): Units.Fps => {
  const [num, den] = Array.map(String.split(rate, "/"), (n) => globalThis.Number(n))
  return den === undefined ? (num ?? 0) : [num ?? 0, den]
}

/** Whether the system found nothing at a path: a program not on PATH. */
const isNotFound = /*#__PURE__*/ Predicate.isTagged("NotFound")

/** Why the host's encoder wrote no video: ffmpeg not there is `NoEncoder`, as the command's own run says it. */
const videoFailed = (e: VideoModule.VideoError): RenderError =>
  new RenderError({
    reason: PlatformError.isPlatformError(e.cause) && isNotFound(e.cause.reason)
      ? new NoEncoder({ program: "ffmpeg" })
      : new VideoFailed({ reason: e.reason })
  })

/**
 * The frames through the host's `Video.Encoder`, written to `staged`: each picture a `Frames.Frame` at its time, given
 * back once written (it holds a buffer of its own, so giving it back is nothing).
 */
const throughEncoder = <E, R>(
  pictures: Stream.Stream<Picture, E, R>,
  staged: string,
  o: { readonly width: number; readonly height: number; readonly rate: string; readonly to: Video }
) => {
  const fps = fpsOf(o.rate)
  const frames = Stream.map(pictures, (p): Frames.Frame => ({
    index: p.index,
    timeMs: VideoModule.durationOf(p.index, fps),
    width: p.width,
    height: p.height,
    data: p.data,
    repeat: false,
    release: Effect.void
  }))
  return VideoModule.encode(frames, { format: o.to, fps, width: o.width, height: o.height, out: staged }).pipe(
    Effect.catchIf(
      (e): e is VideoModule.VideoError => Predicate.isTagged(e, "VideoError"),
      (e) => Effect.fail(videoFailed(e))
    ),
    Effect.asVoid
  )
}

/**
 * A video: the first frame gives its size, then every frame goes to the host's `Video.Encoder` (the bin's is ffmpeg),
 * else to ffmpeg on PATH (`Video.makeFfmpeg`), at `rate` (`30000/1001`). The first frame is drawn once: the
 * encoder's first run of the frames goes on from it. An encoder may run them again from the first (an
 * `ExecutionPlan` falling back), which draws them all again, and each run of them counts afresh.
 */
const toVideo = /*#__PURE__*/ Effect.fnUntraced(function*<E, R>(
  frames: Stream.Stream<Picture, E, R>,
  target: string,
  to: Video,
  rate: string
) {
  const [first, rest] = yield* Stream.peel(frames, Sink.head())
  if (Option.isNone(first)) return yield* new RenderError({ reason: new NoFrames() })
  const fresh = yield* Ref.make(true)
  const again = Stream.unwrap(
    Effect.map(Ref.getAndSet(fresh, false), (isFirst) => (isFirst ? Stream.prepend(rest, [first.value]) : frames))
  )
  const shape = yield* Ref.make<Shape>({ frames: 0, width: 0, height: 0 })
  const all = again.pipe(
    Stream.onStart(Ref.set(shape, { frames: 0, width: 0, height: 0 })),
    Stream.tap(counted(shape))
  )
  const size = { width: first.value.width, height: first.value.height, rate, to }
  const encoder = yield* Option.match(yield* Effect.serviceOption(VideoModule.Encoder), {
    onNone: () => VideoModule.makeFfmpeg(),
    onSome: Effect.succeed
  })
  const write = (staged: string) =>
    Effect.provideService(throughEncoder(all, staged, size), VideoModule.Encoder, encoder)
  yield* writeAtomic(target, write)
  return yield* Ref.get(shape)
}, Effect.scoped)

/** Whether a flag's number can be a rate or a scale: finite, and above 0. */
export const positive = (n: number): boolean => Number.isFinite(n) && n > 0

/** What shows behind the marks: the colour asked for, else none, but the canvas for mp4, which holds no alpha. */
export const behind = (to: To, background: Option.Option<string>): string =>
  // A transparent canvas would come out black in an mp4.
  Option.getOrElse(background, () => (to === "mp4" ? "canvas" : "transparent"))

/** Where the frames go, and what the command is called in what it says about a folder it won't replace. */
export interface Delivery {
  /** The file the frames were filmed from: they go beside it unless `out` says where. */
  readonly input: string
  readonly to: To
  readonly out: Option.Option<string>
  /** Frames a second, as ffmpeg reads it: `30`, or `30000/1001`. */
  readonly rate: string
  readonly command: string
}

/**
 * Frames sent where `to` says, and what they came to: raw RGBA on stdout, files into a folder (by default beside the
 * input: `a.mmd` to `a-frames`), or a video (`a.mp4`); `wrote` names the folder or the video.
 */
export const deliver = /*#__PURE__*/ Effect.fnUntraced(function*<E, R>(
  frames: Stream.Stream<Picture, E, R>,
  o: Delivery
) {
  if (o.to === "rgba") return { shape: yield* toStdout(frames), wrote: undefined }
  const path = yield* Path.Path
  if (o.to === "png" || o.to === "svg") {
    const { dir, name } = path.parse(o.input)
    const folder = Option.getOrElse(o.out, () => path.join(dir, `${name}-frames`))
    return { shape: yield* toFolder(frames, folder, o.to, o.command), wrote: folder }
  }
  const video = Option.getOrElse(o.out, () => beside(path, o.input, `.${o.to}`))
  return { shape: yield* toVideo(frames, video, o.to, o.rate), wrote: video }
})

/** The answer, on stdout; on stderr when stdout carried the frames. */
export const say = (to: To, answer: string): Effect.Effect<void> =>
  to === "rgba" ? Console.error(answer) : Console.log(answer)

/**
 * `effect-diagram film`: a film recorded on the recorded page of DESIGN-3 §15, its frames written out. The film is a
 * JSON file holding a film as `film_plan` reads it (`Agent.FilmInput`: a cast of the types served, each with a first
 * state and a script, on a stage, at a rate), planned with `Agent.film`; or a `.ts`/`.js` module whose default export
 * is one, as that data or made with `Film.make`, imported through the host's `ConfigImport`.
 *
 * The recorded page has no time and no input of its own. Its stage is the film's, the snapshot `Agent.film` plans the
 * lines on; its screen writes each frame as SVG (`Svg.write`), and its capture gives that SVG back. The frames go
 * where `render`'s go (`frames.ts`):
 * - `--to png`, the default: numbered PNG files in a folder, each frame rasterized as `render` films (`Frames.stream`);
 * - `--to svg`: each frame's SVG as the page captured it, numbered files in a folder, with no rasterizer;
 * - `--to rgba`: raw RGBA on stdout for the user's own pipe; the answer then goes to stderr;
 * - `--to mp4|webm|mov`: through ffmpeg, as `render` writes video.
 *
 * The answer is JSON: the film's problems, each at its place in the film, how many frames at what size and rate, and
 * where they went. When no line of the cast could be planned, nothing is filmed: the answer lists the problems, and
 * the command exits 1 with the first error.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Film from "@effect-diagram/motion/Film"
import * as Host from "@effect-diagram/motion/Host"
import * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rational from "effect/Rational"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { NoRasterizer, RenderError } from "./cliTypes.ts"
import { pretty } from "./files.ts"
import {
  behind,
  defaultExport,
  deliver,
  MODULE,
  notAnimation,
  type Picture,
  positive,
  say,
  type Shape
} from "./frames.ts"
import { invalid, refuse, sayAt, wrongValue } from "./said.ts"

const TO = ["png", "svg", "rgba", "mp4", "webm", "mov"] as const

/** A film file's text, decoded with the Schema `film_plan` reads: JSON in, a film as data out. */
const fromJson = /*#__PURE__*/ Schema.decodeUnknownEffect(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.toCodecJson(Agent.FilmInput))
)
/** A module's film as data. */
const fromData = /*#__PURE__*/ Schema.decodeUnknownEffect(Agent.FilmInput)

/** What is filmed: the film, what planning it found, and whether a line of its cast was planned. */
interface Filming {
  readonly film: Film.Film<Text.TextMetrics>
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly cast: boolean
}

/** A film made in code has no problems here: nothing of it was planned by the command. */
const NONE: ReadonlyArray<Problem.Problem> = []

/** Whether a value is a film made with `Film.make`: its rate, length, size, lines and contacts. */
const isFilm = (u: unknown): u is Film.Film<Text.TextMetrics> =>
  Predicate.hasProperty(u, "rate") && Rational.isRational(u.rate) &&
  Predicate.hasProperty(u, "duration") && Duration.isDuration(u.duration) &&
  Predicate.hasProperty(u, "width") && Predicate.isNumber(u.width) &&
  Predicate.hasProperty(u, "height") && Predicate.isNumber(u.height) &&
  Predicate.hasProperty(u, "cast") && Array.isArray(u.cast) &&
  Predicate.hasProperty(u, "cues") && Array.isArray(u.cues)

/** A film written as data, planned, and whether any line of its cast was. */
const planned = /*#__PURE__*/ Effect.fnUntraced(function*(input: Agent.FilmInput) {
  const p = yield* Agent.film(input)
  const cast = Array.some(p.lines, (line) => String.startsWith(line.at, "/cast/"))
  return { film: p.film, problems: p.problems, cast } satisfies Filming
})

/** A JSON film file's film, planned. */
const fromFile = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
  return yield* planned(yield* fromJson(text))
})

/** A module's film: one made with `Film.make`, recorded as it is, or one as data, planned. */
const fromModule = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const value = yield* defaultExport(file)
  if (isFilm(value)) return { film: value, problems: NONE, cast: true } satisfies Filming
  const input = yield* Effect.mapError(
    fromData(value),
    (e) => notAnimation(file, `its default export is no film, made with Film.make or as data: ${e.message}`)
  )
  return yield* planned(input)
})

const UTF8 = /*#__PURE__*/ new TextEncoder()

/** The recorded page's time: it has none of its own, so holding, stepping and letting go do nothing. */
const pageClock: Host.PageClock["Service"] = { hold: Effect.void, step: () => Effect.void, release: Effect.void }

/**
 * The film recorded on the recorded page, a frame at a time (`Film.record`): the page has no time and no input of its
 * own, its screen writes each frame as SVG (`Svg.write`), and its capture gives back the SVG last written.
 */
const recorded = <R>(film: Film.Film<R>) =>
  Stream.unwrap(Effect.map(Ref.make<Uint8Array>(new Uint8Array(0)), (page) =>
    Film.record(film).pipe(
      Stream.provideService(Host.Screen, { show: (frame) => Ref.set(page, UTF8.encode(Svg.write(frame.scene))) }),
      Stream.provideService(Host.PageClock, pageClock),
      Stream.provideService(Host.Capture, { capture: () => Ref.get(page) })
    )))

/** Each frame's SVG as the page captured it, at the film's size. */
const svgs = <R>(film: Film.Film<R>) =>
  Stream.map(recorded(film), (c): Picture => ({
    index: c.frame.index,
    width: film.width,
    height: film.height,
    data: c.image
  }))

/** The recorded frames as a timeline to film: frame `i` at `i / fps`, the last held to the end. */
const timelineOf = (scenes: ReadonlyArray<Scene.Scene>, fps: number, blank: Scene.Scene): Frames.Seekable => {
  const last = scenes.length - 1
  return {
    duration: (last * 1000) / fps,
    at: (time) => scenes[Number.clamp(Math.round((time * fps) / 1000), { minimum: 0, maximum: last })] ?? blank
  }
}

/**
 * The recorded frames rasterized as `render` films a timeline (`Frames.stream`): every frame recorded first, since
 * each is drawn knowing the pictures, faces and layers all of them draw; then exactly the film's frames.
 */
const rasterized = <R>(
  film: Film.Film<R>,
  rasterizer: Png.Rasterizer["Service"],
  options: Frames.Options & { readonly fps: number }
) =>
  Stream.unwrap(
    Effect.map(
      Stream.runCollect(Stream.map(recorded(film), (c) => c.frame.scene)),
      (scenes) =>
        Frames.stream(timelineOf(scenes, options.fps, Scene.empty(film.width, film.height)), options).pipe(
          Stream.take(scenes.length),
          Stream.provideService(Png.Rasterizer, rasterizer)
        )
    )
  )

/** A rate as text: `30`, or `30000/1001`. */
const rateText = (rate: Rational.Rational): string =>
  rate.denominator === 1n ? `${rate.numerator}` : Rational.format(rate)

/** `film`: a film's frames as PNG or SVG files, raw RGBA or a video, with the answer as JSON. */
export const command = () =>
  Command.make(
    "film",
    {
      input: Argument.withDescription(
        Argument.String("input"),
        "A film: a JSON file (film_plan's film), or a .ts or .js module whose default export is one"
      ),
      to: Flag.withDefault(
        Flag.withDescription(
          Flag.Literals("to", TO),
          "PNG or SVG frames in a folder, raw RGBA on stdout, or a video (ffmpeg)"
        ),
        "png"
      ),
      out: Flag.optional(
        Flag.withDescription(
          Flag.String("out"),
          "Where to write (by default beside the film: a.json to a-frames, a.mp4)"
        )
      ),
      scale: Flag.withDefault(Flag.withDescription(Flag.Finite("scale"), "Device pixels per CSS pixel"), 1),
      background: Flag.optional(
        Flag.withDescription(
          Flag.String("background"),
          "What shows behind the marks: a colour, canvas or transparent (the default, but canvas for mp4)"
        )
      )
    },
    Effect.fn("effect-diagram/Cli/film")(function*({ input, to, out, scale, background }) {
      if (!positive(scale)) return yield* invalid([wrongValue("--scale must be a positive number")])
      const rasterizer = yield* Effect.serviceOption(Png.Rasterizer)
      if (to !== "svg" && Option.isNone(rasterizer)) return yield* new RenderError({ reason: new NoRasterizer() })
      const { film, problems, cast } = MODULE.test(input)
        ? yield* sayAt(input)(fromModule(input))
        : yield* sayAt(input)(fromFile(input))
      const rate = rateText(film.rate)
      const answer = (shape: Shape, wrote: string | undefined) =>
        pretty({ problems, to, ...shape, rate, duration: Duration.toMillis(film.duration), wrote })
      if (!cast) {
        yield* say(to, yield* answer({ frames: 0, width: 0, height: 0 }, undefined))
        yield* refuse(problems).pipe(sayAt(input))
        return yield* invalid([wrongValue("nothing to film: no line of the cast was planned")])
      }
      const fps = Rational.toNumberUnsafe(film.rate)
      const format = to === "png" ? "png" : "rgba"
      const frames: Stream.Stream<
        Picture,
        Host.HostError | Png.PngError | Text.FontError,
        Text.TextMetrics | Text.Fonts
      > = Option.match(Option.filter(rasterizer, () => to !== "svg"), {
        onNone: () => svgs(film),
        onSome: (r) => rasterized(film, r, { fps, scale, format, background: behind(to, background) })
      })
      const { shape, wrote } = yield* deliver(frames, { input, to, out, rate, command: "film" })
      yield* say(to, yield* answer(shape, wrote))
    }, sayAt(undefined))
  ).pipe(
    Command.withDescription(
      "Films a film written as JSON, or a module's film: PNG or SVG frames, raw RGBA on stdout, or a video through " +
        "ffmpeg."
    )
  )

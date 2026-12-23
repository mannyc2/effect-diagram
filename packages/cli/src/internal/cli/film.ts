/**
 * `effect-diagram film`: a film's frames written out. The film is a JSON file holding a film as `film_plan` reads it
 * (`Agent.FilmInput`: a cast of the types served, each with a first state and a script, on a page, at a rate),
 * planned with `Agent.film`; or a `.ts`/`.js` module whose default export is one, as that data or made with
 * `Film.make`, imported through the host's `ConfigImport`.
 *
 * The frames are the film's own, pulled as fast as they are written (`Motion.frames`, not paced): frame `i` at
 * `i / rate`, each a seek of every line, as a recorded page would capture them, since the command has no page to
 * answer the film's contacts. They go where `render`'s go (`frames.ts`):
 * - `--to png`, the default: numbered PNG files in a folder, each frame rasterized as `render` films (`Frames.stream`);
 * - `--to svg`: each frame's SVG (`Svg.write`), numbered files in a folder, with no rasterizer;
 * - `--to rgba`: raw RGBA on stdout for the user's own pipe; the answer then goes to stderr;
 * - `--to mp4|webm|mov`: through ffmpeg, as `render` writes video.
 *
 * The answer is JSON: the film's problems, each at its place in the film (what its frames show among them, as
 * `Motion.audit` finds it, a made film's too), how many frames at what size and rate, and where they went. When no
 * line of the cast could be planned, nothing is filmed: the answer lists the problems, and the command exits 1 with
 * the first error.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Film from "@effect-diagram/motion/Film"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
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
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { pretty } from "./files.ts"
import {
  behind,
  defaultExport,
  deliver,
  MODULE,
  noRasterizer,
  notAnimation,
  NOTHING,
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

/** A module's film: one made with `Film.make`, filmed as it is and its frames audited, or one as data, planned. */
const fromModule = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const value = yield* defaultExport(file)
  if (isFilm(value)) {
    // A film made in code was planned by its maker: its problems here are what its frames show.
    const found = yield* Motion.audit(value)
    return { film: value, problems: Array.map(found, (f) => f.problem), cast: true } satisfies Filming
  }
  const input = yield* Effect.mapError(
    fromData(value),
    (e) => notAnimation(file, `its default export is no film, made with Film.make or as data: ${e.message}`)
  )
  return yield* planned(input)
})

const UTF8 = /*#__PURE__*/ new TextEncoder()

/** The film's frames, each as fast as it is pulled. */
const pulled = <R>(film: Film.Film<R>) => Motion.frames(film, { paced: false })

/** Each frame's SVG, at the film's size. */
const svgs = <R>(film: Film.Film<R>, fps: number) =>
  Stream.map(pulled(film), (scene, index): Frames.Frame => ({
    index,
    timeMs: (index * 1000) / fps,
    width: film.width,
    height: film.height,
    data: UTF8.encode(Svg.write(scene)),
    repeat: false,
    release: Effect.void
  }))

/** The film's frames as a timeline to film: frame `i` at `i / fps`, the last held to the end. */
const timelineOf = (scenes: ReadonlyArray<Scene.Scene>, fps: number, blank: Scene.Scene): Frames.Seekable => {
  const last = scenes.length - 1
  return {
    durationMs: (last * 1000) / fps,
    sample: (time) => scenes[Number.clamp(Math.round((time * fps) / 1000), { minimum: 0, maximum: last })] ?? blank
  }
}

/**
 * The film's frames rasterized as `render` films a timeline (`Frames.stream`): every frame drawn first, since each is
 * rasterized knowing the pictures, faces and layers all of them draw; then exactly the film's frames.
 */
const rasterized = <R>(
  film: Film.Film<R>,
  rasterizer: Png.Rasterizer["Service"],
  options: Frames.Options & { readonly fps: number }
) =>
  Stream.unwrap(
    Effect.map(
      Stream.runCollect(pulled(film)),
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

/** A rate as an encoder takes it: `30`, or `[30000, 1001]`. */
const fpsOf = ({ denominator, numerator }: Rational.Rational): Units.Fps =>
  denominator === 1n ? globalThis.Number(numerator) : [globalThis.Number(numerator), globalThis.Number(denominator)]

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
      if (to !== "svg" && Option.isNone(rasterizer)) return yield* noRasterizer()
      const { film, problems, cast } = MODULE.test(input)
        ? yield* sayAt(input)(fromModule(input))
        : yield* sayAt(input)(fromFile(input))
      const rate = rateText(film.rate)
      const answer = (shape: Shape, wrote: string | undefined) =>
        pretty({ problems, to, ...shape, rate, duration: Duration.toMillis(film.duration), wrote })
      if (!cast) {
        yield* say(to, yield* answer(NOTHING, undefined))
        yield* refuse(problems).pipe(sayAt(input))
        return yield* invalid([wrongValue("nothing to film: no line of the cast was planned")])
      }
      const fps = Rational.toNumberUnsafe(film.rate)
      const format = to === "png" ? "png" : "rgba"
      const frames: Stream.Stream<
        Frames.Frame,
        Png.PngError | Text.FontError,
        Text.TextMetrics | Text.Fonts
      > = Option.match(Option.filter(rasterizer, () => to !== "svg"), {
        onNone: () => svgs(film, fps),
        onSome: (r) => rasterized(film, r, { fps, scale, format, background: behind(to, background) })
      })
      const { shape, wrote } = yield* deliver(frames, {
        input,
        to,
        out,
        fps: fpsOf(film.rate),
        command: "film"
      })
      yield* say(to, yield* answer(shape, wrote))
    }, sayAt(undefined))
  ).pipe(
    Command.withDescription(
      "Films a film written as JSON, or a module's film: PNG or SVG frames, raw RGBA on stdout, or a video through " +
        "ffmpeg."
    )
  )

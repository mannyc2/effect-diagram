/**
 * `effect-diagram render`: an animation filmed with `Frames.stream`. The animation is a diagram file's build (its
 * drawing revealed part by part, `Motion.build`), or a `.ts`/`.js` module whose default export is a `Frames.Seekable`,
 * imported through the host's `ConfigImport`. The frames go where `film`'s go (`frames.ts`):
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
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { NoRasterizer, RenderError } from "./cliTypes.ts"
import { pretty, readDiagram } from "./files.ts"
import { behind, defaultExport, deliver, MODULE, notAnimation, positive, say } from "./frames.ts"
import { invalid, refuse, sayAt, wrongValue } from "./said.ts"

const TO = ["png", "rgba", "mp4", "webm", "mov"] as const

/** A module's problems: none, since it is no diagram. */
const NONE: ReadonlyArray<Problem.Problem> = []

/** A timeline as `Frames` films it: its length in ms, its viewport and its seek in ms. */
const seekableOf = (t: Motion.Timeline): Frames.Seekable => ({
  duration: t.durationMs,
  frame: t.viewport,
  at: t.sample
})

/** A module's default export, when it is a `Frames.Seekable` or a `Motion.Timeline`. */
const fromModule = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const exported = yield* defaultExport(file)
  const timeline = Motion.isTimeline(exported) ? seekableOf(exported) : exported
  if (!Frames.isSeekable(timeline)) {
    return yield* notAnimation(
      file,
      "its default export is no Frames.Seekable: a duration in ms, and at(time), the scene then"
    )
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
  return { timeline: seekableOf(Motion.build(drawn.scene)), problems: drawn.problems }
})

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
      const { timeline, problems } = MODULE.test(input)
        ? yield* sayAt(input)(fromModule(input))
        : yield* sayAt(input)(fromDiagram(input, Option.getOrUndefined(type)))
      const frames = Stream.provideService(
        Frames.stream(timeline, {
          fps,
          scale,
          format: to === "png" ? "png" : "rgba",
          background: behind(to, background)
        }),
        Png.Rasterizer,
        rasterizer.value
      )
      const { shape, wrote } = yield* deliver(frames, { input, to, out, rate: `${fps}`, command: "render" })
      yield* say(to, yield* pretty({ problems, to, ...shape, fps, wrote }))
    }, sayAt(undefined))
  ).pipe(
    Command.withDescription(
      "Films a diagram's build, or a module's animation: PNG frames, raw RGBA on stdout, or a video through ffmpeg."
    )
  )

/**
 * `effect-diagram render`: an animation filmed with `Frames.stream`. The animation is a diagram file's build (its
 * drawing revealed part by part, `Motion.build`); a story file's entries played in order (JSON as `Story.SpecSchema`
 * writes a story: a `type`, a `base` and `entries`; `Story.compile`'s timeline, a label at each entry); or a
 * `.ts`/`.js` module whose default export is a `Frames.Seekable`, imported through the host's `ConfigImport`. The
 * frames go where `film`'s go (`frames.ts`):
 * - `--to png`, the default: numbered PNG files in a folder, written whole or not at all;
 * - `--to rgba`: raw RGBA on stdout for the user's own pipe, never to a terminal; the answer then goes to stderr;
 * - `--to mp4|webm|mov`: through ffmpeg, found on PATH and never a dependency, with the codec arguments probing chose.
 *
 * Every frame goes through a rasterizer, which render finds with `Effect.serviceOption` (PAT-03) and hands to the
 * frames: without one, it fails at once (`NoRasterizer`), so the command asks its host for none.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Story from "@effect-diagram/core/Story"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Array from "effect/Array"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { NoRasterizer, RenderError } from "./cliTypes.ts"
import { isJsonText, parse, pretty, readDiagram } from "./files.ts"
import { behind, defaultExport, deliver, MODULE, notAnimation, positive, say } from "./frames.ts"
import { invalid, refuse, sayAt, wrongValue } from "./said.ts"

const TO = ["png", "rgba", "mp4", "webm", "mov"] as const

/** A module's problems: none, since it is no diagram. */
const NONE: ReadonlyArray<Problem.Problem> = []

/** A module's default export, when it is a `Frames.Seekable` (a `Motion.Timeline` is one). */
const fromModule = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const exported = yield* defaultExport(file)
  if (!Frames.isSeekable(exported)) {
    return yield* notAnimation(
      file,
      "its default export is no Frames.Seekable: a length in ms (durationMs), and sample(ms), the scene then"
    )
  }
  return { timeline: exported, problems: NONE }
})

/** Whether a drawing was answered as its scene. */
const isScene = /*#__PURE__*/ Data.taggedEnum<Agent.DrawResult>().$is("Scene")

/** A diagram file's build: its drawing, revealed part by part. */
const fromDiagram = /*#__PURE__*/ Effect.fnUntraced(function*(file: string, type: string | undefined) {
  const read = yield* readDiagram(file, type)
  const drawn = yield* Agent.draw({ diagram: read.input, as: "scene" })
  if (!isScene(drawn)) {
    yield* refuse(drawn.problems)
    return yield* invalid([wrongValue("nothing was drawn")])
  }
  return { timeline: Motion.build(drawn.scene), problems: drawn.problems }
})

const storySpec = /*#__PURE__*/ Schema.decodeUnknownEffect(Story.SpecSchema)

/** Whether a file's JSON is a story's, by its shape: a story has a `base` and `entries`, a diagram a `model`. */
const isStory = (json: unknown): boolean => Predicate.isObject(json) && "base" in json && "entries" in json

/**
 * The one frame a story is filmed in: as wide as its widest entry and as tall as its tallest, each entry at its own
 * scale (`fit: "none"`) in its middle. Every entry is drawn at its own size, and a film's frames must share one (a
 * video refuses a frame of another size). None for a story that draws nothing.
 */
const frameOf = (scenes: ReadonlyArray<Scene.Scene>): Viewport.Viewport | undefined => {
  const width = Array.reduce(scenes, 0, (most, scene) => Math.max(most, scene.width))
  const height = Array.reduce(scenes, 0, (most, scene) => Math.max(most, scene.height))
  return width > 0 && height > 0 ? Viewport.make({ width, height, fit: "none" }) : undefined
}

/**
 * A story file's timeline: the story read as `Story.fromSpec` reads one, for the type it names among those served, and
 * compiled (`Story.compile`), every entry drawn and played in order, in one frame (`frameOf`). Its problems are what
 * adding and drawing the entries found, then what the timeline's audit finds.
 */
const fromStory = /*#__PURE__*/ Effect.fnUntraced(function*(json: unknown) {
  const spec = yield* Effect.mapError(
    storySpec(json),
    (e) => invalid([wrongValue(`a story is a type, a base and entries (Story.SpecSchema): ${e.message}`)])
  )
  const diagram = Diagram.byName(yield* Diagram.Types, spec.type)
  if (Option.isNone(diagram)) {
    const none = `the story is of type "${spec.type}", which is not served`
    return yield* invalid([Problem.make("wrong-value", "/type", none, { severity: "error" })])
  }
  const story = Story.fromSpec(diagram.value, spec)
  if (Result.isFailure(story)) return yield* story.failure
  const compiled = yield* Story.compile(story.success)
  const frame = frameOf(compiled.scenes)
  return {
    timeline: frame === undefined ? compiled.timeline : Motion.inViewport(compiled.timeline, frame),
    problems: [...compiled.problems, ...Array.map(compiled.audit, (found) => found.problem)]
  }
})

/** A file's animation: a story's entries played in order when its JSON is a story's, else a diagram's build. */
const fromFile = /*#__PURE__*/ Effect.fnUntraced(function*(file: string, type: string | undefined) {
  const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
  const json = isJsonText(text) ? yield* parse(text) : undefined
  return isStory(json) ? yield* fromStory(json) : yield* fromDiagram(file, type)
})

/** `render`: an animation's frames as PNG files, raw RGBA or a video, with the answer as JSON. */
export const command = () =>
  Command.make(
    "render",
    {
      input: Argument.withDescription(
        Argument.String("input"),
        "A diagram file, a story's JSON (Story.SpecSchema), or a .ts or .js module whose default export is a " +
          "Frames.Seekable"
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
        : yield* sayAt(input)(fromFile(input, Option.getOrUndefined(type)))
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
      "Films a diagram's build, a story's entries played in order, or a module's animation: PNG frames, raw RGBA on " +
        "stdout, or a video through ffmpeg."
    )
  )

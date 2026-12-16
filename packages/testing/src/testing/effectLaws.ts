/**
 * Laws the library keeps by Effect's conventions (spec 01 §3): a value is told by its brand or a named, total guard,
 * never by a stray key (`typeIdGuardLaw`); a function that takes its subject first gives the same either way round,
 * and piping is applying (`pipeableAndDualParityLaw`); and a time is parsed once and checked for what it is for
 * (`durationValidationLaw`). The first and last are plain; the second draws, so it is an Effect.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Curve from "@effect-diagram/morph/Curve"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Film from "@effect-diagram/motion/Film"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { LawResult } from "./law.ts"

const SceneJson = /*#__PURE__*/ Schema.fromJsonString(Scene.Schema)
const decodeScene = /*#__PURE__*/ Schema.decodeUnknownResult(SceneJson)
const encodeScene = /*#__PURE__*/ Schema.encodeUnknownResult(SceneJson)

/** The first of `checks` that does not hold, as a failed law, else the law holding. */
const first = (law: string, checks: ReadonlyArray<readonly [string, boolean]>): LawResult =>
  Option.match(Array.findFirst(checks, ([, ok]) => !ok), {
    onNone: () => ({ law, ok: true }),
    onSome: ([message]) => ({ law, ok: false, message })
  })

/** Objects that look like the library's values by one key and are none of them. */
const ducks: ReadonlyArray<readonly [string, unknown]> = [
  ["{ marks: [] }", { marks: [] }],
  ["{ at }", { at: () => Scene.empty(1, 1) }],
  ["{ _tag: \"Fixed\" }", { _tag: "Fixed" }],
  ["{ name, metrics }", { name: "standard", metrics: {} }],
  ["{ duration, at }", { duration: 1, at: () => Scene.empty(1, 1) }],
  ["null", null],
  ["undefined", undefined],
  ["1", 1],
  ["a string", "scene"]
]

const guards: ReadonlyArray<readonly [string, (u: unknown) => boolean]> = [
  ["Scene.isScene", Scene.isScene],
  ["Look.isLook", Look.isLook],
  ["Film.isFilm", Film.isFilm],
  ["Drag.isSpec", Drag.isSpec],
  ["Diagram.isDrawable", Diagram.isDrawable],
  ["Motion.isTimeline", Motion.isTimeline],
  ["Transition.isTransition", Transition.isTransition],
  ["Curve.isCurve", Curve.isCurve]
]

/**
 * Brands survive what the library does to a value (a spread, `Scene.modify`, a repaint, a transition's frames, the
 * Schema's round trip, `Look.merge`), and no guard takes an object that only looks like its value by a key.
 */
export const typeIdGuardLaw = (): LawResult => {
  const scene = Scene.empty(120, 80)
  const tween = Transition.between(scene, Scene.modify(scene, () => ({ width: 160 })))
  const json = encodeScene(scene)
  const roundTrip = Result.flatMap(json, decodeScene)
  return first("typeIdGuard", [
    ["a spread scene keeps its brand", Scene.isScene({ ...scene })],
    ["Scene.modify keeps the brand", Scene.isScene(Scene.modify(scene, () => ({ height: 10 })))],
    ["a repainted scene keeps its brand", Scene.isScene(Scene.repaint(scene, Look.print))],
    [
      "a transition's frame is a scene",
      Transition.isTransition(tween) && Scene.isScene(tween.sample(tween.durationMs / 2))
    ],
    ["the Schema's round trip gives a scene", Result.isSuccess(roundTrip) && Scene.isScene(roundTrip.success)],
    [
      "the Schema's encoding omits the brand",
      Result.isSuccess(json) && !String.includes("~effect-diagram")(json.success)
    ],
    ["a merged look keeps its brand", Look.isLook(Look.merge(Look.standard, { name: "mine" }))],
    ["an override is not a look", !Look.isLook({ name: "mine" })],
    ...Array.flatMap(
      guards,
      ([name, guard]) => Array.map(ducks, ([label, duck]) => [`${name} takes ${label}`, !guard(duck)] as const)
    )
  ])
}

/**
 * Piping is applying (`x.pipe(f)`, `pipe(x, f)` and `f(x)` agree), and every dual gives the same scene, mark or
 * colour with its subject first or piped: `Diagram.draw`, `Scene.hit`, `Scene.find`, `Scene.modify`,
 * `Scene.repaint`, `Look.colorOf` and `Look.widthOf`, on what `diagram` draws of `model`.
 */
export const pipeableAndDualParityLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const drawn = yield* Diagram.draw(diagram, model)
    const piped = yield* diagram.pipe(Diagram.draw(model))
    const applied = yield* pipe(diagram, Diagram.draw(model))
    const scene = drawn.scene
    const at = Scene.point(scene.width / 2, scene.height / 2)
    const id = Option.match(Array.head(scene.marks), { onNone: () => "none", onSome: (m) => m.id })
    const resize = (s: Scene.Scene) => ({ width: s.width + 1 })
    return first("pipeableAndDualParity", [
      ["Diagram.draw: subject first and piped", Equal.equals(drawn.scene, piped.scene)],
      ["Diagram.draw: x.pipe(f) and pipe(x, f)", Equal.equals(piped.scene, applied.scene)],
      ["Scene.hit", Equal.equals(Scene.hit(scene, at), pipe(scene, Scene.hit(at)))],
      ["Scene.find", Equal.equals(Scene.find(scene, id), Scene.find(id)(scene))],
      ["Scene.modify", Equal.equals(Scene.modify(scene, resize), pipe(scene, Scene.modify(resize)))],
      ["Scene.repaint", Equal.equals(Scene.repaint(scene, Look.print), pipe(scene, Scene.repaint(Look.print)))],
      [
        "Look.colorOf",
        Equal.equals(Look.colorOf(Look.standard.light, "accent"), Look.colorOf("accent")(Look.standard.light))
      ],
      [
        "Look.widthOf",
        Equal.equals(Look.widthOf(Look.standard.metrics, "edge"), Look.widthOf("edge")(Look.standard.metrics))
      ]
    ])
  }).pipe(Effect.orDie)

/**
 * A time is parsed once, and checked for what it is for: `480`, `"480 millis"`, `"0.48 seconds"` and
 * `Duration.millis(480)` are the same 480 ms; a negative clip length, `NaN` and a string that is no time fail; an
 * offset may be negative; only a loop may last `Infinity`. `Units.millisUnsafe`, the door a plain function parses
 * through, checks the same and throws where `Units.millis` fails, a number as a string.
 */
export const durationValidationLaw = (): LawResult => {
  const ms = (input: Duration.Input, kind?: Units.DurationKind) => Result.getOrUndefined(Units.millis(input, kind))
  const fails = (input: Duration.Input, kind?: Units.DurationKind) => Result.isFailure(Units.millis(input, kind))
  const throws = (input: Duration.Input, kind?: Units.DurationKind) =>
    Result.isFailure(Result.try(() => Units.millisUnsafe(input, kind)))
  return first("durationValidation", [
    ["480 is 480 ms", ms(480) === 480],
    ["\"480 millis\" is 480 ms", ms("480 millis") === 480],
    ["\"0.48 seconds\" is 480 ms", ms("0.48 seconds") === 480],
    ["Duration.millis(480) is 480 ms", ms(Duration.millis(480)) === 480],
    ["a negative clip length fails", fails(-1) && fails("-150 millis")],
    ["NaN fails", fails(Number.NaN) && fails(Number.NaN, "offset") && fails(Number.NaN, "loop")],
    ["an offset may be negative", ms(-150, "offset") === -150 && ms("-150 millis", "offset") === -150],
    ["only a loop lasts Infinity", fails(Infinity) && fails(Infinity, "offset") && ms(Infinity, "loop") === Infinity],
    [
      "the door that throws checks a number as it checks a string",
      throws(-1) && throws("-1 millis") && throws(Number.NaN, "offset") && throws(Infinity)
    ],
    [
      "the door that throws gives what the checked one gives",
      Units.millisUnsafe("0.48 seconds") === 480 && Units.millisUnsafe(-150, "offset") === -150 &&
      Units.millisUnsafe(Infinity, "loop") === Infinity
    ]
  ])
}

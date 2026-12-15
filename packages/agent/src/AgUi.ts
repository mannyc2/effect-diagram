/**
 * The verbs over AG-UI (`effect/ai/AgUi`): a run of any `LanguageModel` with the verbs as its tools, answered as
 * AG-UI events from `RUN_STARTED` to `RUN_FINISHED` (or `RUN_ERROR`), for `effect/ui` or any AG-UI page. The model's
 * provider is the program's: nothing here names one.
 *
 * Each run is `AgUiServer.agent`'s: the run's conversation as a prompt (the client's own instructions dropped), the
 * verbs as server tools and the run's own tools as the page's, rounds until one needs no tool. On top of it, while the
 * model writes a `draw`, `check` or `edit` call's diagram, each time a part of it closes the diagram so far is drawn
 * (`Diagram.prefixes`) and sent as a `CUSTOM` event named `PROVISIONAL`: the picture builds as the model types. And
 * after an `animate` call's result, the animation it set in motion is played again with its keyframes drawn and sent
 * as a `CUSTOM` event named `ANIMATION`: the page previews it whether or not the call asked for frames, and a refused
 * call sends none.
 *
 * Serve it with `AgUiServer.handler` (`HttpApiBuilder`) or `AgUiServer.layerHttp`:
 *
 *   const agUi = yield* AgUi.handler()
 *   AgUiServer.handler((input) => agUi.run(input))
 *
 * It is a subpath of its own, never re-exported by the root barrel: a program that serves no AG-UI loads none of it.
 *
 * Effect 4.2.1 tags its AG-UI modules experimental, so this module is too.
 *
 * @stability experimental
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Svg from "@effect-diagram/render/Svg"
import * as AgUi from "effect/ai/AgUi"
import type * as AgUiSchema from "effect/ai/AgUiSchema"
import * as AgUiServer from "effect/ai/AgUiServer"
import type * as LanguageModel from "effect/ai/LanguageModel"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import type { Requirements, Verb } from "./internal/agent/agentTypes.ts"
import { animate, AnimateParams } from "./internal/agent/animate.ts"
import { toolkit, toolkitLayer } from "./internal/agent/toolkit.ts"
import { instructions } from "./internal/agent/verbs.ts"

/** What a run serves, and how. */
export interface Options {
  /** The verbs the model may call (`guide`, `check`, `draw`, `edit` and `animate` unless given). */
  readonly verbs?: ReadonlyArray<Verb> | undefined
  /** Whether a diagram the model is still writing is drawn as it goes, as `PROVISIONAL` events (`true`). */
  readonly streamProvisional?: boolean | undefined
  /** Instructions after the verbs' own (`Agent.instructions`). */
  readonly system?: string | undefined
  /** The most rounds a run takes (`8`). */
  readonly maxSteps?: number | undefined
}

/** The name of the `CUSTOM` event that carries a diagram the model is still writing, drawn as far as it reads. */
export const PROVISIONAL = "effect-diagram/provisional"

/** A `PROVISIONAL` event's value: which call, its verb and type, the drawing so far as SVG, and its problems. */
export interface Provisional {
  readonly toolCallId: string
  readonly verb: Verb
  readonly type: string
  readonly svg: string
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** The name of the `CUSTOM` event that follows an `animate` call's result: its animation, as keyframes to play. */
export const ANIMATION = "effect-diagram/animation"

/** An `ANIMATION` event's value: which call, how long its animation runs, its labels, and its keyframes as SVG. */
export interface Animation {
  readonly toolCallId: string
  readonly durationMs: number
  readonly labels: ReadonlyArray<{ readonly name: string; readonly atMs: number }>
  readonly frames: ReadonlyArray<{ readonly atMs: number; readonly svg: string }>
}

/**
 * A run as AG-UI events, what `AgUiServer.handler` serves.
 * @stability experimental
 */
export interface Handler {
  /** One run: its events from `RUN_STARTED` to `RUN_FINISHED`, or `RUN_ERROR`, which ends it; it never fails. */
  readonly run: (input: AgUiSchema.RunAgentInput) => Stream.Stream<AgUiSchema.Event>
}

const SERVED: ReadonlyArray<Verb> = ["guide", "check", "draw", "edit", "animate"]
const DRAWING: ReadonlySet<string> = /*#__PURE__*/ new Set(["draw", "check", "edit"])

/** The model's text from its opening `{` to the brace that closes it, or to the end while it is still open. */
const objectFrom = (text: string, from: number): string => {
  let [depth, quoted, escaped] = [0, false, false]
  for (let i = from; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (escaped) escaped = false
      else if (c === "\\") escaped = true
      else if (c === "\"") quoted = false
    } else if (c === "\"") quoted = true
    else if (c === "{" || c === "[") depth++
    else if (c === "}" || c === "]") {
      depth--
      if (depth === 0) return String.slice(text, from, i + 1)
    }
  }
  return String.slice(text, from)
}

/** A call's arguments so far, read for a diagram's type and the model text written: none before both show. */
const written = (args: string): Option.Option<{ readonly type: string; readonly model: string }> => {
  const type = /"type"\s*:\s*"([^"\\]+)"/.exec(args)
  const model = /"model"\s*:\s*\{/.exec(args)
  if (type === null || model === null) return Option.none()
  return Option.some({ type: type[1] ?? "", model: objectFrom(args, model.index + model[0].length - 1) })
}

/** A call being written: its verb, its arguments so far, and the model text last drawn. */
interface Call {
  readonly verb: Verb
  args: string
  drawn: string
}

/** What a run's events carry on to drawing: the event, and a call's model text to draw after it. */
type Step = readonly [
  AgUiSchema.Event,
  Option.Option<{ readonly id: string; readonly verb: Verb; readonly type: string; readonly model: string }>
]

const isVerb = (name: string): name is Verb => DRAWING.has(name)

/** Each event of a run, and after a delta that closes a part of a diagram being written, that diagram drawn so far. */
const provisional = <E, R>(self: Stream.Stream<AgUiSchema.Event, E, R>) =>
  self.pipe(
    Stream.mapAccum(
      () => new Map<string, Call>(),
      (calls, event): readonly [Map<string, Call>, ReadonlyArray<Step>] => {
        if (event.type === "TOOL_CALL_START" && isVerb(event.toolCallName)) {
          calls.set(event.toolCallId, { verb: event.toolCallName, args: "", drawn: "" })
        } else if (event.type === "TOOL_CALL_END") {
          calls.delete(event.toolCallId)
        } else if (event.type === "TOOL_CALL_ARGS") {
          const call = calls.get(event.toolCallId)
          if (call !== undefined) {
            call.args += event.delta
            const seen = /[}\],]/.test(event.delta) ? written(call.args) : Option.none()
            if (Option.isSome(seen) && seen.value.model !== call.drawn) {
              call.drawn = seen.value.model
              return [calls, [[event, Option.some({ id: event.toolCallId, verb: call.verb, ...seen.value })]]]
            }
          }
        }
        return [calls, [[event, Option.none()]]]
      }
    ),
    Stream.flatMap(([event, draw]) =>
      Option.match(draw, {
        onNone: () => Stream.succeed(event),
        onSome: ({ id, model, type, verb }) =>
          Stream.concat(
            Stream.succeed(event),
            Stream.unwrap(Effect.gen(function*() {
              const served = Array.map(yield* Diagram.Types, Diagram.typeOf)
              const diagram = Array.findFirst(served, (d) => d.name === type)
              if (Option.isNone(diagram)) return Stream.empty
              const last = yield* Stream.runLast(Diagram.prefixes(diagram.value)(Stream.succeed(model)))
              return Option.match(last, {
                onNone: () => Stream.empty,
                onSome: (drawn): Stream.Stream<AgUiSchema.Event> => {
                  const value: Provisional = {
                    toolCallId: id,
                    verb,
                    type,
                    svg: Svg.write(drawn.scene),
                    problems: drawn.problems
                  }
                  return Stream.succeed({ type: "CUSTOM", name: PROVISIONAL, value })
                }
              })
            }))
          )
      })
    )
  )

const readAnimate = /*#__PURE__*/ Schema.decodeUnknownResult(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.toCodecJson(AnimateParams))
)

/**
 * An `animate` call's animation, played again with its keyframes drawn: none if its arguments do not read or it was
 * refused (a refusal draws no frames).
 */
const animation = (toolCallId: string, args: string): Stream.Stream<AgUiSchema.Event, never, Requirements> =>
  Stream.unwrap(Effect.gen(function*() {
    const params = readAnimate(args)
    if (Result.isFailure(params)) return Stream.empty
    const { durationMs, frames, labels } = yield* animate({ ...params.success, as: "frames" })
    if (frames === undefined) return Stream.empty
    const value: Animation = { toolCallId, durationMs, labels, frames }
    return Stream.succeed<AgUiSchema.Event>({ type: "CUSTOM", name: ANIMATION, value })
  }))

/**
 * Each event of a run, and after an `animate` call's result, its animation (`ANIMATION`). A host that does not serve
 * `animate` gets no result for a call to it: the model's call to a tool not served fails the run.
 */
const animations = <E, R>(self: Stream.Stream<AgUiSchema.Event, E, R>) =>
  Stream.suspend(() => {
    // The arguments so far of each `animate` call not yet answered, by its id.
    const calls = new Map<string, string>()
    return Stream.flatMap(self, (event) => {
      if (event.type === "TOOL_CALL_START" && event.toolCallName === "animate") {
        calls.set(event.toolCallId, "")
      } else if (event.type === "TOOL_CALL_ARGS") {
        const args = calls.get(event.toolCallId)
        if (args !== undefined) calls.set(event.toolCallId, args + event.delta)
      } else if (event.type === "TOOL_CALL_RESULT") {
        const args = calls.get(event.toolCallId)
        if (args !== undefined) {
          calls.delete(event.toolCallId)
          return Stream.concat(Stream.succeed(event), animation(event.toolCallId, args))
        }
      }
      return Stream.succeed(event)
    })
  })

/**
 * A handler of AG-UI runs over the program's `LanguageModel`, with the verbs as its tools and the verbs' services
 * taken from where it is made (`Agent.Requirements`, and the types served, rasterizer and assets if there).
 * @stability experimental
 */
export const handler: (
  options?: Options
) => Effect.Effect<Handler, never, Requirements | LanguageModel.LanguageModel> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/AgUi/handler"
)(function*(options?: Options) {
  const context = yield* Effect.context<Requirements | LanguageModel.LanguageModel>()
  const kit = Toolkit.make(...Array.map(options?.verbs ?? SERVED, (verb) => toolkit.tools[verb]))
  const system = options?.system === undefined ? instructions : `${instructions}\n\n${options.system}`
  const agent = AgUiServer.agent({ toolkit: kit, system, maxSteps: options?.maxSteps ?? 8 })
  const drawing = options?.streamProvisional !== false
  const run = (input: AgUiSchema.RunAgentInput): Stream.Stream<AgUiSchema.Event> => {
    const refused: AgUiSchema.Event = { type: "RUN_ERROR", message: "a tool the page sent has a verb's name" }
    const events = Stream.unwrap(
      Effect.map(Effect.result(agent.run(input)), (r) => (Result.isSuccess(r) ? r.success : Stream.succeed(refused)))
    )
    return animations(drawing ? provisional(events) : events).pipe(
      AgUi.withRunLifecycle({ threadId: input.threadId, runId: input.runId }),
      Stream.provide(toolkitLayer),
      Stream.provideContext(context)
    )
  }
  return { run }
})

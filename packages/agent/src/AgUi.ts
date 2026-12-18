/**
 * The verbs over AG-UI (`effect/ai/AgUi`): a run of any `LanguageModel` with the verbs as its tools, answered as
 * AG-UI events from `RUN_STARTED` to `RUN_FINISHED` (or `RUN_ERROR`), for `effect/ui` or any AG-UI page. The model's
 * provider is the program's: nothing here names one.
 *
 * Each run is `AgUiServer.agent`'s: the run's conversation as a prompt (the client's own instructions dropped), the
 * verbs as server tools and the run's own tools as the page's, rounds until one needs no tool. On top of it, while the
 * model writes a `draw`, `check` or `edit` call's diagram, each time a part of it closes (a `{ type, model }`'s, read
 * by `Diagram.prefixes`) or a line of it ends (the line form's, read by `Data.parse`), the diagram so far is drawn and
 * sent as a `CUSTOM` event named `PROVISIONAL`: the picture builds as the model types. And
 * after an `animate` call's result, the animation it set in motion is sent as a `CUSTOM` event named `ANIMATION`,
 * its keyframes drawn by the call itself, compiled once: the page previews it whether or not the call asked for
 * frames, and a refused call sends none.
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
import * as Data from "@effect-diagram/doc/Data"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Svg from "@effect-diagram/render/Svg"
import * as Text from "@effect-diagram/text/Text"
import * as AgUi from "effect/ai/AgUi"
import type * as AgUiSchema from "effect/ai/AgUiSchema"
import * as AgUiServer from "effect/ai/AgUiServer"
import * as LanguageModel from "effect/ai/LanguageModel"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { readJson, Refs, type Requirements } from "./internal/agent/agentTypes.ts"
import type { Preview } from "./internal/agent/animate.ts"
import { toolkit, toolkitLayerPreviewing } from "./internal/agent/toolkit.ts"
import type { Previews, Verb } from "./internal/agent/toolkit.ts"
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
  let depth = 0
  let quoted = false
  let escaped = false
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

/** A diagram being written: its type, and its text so far, a model in JSON or the line form's complete lines. */
interface Written {
  readonly form: "json" | "lines"
  readonly type: string
  readonly model: string
}

/** A JSON string's text from its opening quote, to its closing quote or the end, and whether it has closed. */
const stringFrom = (text: string, from: number): { readonly raw: string; readonly closed: boolean } => {
  let escaped = false
  for (let i = from + 1; i < text.length; i++) {
    const c = text[i]
    if (escaped) escaped = false
    else if (c === "\\") escaped = true
    else if (c === "\"") return { raw: String.slice(text, from, i + 1), closed: true }
  }
  return { raw: String.slice(text, from), closed: false }
}

/** The text of a JSON string still being written, a half-written escape at its end left for a later chunk. */
const unquoted = (raw: string, closed: boolean): Option.Option<string> =>
  Array.findFirst(
    closed ? [raw] : Array.map(Array.range(0, 5), (cut) => `${String.slice(raw, 0, raw.length - cut)}"`),
    (json) => Option.filter(Result.getSuccess(readJson(json)), Predicate.isString)
  )

/**
 * A call's arguments so far, read for the diagram written: a `{ type, model }` once both show, or line-form text
 * (`"diagram": "flowchart\n…"`) once a line naming its type is complete, as far as its complete lines go.
 */
const written = (args: string): Option.Option<Written> => {
  const type = /"type"\s*:\s*"([^"\\]+)"/.exec(args)
  const model = /"model"\s*:\s*\{/.exec(args)
  if (type !== null && model !== null) {
    return Option.some({
      form: "json",
      type: type[1] ?? "",
      model: objectFrom(args, model.index + model[0].length - 1)
    })
  }
  const lines = /"diagram"\s*:\s*"/.exec(args)
  if (lines === null) return Option.none()
  const { closed, raw } = stringFrom(args, lines.index + lines[0].length - 1)
  return Option.flatMap(unquoted(raw, closed), (text) => {
    const ended = Option.match(String.lastIndexOf("\n")(text), { onNone: () => 0, onSome: (at) => at + 1 })
    const complete = closed ? text : String.slice(text, 0, ended)
    return Option.map(Data.linesType(complete), (name): Written => ({ form: "lines", type: name, model: complete }))
  })
}

/** A call being written: its verb, its arguments so far, and the model text last drawn. */
interface Call {
  readonly verb: Verb
  readonly args: string
  readonly drawn: string
}

/** What a run's events carry on to drawing: the event, and a call's model text to draw after it. */
type Step = readonly [AgUiSchema.Event, Option.Option<Written & { readonly id: string; readonly verb: Verb }>]

const isVerb = (name: string): name is Verb => DRAWING.has(name)

type Calls = HashMap.HashMap<string, Call>

/** One event over the calls being written: the calls after it, and the event with what to draw after it. */
const stepped = (calls: Calls, event: AgUiSchema.Event): readonly [Calls, ReadonlyArray<Step>] => {
  const quiet = (next: Calls): readonly [Calls, ReadonlyArray<Step>] => [next, [[event, Option.none()]]]
  if (event.type === "TOOL_CALL_START" && isVerb(event.toolCallName)) {
    return quiet(HashMap.set(calls, event.toolCallId, { verb: event.toolCallName, args: "", drawn: "" }))
  }
  if (event.type === "TOOL_CALL_END") return quiet(HashMap.remove(calls, event.toolCallId))
  if (event.type !== "TOOL_CALL_ARGS") return quiet(calls)
  const { delta, toolCallId: id } = event
  return Option.match(HashMap.get(calls, id), {
    onNone: () => quiet(calls),
    onSome: ({ args: before, drawn, verb }) => {
      const args = before + delta
      const tail = String.endsWith("\\")(before) ? "\\" : ""
      const seen = /[}\],]|\\n/.test(`${tail}${delta}`) ? written(args) : Option.none()
      return Option.isSome(seen) && seen.value.model !== drawn
        ? [
          HashMap.set(calls, id, { verb, args, drawn: seen.value.model }),
          [[event, Option.some({ id, verb, ...seen.value })]]
        ]
        : quiet(HashMap.set(calls, id, { verb, args, drawn }))
    }
  })
}

/** Each event of a run, and after a delta that closes a part of a diagram being written, that diagram drawn so far. */
const provisional = <E, R>(self: Stream.Stream<AgUiSchema.Event, E, R>) =>
  self.pipe(
    Stream.mapAccum(() => HashMap.empty<string, Call>(), stepped),
    Stream.flatMap(([event, draw]) =>
      Option.match(draw, {
        onNone: () => Stream.succeed(event),
        onSome: ({ form, id, model, type, verb }) =>
          Stream.concat(
            Stream.succeed(event),
            Stream.unwrap(Effect.gen(function*() {
              const diagram = Diagram.byName(yield* Diagram.Types, type)
              if (Option.isNone(diagram)) return Stream.empty
              const last = form === "json"
                ? yield* Stream.runLast(Diagram.prefixes(diagram.value)(Stream.succeed(model)))
                : yield* Option.match(Result.getSuccess(Data.parse(diagram.value, "lines")(model)), {
                  onNone: () => Effect.succeedNone,
                  onSome: (read) => Effect.asSome(Diagram.drawUnknown(diagram.value, read))
                })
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

/**
 * Each event of a run, and after an `animate` call's result, its animation (`ANIMATION`): the keyframes its call drew
 * once for its answer and for this (`previews`, by call id). A refused call left none, and a host that does not serve
 * `animate` gets no result for a call to it: the model's call to a tool not served fails the run.
 */
const animations = <E, R>(self: Stream.Stream<AgUiSchema.Event, E, R>, previews: Previews) =>
  Stream.flatMap(self, (event) => {
    if (event.type !== "TOOL_CALL_RESULT") return Stream.succeed(event)
    const { toolCallId } = event
    const taken = Ref.modify(previews, (kept) => [HashMap.get(kept, toolCallId), HashMap.remove(kept, toolCallId)])
    return Stream.unwrap(Effect.map(
      taken,
      Option.match({
        onNone: () => Stream.succeed<AgUiSchema.Event>(event),
        onSome: (preview) => {
          const value: Animation = { toolCallId, ...preview }
          return Stream.make<ReadonlyArray<AgUiSchema.Event>>(event, { type: "CUSTOM", name: ANIMATION, value })
        }
      })
    ))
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
  // Only the services the verbs and the model need are taken from where the handler is made: each run's own Scope,
  // span and References stand.
  const services = Context.pick(
    Refs,
    Text.TextMetrics,
    Text.Fonts,
    LanguageModel.LanguageModel,
    Diagram.Types,
    Png.Rasterizer,
    Assets.Assets
  )(yield* Effect.context<Requirements | LanguageModel.LanguageModel>())
  const kit = Toolkit.make(...Array.map(options?.verbs ?? SERVED, (verb) => toolkit.tools[verb]))
  const system = options?.system === undefined ? instructions : `${instructions}\n\n${options.system}`
  const agent = AgUiServer.agent({ toolkit: kit, system, maxSteps: options?.maxSteps ?? 8 })
  const drawing = options?.streamProvisional !== false
  const run = (input: AgUiSchema.RunAgentInput): Stream.Stream<AgUiSchema.Event> =>
    Stream.unwrap(Effect.gen(function*() {
      const refused: AgUiSchema.Event = { type: "RUN_ERROR", message: "a tool the page sent has a verb's name" }
      const events = Stream.unwrap(
        Effect.map(Effect.result(agent.run(input)), (r) => (Result.isSuccess(r) ? r.success : Stream.succeed(refused)))
      )
      // Each `animate` call's keyframes, drawn by the call itself for the run's `ANIMATION` events.
      const previews = yield* Ref.make(HashMap.empty<string, Preview>())
      return animations(drawing ? provisional(events) : events, previews).pipe(
        AgUi.withRunLifecycle({ threadId: input.threadId, runId: input.runId }),
        Stream.provide(toolkitLayerPreviewing(previews)),
        Stream.provideContext(services)
      )
    }))
  return { run }
})

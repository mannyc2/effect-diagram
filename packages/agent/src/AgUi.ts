/**
 * The verbs over AG-UI (`effect/ai/AgUi`): a run of any `LanguageModel` with the verbs as its tools, answered as
 * AG-UI events from `RUN_STARTED` to `RUN_FINISHED` (or `RUN_ERROR`), for `effect/ui` or any AG-UI page. The model's
 * provider is the program's: nothing here names one.
 *
 * Each run is `AgUiServer.agent`'s: the run's conversation as a prompt (the client's own instructions dropped), the
 * verbs as server tools and the run's own tools as the page's, rounds until one needs no tool. On top of it, while the
 * model writes a `draw`, `check` or `edit` call's diagram, each time a part of it closes (a `{ type, model }`'s) or a
 * line of it ends (a text's), the diagram so far (`Data.partialJson`) is read as the verbs read it, drawn and sent as a `CUSTOM` event named `PROVISIONAL`: the picture builds as the model types. And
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
import * as Patch from "@effect-diagram/doc/Patch"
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
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { type Input, Refs, type Requirements } from "./internal/agent/agentTypes.ts"
import type { Preview } from "./internal/agent/animate.ts"
import { read } from "./internal/agent/read.ts"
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

/** A diagram a call's arguments write out, not one kept by its ref. */
type Written = Exclude<Input, { readonly ref: unknown }>

/** Whether a call's arguments so far write a diagram out: a `{ type, model }`, or text as far as its last whole line. */
const isWriting = /*#__PURE__*/ Schema.is(/*#__PURE__*/ Schema.Struct({
  diagram: /*#__PURE__*/ Schema.Union([
    Schema.String,
    /*#__PURE__*/ Schema.Struct({ type: Schema.String, model: Schema.Unknown })
  ])
}))

/** A call being written: its verb, the reader of its arguments, and the diagram last drawn from them. */
interface Call {
  readonly verb: Verb
  readonly read: ReturnType<typeof Data.partialJson>
  readonly drawn: unknown
}

/** A diagram to draw as far as it is written, and what the reader says is left out of it. */
interface Draft {
  readonly id: string
  readonly verb: Verb
  readonly diagram: Written
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** What a run's events carry on to drawing: the event, and a call's diagram to draw after it. */
type Step = readonly [AgUiSchema.Event, Option.Option<Draft>]

const isVerb = (name: string): name is Verb => DRAWING.has(name)

type Calls = HashMap.HashMap<string, Call>

/** One event over the calls being written: the calls after it, and the event with what to draw after it. */
const stepped = (calls: Calls, event: AgUiSchema.Event): readonly [Calls, ReadonlyArray<Step>] => {
  const quiet = (next: Calls): readonly [Calls, ReadonlyArray<Step>] => [next, [[event, Option.none()]]]
  if (event.type === "TOOL_CALL_START" && isVerb(event.toolCallName)) {
    const call = { verb: event.toolCallName, read: Data.partialJson(), drawn: undefined }
    return quiet(HashMap.set(calls, event.toolCallId, call))
  }
  if (event.type === "TOOL_CALL_END") return quiet(HashMap.remove(calls, event.toolCallId))
  if (event.type !== "TOOL_CALL_ARGS") return quiet(calls)
  const { delta, toolCallId: id } = event
  const call = Option.getOrUndefined(HashMap.get(calls, id))
  const [so] = call?.read(delta) ?? []
  if (call === undefined || !isWriting(so?.value) || Patch.same(so.value.diagram, call.drawn)) return quiet(calls)
  const { problems, value: { diagram } } = so
  return [
    HashMap.set(calls, id, { ...call, drawn: diagram }),
    [[event, Option.some({ id, verb: call.verb, diagram, problems })]]
  ]
}

/** A diagram drawn as far as it is written, as a `PROVISIONAL` event; none while no type here reads it. */
const drawnSoFar = ({ diagram, id, problems, verb }: Draft) =>
  Effect.gen(function*(): Effect.fn.Return<AgUiSchema.Event, Problem.DiagramError, Refs | Text.TextMetrics> {
    const so = yield* read(diagram)
    const drawn = yield* Diagram.drawUnknown(so.diagram, so.model)
    const value: Provisional = {
      toolCallId: id,
      verb,
      type: so.diagram.name,
      svg: Svg.write(drawn.scene),
      problems: [...problems, ...so.problems, ...drawn.problems]
    }
    return { type: "CUSTOM", name: PROVISIONAL, value }
  })

/** Each event of a run, and after a delta that adds to a diagram being written, that diagram drawn so far. */
const provisional = <E, R>(self: Stream.Stream<AgUiSchema.Event, E, R>) =>
  self.pipe(
    Stream.mapAccum(() => HashMap.empty<string, Call>(), stepped),
    Stream.flatMap(([event, draft]) =>
      Stream.concat(
        Stream.succeed(event),
        Option.match(draft, {
          onNone: () => Stream.empty,
          onSome: (d) => Stream.catch(Stream.fromEffect(drawnSoFar(d)), () => Stream.empty)
        })
      )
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

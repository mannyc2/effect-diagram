/**
 * The verbs served: from the one table of them come `Verb`, the `RpcGroup` (`Verbs`) with its handlers, and the
 * effect/ai `Toolkit` with its handlers for MCP and any LanguageModel.
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Prompt from "effect/ai/Prompt"
import * as Tool from "effect/ai/Tool"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import type * as JsonSchema from "effect/JsonSchema"
import type * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { Refs, type Requirements, writeJson } from "./agentTypes.ts"
import { animate, type Preview, previewed } from "./animate.ts"
import { cast, filmPlan, filmSheet } from "./filmVerbs.ts"
import type { Request, Sent, Verb as Described } from "./verb.ts"
import { check, diff, draw, edit, guide, moves } from "./verbs.ts"

/** A tool's handler: the input as the model sent it, and the call's id (AG-UI's) when there is one. */
type Handle<A> = (
  input: unknown,
  context?: { readonly toolCallId?: string | undefined }
) => Effect.Effect<A, never, never>

/** A request's problem as an answer says it, with no fix: a fix is a patch of a diagram, for `edit` to apply. */
const unfixed: (problem: Problem.Problem) => Problem.Problem = /*#__PURE__*/ Struct.omit(["fix"])

const hasSummary = /*#__PURE__*/ Schema.is(
  /*#__PURE__*/ Schema.Struct({ problems: /*#__PURE__*/ Schema.Array(Problem.Problem), summary: Schema.String })
)

/** An answer whose `summary` ends in what its own problems come to: in what they and those `found` first come to. */
const counted = <A>(answer: A, found: ReadonlyArray<Problem.Problem>): A => {
  if (!hasSummary(answer)) return answer
  const own = Problem.summary(answer.problems)
  if (!String.endsWith(answer.summary, own)) return answer
  const all = Problem.summary([...found, ...answer.problems])
  return { ...answer, summary: `${String.slice(answer.summary, 0, -own.length)}${all}` }
}

/** An answer that says first what was `found` in its request: among its problems, or in `guide`'s advice. */
const noted = <A>(answer: A, found: ReadonlyArray<Problem.Problem>): A => {
  if (found.length === 0) return answer
  if (Predicate.hasProperty(answer, "problems") && Array.isArray(answer.problems)) {
    return { ...counted(answer, found), problems: [...found, ...answer.problems] }
  }
  return Predicate.hasProperty(answer, "advice") && Predicate.isString(answer.advice)
    ? { ...answer, advice: `${Problem.summary(found)}\n\n${answer.advice}` }
    : answer
}

/** What serves a verb (`run`): its Rpc, its tool, and the tool's handler over a host's services. */
const served = <
  const Name extends string,
  P extends Request,
  A extends Schema.Codec<unknown, unknown>,
  R extends Requirements
>(run: Described<Name, P, A, R>) => {
  const { description, params, pictured, refused, result: success, verb: name } = run
  const doc = Schema.toJsonSchemaDocument(params)
  const parameters: JsonSchema.JsonSchema = Record.isEmptyRecord(doc.definitions)
    ? doc.schema
    : { ...doc.schema, $defs: doc.definitions }
  const request = Schema.toCodecJson(params)
  /** An answer as a model reads it: its picture, if any, and the rest as JSON text, `{}` where it does not encode. */
  const shown = (answer: unknown): { readonly png?: Uint8Array | undefined; readonly text: string } => {
    const { json, png } = Result.getOrElse(run.sent(answer), (): Sent => ({ json: {} }))
    return { png, text: Result.getOrElse(writeJson(json), () => "{}") }
  }
  return {
    run,
    shown,
    rpc: Rpc.make(name, { payload: params, success }),
    // `Tool.dynamic` keeps the input's validation in our handler, so a bad input is an answer with its problems
    // (`isError: false`), not McpServer's own refusal: JSON-RPC `InvalidParams` before protocol 2025-11-25, and a tool
    // result with `isError: true` and no problem codes from it on.
    tool: Tool.dynamic(name, {
      description,
      parameters,
      success,
      failureMode: "return",
      ...(pictured && {
        toModelOutput: (answer: A["Type"]) => {
          const { png, text } = shown(answer)
          const words = Prompt.textPart({ text })
          return png === undefined ? [words] : [Prompt.filePart({ mediaType: "image/png", data: png }), words]
        }
      })
    }),
    /**
     * The tool's handler: `go` (the verb by default) in the request's own context over `host`'s services. The request
     * is checked as a model is, so a key it does not have is said beside the answer, and what it needs refuses it.
     */
    handle: (
      host: Context.Context<Requirements>,
      go: (params: P["Type"], toolCallId?: string) => Effect.Effect<A["Type"], never, Requirements> = run
    ): Handle<A["Type"]> =>
    (input, context) =>
      Effect.suspend(() => {
        const { model, problems } = Data.problems(request, input)
        const found = Array.map(problems, unfixed)
        return model === undefined ? Effect.succeed(refused(found)) : go(model, context?.toolCallId).pipe(
          Effect.map((answer) => noted(answer, found)),
          Effect.updateContext((call: Context.Context<never>) => Context.merge(host, call))
        )
      })
  }
}

/** The verbs by name, in the order they are listed, each with what serves it. */
export const TABLE = /*#__PURE__*/ (() => ({
  guide: served(guide),
  check: served(check),
  draw: served(draw),
  edit: served(edit),
  diff: served(diff),
  moves: served(moves),
  cast: served(cast),
  film_plan: served(filmPlan),
  film_sheet: served(filmSheet),
  animate: served(animate)
}))()

type Table = typeof TABLE

/** A verb's name. */
export type Verb = keyof Table

const SERVED = /*#__PURE__*/ Record.values(TABLE)

/** One sentence per verb: the MCP tool description, the CLI help and the docs table. */
export const descriptions: Readonly<Record<Verb, string>> = /*#__PURE__*/ Record.map(TABLE, (s) => s.run.description)

/**
 * The contract.
 * @stability unstable
 */
export const Verbs = /*#__PURE__*/ (() => RpcGroup.make(...Array.map(SERVED, (s) => s.rpc)))()
/** @stability unstable */
export type Verbs = RpcGroup.Rpcs<typeof Verbs>

interface RunOf extends Struct.Lambda {
  <S extends { readonly run: unknown }>(served: S): S["run"]
  readonly "~lambda.out": this["~lambda.in"] extends { readonly run: infer R } ? R : never
}

/**
 * The handlers of `Verbs`, for RpcServer and RpcTest.
 * @stability unstable
 */
export const handlers: Layer.Layer<Rpc.ToHandler<Verbs>, never, Requirements> = /*#__PURE__*/ Verbs.toLayer(
  /*#__PURE__*/ Struct.map(TABLE, /*#__PURE__*/ Struct.lambda<RunOf>((s) => s.run))
)

/** @stability unstable */
export type Tools = { readonly [V in Verb]: Table[V]["tool"] }

/** @stability unstable */
export type VerbTool<Name extends Verb> = Tools[Name]

/**
 * The verbs as a Toolkit, derived from the table: what MCP serves and any LanguageModel can call.
 * @stability unstable
 */
export const toolkit: Toolkit.Toolkit<Tools> = /*#__PURE__*/ (() => Toolkit.make(...Array.map(SERVED, (s) => s.tool)))()

interface HandleOf extends Struct.Lambda {
  <S extends Table[Verb]>(served: S): ReturnType<S["handle"]>
  readonly "~lambda.out": this["~lambda.in"] extends { readonly handle: (...args: never) => infer H } ? H : never
}

/** The previews of the `animate` calls of one run, by call id: its own `Ref`, which no other run sees. */
export type Previews = Ref.Ref<HashMap.HashMap<string, Preview>>

/**
 * The Toolkit's handlers, `animate`'s keeping each call's preview in `previews` by its call id when given (AG-UI's):
 * each tool runs its verb in the request's own context over the one the layer is built in (the host's refs, text
 * metrics and fonts), so the request's Scope, span and References (a budget) win.
 */
const handlersWith = (
  previews: Previews | undefined
): Layer.Layer<Tool.HandlersFor<Tools>, never, Requirements> =>
  toolkit.toLayer(Effect.map(Effect.context<Requirements>(), (built) => {
    // Only the services the verbs need are taken from where the layer is built, and put under the request's context
    // (Toolkit puts the rest there itself): the build's Scope, span and References never replace the request's.
    const host = Context.pick(Refs, Text.TextMetrics, Text.Fonts)(built)
    const each = Struct.map(TABLE, Struct.lambda<HandleOf>((s) => s.handle(host)))
    return previews === undefined ? each : {
      ...each,
      animate: TABLE.animate.handle(
        host,
        (params, id) =>
          Effect.flatMap(previewed(params), ({ answer, preview }) =>
            id === undefined || preview === undefined
              ? Effect.succeed(answer)
              : Effect.as(Ref.update(previews, HashMap.set(id, preview)), answer))
      )
    }
  }))

/**
 * The Toolkit's handlers: each tool runs its verb in the request's own context over the one the layer is built in
 * (the host's refs, text metrics and fonts), so the request's Scope, span and References (a budget) win.
 * @stability unstable
 */
export const toolkitLayer: Layer.Layer<Tool.HandlersFor<Tools>, never, Requirements> = /*#__PURE__*/ handlersWith(
  undefined
)

/**
 * The Toolkit's handlers as `toolkitLayer`'s, but `animate` compiles once for its answer and for a page's preview,
 * kept in `previews` by the call's id (AG-UI's `ANIMATION`).
 */
export const toolkitLayerPreviewing = (
  previews: Previews
): Layer.Layer<Tool.HandlersFor<Tools>, never, Requirements> => handlersWith(previews)

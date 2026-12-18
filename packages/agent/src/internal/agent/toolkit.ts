/**
 * The verbs served: one table gives each verb's description, request and answer Schemas, handler and refusal, and
 * from it come `Verb`, the `RpcGroup` (`Verbs`) with its handlers, and the effect/ai `Toolkit` with its handlers for
 * MCP and any LanguageModel.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Tool from "effect/ai/Tool"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import type * as JsonSchema from "effect/JsonSchema"
import type * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import {
  CheckParams,
  CheckResult,
  DiffParams,
  DiffResult,
  DrawParams,
  DrawResult,
  EditParams,
  EditResult,
  GuideParams,
  GuideResult,
  MovesParams,
  MovesResult,
  Refs
} from "./agentTypes.ts"
import type { Requirements } from "./agentTypes.ts"
import { animate, AnimateParams, AnimateResult, previewed, refusedAnimate } from "./animate.ts"
import type { Preview } from "./animate.ts"
import {
  CastParams,
  CastResult,
  FilmPlanParams,
  FilmPlanResult,
  FilmSheetParams,
  FilmSheetResult
} from "./filmTypes.ts"
import { cast, filmPlan, filmSheet } from "./filmVerbs.ts"
import { said } from "./read.ts"
import { check, diff, draw, edit, guide, moves } from "./verbs.ts"

/** A tool's handler: the input as the model sent it, and the call's id (AG-UI's) when there is one. */
type Handle<A> = (
  input: unknown,
  context?: { readonly toolCallId?: string | undefined }
) => Effect.Effect<A, never, never>

/**
 * A verb as the table holds it: its description, its handler and its refusal of a request, and from them its Rpc, its
 * tool and the tool's handler over a host's services.
 */
const spec = <const Name extends string, P extends Schema.Codec<unknown, unknown>, A extends Schema.Top>(
  name: Name,
  description: string,
  params: P,
  success: A,
  run: (params: P["Type"]) => Effect.Effect<A["Type"], never, Requirements>,
  refused: (problem: Problem.Problem) => A["Type"]
) => {
  const doc = Schema.toJsonSchemaDocument(params)
  const parameters: JsonSchema.JsonSchema = Record.isEmptyRecord(doc.definitions)
    ? doc.schema
    : { ...doc.schema, $defs: doc.definitions }
  const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(params))
  return {
    description,
    run,
    rpc: Rpc.make(name, { payload: params, success }),
    // `Tool.dynamic` keeps the input's validation in our handler, so a bad input is an answer with a `wrong-value`
    // problem (`isError: false`), not McpServer's own refusal: JSON-RPC `InvalidParams` before protocol 2025-11-25,
    // and a tool result with `isError: true` and no problem codes from it on.
    tool: Tool.dynamic(name, { description, parameters, success, failureMode: "return" }),
    /** The tool's handler: `go` (the verb by default) in the request's own context over `host`'s services. */
    handle: (
      host: Context.Context<Requirements>,
      go: (params: P["Type"], toolCallId?: string) => Effect.Effect<A["Type"], never, Requirements> = run
    ): Handle<A["Type"]> =>
    (input, context) =>
      Effect.flatMap(Effect.result(decode(input)), (r) =>
        Result.isSuccess(r)
          ? Effect.updateContext(
            go(r.success, context?.toolCallId),
            (call: Context.Context<never>) => Context.merge(host, call)
          )
          : Effect.succeed(refused(said("wrong-value", r.failure.message))))
  }
}

// dprint-ignore
const TABLE = /*#__PURE__*/ (() => ({
  guide: spec("guide", "Which diagram type fits a need (no diagram is an answer), or one type's JSON Schema, example and codes.", GuideParams, GuideResult, guide, (p): GuideResult => ({ _tag: "Refused", advice: p.message })),
  check: spec("check", "Checks a diagram: problems with their fixes, the salvaged diagram and a one-line summary.", CheckParams, CheckResult, check, (p): CheckResult => ({ ok: false, problems: [p], summary: p.message })),
  draw: spec("draw", "Draws a diagram: a PNG to look at, SVG, the scene, the parts with their boxes, or words.", DrawParams, DrawResult, draw, (p): DrawResult => ({ _tag: "Refused", problems: [p], words: p.message })),
  edit: spec("edit", "Edits a diagram with JSON Patch or line-form lines: the new diagram, its problems and the undo.", EditParams, EditResult, edit, (p): EditResult => ({ ok: false, problems: [p], changes: p.message, undo: [] })),
  diff: spec("diff", "Compares two diagrams of one type by key: in words, as a patch, or as a picture.", DiffParams, DiffResult, diff, (p): DiffResult => ({ problems: [p], words: p.message, patch: [] })),
  moves: spec("moves", "The states a drag of one part can reach, each with its patch.", MovesParams, MovesResult, moves, (p): MovesResult => ({ problems: [p], choices: [] })),
  cast: spec("cast", "The characters: every type served is one. With a type, its state's and script's JSON Schemas, facts and poses.", CastParams, CastResult, cast, (p): CastResult => ({ _tag: "Refused", problems: [p], advice: p.message })),
  film_plan: spec("film_plan", "Plans a film written as JSON: each line's moments, contacts and spans on their frames, and its problems.", FilmPlanParams, FilmPlanResult, filmPlan, (p): FilmPlanResult => ({ problems: [p], summary: p.message, lines: [] })),
  film_sheet: spec("film_sheet", "Draws a line of a film as stills of its key states on a contact sheet: a PNG to look at, or SVG.", FilmSheetParams, FilmSheetResult, filmSheet, (p): FilmSheetResult => ({ _tag: "Refused", problems: [p], words: p.message })),
  animate: spec("animate", "Sets a diagram in motion, a story of its states or a motion spec: how long it runs, its labels, what the audit finds and when, and keyframes if asked.", AnimateParams, AnimateResult, animate, (p): AnimateResult => refusedAnimate([p]))
}))()

type Table = typeof TABLE

/** A verb's name. */
export type Verb = keyof Table

const SPECS = /*#__PURE__*/ Record.values(TABLE)

/** One sentence per verb: the MCP tool description, the CLI help and the docs table. */
export const descriptions: Readonly<Record<Verb, string>> = /*#__PURE__*/ Record.map(TABLE, (s) => s.description)

/**
 * The contract.
 * @stability unstable
 */
export const Verbs = /*#__PURE__*/ (() => RpcGroup.make(...Array.map(SPECS, (s) => s.rpc)))()
/** @stability unstable */
export type Verbs = RpcGroup.Rpcs<typeof Verbs>

interface RunOf extends Struct.Lambda {
  <S extends { readonly run: unknown }>(spec: S): S["run"]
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
export const toolkit: Toolkit.Toolkit<Tools> = /*#__PURE__*/ (() => Toolkit.make(...Array.map(SPECS, (s) => s.tool)))()

interface HandleOf extends Struct.Lambda {
  <S extends Table[Verb]>(spec: S): ReturnType<S["handle"]>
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

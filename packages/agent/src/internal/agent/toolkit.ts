/**
 * The verbs served: one table gives each verb's description, request Schema, handler and refusal, and from it come the
 * `RpcGroup` (`Verbs`) with its handlers, and the effect/ai `Toolkit` with its handlers for MCP and any LanguageModel.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Tool from "effect/ai/Tool"
import * as Toolkit from "effect/ai/Toolkit"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as JsonSchema from "effect/JsonSchema"
import type * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as Schema from "effect/Schema"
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
import type { Requirements, Verb } from "./agentTypes.ts"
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

/** A verb as the table holds it: its description, its request's Schema, its handler and its refusal of a request. */
interface Spec<P, A> {
  readonly description: string
  readonly params: Schema.Codec<P, unknown>
  readonly run: (params: P) => Effect.Effect<A, never, Requirements>
  readonly refused: (problem: Problem.Problem) => A
}

/** Single verb table: every verb's description, schemas, handler and MCP validation refusal. */
const spec = <P, A>(
  description: string,
  params: Schema.Codec<P, unknown>,
  run: (params: P) => Effect.Effect<A, never, Requirements>,
  refused: (problem: Problem.Problem) => A
): Spec<P, A> => ({ description, params, run, refused })

// dprint-ignore
const TABLE = /*#__PURE__*/ (() => ({
  guide: spec("Which diagram type fits a need (no diagram is an answer), or one type's JSON Schema, example and codes.", GuideParams, guide, (p): GuideResult => ({ _tag: "Refused", advice: p.message })),
  check: spec("Checks a diagram: problems with their fixes, the salvaged diagram and a one-line summary.", CheckParams, check, (p): CheckResult => ({ ok: false, problems: [p], summary: p.message })),
  draw: spec("Draws a diagram: a PNG to look at, SVG, the scene, the parts with their boxes, or words.", DrawParams, draw, (p): DrawResult => ({ _tag: "Refused", problems: [p], words: p.message })),
  edit: spec("Edits a diagram with JSON Patch or line-form lines: the new diagram, its problems and the undo.", EditParams, edit, (p): EditResult => ({ ok: false, problems: [p], changes: p.message, undo: [] })),
  diff: spec("Compares two diagrams of one type by key: in words, as a patch, or as a picture.", DiffParams, diff, (p): DiffResult => ({ problems: [p], words: p.message, patch: [] })),
  moves: spec("The states a drag of one part can reach, each with its patch.", MovesParams, moves, (p): MovesResult => ({ problems: [p], choices: [] })),
  cast: spec("The characters: every type served is one. With a type, its state's and script's JSON Schemas, facts and poses.", CastParams, cast, (p): CastResult => ({ _tag: "Refused", problems: [p], advice: p.message })),
  film_plan: spec("Plans a film written as JSON: each line's moments, contacts and spans on their frames, and its problems.", FilmPlanParams, filmPlan, (p): FilmPlanResult => ({ problems: [p], summary: p.message, lines: [] })),
  film_sheet: spec("Draws a line of a film as stills of its key states on a contact sheet: a PNG to look at, or SVG.", FilmSheetParams, filmSheet, (p): FilmSheetResult => ({ _tag: "Refused", problems: [p], words: p.message })),
  animate: spec("Sets a diagram in motion, a story of its states or a motion spec: how long it runs, its labels, what the audit finds and when, and keyframes if asked.", AnimateParams, animate, (p): AnimateResult => refusedAnimate([p]))
}))()

/** One sentence per verb: the MCP tool description, the CLI help and the docs table. */
export const descriptions: Readonly<Record<Verb, string>> = /*#__PURE__*/ (() => ({
  guide: TABLE.guide.description,
  check: TABLE.check.description,
  draw: TABLE.draw.description,
  edit: TABLE.edit.description,
  diff: TABLE.diff.description,
  moves: TABLE.moves.description,
  cast: TABLE.cast.description,
  film_plan: TABLE.film_plan.description,
  film_sheet: TABLE.film_sheet.description,
  animate: TABLE.animate.description
}))()

/**
 * The contract.
 * @stability unstable
 */
export const Verbs = /*#__PURE__*/ RpcGroup.make(
  /*#__PURE__*/ Rpc.make("guide", { payload: GuideParams, success: GuideResult }),
  /*#__PURE__*/ Rpc.make("check", { payload: CheckParams, success: CheckResult }),
  /*#__PURE__*/ Rpc.make("draw", { payload: DrawParams, success: DrawResult }),
  /*#__PURE__*/ Rpc.make("edit", { payload: EditParams, success: EditResult }),
  /*#__PURE__*/ Rpc.make("diff", { payload: DiffParams, success: DiffResult }),
  /*#__PURE__*/ Rpc.make("moves", { payload: MovesParams, success: MovesResult }),
  /*#__PURE__*/ Rpc.make("cast", { payload: CastParams, success: CastResult }),
  /*#__PURE__*/ Rpc.make("film_plan", { payload: FilmPlanParams, success: FilmPlanResult }),
  /*#__PURE__*/ Rpc.make("film_sheet", { payload: FilmSheetParams, success: FilmSheetResult }),
  /*#__PURE__*/ Rpc.make("animate", { payload: AnimateParams, success: AnimateResult })
)
/** @stability unstable */
export type Verbs = RpcGroup.Rpcs<typeof Verbs>

/**
 * The handlers of `Verbs`, for RpcServer and RpcTest.
 * @stability unstable
 */
export const handlers: Layer.Layer<Rpc.ToHandler<Verbs>, never, Requirements> = /*#__PURE__*/ Verbs.toLayer({
  guide,
  check,
  draw,
  edit,
  diff,
  moves,
  cast,
  film_plan: filmPlan,
  film_sheet: filmSheet,
  animate
})

/** @stability unstable */
export type VerbTool<Name extends Verb, Success> = Tool.Dynamic<Name, {
  readonly parameters: JsonSchema.JsonSchema
  readonly success: Schema.Codec<Success, unknown>
  readonly failure: typeof Schema.Never
  readonly failureMode: "return"
}>

/** @stability unstable */
export type Tools = {
  readonly guide: VerbTool<"guide", GuideResult>
  readonly check: VerbTool<"check", CheckResult>
  readonly draw: VerbTool<"draw", DrawResult>
  readonly edit: VerbTool<"edit", EditResult>
  readonly diff: VerbTool<"diff", DiffResult>
  readonly moves: VerbTool<"moves", MovesResult>
  readonly cast: VerbTool<"cast", CastResult>
  readonly film_plan: VerbTool<"film_plan", FilmPlanResult>
  readonly film_sheet: VerbTool<"film_sheet", FilmSheetResult>
  readonly animate: VerbTool<"animate", AnimateResult>
}

// `Tool.dynamic` keeps the input's validation in our handler, so a bad input is an answer with a `wrong-value`
// problem (`isError: false`), not McpServer's own refusal: JSON-RPC `InvalidParams` before protocol 2025-11-25, and a
// tool result with `isError: true` and no problem codes from it on.
const tool = <const Name extends Verb, S>(name: Name, params: Schema.Top, success: Schema.Codec<S, unknown>) => {
  const doc = Schema.toJsonSchemaDocument(params)
  const parameters: JsonSchema.JsonSchema = Record.isEmptyRecord(doc.definitions)
    ? doc.schema
    : { ...doc.schema, $defs: doc.definitions }
  return Tool.dynamic(name, {
    description: TABLE[name].description,
    parameters,
    success,
    failureMode: "return"
  })
}

/**
 * The verbs as a Toolkit, derived from `Verbs`: what MCP serves and any LanguageModel can call.
 * @stability unstable
 */
export const toolkit: Toolkit.Toolkit<Tools> = /*#__PURE__*/ Toolkit.make(
  /*#__PURE__*/ tool("guide", GuideParams, GuideResult),
  /*#__PURE__*/ tool("check", CheckParams, CheckResult),
  /*#__PURE__*/ tool("draw", DrawParams, DrawResult),
  /*#__PURE__*/ tool("edit", EditParams, EditResult),
  /*#__PURE__*/ tool("diff", DiffParams, DiffResult),
  /*#__PURE__*/ tool("moves", MovesParams, MovesResult),
  /*#__PURE__*/ tool("cast", CastParams, CastResult),
  /*#__PURE__*/ tool("film_plan", FilmPlanParams, FilmPlanResult),
  /*#__PURE__*/ tool("film_sheet", FilmSheetParams, FilmSheetResult),
  /*#__PURE__*/ tool("animate", AnimateParams, AnimateResult)
)

/**
 * The Toolkit's handlers, `animate`'s keeping each call's preview in `previews` by its call id when given (AG-UI's):
 * each tool runs its verb in the request's own context over the one the layer is built in (the host's refs, fonts,
 * types and rasterizer), so the request's Scope, span and References (a budget) win.
 */
const handlersWith = (
  previews: Map<string, Preview> | undefined
): Layer.Layer<Tool.HandlersFor<Tools>, never, Requirements> =>
  toolkit.toLayer(Effect.map(Effect.context<Requirements>(), (built) => {
    // Only the services the verbs need are taken from where the layer is built, and put under the request's context
    // (Toolkit puts the rest there itself): the build's Scope, span and References never replace the request's.
    const host = Context.pick(Refs, Text.TextMetrics, Text.Fonts)(built)
    const run = <P, A>(
      verb: Spec<P, A>,
      go: (params: P, toolCallId?: string) => Effect.Effect<A, never, Requirements> = verb.run
    ) => {
      const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(verb.params))
      return (input: unknown, context?: { readonly toolCallId?: string | undefined }) =>
        Effect.flatMap(Effect.result(decode(input)), (r) =>
          Result.isSuccess(r)
            ? Effect.updateContext(
              go(r.success, context?.toolCallId),
              (call: Context.Context<never>) => Context.merge(host, call)
            )
            : Effect.succeed(verb.refused(said("wrong-value", r.failure.message))))
    }
    return {
      guide: run(TABLE.guide),
      check: run(TABLE.check),
      draw: run(TABLE.draw),
      edit: run(TABLE.edit),
      diff: run(TABLE.diff),
      moves: run(TABLE.moves),
      cast: run(TABLE.cast),
      film_plan: run(TABLE.film_plan),
      film_sheet: run(TABLE.film_sheet),
      animate: previews === undefined ?
        run(TABLE.animate) :
        run(TABLE.animate, (params, id) =>
          Effect.map(previewed(params), ({ answer, preview }) => {
            if (id !== undefined && preview !== undefined) previews.set(id, preview)
            return answer
          }))
    }
  }))

/**
 * The Toolkit's handlers: each tool runs its verb in the request's own context over the one the layer is built in
 * (the host's refs, fonts, types and rasterizer), so the request's Scope, span and References (a budget) win.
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
  previews: Map<string, Preview>
): Layer.Layer<Tool.HandlersFor<Tools>, never, Requirements> => handlersWith(previews)

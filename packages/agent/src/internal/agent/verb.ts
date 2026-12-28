/**
 * A verb, described once: its name, what it does, its request and answer Schemas, its answer to a request it refuses,
 * and its handler. Its Rpc, its tool, what MCP and a model read of its answer (`toolkit`, `mcp`) and its subcommand
 * (the CLI's `verbs`) are all made from this.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { told } from "./read.ts"

/** A verb's request, a struct: its fields are its tool's parameters and its subcommand's flags. */
export type Request = Schema.Codec<unknown, unknown> & { readonly fields: Schema.Struct.Fields }

/** An answer as it is sent: its JSON without the bytes of its PNG, and the PNG beside it. */
export interface Sent {
  readonly json: Readonly<Record<string, unknown>>
  readonly png?: Uint8Array | undefined
}

/** What a verb says of itself. */
interface About<Name extends string, P extends Request, A extends Schema.Codec<unknown, unknown>> {
  readonly verb: Name
  /** What it does in one sentence: its tool's description and its subcommand's. */
  readonly description: string
  readonly params: P
  readonly result: A
  /** The answer to a request refused for `problems`. */
  readonly refused: (problems: ReadonlyArray<Problem.Problem>) => A["Type"]
  /** Whether an answer may hold a picture (`png`), sent as an image rather than as text. */
  readonly pictured?: true
}

/** A verb: its handler, which answers every request, with all it is served by. */
export interface Verb<Name extends string, P extends Request, A extends Schema.Codec<unknown, unknown>, R>
  extends About<Name, P, A>
{
  (params: P["Type"]): Effect.Effect<A["Type"], never, R>
  readonly sent: (answer: unknown) => Result.Result<Sent, Schema.SchemaError>
}

const NO_BYTES = /*#__PURE__*/ new Uint8Array(0)

/** An answer's Schema as what sends it (`Sent`), each mistake told once. */
const sender = (result: Schema.Codec<unknown, unknown>) => {
  const encode = Schema.encodeUnknownResult(Schema.toCodecJson(result))
  const jsonOf = (answer: unknown) => Result.map(encode(told(answer)), (json) => (Predicate.isObject(json) ? json : {}))
  return (answer: unknown): Result.Result<Sent, Schema.SchemaError> => {
    if (!Predicate.hasProperty(answer, "png") || !Predicate.isUint8Array(answer.png)) {
      return Result.map(jsonOf(answer), (json) => ({ json }))
    }
    const { png } = answer
    return Result.map(jsonOf({ ...answer, png: NO_BYTES }), (json) => ({ json: Record.remove(json, "png"), png }))
  }
}

/** A verb from what it says of itself and its handler; a failure of the handler's is the refusal its problems give. */
export const verb = <const Name extends string, P extends Request, const A extends Schema.Codec<unknown, unknown>, R>(
  { run, ...about }: About<Name, P, A> & {
    readonly run: (params: P["Type"]) => Effect.Effect<A["Type"], Problem.DiagramError, R>
  }
): Verb<Name, P, A, R> =>
  Object.assign(
    Effect.fn(`effect-diagram/Agent/${about.verb}`)(function*(params: P["Type"]) {
      return yield* Effect.catch(run(params), ({ problems }) => Effect.succeed(about.refused(problems)))
    }),
    { ...about, sent: sender(about.result) }
  )

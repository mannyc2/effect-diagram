/**
 * A Mermaid grammar as a Schema codec: a text decoded to the model its reader reads, and the model encoded as its
 * writer writes it. A text the reader refuses fails as an `InvalidValue` issue that carries the reader's problems,
 * which `Problem.fromIssue` gives back with their line and column, and a model the writer can't say fails as
 * `Forbidden`, with the writer's problems. A grammar loads no Schema, so the codec takes the model's from its caller,
 * such as the type's module, and checks the model the reader reads by it.
 */
import { Effect, Result, Schema, SchemaIssue, SchemaTransformation } from "effect"
import * as Problem from "../model/Problem.ts"
import type { Grammar } from "./Grammar.ts"

/**
 * The grammar as a codec from Mermaid text to its model, the model checked by its Schema.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const codec = <Model, Encoded>(grammar: Grammar<Model>, Model: Schema.Codec<Model, Encoded>): Schema.Codec<Model, string> =>
  Schema.String.pipe(Schema.decodeTo(Schema.toType(Model), SchemaTransformation.transformEffect({
    decode: (text, options) =>
      Result.match(grammar.decode(text), {
        onFailure: ({ problems }) => Effect.fail(new SchemaIssue.InvalidValue(Problem.carrying(problems), text, options)),
        onSuccess: Effect.succeed
      }),
    encode: (model, options) => {
      const written = grammar.encode?.(model)
      return written === undefined
        ? Effect.fail(new SchemaIssue.Forbidden({ message: `Mermaid's ${grammar.type.name} grammar writes no text` }, model, options))
        : Result.match(written, {
          onFailure: ({ problems }) => Effect.fail(new SchemaIssue.Forbidden(Problem.carrying(problems), model, options)),
          onSuccess: Effect.succeed
        })
    }
  })))

/**
 * A type's section of Mermaid's config, read through one lenient Schema: each key the reader takes, with its Schema,
 * left out where it's missing or its value is one the Schema refuses, as Mermaid leaves out a value of the wrong
 * kind, so a config never fails a read. A module apart from `Source`, which the lazy entry's first chunk holds, so
 * only a grammar's chunk carries it.
 */
import { Effect, Option, Schema, Struct } from "effect"
import type { Config } from "./Source.ts"

/** A Schema a config's value is read by: one that needs no service to decode. */
type Value = Schema.Top & Readonly<{ DecodingServices: never }>

/** A key of a config section that may be missing, and is left out where its value isn't of its Schema. */
interface Lenient extends Struct.Lambda {
  <S extends Value>(self: S): Schema.optionalKey<Schema.middlewareDecoding<S, never>>
  readonly "~lambda.out": this["~lambda.in"] extends Value ? Schema.optionalKey<Schema.middlewareDecoding<this["~lambda.in"], never>> : never
}

const lenient = /* @__PURE__ */ Struct.lambda<Lenient>((schema) => Schema.optionalKey(schema.pipe(Schema.catchDecoding(() => Effect.succeedNone))))

/**
 * A reader of one section of the config, a type's own, such as `"pie"`, or the top level, `""`, by the keys it takes,
 * each with its Schema.
 */
export const make = <const Fields extends Readonly<Record<string, Value>>>(section: string, fields: Fields) => {
  const schema = Schema.Struct(Struct.map(fields, lenient))
  const decode = Schema.decodeUnknownOption(schema)
  // A record always decodes: each key is optional, and one its Schema refuses is left out. A section that isn't a
  // record is read as one with no keys.
  const none: Partial<typeof schema.Type> = {}
  return (config: Config) => Option.getOrElse(decode(section === "" ? config : config[section]), () => none)
}

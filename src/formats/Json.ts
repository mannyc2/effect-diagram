/** JSON: Effect's JSONC parser, which also takes comments and trailing commas, and the writer. */
import { Result } from "effect"
import { Jsonc } from "effect/encoding"
import * as Data from "./Data.ts"
import * as Locate from "../internal/formats/Locate.ts"
import * as Write from "../internal/formats/Write.ts"

/**
 * JSON as a data format: any type's diagram read from it through the type's Schema, comments and trailing commas allowed, and written back.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const Json = Data.make({
  name: "json",
  title: "JSON",
  extensions: ["json"],
  // A text that opens with a brace or a bracket.
  recognizes: (text) => /^\s*[{[]/.test(text),
  parse: (text) => Result.mapError(Jsonc.parse(text), (error) => error.message),
  locate: (text) => {
    const found = Locate.flowPositions(text, ":", false)
    return (path) => Locate.nearest(found, path)
  },
  write: (value) => Result.succeed(Write.json(value))
})

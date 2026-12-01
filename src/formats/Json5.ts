/** JSON5: Effect's JSON5 parser and the writer. */
import { Result } from "effect"
import { Json5 as Parser } from "effect/encoding"
import * as Data from "./Data.ts"
import * as Locate from "../internal/formats/Locate.ts"
import * as Write from "../internal/formats/Write.ts"

/**
 * JSON5 as a data format: any type's diagram read from it through the type's Schema, and written back.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const Json5 = Data.make({
  name: "json5",
  title: "JSON5",
  extensions: ["json5"],
  // JSON5 that opens with a brace is read as JSON first, which takes most of it, so it names its format.
  recognizes: () => false,
  parse: (text) => Result.mapError(Parser.parse(text), (error) => error.message),
  locate: (text) => {
    const found = Locate.flowPositions(text, ":", false)
    return (path) => Locate.nearest(found, path)
  },
  write: (value) => Result.succeed(Write.json5(value))
})

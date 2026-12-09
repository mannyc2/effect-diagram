/** JSON through Schema: text to a value and back, on one line or two spaces deep, and JSON files read and written. */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/** JSON text to a value. */
export const parse = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))

/** A value as JSON on one line. */
export const line = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** A value as JSON, two spaces deep. */
export const pretty = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

/** A JSON file's value. */
export const read = Effect.fn("bench/json/read")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return yield* parse(yield* fs.readFileString(file))
})

/** A JSON file's value, or none when there is no such file. */
export const readIf = Effect.fn("bench/json/readIf")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return (yield* fs.exists(file)) ? Option.some(yield* read(file)) : Option.none()
})

/** A value written to a file as JSON two spaces deep, ending in a newline. */
export const write = Effect.fn("bench/json/write")(function*(file: string, value: unknown) {
  const fs = yield* FileSystem.FileSystem
  yield* fs.writeFileString(file, `${yield* pretty(value)}\n`)
})

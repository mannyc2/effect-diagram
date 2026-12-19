/**
 * What the dev tools' questions share (`./questions.ts` lists them): the fields more than one takes (the run to read,
 * the most rows, the file to write), and how an answer that is a file is written or given.
 */
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { Unanswered } from "./workbench/source.ts"

/** Where a question's run comes from. */
export const Source = Schema.String.annotate({
  description: "A trace bundle (.ndjson as ED_BUNDLE writes it, .json, .bin), a span log's file or a folder of them " +
    "(default: the latest run under .cache/telemetry), `jaeger:<service>[?limit=20&lookback=1h]` for a service's " +
    "latest traces in Jaeger, or `trace:<id>` for one trace."
})
export const from = Schema.optionalKey(Source)
export const log = Schema.optionalKey(
  Schema.String.annotate({ description: "`from`, by the name the ed_spans_* tools gave it." })
)
/** The most rows, none below 0; a row not answered with is counted in the answer's `more`. */
export const limit = Schema.optionalKey(Schema.Natural.annotate({ description: "The most rows to answer with." }))
export const out = Schema.optionalKey(
  Schema.String.annotate({ description: "A file to write the answer to, in place of answering with it." })
)

/** The first `n` of `all` (40 unless given), and how many of them are left out. */
export const firstOf = <A>(all: ReadonlyArray<A>, n: number = 40) => {
  const shown = Array.take(all, n)
  return { shown, more: all.length - shown.length }
}

/** A source that could not be read (a folder that does not list, a file that is not there) as an answer saying why. */
export const unreadable = (what: string) => (error: { readonly message: string }): Unanswered =>
  new Unanswered({ message: `${what}: ${error.message}`, reason: "source" })

/** What a question that writes a file answers: the file, or the text it would hold; its size, and what it counts. */
export const Written = Schema.Struct({
  file: Schema.optionalKey(Schema.String),
  bytes: Schema.Int,
  count: Schema.Int.annotate({ description: "What the text holds: a trace's events, a flamegraph's stacks." }),
  text: Schema.optionalKey(Schema.String)
})
export type Written = typeof Written.Type

const encoder = new TextEncoder()

/** Writes `content` to `file` (its folder made), the failure an answer that says why. */
export const writeTo = Effect.fn("effect-diagram/dev/writeTo")(function*(file: string, content: string | Uint8Array) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const written = path.resolve(file)
  yield* Effect.mapError(
    Effect.andThen(
      fs.makeDirectory(path.dirname(written), { recursive: true }),
      typeof content === "string" ? fs.writeFileString(written, content) : fs.writeFile(written, content)
    ),
    (error) => new Unanswered({ message: `could not write ${written}: ${error.message}`, reason: "output" })
  )
  return written
})

/** The text as the answer, or written to `file` when one is named. */
export const written = (file: string | undefined, text: string, count: number) => {
  const bytes = encoder.encode(text).length
  return file === undefined
    ? Effect.succeed<Written>({ bytes, count, text })
    : Effect.map(writeTo(file, text), (path): Written => ({ file: path, bytes, count }))
}

export const showWritten = (w: Written): string =>
  w.text ?? `wrote ${w.file ?? ""}: ${ByteSize.format(ByteSize.bytes(w.bytes))}, ${w.count} items`

/**
 * The `store` question (`./questions.ts`): which runs hold what, asked of the index of the bundles under a folder
 * (`./store.ts`) and not of each bundle.
 */
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { firstOf, limit, unreadable } from "./asking.ts"
import { question } from "./question.ts"
import * as Spans from "./spans.ts"
import * as Store from "./store.ts"
import { SPAN_LOGS } from "./telemetry.ts"
import * as Text from "./workbench/text.ts"

/** The most traces and span names of a run an answer lists; `count` and `list` ask the run itself for the rest. */
const LISTED = 12

/** A run the store holds: the source to name it by, and what the index says of it. */
const Found = Schema.Struct({
  source: Schema.String.annotate({ description: "The bundle's file, to name as `from`." }),
  ...Store.Row.mapFields(({ bytes, clipped: _clipped, file: _file, mtimeMs: _mtimeMs, ...said }) => ({
    ...said,
    bytes
  })).fields
})

/** The questions' answer about every run: those a query picks, by the index of their bundles. */
export const store = question({
  name: "store",
  description: "Which runs hold what: the trace bundles under a folder (.cache/telemetry unless given), the latest " +
    "first, picked by a trace, a span's name, a part of the library, a tag, a seed, what froze them, whether " +
    "something in them failed, and how long they took. Each has the source to name as `from`. Asked of an index, so " +
    "only bundles new or changed since it was made are read.",
  input: Schema.Struct({
    folder: Schema.optionalKey(Schema.String.annotate({ description: "The folder the bundles are under." })),
    runs: Schema.optionalKey(Schema.Array(Schema.NonEmptyString).annotate({ description: "Only these runs." })),
    trace: Schema.optionalKey(Schema.String.annotate({ description: "Only runs that hold this trace." })),
    name: Schema.optionalKey(
      Schema.String.annotate({ description: "Only runs with a span whose name has this text (`draw`)." })
    ),
    subsystem: Schema.optionalKey(
      Schema.String.annotate({ description: "Only runs a part of the library ran in (`layout`)." })
    ),
    where: Schema.optionalKey(
      Spans.pairs("Only runs with these tags, of their meta or their spans, as text: `type=packet`.")
    ),
    seed: Schema.optionalKey(Schema.Int.annotate({ description: "Only runs that drew from this seed." })),
    kind: Schema.optionalKey(Schema.String.annotate({
      description: "Only runs something froze, by how the reason begins (`failure`, `lint`, `jank`, `latency`)."
    })),
    failed: Schema.optionalKey(
      Schema.Boolean.annotate({ description: "Only runs something failed in (or, false, nothing did)." })
    ),
    minMs: Schema.optionalKey(Schema.Finite.annotate({ description: "Only runs at least this long, in ms." })),
    limit
  }),
  output: Schema.Struct({
    runs: Schema.Array(Found),
    matched: Schema.Int,
    total: Schema.Int,
    more: Schema.Int,
    read: Schema.Int.annotate({ description: "The bundles read to bring the index up to date." }),
    past: Schema.Int.annotate({ description: "The bundles past the most an index holds, the oldest, not asked." }),
    unread: Schema.Array(Store.Unread)
  }),
  run: Effect.fn("effect-diagram/dev/store")(function*({ folder = SPAN_LOGS, limit: most, ...query }) {
    const path = yield* Path.Path
    const { indexed, past, read, rows, unread } = yield* Effect.mapError(
      Store.search(folder, query),
      unreadable(`cannot index the runs under ${folder}`)
    )
    const { more, shown } = firstOf(rows, most ?? 20)
    return {
      runs: Array.map(shown, ({ clipped: _clipped, file, mtimeMs: _mtimeMs, ...said }) => ({
        ...said,
        source: path.join(folder, file),
        traceIds: Array.take(said.traceIds, LISTED),
        spanNames: Array.take(said.spanNames, LISTED)
      })),
      matched: rows.length,
      total: indexed,
      more,
      read,
      past,
      // A `.json` that is no bundle is some other file: only what says it is a bundle and does not read is said.
      unread: Array.filter(unread, (file) => path.extname(file.file) !== ".json")
    }
  }),
  show: ({ matched, more, past, runs, total, unread }) =>
    Array.join([
      Text.table(
        ["source", "run", "began", "ms", "spans", "events", "failed", "frozen by", "seeds"],
        Array.map(runs, (r) => [
          r.source,
          r.run,
          DateTime.formatIso(DateTime.makeUnsafe(r.startMs)),
          Text.ms(r.durationMs),
          `${r.spans}`,
          `${r.events}`,
          r.hasErrors ? "FAILED" : "",
          r.triggerReason ?? "",
          Array.join(Array.take(r.seeds, 4), ", ")
        ]),
        ["l", "l", "l", "r", "r", "r", "l", "l", "l"]
      ),
      `${matched} of ${total} runs${more === 0 ? "" : `, ${more} more`}${
        past === 0 ? "" : `, ${past} older not indexed`
      }`,
      ...Array.map(unread, (file) => `could not read ${file.file}: ${file.reason}`)
    ], "\n")
})

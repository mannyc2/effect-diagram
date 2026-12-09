// A model's streamed answer, drawn as it arrives, from a recording. `Diagram.prefixes` reads JSON text as it
// streams: after each chunk that completes a part, the text so far (a half-written part left for later, open lists
// closed) is salvaged and drawn; while text is left out, an `omitted` warning says how much. A live stream draws as
// chunks arrive, a newer one cancelling a stale layout; a recording is replayed here chunk by chunk, the drawing
// taken after each, so the tour costs nothing and the same recording is a test.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { dataJson } from "../../src/files.ts"

export const { value: recordings } = dataJson(
  "genui-answers.json",
  Schema.Struct({
    tour: Schema.Struct({ question: Schema.String, chunks: Schema.Array(Schema.String) }),
    paste: Schema.Struct({ question: Schema.String, answers: Schema.Array(Schema.String) }),
    stress: Schema.Struct({ question: Schema.String, chunks: Schema.Array(Schema.String) })
  })
)

/** The drawing after each chunk of a recorded answer: what a reader saw as it streamed in. */
export const replay = <M, E>(diagram: Diagram.Diagram<M, E>, chunks: ReadonlyArray<string>, width = 390) =>
  Effect.forEach(
    Array.map(chunks, (_, i) => chunks.slice(0, i + 1)),
    (sofar) =>
      Stream.runLast(Diagram.prefixes(diagram)(Stream.fromIterable(sofar), { width })).pipe(
        Effect.map(Option.getOrUndefined)
      ),
    { concurrency: 1 }
  ).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))

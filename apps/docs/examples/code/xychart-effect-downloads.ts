// A year of daily downloads, fetched in an Effect program and drawn weekly. `downloads` asks npm's API through the
// HttpClient service: a non-2xx status is an error, the body is decoded by its Schema, and the days are summed
// into weeks ending on the last day npm counted. The program is run here with a client that answers as npm did when
// the data was read (the answer committed in examples/data), so nothing is fetched; give it FetchHttpClient.layer
// and the same program reads the live API.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import { XyChart } from "effect-diagram/types/xychart"
import { mermaid } from "effect-diagram/types/xychart/mermaid"
import * as Effect from "effect/Effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { data } from "../../src/files.ts"

const Answer = Schema.Struct({
  start: Schema.String,
  end: Schema.String,
  package: Schema.String,
  downloads: Schema.Array(Schema.Struct({ day: Schema.String, downloads: Schema.Finite }))
})

export const url = "https://api.npmjs.org/downloads/range/last-year/effect"

/** The program: the last year of daily downloads, as npm's API serves them. */
export const downloads = HttpClient.get(url).pipe(
  Effect.flatMap(HttpClientResponse.filterStatusOk),
  Effect.flatMap(HttpClientResponse.schemaBodyJson(Answer))
)

/** Weeks of seven days ending on the answer's last day; a first week short of seven days is left out. */
export const weekly = (answer: typeof Answer.Type) => {
  const days = answer.downloads
  const weeks = Math.floor(days.length / 7)
  return Array.from(
    { length: weeks },
    (_, w) => days.slice(days.length - 7 * (weeks - w), days.length - 7 * (weeks - w - 1))
  )
    .map((week) => ({ end: week.at(-1)?.day ?? "", total: week.reduce((n, d) => n + d.downloads, 0) }))
}

/** The chart of the weeks: a line through each week's total, in millions, the weeks numbered across. */
export const chart = (answer: typeof Answer.Type) => {
  const weeks = weekly(answer)
  return {
    title: `Weekly downloads of ${answer.package}, millions`,
    x: {
      title: `week (1 ends ${weeks[0]?.end}, ${weeks.length} ends ${weeks.at(-1)?.end})`,
      min: 1,
      max: weeks.length
    },
    y: { title: "millions a week" },
    series: [{ kind: "line" as const }],
    rows: weeks.map((w, i) => ({ label: String(i + 1), values: [Math.round(w.total / 1e5) / 10] }))
  }
}

/** A client that answers every request as npm did on the day the data was read. */
const committed = Layer.succeed(HttpClient.HttpClient)(
  HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response(answered, { status: 200 })))
  )
)
const { source: _source, fetched: _fetched, note: _note, ...answer } = JSON.parse(
  data("npm-effect-downloads.json").text
)
const answered = JSON.stringify(answer)

/** The program run on the committed answer, and its chart drawn at a phone's width. */
export const run = downloads.pipe(
  Effect.flatMap((a) => Diagram.draw(XyChart)(chart(a), { width: 390 }).pipe(Effect.map((drawn) => ({ a, drawn })))),
  Effect.provide(committed),
  Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
)

/** The chart's Mermaid: the example's text. */
export const text = Schema.encodeSync(mermaid.codec)(chart(Schema.decodeUnknownSync(Answer)(answer)))

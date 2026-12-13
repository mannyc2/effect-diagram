// A diagram fed by a Stream. Each quake of M4.5 or more arrives in time order, as a poll of the USGS feed would
// deliver it; `Stream.scan` folds them into one chart model after another, and each is drawn. (`Diagram.scenes`
// is the form for a feed that outruns drawing: a newer model cancels a stale layout, and only the newest is drawn.)
// Successive scenes pair their marks by key, so `Transition.between` brings in the new quake's bar and moves the rest. The
// feed was read once and committed; nothing is fetched here.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import { XyChart } from "effect-diagram/types/xychart"
import { mermaid } from "effect-diagram/types/xychart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { dataJson } from "../../src/files.ts"

const Quake = Schema.Struct({ id: Schema.String, mag: Schema.Finite, place: Schema.String, time: Schema.String })
const { value } = dataJson(
  "usgs-quakes-day.json",
  Schema.Struct({ generated: Schema.String, quakes: Schema.Array(Quake) })
)
// The feed's times are ISO 8601, one length each, so their text sorts as time does.
export const quakes = Array.sortWith(
  Array.filter(value.quakes, (q) => q.mag >= 4.5),
  (q: typeof Quake.Type) => q.time,
  String.Order
)

/** The chart of the quakes seen so far: one bar each, labelled by its UTC time. */
const chart = (seen: ReadonlyArray<typeof Quake.Type>) => ({
  title: "Earthquakes of M4.5 and more, in one day (UTC)",
  y: { title: "magnitude", min: 4, max: 6 },
  series: [{ kind: "bar" as const }],
  rows: Array.map(seen, (q) => ({ label: String.slice(q.time, 11, 16), values: [q.mag] }))
})

export const models = Stream.fromIterable(quakes).pipe(
  Stream.scan((): ReadonlyArray<typeof Quake.Type> => [], (seen, q) => [...seen, q]),
  Stream.drop(1),
  Stream.map(chart)
)

/** Every drawing, one per quake, at a phone's width; and each new quake playing in from the drawing before it. */
export const run = Stream.runCollect(Stream.mapEffect(models, (model) => Diagram.draw(XyChart, model, { width: 390 })))
  .pipe(
    Effect.map((drawings) => ({
      drawings,
      plays: Array.map(drawings.slice(1), (d, i) => Transition.between(drawings[i]!.scene, d.scene))
    })),
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
  )

/** The last model, as Mermaid: the example's text. */
export const text = Result.getOrThrow(Schema.encodeResult(mermaid.codec)(chart(quakes)))

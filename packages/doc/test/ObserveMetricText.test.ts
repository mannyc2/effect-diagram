/**
 * Metrics as text and as an export request, whole: snapshots written down here, and what OpenMetrics 1.0 and OTLP/JSON
 * make of them by their own rules.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"

type Snapshot = Metric.Metric.Snapshot
type Rest = Partial<Pick<Snapshot, "description" | "attributes">>
const rest = ({ attributes, description }: Rest) => ({ attributes, description })
const gauge = (id: string, value: number, more: Rest = {}): Snapshot => ({
  id,
  type: "Gauge",
  ...rest(more),
  state: { value }
})
const counter = (id: string, count: number | bigint, incremental: boolean, more: Rest = {}): Snapshot => ({
  id,
  type: "Counter",
  ...rest(more),
  state: { count, incremental }
})
const frequency = (id: string, occurrences: ReadonlyArray<readonly [string, number]>, more: Rest = {}): Snapshot => ({
  id,
  type: "Frequency",
  ...rest(more),
  state: { occurrences: new Map(occurrences) }
})
const summary: Snapshot = {
  id: "ms",
  type: "Summary",
  ...rest({}),
  state: { quantiles: [[0.5, 3], [0.9, undefined], [0.99, Infinity]], count: 4, min: 1, max: 7, sum: 10 }
}
/** Two of up to 1, none more up to 5, and four past that. */
const histogram: Snapshot = {
  id: "size",
  type: "Histogram",
  ...rest({ attributes: { le: "mine" } }),
  state: { buckets: [[1, 2], [5, 2], [Infinity, 6]], count: 6, min: -1, max: Infinity, sum: NaN }
}

const all = [
  gauge("queue.length", -Infinity, { attributes: { b: "2", "a-1": "x\"y\\z\nw" } }),
  histogram,
  counter("draws_total", 12n, true, { description: "how \"many\"\nso far", attributes: { type: "flow" } }),
  frequency("kinds", [["b", 2], ["a", 1]], { attributes: { key: "mine" } }),
  summary,
  counter("draws_total", 3, true, { attributes: { type: "er" } }),
  counter("balance", -2, false)
]

describe("Observe.openMetrics", () => {
  it("prints a family for each name, in order, its series under it, each kind by its own rule", () => {
    expect(String.split(Observe.openMetrics(all), "\n")).toEqual([
      // What may go down is a gauge, whatever its metric is.
      "# TYPE balance gauge",
      "balance -2",
      "# TYPE draws counter",
      "# HELP draws how \\\"many\\\"\\nso far",
      "draws_total{type=\"flow\"} 12",
      "draws_total{type=\"er\"} 3",
      // A label of the metric's own that has a sample's name steps aside.
      "# TYPE kinds counter",
      "kinds_total{exported_key=\"mine\",key=\"a\"} 1",
      "kinds_total{exported_key=\"mine\",key=\"b\"} 2",
      "# TYPE ms summary",
      "ms{quantile=\"0.5\"} 3",
      "ms{quantile=\"0.99\"} +Inf",
      "ms_count 4",
      "ms_sum 10",
      "# TYPE queue_length gauge",
      "queue_length{a_1=\"x\\\"y\\\\z\\nw\",b=\"2\"} -Inf",
      "# TYPE size histogram",
      "size_bucket{exported_le=\"mine\",le=\"1\"} 2",
      "size_bucket{exported_le=\"mine\",le=\"5\"} 2",
      "size_bucket{exported_le=\"mine\",le=\"+Inf\"} 6",
      "size_count{le=\"mine\"} 6",
      "size_sum{le=\"mine\"} NaN",
      "# EOF",
      ""
    ])
  })

  it("prints one of two labels spelled alike, and a name that is only `_total` as it is", () => {
    expect(Observe.openMetrics([
      gauge("g", 1, { attributes: { a_b: "second", "a.b": "first" } }),
      counter("_total", 1, true)
    ])).toBe("# TYPE _total counter\n_total_total 1\n# TYPE g gauge\ng{a_b=\"first\"} 1\n# EOF\n")
    expect(Observe.openMetrics([])).toBe("# EOF\n")
  })

  it.effect("prints of an exemplar what fits in 128 characters, by name, however many units each is", () =>
    Effect.gen(function*() {
      const sizes = Observe.exemplarHistogram("exemplar_text", { boundaries: [1] })
      yield* TestClock.adjust(1500)
      // `trace_id` and 32, `span_id` and 16 are 63; `a` and 30 more are 94, `c` and 33 are 128, and `b` never fits.
      const attributes = {
        c: String.repeat("🙂", 33),
        b: String.repeat("b", 34),
        a: String.repeat("a", 30),
        "span.id": "x"
      }
      const span = yield* sizes.record(0.5, { exemplar: attributes }).pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("one")
      )
      const snapshots = Array.filter(yield* Metric.snapshot, (s) => s.id === "exemplar_text")
      const line = Array.findFirst(
        String.split(Observe.openMetrics(snapshots, [sizes]), "\n"),
        String.includes("le=\"1\"")
      )
      expect(line).toEqual(Option.some(
        `exemplar_text_bucket{le="1"} 1 # {trace_id="${span.traceId}",span_id="${span.spanId}",a="${attributes.a}",c="${attributes.c}"} 0.5 1.5`
      ))
    }).pipe(Effect.provideService(Metric.MetricRegistry, new Map())))
})

describe("Observe.otlpJson", () => {
  const of = (snapshots: ReadonlyArray<Snapshot>, startTimeUnixNano?: string) =>
    Observe.otlpJson(snapshots, { service: "svc", timeUnixNano: "7", startTimeUnixNano })
  const request = (metrics: ReadonlyArray<object>) => ({
    resourceMetrics: [{
      resource: { attributes: [{ key: "service.name", value: { stringValue: "svc" } }] },
      scopeMetrics: [{ scope: { name: "effect-diagram" }, metrics }]
    }]
  })
  const said = (key: string, stringValue: string) => ({ key, value: { stringValue } })

  it("is one metric for each name, in order, its points its label sets, each number as protobuf's JSON has it", () => {
    const times = { startTimeUnixNano: "5", timeUnixNano: "7" }
    expect(of(all, "5")).toEqual(request([
      {
        name: "balance",
        sum: {
          aggregationTemporality: 2,
          isMonotonic: false,
          dataPoints: [{ attributes: [], ...times, asDouble: -2 }]
        }
      },
      {
        name: "draws_total",
        description: "how \"many\"\nso far",
        sum: {
          aggregationTemporality: 2,
          isMonotonic: true,
          dataPoints: [
            { attributes: [said("type", "flow")], ...times, asInt: "12" },
            { attributes: [said("type", "er")], ...times, asDouble: 3 }
          ]
        }
      },
      {
        name: "kinds",
        sum: {
          aggregationTemporality: 2,
          isMonotonic: true,
          dataPoints: [
            { attributes: [said("key", "mine"), said("key", "b")], ...times, asInt: "2" },
            { attributes: [said("key", "mine"), said("key", "a")], ...times, asInt: "1" }
          ]
        }
      },
      {
        name: "ms",
        summary: {
          dataPoints: [{
            attributes: [],
            ...times,
            count: "4",
            sum: 10,
            quantileValues: [{ quantile: 0.5, value: 3 }, { quantile: 0.99, value: "Infinity" }]
          }]
        }
      },
      {
        name: "queue.length",
        gauge: {
          dataPoints: [{ attributes: [said("a-1", "x\"y\\z\nw"), said("b", "2")], ...times, asDouble: "-Infinity" }]
        }
      },
      {
        name: "size",
        histogram: {
          aggregationTemporality: 2,
          dataPoints: [{
            attributes: [said("le", "mine")],
            ...times,
            count: "6",
            sum: "NaN",
            min: -1,
            max: "Infinity",
            // Not running totals: how many fell in each bucket.
            bucketCounts: ["2", "0", "4"],
            explicitBounds: [1, 5],
            exemplars: []
          }]
        }
      }
    ]))
  })

  it("has no least or most for a histogram nothing was recorded in, and starts when it ends unless told", () => {
    const state = { buckets: [[1, 0]] as Array<[number, number]>, count: 0, min: 0, max: 0, sum: 0 }
    const none: Snapshot = { id: "none", type: "Histogram", ...rest({}), state }
    expect(of([none])).toEqual(request([{
      name: "none",
      histogram: {
        aggregationTemporality: 2,
        dataPoints: [{
          attributes: [],
          startTimeUnixNano: "7",
          timeUnixNano: "7",
          count: "0",
          sum: 0,
          bucketCounts: ["0", "0"],
          explicitBounds: [1],
          exemplars: []
        }]
      }
    }]))
  })
})

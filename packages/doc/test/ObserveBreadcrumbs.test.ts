/**
 * What a capture says of a run that has not ended: each span begun and not ended is a breadcrumb, bounded, gone once
 * the span ends; a host's metric readings kept beside them; both through the bundle's lines and back, and bundles
 * written without them read as they were. And the part of the library a span and a log line are of.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Logger from "effect/Logger"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"

const names = (capture: Observe.Capture) => Array.map(capture.breadcrumbs(), (b) => b.name)
const reading = (value: number): Observe.MetricRecord => ({
  name: "draws",
  kind: "counter",
  value,
  tags: { type: "flowchart" },
  timestampMs: value
})
const encodeLine = Schema.encodeEffect(Observe.BundleLineJson)
const decodeLine = Schema.decodeEffect(Observe.BundleLineJson)
const decodeBundle = Schema.decodeEffect(Observe.TraceBundleJson)
const roundTrip = (bundle: Observe.TraceBundle) =>
  Effect.forEach(Observe.linesOf(bundle), (line) => Effect.flatMap(encodeLine(line), decodeLine), { concurrency: 1 })

describe("breadcrumbs", () => {
  it.effect("a span that hangs is in the bundle with its fiber, parent and attributes so far, until it ends", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const gate = yield* Deferred.make<void>()
      const hung = Effect.gen(function*() {
        yield* Effect.annotateCurrentSpan("round", 3)
        yield* Deferred.await(gate)
      }).pipe(
        Effect.withSpan("effect-diagram/Elk/layout", { attributes: { nodes: 9 } }),
        Effect.withSpan("effect-diagram/draw")
      )
      yield* TestClock.adjust(5)
      const fiber = yield* Effect.forkChild(hung)
      yield* Effect.yieldNow
      const [draw, layout] = capture.breadcrumbs()
      expect(draw).toEqual({
        trace: layout?.trace,
        id: layout?.parent,
        name: "effect-diagram/draw",
        start: 5,
        ms: 0,
        ok: true,
        fiber: `#${fiber.id}`,
        attrs: {}
      })
      expect(layout).toMatchObject({ start: 5, attrs: { nodes: 9, round: 3 } })
      expect(capture.spans()).toEqual([])
      expect(capture.bundle().breadcrumbs).toEqual([draw, layout])
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(fiber)
      expect("breadcrumbs" in capture.bundle()).toBe(false)
      expect(Array.map(capture.spans(), (s) => [s.name, s.fiber])).toEqual([
        ["effect-diagram/Elk/layout", `#${fiber.id}`],
        ["effect-diagram/draw", `#${fiber.id}`]
      ])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test" }))))

  it.effect("only so many are kept: the first begun is let go, but none open when the recorder froze", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const open = (name: string) => Effect.makeSpan(name)
      yield* open("a")
      yield* open("b")
      yield* Effect.makeSpan("quiet", { sampled: false })
      yield* open("c")
      expect(names(capture)).toEqual(["b", "c"])
      capture.recorder.freeze()
      yield* open("d")
      expect(names(capture)).toEqual(["b", "c"])
      capture.clear()
      expect(names(capture)).toEqual([])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", breadcrumbs: 2 }))))
})

describe("metric records", () => {
  it.effect("the last readings are kept, frozen or not", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.makeCapture({ service: "test", metrics: 2 })
      expect("metrics" in capture.bundle()).toBe(false)
      capture.recorder.freeze()
      for (const value of [1, 2, 3, 4, 5]) {
        capture.recordMetric(reading(value))
        expect(Array.map(capture.metrics(), (m) => m.value)).toEqual(value === 1 ? [1] : [value - 1, value])
      }
      expect(capture.bundle().metrics).toEqual([reading(4), reading(5)])
      capture.clear()
      expect(capture.metrics()).toEqual([])
    }))

  it.effect("4096 of them unless told", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.makeCapture({ service: "test" })
      for (let value = 1; value <= 4098; value++) capture.recordMetric(reading(value))
      const kept = capture.metrics()
      expect([kept.length, kept[0]?.value, kept.at(-1)?.value]).toEqual([4096, 3, 4098])
    }))
})

describe("bundle lines", () => {
  const crumb: Observe.SpanData = { trace: "t", id: "s", name: "open", start: 7, ms: 0, ok: true, attrs: { k: 1 } }
  const old: Observe.TraceBundle = {
    version: 1,
    service: "test",
    run: "r",
    started: 9,
    spans: [],
    entries: [],
    dropped: 0
  }

  it.effect("breadcrumbs and metrics go out as lines and come back, an exemplar's ids too", () =>
    Effect.gen(function*() {
      const metrics = [reading(1), { ...reading(2), traceId: "t", spanId: "s" }]
      const bundle = { ...old, breadcrumbs: [crumb], metrics }
      const lines = yield* roundTrip(bundle)
      expect(Array.map(lines, (l) => l._tag)).toEqual(["Header", "Breadcrumb", "Metric", "Metric", "Footer"])
      expect(Observe.bundleOfLines(lines)).toEqual(bundle)
      // With no header, a run began at the first thing it holds.
      expect(Observe.bundleOfLines([{ _tag: "Breadcrumb", breadcrumb: crumb }]).started).toBe(7)
    }))

  it.effect("a bundle written without them reads as it was", () =>
    Effect.gen(function*() {
      expect(Observe.bundleOfLines(yield* roundTrip(old))).toEqual(old)
      const text = `{"version":1,"service":"test","run":"r","started":9,"spans":[],"entries":[],"dropped":0}`
      expect(yield* decodeBundle(text)).toEqual(old)
    }))
})

describe("subsystem", () => {
  it("a span's name says its part of the library, and another's says none", () => {
    const of = (name: string) => [name, Observe.subsystemOf(name)]
    const said = [
      ["effect-diagram/draw", "draw"],
      ["effect-diagram/layout/solve", "layout"],
      ["effect-diagram/drag/render", "drag"],
      ["effect-diagram/board/commit", "board"],
      ["effect-diagram/render/svg", "render"],
      ["effect-diagram/Png/write", "render"],
      ["effect-diagram/Cli/render", "cli"],
      ["effect-diagram/toString/x", "toString"],
      ["effect-diagram/", undefined],
      ["http.request", undefined]
    ]
    expect(Array.map(said, ([name]) => of(name ?? ""))).toEqual(said)
  })

  it.effect("a log line is of its span's part, or of the one it is annotated with, said once in logfmt", () =>
    Effect.gen(function*() {
      const lines: Array<Observe.CorrelatedLine> = []
      const printed: Array<string> = []
      const loggers = Logger.layer([
        Logger.map(Observe.correlatedLogger, (line) => void lines.push(line)),
        Logger.map(Observe.correlatedLogFmt, (line) => void printed.push(line))
      ])
      yield* Effect.gen(function*() {
        yield* Effect.log("outside")
        yield* Effect.log("foreign").pipe(Effect.withSpan("http.request"))
        yield* Effect.log("inside").pipe(Effect.withSpan("effect-diagram/drag/render"))
        yield* Effect.log("said").pipe(
          Effect.annotateLogs("subsystem", "billing"),
          Effect.withSpan("effect-diagram/drag/render")
        )
      }).pipe(Effect.provide(loggers))
      expect(Array.map(lines, (l) => l.subsystem)).toEqual([undefined, undefined, "drag", "billing"])
      expect("subsystem" in (lines[0] ?? {})).toBe(false)
      expect(printed[2]).toMatch(/ message=inside .* subsystem=drag$/)
      expect(String.split(printed[3] ?? "", "subsystem=").length).toBe(2)
    }))
})

/**
 * The layer-0 Observe contract, hardened: a tracked scope is told closed however it ends (a finalizer that dies, an
 * interrupt between its opening and its closing being handed on) and finalizes as the scope around it would; a span
 * the tracer made off files nothing; exemplars follow the series the metric attributes in effect make, keep a bucket's
 * tail outlier and print as OpenMetrics allows; span events go back and forth with no fields, an `undefined` field or a
 * `__proto__` key; `freeze` reaches a flight recorder through any wrapper; the live clock reads the wall clock at most
 * once a second and times work by the monotonic one. Every number worked by hand.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { assert, describe, expect, it, vi } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Logger from "effect/Logger"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Scheduler from "effect/Scheduler"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isScopeEvent = /*#__PURE__*/ eventIs("ScopeEvent")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

const cacheHit: Observe.Event = { _tag: "CacheOp", cache: "visual", op: "hit", key: "a" }
const pass0: Observe.Event = { _tag: "PassSnapshot", stage: "draw/pass", pass: 0, boxes: [] }
const failure: Observe.Event = { _tag: "Failure", severity: "Error", tag: "Boom", message: "boom", defect: true }

const printJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))
const parseAttributes = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
)

/** `self` with a metric registry of its own, so no other test's series is in its snapshot. */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.provideService(self, Metric.MetricRegistry, new Map())

/** The scope events a recorder kept. */
const scopeEvents = (r: Observe.FlightRecorder) =>
  Array.flatMap(r.snapshot(), ({ event }) => (isScopeEvent(event) ? [event] : []))

describe("trackScope", () => {
  it.effect("a scope whose finalizer dies is still told closed, with the finalizers it ran and its exit", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.FIBER })
      const exit = yield* Effect.exit(
        Effect.scoped(
          Effect.gen(function*() {
            yield* Effect.addFinalizer(() => Effect.die("finalizer"))
            yield* TestClock.adjust(3)
          }).pipe(Observe.trackScope("render"))
        ).pipe(Observe.withSink(r))
      )
      assert(Exit.isFailure(exit))
      expect(Cause.hasDies(exit.cause)).toBe(true)
      const [open, close] = scopeEvents(r)
      expect([open, close]).toMatchObject([
        { _tag: "ScopeEvent", scope: "render", op: "open" },
        { _tag: "ScopeEvent", scope: "render", op: "close", ms: 3, finalizers: 1, exit: "Success" }
      ])
      expect(close?.id).toBe(open?.id)
      expect(Observe.openScopes(r.snapshot())).toEqual([])
    }))

  it.effect("scopes of one name open at once each have an id of their own, their open and close sharing it", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.FIBER })
      // Each job holds its scope open until both have opened theirs.
      const gate = yield* Deferred.make<void>()
      const job = (finalizers: number) =>
        Effect.scoped(
          Effect.andThen(
            Effect.forEach(Array.range(1, finalizers), () => Effect.addFinalizer(() => Effect.void), {
              concurrency: 1,
              discard: true
            }),
            Deferred.await(gate)
          ).pipe(Observe.trackScope("job"))
        )
      const jobs = yield* Effect.forEach([1, 2], job, { concurrency: 2, discard: true }).pipe(
        Observe.withSink(r),
        Effect.forkChild
      )
      for (let turn = 0; turn < 1_000 && r.size < 2; turn++) yield* Effect.yieldNow
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(jobs)
      const events = scopeEvents(r)
      const ids = (op: "open" | "close") => Array.map(Array.filter(events, (e) => e.op === op), (e) => e.id)
      expect(new Set(ids("open")).size).toBe(2)
      expect(Array.every(ids("open"), (id) => id !== undefined)).toBe(true)
      expect(new Set(ids("close"))).toEqual(new Set(ids("open")))
      // Each close tells the finalizers of the scope its id names: one job held 1, the other 2.
      const finalizersById = new Map(
        Array.map(Array.filter(events, (e) => e.op === "close"), (e) => [e.id, e.finalizers])
      )
      expect(new Set(finalizersById.values())).toEqual(new Set([1, 2]))
      expect(Array.map(Array.take(events, 2), (e) => e.op)).toEqual(["open", "open"])
    }))

  it.effect("a tracked scope is one finalizer of the scope around it", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.FIBER })
      yield* Effect.scoped(Effect.void.pipe(Observe.trackScope("inner"), Observe.trackScope("outer"))).pipe(
        Observe.withSink(r)
      )
      // The outer scope holds the inner one's closing and nothing else; the inner one holds nothing.
      expect(Array.map(scopeEvents(r), (e) => [e.scope, e.op, e.finalizers])).toEqual([
        ["outer", "open", undefined],
        ["inner", "open", undefined],
        ["inner", "close", 0],
        ["outer", "close", 1]
      ])
    }))

  it.effect("its finalizers run as the scope around it runs its own: in parallel under a parallel one", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.FIBER })
      const finalizersOf = (track: boolean) =>
        Effect.gen(function*() {
          const log: Array<string> = []
          const finalizer = (name: string) =>
            Effect.addFinalizer(() =>
              Effect.sync(() => log.push(`${name} start`)).pipe(
                Effect.andThen(Effect.yieldNow),
                Effect.andThen(Effect.sync(() => log.push(`${name} end`)))
              )
            )
          const body = Effect.andThen(finalizer("a"), finalizer("b"))
          const scope = yield* Scope.make("parallel")
          yield* (track ? Observe.trackScope("pool")(body) : body).pipe(Scope.provide(scope))
          yield* Scope.close(scope, Exit.void)
          return log
        }).pipe(Observe.withSink(r))
      const untracked = yield* finalizersOf(false)
      // In parallel: both finalizers start before either ends.
      expect(new Set(Array.take(untracked, 2))).toEqual(new Set(["a start", "b start"]))
      expect(yield* finalizersOf(true)).toEqual(untracked)
      expect(Array.map(scopeEvents(r), (e) => [e.op, e.finalizers])).toEqual([["open", undefined], ["close", 2]])
    }))

  it.effect("a scope told open is told closed, though an interrupt lands as soon as it opens", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.FIBER })
      const scope = yield* Scope.make()
      // One instruction a turn: the tracked fiber yields between telling the scope open and handing on its closing.
      const fiber = yield* Effect.never.pipe(
        Observe.trackScope("gap"),
        Scope.provide(scope),
        Observe.withSink(r),
        Effect.provideService(Scheduler.MaxOpsBeforeYield, 1),
        Effect.forkChild
      )
      for (let turn = 0; turn < 1_000 && r.size === 0; turn++) yield* Effect.yieldNow
      expect(r.size).toBe(1)
      yield* Fiber.interrupt(fiber)
      yield* Scope.close(scope, Exit.void)
      expect(Array.map(scopeEvents(r), (e) => [e.op, e.finalizers, e.exit])).toEqual([
        ["open", undefined, undefined],
        ["close", 0, "Success"]
      ])
      expect(Observe.openScopes(r.snapshot())).toEqual([])
    }))
})

describe("a span the tracer made off", () => {
  it.effect("files no event under it: emit, bound and the recorder keep no trace", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL })
      yield* Observe.emit(cacheHit).pipe(Effect.withSpan("work"), Effect.withTracerEnabled(false), Observe.withSink(r))
      const sink = yield* Observe.bound(Observe.PASS).pipe(
        Effect.withSpan("layout"),
        Effect.withTracerEnabled(false),
        Observe.withSink(r)
      )
      sink?.emit(pass0)
      expect(r.snapshot()).toEqual([{ seq: 0, at: 0, event: cacheHit }, { seq: 1, at: 0, event: pass0 }])
    }))

  it.effect("gives a log line no trace context, under withTracerEnabled(false) and under without", () =>
    Effect.gen(function*() {
      const lines: Array<string> = []
      const capture = Logger.layer([Logger.map(Observe.correlatedJson, (line) => {
        lines.push(line)
      })])
      yield* Effect.log("off").pipe(Effect.withSpan("work"), Effect.withTracerEnabled(false), Effect.provide(capture))
      yield* Effect.log("without").pipe(Effect.withSpan("work"), Observe.without, Effect.provide(capture))
      expect(lines.length).toBe(2)
      for (const line of lines) {
        expect(line).not.toContain("trace_id")
        expect(line).not.toContain("noop")
      }
    }))

  it.effect("keeps no exemplar, nor does a span that is not sampled", () =>
    Effect.gen(function*() {
      const latency = Observe.exemplarHistogram("core_off_ms", { boundaries: [10] })
      yield* latency.record(1).pipe(Effect.withSpan("off"), Effect.withTracerEnabled(false))
      yield* latency.record(2).pipe(Effect.withSpan("unsampled", { sampled: false }))
      expect(latency.exemplars()).toEqual([])
      yield* latency.record(3).pipe(Effect.withSpan("on"))
      expect(Array.map(latency.exemplars(), (row) => row.exemplar.value)).toEqual([3])
    }).pipe(isolated))
})

describe("exemplarHistogram", () => {
  it.effect("keeps exemplars under the series the metric attributes in effect make, and prints them there", () =>
    Effect.gen(function*() {
      const latency = Observe.exemplarHistogram("core_draw_ms", { boundaries: [5, 10] })
      const span = yield* latency.record(3, { labels: { type: "flow" } }).pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("draw"),
        Effect.provideService(Metric.CurrentMetricAttributes, { region: "eu" })
      )
      expect(Array.map(latency.exemplars(), (row) => [row.labels, row.le, row.exemplar.value])).toEqual([
        [{ region: "eu", type: "flow" }, 5, 3]
      ])
      const snapshots = Array.filter(yield* Metric.snapshot, (s) => s.id === "core_draw_ms")
      expect(Array.map(snapshots, (s) => s.attributes)).toEqual([{ region: "eu", type: "flow" }])
      expect(Observe.openMetrics(snapshots, [latency])).toContain(
        `core_draw_ms_bucket{region="eu",type="flow",le="5"} 1 # {trace_id="${span.traceId}",span_id="${span.spanId}"} 3 0\n`
      )
    }).pipe(isolated))

  it.effect("its guard sees the metric attributes in effect too, so they cannot grow its series unbounded", () =>
    Effect.gen(function*() {
      const guard = Observe.cardinalityGuard(1)
      const latency = Observe.exemplarHistogram("core_guarded_ms", { boundaries: [5], guard })
      const inRegion = (region: string) => Effect.provideService(Metric.CurrentMetricAttributes, { region })
      yield* latency.record(1, { labels: { type: "flow" } }).pipe(inRegion("eu"))
      yield* latency.record(2, { labels: { type: "flow" } }).pipe(inRegion("us"))
      expect([guard.admitted("core_guarded_ms"), guard.overflowed("core_guarded_ms")]).toEqual([1, 1])
      const series = Array.filter(yield* Metric.snapshot, (s) => s.id === "core_guarded_ms")
      expect(new Set(Array.map(series, (s) => Observe.labelKey(s.attributes ?? {})))).toEqual(
        new Set([
          Observe.labelKey({ region: "eu", type: "flow" }),
          Observe.labelKey({ region: "__other__", type: "__other__" })
        ])
      )
    }).pipe(isolated))

  it.effect("a bucket keeps its largest value as its exemplar, the latest of equals", () =>
    Effect.gen(function*() {
      const latency = Observe.exemplarHistogram("core_tail_ms", { boundaries: [5] })
      const slow = yield* latency.record(4).pipe(Effect.andThen(Effect.currentSpan), Effect.withSpan("slow"))
      yield* latency.record(2).pipe(Effect.withSpan("fast"))
      expect(latency.exemplarOf({}, 5)).toMatchObject({ value: 4, spanId: slow.spanId })
      const again = yield* latency.record(4).pipe(Effect.andThen(Effect.currentSpan), Effect.withSpan("again"))
      expect(latency.exemplarOf({}, 5)).toMatchObject({ value: 4, spanId: again.spanId })
    }).pipe(isolated))

  it.effect("prints each label once, renames one that takes a sample's own name, and fits exemplars in 128 characters", () =>
    Effect.gen(function*() {
      const latency = Observe.exemplarHistogram("core_labels_ms", { boundaries: [5] })
      const labels = { le: "x", "a.b": "1", a_b: "2" }
      // `trace_id` is the exemplar's own and `n_o` is spelled twice; `9` is `_9`: 2 + 64 past the ids' 63 is 129.
      const exemplar = { trace_id: "forged", "n.o": "1", n_o: "2", "9": String.repeat(64)("y") }
      const span = yield* latency.record(3, { labels, exemplar }).pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("draw")
      )
      // 40 characters in 80 UTF-16 units: 63 + 1 + 40 is 104.
      const wide = String.repeat(40)("\u{1F600}")
      const tail = yield* latency.record(7, { labels, exemplar: { e: wide } }).pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("tail")
      )
      yield* Metric.update(Metric.withAttributes(Metric.frequency("core_kinds"), { key: "mine" }), "flow")
      const text = Observe.openMetrics(yield* Metric.snapshot, [latency])
      expect(text).toContain(
        `core_labels_ms_bucket{a_b="1",exported_le="x",le="5"} 1 # {trace_id="${span.traceId}",span_id="${span.spanId}",n_o="1"} 3 0\n`
      )
      expect(text).toContain(
        `core_labels_ms_bucket{a_b="1",exported_le="x",le="+Inf"} 2 # {trace_id="${tail.traceId}",span_id="${tail.spanId}",e="${wide}"} 7 0\n`
      )
      expect(text).toContain(`core_kinds_total{exported_key="mine",key="flow"} 1\n`)
    }).pipe(isolated))
})

describe("metric exports", () => {
  it.effect("a counter named `_total` keeps a family name, and one that may go down is a gauge", () =>
    Effect.gen(function*() {
      yield* Metric.update(Metric.counter("_total", { incremental: true }), 1)
      yield* Metric.update(Metric.counter("core_balance"), -3)
      const text = Observe.openMetrics(yield* Metric.snapshot)
      expect(text).toContain("# TYPE _total counter\n_total_total 1\n")
      expect(text).toContain("# TYPE core_balance gauge\ncore_balance -3\n")
    }).pipe(isolated))

  it.effect("OTLP/JSON holds a double that is no finite number as protobuf's JSON mapping has it", () =>
    Effect.gen(function*() {
      yield* Metric.update(Metric.gauge("core_ratio"), Number.NaN)
      yield* Metric.update(Metric.gauge("core_peak"), Number.POSITIVE_INFINITY)
      const json = yield* printJson(Observe.otlpJson(yield* Metric.snapshot, { service: "test", timeUnixNano: "1" }))
      expect(json).toContain(`"asDouble":"NaN"`)
      expect(json).toContain(`"asDouble":"Infinity"`)
      expect(json).not.toContain("null")
    }).pipe(isolated))
})

describe("span events", () => {
  it("a wide event with no fields goes back and forth", () => {
    const empty: Observe.Event = { _tag: "WideEvent", unit: "draw", ok: true, fields: {} }
    const form = Observe.toSpanEvent(empty)
    expect(Record.keys(form.attributes)).toEqual(["unit", "ok"])
    expect(Observe.fromSpanEvent(form.name, form.attributes)).toEqual(empty)
  })

  it("a field left `undefined` is left out, both ways", () => {
    const event: Observe.Event = { _tag: "CacheOp", cache: "visual", op: "hit" }
    Reflect.set(event, "key", undefined)
    expect(Record.keys(Observe.toSpanEvent(event).attributes)).toEqual(["cache", "op"])
    expect(Observe.fromSpanEvent("ed.obs.CacheOp", { cache: "visual", op: "hit", key: undefined, size: undefined }))
      .toEqual({ _tag: "CacheOp", cache: "visual", op: "hit" })
  })

  it.effect("a `__proto__` or `constructor` key is a key like any other, never the record's prototype", () =>
    Effect.gen(function*() {
      const read = yield* parseAttributes(
        `{"unit":"draw","ok":true,"fields.__proto__":"p","fields.constructor":"c"}`
      )
      const event = Observe.fromSpanEvent("ed.obs.WideEvent", read)
      assert(isWideEvent(event))
      expect(Record.keys(event.fields)).toEqual(["__proto__", "constructor"])
      expect(Record.get(event.fields, "__proto__")).toEqual(Option.some("p"))
      // A `__proto__` attribute made the fields' prototype would hand the codec a `unit` no attribute has.
      const forged = yield* parseAttributes(`{"ok":true,"fields.a":1,"__proto__":{"unit":"forged"}}`)
      expect(Observe.fromSpanEvent("ed.obs.WideEvent", forged)).toBeUndefined()
    }))
})

describe("freeze", () => {
  it.effect("the error reporter freezes the flight recorder behind withMask", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL })
      yield* ErrorReporter.report(Cause.die(new Error("boom"))).pipe(
        Effect.provide(ErrorReporter.layer([Observe.flightRecorderErrorReporter({ freeze: true })])),
        Observe.withMask(Observe.WIDE | Observe.FIBER),
        Observe.withSink(r)
      )
      expect(r.frozen).toBe(true)
      expect(r.tail(1)[0]?.event).toMatchObject({ _tag: "Failure", message: "boom" })
    }))

  it("bind, narrow and tee hand freeze on, to every sink a tee holds", () => {
    const made = () => Observe.ringBuffer({ mask: Observe.ALL, now: () => 0 })
    const a = made()
    const b = made()
    const c = made()
    const d = made()
    Observe.bind(a, { trace: "t", span: "s" }).freeze?.()
    Observe.narrow(b, Observe.PASS).freeze?.()
    Observe.tee([c, d])?.freeze?.()
    expect([a.frozen, b.frozen, c.frozen, d.frozen]).toEqual([true, true, true, true])
  })

  it("a recorder frozen by a trigger whose listener throws still takes the event, and emit throws nothing", () => {
    const r = Observe.ringBuffer({
      capacity: 4,
      mask: Observe.ALL,
      now: () => 0,
      freezeOn: ["Failure"],
      onFreeze: () => {
        throw new Error("listener")
      }
    })
    r.emit(cacheHit)
    expect(() => r.emit(failure)).not.toThrow()
    expect([r.frozen, r.size]).toEqual([true, 2])
  })
})

describe("the flight recorder", () => {
  it("tail gives the last n it holds, the oldest first, across the ring's wrap", () => {
    const r = Observe.ringBuffer({ capacity: 4, mask: Observe.ALL, now: () => 0 })
    expect(r.tail(3)).toEqual([])
    for (let i = 0; i < 6; i++) r.emit({ _tag: "CacheOp", cache: "visual", op: "hit", size: i })
    const seqs = (n: number) => Array.map(r.tail(n), (e) => e.seq)
    expect([seqs(2), seqs(4), seqs(10), seqs(0), seqs(-1), seqs(Number.NaN)]).toEqual([
      [4, 5],
      [2, 3, 4, 5],
      [2, 3, 4, 5],
      [],
      [],
      []
    ])
  })

  it("the live clock reads the wall clock at most once a second of the monotonic one, and times work by that", () => {
    const clocks = { mono: 1e9, wall: 5e12 }
    // Far past any monotonic reading before it, so the first read here checks the wall clock.
    const monotonic = vi.spyOn(performance, "now").mockImplementation(() => clocks.mono)
    const wall = vi.spyOn(Date, "now").mockImplementation(() => clocks.wall)
    try {
      const r = Observe.ringBuffer({ mask: Observe.ALL })
      const took = Observe.clockOf(r)
      expect(r.now()).toBe(5e12)
      const t0 = took()
      for (let i = 0; i < 100; i++) {
        clocks.mono += 1
        r.now()
      }
      expect(wall).toHaveBeenCalledTimes(1)
      // The wall clock steps 10 s back; a second of the monotonic clock later, the live clock follows it.
      clocks.wall -= 10_000
      clocks.mono += 1_000
      expect(r.now()).toBe(5e12 - 10_000)
      expect(wall).toHaveBeenCalledTimes(2)
      // A duration is the monotonic clock's: 100 + 1000 ms, never the wall clock's step.
      expect(took() - t0).toBe(1_100)
    } finally {
      monotonic.mockRestore()
      wall.mockRestore()
    }
  })

  it.effect("a clock's nanoseconds since the epoch are stamped as ms exact to the double", () =>
    Effect.gen(function*() {
      const nanos = 1_700_000_000_123_007_919n
      const fixed: Clock.Clock = {
        currentTimeMillisUnsafe: () => 1_700_000_000_123,
        currentTimeMillis: Effect.succeed(1_700_000_000_123),
        currentTimeNanosUnsafe: () => nanos,
        currentTimeNanos: Effect.succeed(nanos),
        monotonicTimeNanosUnsafe: () => 0n,
        monotonicTimeNanos: Effect.succeed(0n),
        sleep: () => Effect.void
      }
      const r = yield* Observe.make().pipe(Effect.provideService(Clock.Clock, fixed))
      // 1,700,000,000,123.007919 ms, on a grid of 2^-12 ms there: 32 steps (0.0078125) past the whole ms.
      expect(r.now()).toBe(1_700_000_000_123.007_812_5)
    }))
})

describe("the sink in effect", () => {
  it.effect("withMask takes its effect first or last; a mask that leaves the sink nothing leaves no sink", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.PASS | Observe.CACHE })
      const current = Effect.withFiberSucceed((fiber) => fiber.getRef(Observe.Current))
      expect(yield* current.pipe(Observe.withMask(Observe.NONE), Observe.withSink(r))).toBeUndefined()
      expect(yield* current.pipe(Observe.withMask(Observe.KERNEL), Observe.withSink(r))).toBeUndefined()
      expect(yield* Observe.withMask(current, Observe.ALL).pipe(Observe.withSink(r))).toBe(r)
      expect((yield* Observe.withMask(current, Observe.PASS | Observe.KERNEL).pipe(Observe.withSink(r)))?.mask).toBe(
        Observe.PASS
      )
    }))
})

describe("logs", () => {
  it.effect("logfmt keys hold no space, `=` or `\"`, and a carriage return in a value is escaped", () =>
    Effect.gen(function*() {
      const lines: Array<string> = []
      yield* Effect.log("hi").pipe(
        Effect.annotateLogs({ "a b": 1, "k=v": "x\ry" }),
        Effect.withLogSpan("load all"),
        Effect.provide(Logger.layer([Logger.map(Observe.correlatedLogFmt, (line) => {
          lines.push(line)
        })]))
      )
      expect(lines[0]).toMatch(/ message=hi load_all=0ms a_b=1 k_v="x\\ry"$/)
    }))

  it.effect("recordLogs keeps the cause a line was logged with", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.LOG })
      const cause = Cause.fail("nope")
      yield* Effect.logError("failed", cause).pipe(
        Effect.provide(Logger.layer([Observe.recordLogs])),
        Observe.withSink(r)
      )
      yield* Effect.log("fine").pipe(Effect.provide(Logger.layer([Observe.recordLogs])), Observe.withSink(r))
      expect(Array.map(r.snapshot(), (e) => e.event)).toMatchObject([
        { _tag: "LogLine", level: "Error", message: "failed", cause: Cause.pretty(cause) },
        { _tag: "LogLine", level: "Info", message: "fine" }
      ])
      expect(r.snapshot()[1]?.event).not.toHaveProperty("cause")
    }))
})

describe("bundleOfLines", () => {
  it("a bundle with no header and no span starts at its first entry", () => {
    const entry = (seq: number, at: number): Observe.BundleLine => ({
      _tag: "Entry",
      entry: { seq, at, event: cacheHit }
    })
    expect(Observe.bundleOfLines([entry(0, 42), entry(1, 40)])).toMatchObject({ run: "unknown", started: 40 })
  })
})

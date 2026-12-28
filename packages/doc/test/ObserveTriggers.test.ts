/**
 * The tail triggers past a reported failure: each limit freezes a recorder on the first event past it and on none at
 * it, and the recorder says why (`triggerReason`, `onFreeze`). The 99th percentile is worked by hand from its window.
 * And the native tracer's guard: what `isNativeTracer` and `isTraced` say where a host keeps spans, and where none does.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import * as Tracer from "effect/Tracer"

const slice = (ms: number): Observe.Event => ({
  _tag: "KernelSlice",
  run: "best",
  slice: 0,
  units: 4,
  ms,
  budgetMs: 4,
  per: 4,
  overrun: false,
  done: false
})
const frame = (dtMs: number): Observe.Event => ({
  _tag: "MotionFrame",
  source: "player",
  frame: 1,
  dtMs,
  budgetMs: 16,
  dropped: 0,
  driftMs: 0
})
const drag = (ewmaMs?: number): Observe.Event => ({
  _tag: "DragFrame",
  session: "s1",
  phase: "move",
  x: 0,
  y: 0,
  ...(ewmaMs === undefined ? {} : { ewmaMs })
})
const wide = (unit: string, ms: number | undefined, fields: Observe.Attrs = {}, ok = true): Observe.Event => ({
  _tag: "WideEvent",
  unit,
  ok,
  fields,
  ...(ms === undefined ? {} : { ms })
})
const sync = (skewMs?: number): Observe.Event => ({
  _tag: "EventLogSync",
  op: "pull",
  entries: 1,
  ...(skewMs === undefined ? {} : { skewMs })
})
const span = (name: string, ms: number, attrs: Observe.Attrs = {}): Observe.SpanData => ({
  name,
  trace: "t",
  id: "s",
  start: 0,
  ms,
  ok: true,
  attrs
})

/** Why a recorder made with `options` froze, having been handed `events` in order, and how many it kept. */
const froze = (options: Observe.RingOptions, events: ReadonlyArray<Observe.Event>) => {
  const r = Observe.ringBuffer({ mask: Observe.ALL, now: () => 0, ...options })
  for (const event of events) r.emit(event)
  return [r.triggerReason, r.size] as const
}

describe("tail triggers", () => {
  it("freezeOnLintError: a scene's lint that found a problem, not one that found none nor another unit's failure", () => {
    const options = { freezeOnLintError: true }
    const none = wide("scene/lint", 1, { findings: 0 })
    const failed = wide("draw", 1, {}, false)
    const found = wide("scene/lint", 1, { findings: 2, "code.overlap": 2 }, false)
    expect(froze(options, [none, failed, found, none])).toEqual(["lint: scene/lint found 2 problems", 3])
    expect(froze({ freezeOnLintError: false }, [found])).toEqual([undefined, 1])
  })

  it("freezeOnJankMs: a slice, a motion frame or a drag's renders past the limit, not at it", () => {
    const options = { freezeOnJankMs: 16 }
    const smooth = [slice(16), frame(16), drag(16), drag()]
    expect(froze(options, [...smooth, slice(16.5)])).toEqual(["jank: kernel best slice 16.5 ms > 16 ms", 5])
    expect(froze(options, [...smooth, frame(48)])).toEqual(["jank: motion player frame 48 ms > 16 ms", 5])
    expect(froze(options, [...smooth, drag(20)])).toEqual(["jank: drag s1 renders 20 ms > 16 ms", 5])
    expect(froze(options, [wide("draw", 500)])).toEqual([undefined, 1])
  })

  it("freezeOnSkewMs: a sync's clock ahead or behind by more than the limit", () => {
    const options = { freezeOnSkewMs: 100 }
    expect(froze(options, [sync(), sync(100), sync(-100)])).toEqual([undefined, 3])
    expect(froze(options, [sync(250)])).toEqual(["skew: eventlog pull 250 ms, past 100 ms", 1])
    expect(froze(options, [sync(-250)])).toEqual(["skew: eventlog pull -250 ms, past 100 ms", 1])
  })

  it("freezeOnLatencyMs: a unit of work, a commit, or a wait for a worker past the limit; a slice is not one", () => {
    const options = { freezeOnLatencyMs: 50 }
    const commit: Observe.Event = {
      _tag: "BoardCommit",
      attempt: 1,
      retries: 0,
      outcome: "committed",
      conflicts: 0,
      rounds: 1,
      ms: 80
    }
    expect(froze(options, [wide("draw", 50), wide("draw", undefined), slice(500)])).toEqual([undefined, 3])
    expect(froze(options, [wide("draw", 51)])).toEqual(["latency: draw 51 ms > 50 ms", 1])
    expect(froze(options, [commit])).toEqual(["latency: BoardCommit 80 ms > 50 ms", 1])
    // The renderer tells its work on its spans; every other package's spans have events of their own.
    const after = (span: Observe.SpanData) => {
      const told: Array<string> = []
      const r = Observe.ringBuffer({ ...options, onFreeze: (_, entry, reason) => told.push(`${entry?.seq} ${reason}`) })
      r.spanEnded(span)
      r.spanEnded(span)
      // Told once, with no entry: a recorder keeps no spans.
      expect(told).toEqual(r.triggerReason === undefined ? [] : [`undefined ${r.triggerReason}`])
      return r.triggerReason
    }
    const worker = "effect-diagram/Png/worker"
    expect(after(span(worker, 50, { waitMs: 50 }))).toBeUndefined()
    expect(after(span(worker, 50, { waitMs: 60 }))).toBe(`latency: ${worker} waited 60 ms > 50 ms`)
    expect(after(span(worker, 51))).toBe(`latency: ${worker} 51 ms > 50 ms`)
    expect(after(span("effect-diagram/Layout/solve", 500, { waitMs: 500 }))).toBeUndefined()
  })

  describe("freezeOnP99", () => {
    const options = { freezeOnP99: true }
    const steady = (n: number, unit = "draw") => Array.makeBy(n, () => wide(unit, 10))

    it("a spike freezes it once its unit has timed 100, and not before", () => {
      expect(froze(options, [...steady(99), wide("draw", 500)])).toEqual([undefined, 100])
      expect(froze(options, [...steady(100), wide("draw", 500)])).toEqual(["p99: draw 500 ms > 10 ms", 101])
    })

    it("a time no longer than the percentile does not", () => {
      expect(froze(options, [...steady(100), wide("draw", 10)])).toEqual([undefined, 101])
    })

    it("each unit is held to its own times: one slow by nature is no spike", () => {
      const slow = Array.makeBy(100, () => wide("video", 5000))
      expect(froze(options, [...steady(100), ...slow, wide("video", 5000)])[0]).toBeUndefined()
      expect(froze(options, [...steady(100), ...slow, wide("draw", 5000)])[0]).toContain("p99: draw 5000 ms")
    })

    it("only the last 1024 count: times since forgotten no longer hide a spike", () => {
      const early = Array.makeBy(100, () => wide("draw", 500))
      expect(froze(options, [...early, ...steady(900), wide("draw", 400)])[0]).toBeUndefined()
      expect(froze(options, [...early, ...steady(1024), wide("draw", 400)])[0]).toBe("p99: draw 400 ms > 10 ms")
    })

    it("clear forgets the times too", () => {
      const r = Observe.ringBuffer(options)
      for (const event of steady(100)) r.emit(event)
      r.clear()
      r.emit(wide("draw", 500))
      expect(r.frozen).toBe(false)
    })
  })

  it("freezeWhen: the host's own predicate, handed the entry kept; one that throws freezes nothing", () => {
    const seen: Array<number> = []
    const when = (entry: Observe.Entry) => {
      seen.push(entry.seq)
      return entry.span === "bad"
    }
    const r = Observe.ringBuffer({ now: () => 0, freezeWhen: when })
    r.emit(slice(1), { trace: "t", span: "good" })
    r.emit(slice(1), { trace: "t", span: "bad" })
    r.emit(slice(1), { trace: "t", span: "bad" })
    expect([seen, r.triggerReason]).toEqual([[0, 1], "freezeWhen"])
    const throwing = () => {
      throw new Error("boom")
    }
    expect(froze({ freezeWhen: throwing }, [slice(1), slice(1)])).toEqual([undefined, 2])
  })

  it("says why in `stats` and to `onFreeze`, keeps the first reason, and forgets it when thawed", () => {
    const told: Array<readonly [number | undefined, string]> = []
    const r = Observe.ringBuffer({
      mask: Observe.ALL,
      now: () => 0,
      freezeOn: ["Failure"],
      freezeOnJankMs: 16,
      onFreeze: (_, entry, reason) => told.push([entry?.seq, reason])
    })
    expect("triggerReason" in r.stats()).toBe(false)
    r.emit({ _tag: "Failure", severity: "Error", tag: "Boom", message: "boom", defect: false })
    r.freeze("later")
    expect([r.stats().triggerReason, told]).toEqual(["Failure", [[0, "Failure"]]])
    r.thaw()
    expect([r.frozen, r.triggerReason]).toEqual([false, undefined])
    r.emit(frame(20))
    expect(told[1]).toEqual([1, "jank: motion player frame 20 ms > 16 ms"])
    r.clear()
    r.freeze()
    expect([r.frozen, r.triggerReason]).toEqual([true, undefined])
  })

  it.effect("the error reporter's freeze names the failure, through every sink around the recorder", () =>
    Effect.gen(function*() {
      const a = Observe.ringBuffer({ mask: Observe.ALL })
      const b = Observe.ringBuffer({ mask: Observe.ALL })
      const boom = new Error("boom")
      boom.name = "Boom"
      yield* ErrorReporter.report(Cause.die(boom)).pipe(
        Effect.provide(ErrorReporter.layer([Observe.flightRecorderErrorReporter({ freeze: true })])),
        Observe.withMask(Observe.WIDE),
        Observe.withSink(Observe.tee([a, b]))
      )
      expect([a.triggerReason, b.triggerReason]).toEqual(["failure: Boom", "failure: Boom"])
    }))

  it.effect("a capture's recorder takes them too", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      yield* Observe.wide("draw", () => ({}), { ms: 80 })
      expect(capture.recorder.triggerReason).toBe("latency: draw 80 ms > 50 ms")
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", freezeOnLatencyMs: 50 }))))
})

describe("the native tracer", () => {
  const traced = Effect.withFiberSucceed((fiber) => Observe.isTraced(fiber))

  it.effect("a fiber is traced where a host's tracer is in effect and tracing is on", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.makeCapture({ service: "test" })
      const tracer = capture.tracer(Tracer.nativeTracer)
      expect([Observe.isNativeTracer(Tracer.nativeTracer), Observe.isNativeTracer(tracer)]).toEqual([true, false])
      expect(yield* Effect.withTracer(traced, Tracer.nativeTracer)).toBe(false)
      expect(yield* Effect.withTracer(traced, tracer)).toBe(true)
      expect(yield* Effect.withTracer(Observe.without(traced), tracer)).toBe(false)
    }))

  it.effect("a capture never wraps its own tracer again, so a span is kept once; another's it does", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.makeCapture({ service: "test" })
      const other = yield* Observe.makeCapture({ service: "test" })
      const once = capture.tracer(Tracer.nativeTracer)
      expect(capture.tracer(once)).toBe(once)
      yield* Effect.void.pipe(Effect.withSpan("a"), Effect.withTracer(other.tracer(once)))
      expect([capture.spans().length, other.spans().length]).toEqual([1, 1])
    }))
})

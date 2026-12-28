/**
 * The layer-0 Observe contract: its categories, its Event union's codecs and span-event form, the flight recorder's
 * bounds, the sink in effect (`emit`, `bound`, `wide`, `without`, `withMask`), the causal slicer and its leaderboards,
 * the Perfetto and speedscope exports, exemplar histograms under a cardinality guard, the correlated logger, the
 * error reporter and scope tracking: on the `TestClock`, every number worked by hand.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { assert, describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Logger from "effect/Logger"
import * as Metric from "effect/Metric"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isCacheOp = /*#__PURE__*/ eventIs("CacheOp")
const isScopeEvent = /*#__PURE__*/ eventIs("ScopeEvent")

const encodeEntry = Schema.encodeEffect(Observe.EntryJson)
const decodeEntry = Schema.decodeUnknownEffect(Observe.EntryJson)
const decodePerfetto = Schema.decodeUnknownEffect(Observe.PerfettoTrace)
const decodeSpeedscope = Schema.decodeUnknownEffect(Observe.SpeedscopeFile)
const decodeSlice = Schema.decodeUnknownEffect(Observe.CausalSlice)
const parseJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))
const printJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** One event of every case. */
const examples: ReadonlyArray<Observe.Event> = [
  {
    _tag: "PassSnapshot",
    stage: "draw/pass",
    pass: 1,
    boxes: [{ id: "a", part: "nodes/a", x: 0, y: 0, w: 10, h: 5 }],
    routes: [{ id: "a->b", points: [0, 0, 10, 10] }]
  },
  { _tag: "MatchStat", subsystem: "look", rule: "node", matched: 3, missed: 1, overridden: 0, ns: 1200 },
  { _tag: "RuleEval", rule: "node", target: "a", property: "fill", outcome: "overridden", by: "accent" },
  { _tag: "CacheOp", cache: "visual", op: "hit", key: "a", size: 3 },
  { _tag: "KernelSlice", run: "best", slice: 0, units: 4, ms: 1.5, budgetMs: 4, per: 4, overrun: false, done: true },
  { _tag: "EngineRound", engine: "stress", phase: "major", round: 1, value: 12.5, moved: 3 },
  { _tag: "DetourStep", edge: "a->b", tries: 2, exhausted: false, obstacles: 1, rays: [1, 2] },
  {
    _tag: "FitRung",
    rung: 0,
    form: "wide",
    width: 800,
    outcome: "fits",
    scale: 1,
    patch: [{ op: "replace", path: "/nodes/a/label", value: "A" }]
  },
  { _tag: "DragFrame", session: "s1", phase: "move", x: 1, y: 2, ewmaMs: 3, budgetMs: 8, state: "dragging" },
  { _tag: "MotionFrame", source: "player", frame: 1, dtMs: 16.5, budgetMs: 16.5, dropped: 0, driftMs: 0.25 },
  { _tag: "BoardCommit", attempt: 1, retries: 0, outcome: "committed", conflicts: 0, rounds: 1, ms: 2 },
  { _tag: "EventLogSync", op: "push", entries: 3, lagMs: 1 },
  { _tag: "FiberEvent", fiber: "#2", op: "start", parent: "#1" },
  { _tag: "ScopeEvent", scope: "render", op: "close", ms: 4, finalizers: 2, exit: "Success" },
  { _tag: "LogLine", level: "Info", message: "hi", fiber: "#1", annotations: { k: 1, ok: true } },
  { _tag: "Failure", severity: "Error", tag: "Boom", message: "boom", defect: true, fiber: "#1" },
  { _tag: "WideEvent", unit: "draw", ms: 3, ok: true, fields: { type: "flowchart", nodes: 4, "ns.dotted": "x" } }
]

const cacheHit: Observe.Event = { _tag: "CacheOp", cache: "visual", op: "hit", key: "a" }
const pass0: Observe.Event = { _tag: "PassSnapshot", stage: "draw/pass", pass: 0, boxes: [] }

describe("categories", () => {
  it("every case has a category, and the examples cover every case", () => {
    expect(new Set(Array.map(examples, (e) => e._tag))).toEqual(new Set(Record.keys(Observe.CATEGORY_OF)))
    for (const category of Record.values(Observe.CATEGORY_OF)) expect(category & Observe.ALL).not.toBe(0)
  })

  it("names and masks go back and forth", () => {
    expect(Observe.maskOf(["pass", " MATCH ", "bogus"])).toBe(Observe.PASS | Observe.MATCH)
    expect(Observe.maskOf(["all"])).toBe(Observe.ALL)
    expect(Observe.namesOf(Observe.FLIGHT)).toEqual(["kernel", "interactive", "fiber", "wide", "log"])
    expect(Observe.maskOf(Observe.namesOf(Observe.ALL))).toBe(Observe.ALL)
    expect(Observe.namesOf(Observe.NONE)).toEqual([])
  })
})

describe("Event", () => {
  it.effect("every case round-trips through an entry's JSON", () =>
    Effect.gen(function*() {
      for (const [seq, event] of examples.entries()) {
        const entry: Observe.Entry = { seq, at: 1.5, trace: "t", span: "s", event }
        expect(yield* decodeEntry(yield* encodeEntry(entry))).toEqual(entry)
      }
    }))

  it("every case round-trips through its span-event form, record fields as `<field>.<key>`", () => {
    for (const event of examples) {
      const form = Observe.toSpanEvent(event)
      expect(form.name).toBe(`ed.obs.${event._tag}`)
      expect(Observe.fromSpanEvent(form.name, form.attributes)).toEqual(event)
    }
    expect(Observe.toSpanEvent(examples[examples.length - 1] ?? pass0).attributes).toMatchObject({
      "fields.type": "flowchart",
      "fields.nodes": 4
    })
  })

  it("a span event of no case, or not its case's fields, records none", () => {
    expect(Observe.fromSpanEvent("draw", { a: 1 })).toBeUndefined()
    expect(Observe.fromSpanEvent("ed.obs.Nope", {})).toBeUndefined()
    expect(Observe.fromSpanEvent("ed.obs.CacheOp", { cache: "visual", op: "nope" })).toBeUndefined()
  })
})

describe("FlightRecorder", () => {
  const sizes = Arbitrary.all([
    Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 16 }))),
    Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 64 })))
  ])

  it.effect("keeps the last `capacity` it is handed, oldest first, and counts the rest", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(sizes, ([capacity, n]) => {
        const r = Observe.ringBuffer({ capacity, mask: Observe.ALL, now: () => 0 })
        for (let i = 0; i < n; i++) r.emit({ ...cacheHit, size: i })
        const kept = r.snapshot()
        const first = Math.max(0, n - capacity)
        return r.size === Math.min(n, capacity) && r.written === n && r.dropped === first &&
          Array.every(kept, (e, k) => e.seq === first + k && isCacheOp(e.event) && e.event.size === first + k)
      }, { seed: 7, runs: 200 })
      expect(result._tag).toBe("Passed")
    }))

  it("freezes on a trigger: keeps what led up to it, refuses and counts what follows, until thawed", () => {
    const froze: Array<number | undefined> = []
    const r = Observe.ringBuffer({
      capacity: 4,
      mask: Observe.ALL,
      now: () => 0,
      freezeOn: ["Failure"],
      onFreeze: (_, entry) => froze.push(entry?.seq)
    })
    const failure = examples[15] ?? pass0
    r.emit(cacheHit)
    r.emit(pass0)
    r.emit(failure)
    r.emit(cacheHit)
    r.emit(cacheHit)
    expect(froze).toEqual([2])
    expect(r.frozen).toBe(true)
    expect(Array.map(r.snapshot(), (e) => e.event._tag)).toEqual(["CacheOp", "PassSnapshot", "Failure"])
    expect(r.stats()).toMatchObject({ size: 3, written: 3, dropped: 2, rejected: 2, overwritten: 0 })
    r.thaw()
    r.emit(pass0)
    expect(Array.map(r.tail(2), (e) => e.event._tag)).toEqual(["Failure", "PassSnapshot"])
    r.clear()
    expect(r.size).toBe(0)
  })

  it("tee hands each case to the sinks that take it; narrow takes fewer", () => {
    const a = Observe.ringBuffer({ mask: Observe.PASS, now: () => 0 })
    const b = Observe.ringBuffer({ mask: Observe.CACHE, now: () => 0 })
    const both = Observe.tee([a, b])
    assert(both !== undefined)
    expect(both.mask).toBe(Observe.PASS | Observe.CACHE)
    expect(Observe.tee([b, Observe.ringBuffer({ mask: Observe.LOG, now: () => 0 })])?.mask)
      .toBe(Observe.CACHE | Observe.LOG)
    both.emit(pass0)
    both.emit(cacheHit)
    expect(Array.map(a.snapshot(), (e) => e.event._tag)).toEqual(["PassSnapshot"])
    expect(Array.map(b.snapshot(), (e) => e.event._tag)).toEqual(["CacheOp"])
    expect(Observe.narrow(a, Observe.PASS | Observe.KERNEL).mask).toBe(Observe.PASS)
    expect(Observe.enabled(undefined, Observe.PASS)).toBe(false)
    expect(Observe.enabled(a, Observe.CACHE)).toBe(false)
    expect(Observe.enabled(a, Observe.PASS)).toBe(true)
    expect(Observe.taking(undefined, Observe.PASS)).toBeUndefined()
    expect(Observe.taking(a, Observe.CACHE)).toBeUndefined()
    expect(Observe.taking(a, Observe.PASS)).toBe(a)
  })
})

describe("the sink in effect", () => {
  it.effect("emit files an event under the fiber's span, stamped by the fiber's clock", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL })
      yield* TestClock.adjust(5)
      const span = yield* Observe.emit(cacheHit).pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("work"),
        Observe.withSink(r)
      )
      yield* Observe.emit(pass0).pipe(Observe.withSink(r))
      expect(r.snapshot()).toEqual([
        { seq: 0, at: 5, trace: span.traceId, span: span.spanId, event: cacheHit },
        { seq: 1, at: 5, event: pass0 }
      ])
    }))

  it.effect("nothing is made or kept with no sink, `without`, or a mask that leaves the case out", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL })
      let made = 0
      const fields = () => {
        made++
        return { type: "flowchart" }
      }
      yield* Observe.wide("draw", fields)
      expect(yield* Observe.bound()).toBeUndefined()
      yield* Observe.emit(cacheHit).pipe(Observe.without, Observe.withSink(r))
      yield* Observe.wide("draw", fields).pipe(Observe.withMask(Observe.PASS), Observe.withSink(r))
      expect(yield* Observe.bound(Observe.CACHE).pipe(Observe.withMask(Observe.PASS), Observe.withSink(r)))
        .toBeUndefined()
      yield* Observe.emit(pass0).pipe(Observe.withMask(Observe.PASS), Observe.withSink(r))
      expect(made).toBe(0)
      expect(Array.map(r.snapshot(), (e) => e.event._tag)).toEqual(["PassSnapshot"])
      yield* Observe.wide("draw", fields, { ms: 2 }).pipe(Observe.withSink(r))
      expect(made).toBe(1)
      expect(r.tail(1)[0]?.event).toEqual({ _tag: "WideEvent", unit: "draw", ms: 2, ok: true, fields: fields() })
    }))

  it.effect("bound hands plain code a sink filed under the span it was bound in", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL })
      const [sink, span] = yield* Effect.all([Observe.bound(Observe.PASS), Effect.currentSpan], { concurrency: 1 })
        .pipe(
          Effect.withSpan("layout"),
          Observe.withSink(r)
        )
      sink?.emit(pass0)
      expect(r.snapshot()).toEqual([{ seq: 0, at: 0, trace: span.traceId, span: span.spanId, event: pass0 }])
      expect(sink?.now?.()).toBe(0)
    }))

  it.effect("told hands a sink what it makes of how work ended, and of the ms it took, also when it is interrupted", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.WIDE })
      const work = Effect.sleep(20).pipe(
        Observe.told(r, (exit, ms) => [
          // The recorder takes the wide event, and leaves the other.
          { _tag: "WideEvent", unit: "work", ms, ok: Exit.isSuccess(exit), fields: {} },
          pass0
        ]),
        Effect.forkChild
      )
      const whole = yield* work
      yield* TestClock.adjust(20)
      yield* Fiber.join(whole)
      const cut = yield* work
      yield* TestClock.adjust(5)
      yield* Fiber.interrupt(cut)
      expect(Array.map(r.snapshot(), ({ event }) => event)).toEqual([
        { _tag: "WideEvent", unit: "work", ms: 20, ok: true, fields: {} },
        { _tag: "WideEvent", unit: "work", ms: 5, ok: false, fields: {} }
      ])
    }))

  it.effect("told takes its ms from no time of day, set back while the work runs, nor from the sink's own clock", () =>
    Effect.gen(function*() {
      const r = Observe.ringBuffer({ mask: Observe.WIDE, now: () => 0 })
      // The work sets the time of day back an hour, and takes 3 ms.
      const at = { day: 7_200_000, mono: 0 }
      const day = () => BigInt(at.day * 1_000_000)
      const mono = () => BigInt(at.mono * 1_000_000)
      const clock: Clock.Clock = {
        currentTimeMillisUnsafe: () => at.day,
        currentTimeMillis: Effect.sync(() => at.day),
        currentTimeNanosUnsafe: day,
        currentTimeNanos: Effect.sync(day),
        monotonicTimeNanosUnsafe: mono,
        monotonicTimeNanos: Effect.sync(mono),
        sleep: () => Effect.void
      }
      const work = Effect.sync(() => {
        at.day -= 3_600_000
        at.mono += 3
      })
      yield* Observe.told(work, r, (exit, ms) => (
        { _tag: "WideEvent", unit: "work", ms, ok: Exit.isSuccess(exit), fields: {} }
      )).pipe(Effect.provideService(Clock.Clock, clock))
      expect(Array.map(r.snapshot(), ({ event }) => event)).toEqual([
        { _tag: "WideEvent", unit: "work", ms: 3, ok: true, fields: {} }
      ])
    }))

  it.effect("layerRecorder puts a recorder in effect and hands it back", () =>
    Effect.gen(function*() {
      const r = yield* Observe.Recorder
      yield* Observe.emit({ _tag: "KernelSlice", ...kernelSlice })
      expect(r.size).toBe(1)
    }).pipe(Effect.provide(Observe.layerRecorder())))
})

const kernelSlice = { run: "best", slice: 0, units: 4, ms: 1.5, budgetMs: 4, per: 4, overrun: false, done: false }

describe("the causal slice", () => {
  const link = { trace: "t", span: "d" }
  const recorded = () => {
    const r = Observe.ringBuffer({ mask: Observe.ALL, now: () => 0 })
    r.emit({
      _tag: "FitRung",
      rung: 0,
      form: "wide",
      width: 800,
      outcome: "chosen",
      patch: [{ op: "replace", path: "/nodes/a/label", value: "A" }]
    }, link)
    r.emit({ _tag: "EngineRound", engine: "stress", phase: "major", round: 1, value: 4 }, link)
    r.emit({
      _tag: "PassSnapshot",
      stage: "draw/pass",
      pass: 0,
      boxes: [{ id: "a", part: "nodes/a", x: 0, y: 0, w: 10, h: 5 }, { id: "b", x: 20, y: 0, w: 10, h: 5 }]
    }, link)
    r.emit({
      _tag: "PassSnapshot",
      stage: "draw/pass",
      pass: 1,
      boxes: [{ id: "a", part: "nodes/a", x: 5, y: 0, w: 10, h: 5 }, { id: "c", x: 40, y: 0, w: 10, h: 5 }]
    }, link)
    r.emit({ _tag: "RuleEval", rule: "node", target: "a", property: "fill", outcome: "applied" }, link)
    r.emit({ _tag: "RuleEval", rule: "accent", target: "a", property: "fill", outcome: "overridden", by: "node" })
    r.emit({ _tag: "MatchStat", subsystem: "look", rule: "node", matched: 2, missed: 1, overridden: 0, ns: 500 })
    r.emit({ _tag: "CacheOp", cache: "visual", op: "hit", key: "a" }, link)
    r.emit({ _tag: "CacheOp", cache: "visual", op: "miss", key: "b" }, link)
    r.emit({ _tag: "CacheOp", cache: "visual", op: "hit", key: "c" }, link)
    r.emit({ _tag: "WideEvent", unit: "draw", ms: 3, ok: true, fields: { type: "flowchart" } }, link)
    return r.snapshot()
  }

  it.effect("walks a mark back through its passes, the rung and engine before them, its rules, its cache and the draw", () =>
    Effect.gen(function*() {
      const s = yield* decodeSlice(Observe.slice(recorded(), "a"))
      expect(s.found).toBe(true)
      expect(s.steps[0]).toMatchObject({ kind: "mark", label: "a", depth: 0 })
      const kinds = new Set(Array.map(s.steps, (step) => step.kind))
      expect(kinds).toEqual(new Set(["mark", "pass", "part", "rule", "cache", "fit", "engine", "draw"]))
      const why = Array.map(s.edges, (e) => e.why)
      expect(why).toContain("placed at 5,0 10x5")
      expect(why).toContain("fill applied")
      expect(why).toContain("fill overridden by node")
      expect(why).toContain("refined by")
      expect(why).toContain("laid out")
      expect(why).toContain("converged to")
      expect(why).toContain("drawn as")
      expect(why).toContain("reused")
      expect(String.startsWith(s.mermaid, "flowchart RL\n")).toBe(true)
      expect(s.more).toBe(0)
    }))

  it("walks a part back to the rung that restated it; counts the steps past the limit; finds nothing it never saw", () => {
    const part = Observe.slice(recorded(), "/nodes/a/label")
    expect(part.found).toBe(true)
    expect(Array.map(part.steps, (s) => s.kind)).toContain("fit")
    const cut = Observe.slice(recorded(), "a", 3)
    expect(cut.steps.length).toBe(3)
    expect(cut.more).toBeGreaterThan(0)
    expect(Observe.slice(recorded(), "zzz")).toMatchObject({ found: false, steps: [], edges: [] })
  })

  it("passFrames and geometryDiff give each pass's moves, adds and removals, and the JSON Patch between", () => {
    const frames = Observe.passFrames(recorded())
    expect(Array.map(frames, (f) => f.pass)).toEqual([0, 1])
    expect(frames[1]?.moved).toEqual([{ id: "a", dx: 5, dy: 0, dw: 0, dh: 0 }])
    const diff = Observe.geometryDiff(frames[0]?.boxes ?? [], frames[1]?.boxes ?? [])
    expect(diff.added).toEqual(["c"])
    expect(diff.removed).toEqual(["b"])
    expect(diff.patch.length).toBeGreaterThan(0)
  })

  it("matchStats ranks the rules that matched the most, and every cache's hit rate", () => {
    const stats = Observe.matchStats(recorded())
    expect(stats.rules[0]).toMatchObject({ subsystem: "look", rule: "node", passes: 1, matched: 2, missed: 1 })
    expect(Array.map(stats.rules, (r) => r.rule)).toContain("accent")
    expect(stats.caches).toEqual([
      { cache: "visual", hit: 2, miss: 1, store: 0, evict: 0, invalidate: 0, clone: 0, hitRate: 0.6667 }
    ])
  })

  it("assertTrace says what a trace breaks of its rules, one line each", () => {
    const entries = recorded()
    expect(Observe.assertTrace(entries, [
      { tag: "PassSnapshot", exactly: 2 },
      { tag: "CacheOp", where: { op: "hit" }, min: 1 },
      { tag: "WideEvent", where: { "fields.type": "flowchart" }, exactly: 1 }
    ])).toEqual([])
    expect(Observe.assertTrace(entries, [
      { tag: "PassSnapshot", exactly: 0 },
      { tag: "CacheOp", where: { op: "evict" }, min: 1, label: "an eviction" }
    ])).toEqual([
      "PassSnapshot: 2 entries, expected 0",
      "an eviction: 0 entries, expected at least 1"
    ])
  })
})

describe("exports", () => {
  const span = (id: string, start: number, ms: number, links?: ReadonlyArray<{ trace: string; span: string }>) => ({
    name: id,
    trace: "t",
    id,
    start,
    ms,
    ok: true,
    attrs: {},
    ...(links === undefined ? {} : { links })
  })
  const bundle: Observe.TraceBundle = {
    version: 1,
    service: "test",
    run: "r1",
    started: 1000,
    spans: [
      span("root", 1000, 10),
      span("child", 1001, 3),
      span("sibling", 1002, 6, [{ trace: "t", span: "child" }])
    ],
    entries: [
      { seq: 0, at: 1001.5, trace: "t", span: "child", event: { _tag: "KernelSlice", ...kernelSlice } },
      { seq: 1, at: 1002, trace: "t", span: "sibling", event: examples[7] ?? pass0 },
      { seq: 2, at: 1003, event: cacheHit },
      { seq: 3, at: 1004, event: { ...cacheHit, op: "miss" } },
      { seq: 4, at: 1005, event: examples[2] ?? pass0 }
    ],
    dropped: 0
  }

  it("lanes hold spans that nest: a span overlapping its elder's end gets a lane of its own", () => {
    const { lane, lanes } = Observe.lanesOf(bundle.spans)
    expect(lanes).toBe(2)
    expect([lane.get("root"), lane.get("child"), lane.get("sibling")]).toEqual([0, 0, 1])
  })

  it.effect("toPerfetto: spans on lanes, links as flow arrows, counters, instants, and names for the process and lanes", () =>
    Effect.gen(function*() {
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundle))
      const ph = (p: string) => Array.filter(trace.traceEvents, (e) => e.ph === p)
      expect(Array.map(ph("X"), (e) => [e.name, e.ts, e.dur, e.tid])).toEqual([
        ["root", 0, 10_000, 0],
        ["child", 1000, 3000, 0],
        ["sibling", 2000, 6000, 1]
      ])
      expect(Array.map(ph("s"), (e) => [e.ts, e.tid, e.id])).toEqual([[2000, 0, 1]])
      expect(Array.map(ph("f"), (e) => [e.ts, e.tid, e.id, e.bp])).toEqual([[2000, 1, 1, "e"]])
      expect(Array.map(ph("C"), (e) => [e.name, e.args])).toEqual([
        ["kernel best", { units: 4, ms: 1.5, per: 4 }],
        ["cache visual hit rate", { rate: 1 }],
        ["cache visual hit rate", { rate: 0.5 }]
      ])
      expect(Array.map(ph("i"), (e) => [e.name, e.tid])).toEqual([["fit wide fits", 1]])
      expect(Array.map(ph("M"), (e) => [e.name, e.pid, e.tid, e.args?.["name"] ?? e.args?.["sort_index"]])).toEqual([
        ["process_name", 1, 0, "test"],
        ["process_sort_index", 1, 0, 1],
        ["thread_name", 1, 0, "lane 0 (events)"],
        ["thread_sort_index", 1, 0, 0],
        ["thread_name", 1, 1, "lane 1"],
        ["thread_sort_index", 1, 1, 1]
      ])
      expect(trace.otherData).toMatchObject({ service: "test", run: "r1", spans: 3, entries: 5 })
    }))

  it.effect("toSpeedscope: one evented profile a lane, each a proper stack of its spans", () =>
    Effect.gen(function*() {
      const file = yield* decodeSpeedscope(Observe.toSpeedscope(bundle))
      expect(Array.map(file.shared.frames, (f) => f.name)).toEqual(["root", "child", "sibling"])
      expect(Array.map(file.profiles, (p) => [p.name, p.endValue])).toEqual([["lane 0: root", 10], [
        "lane 1: sibling",
        8
      ]])
      expect(Array.map(file.profiles[0]?.events ?? [], (e) => `${e.type}${e.frame}@${e.at}`)).toEqual([
        "O0@0",
        "O1@1",
        "C1@4",
        "C0@10"
      ])
    }))
})

/** `self` with a metric registry of its own, so no other test's series is in its snapshot, nor its own in theirs. */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.provideService(self, Metric.MetricRegistry, new Map())

describe("metrics", () => {
  it.effect("a histogram keeps, a bucket and a label set, the latest value recorded in a span, as its exemplar", () =>
    Effect.gen(function*() {
      const latency = Observe.exemplarHistogram("observe_test_latency_ms", {
        boundaries: [1, 5, 10, Infinity],
        description: "test latency"
      })
      expect(latency.boundaries).toEqual([1, 5, 10])
      yield* TestClock.adjust(2)
      const span = yield* latency.record(3, { labels: { type: "flow" }, exemplar: { diagram: "x" } }).pipe(
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("draw")
      )
      yield* latency.record(7, { labels: { type: "flow" } })
      yield* latency.record(70, { labels: { type: "flow" } }).pipe(Effect.withSpan("slow"))
      expect(Array.map(latency.exemplars(), (row) => [row.labels, row.le, row.exemplar.value])).toEqual([
        [{ type: "flow" }, 5, 3],
        [{ type: "flow" }, Infinity, 70]
      ])
      expect(latency.exemplarOf({ type: "flow" }, 4)).toEqual({
        value: 3,
        timeUnixNano: "2000000",
        traceId: span.traceId,
        spanId: span.spanId,
        attributes: { diagram: "x" }
      })
      const snapshots = Array.filter(yield* Metric.snapshot, (s) => s.id === "observe_test_latency_ms")
      const text = Observe.openMetrics(snapshots, [latency])
      expect(text).toContain("# TYPE observe_test_latency_ms histogram\n# HELP observe_test_latency_ms test latency\n")
      expect(text).toContain(
        `observe_test_latency_ms_bucket{type="flow",le="5"} 1 # {trace_id="${span.traceId}",span_id="${span.spanId}",diagram="x"} 3 0.002\n`
      )
      expect(text).toContain(`observe_test_latency_ms_bucket{type="flow",le="10"} 2\n`)
      expect(text).toContain(`observe_test_latency_ms_bucket{type="flow",le="+Inf"} 3 # {trace_id=`)
      expect(text).toContain(
        `observe_test_latency_ms_count{type="flow"} 3\nobserve_test_latency_ms_sum{type="flow"} 80\n`
      )
      expect(String.endsWith(text, "# EOF\n")).toBe(true)
      const otlp = Observe.otlpJson(snapshots, { service: "test", timeUnixNano: "5", histograms: [latency] })
      const json = yield* printJson(otlp)
      expect(json).toContain(`"bucketCounts":["0","1","1","1"]`)
      expect(json).toContain(`"explicitBounds":[1,5,10]`)
      expect(json).toContain(`"exemplars":[{"timeUnixNano":"2000000","asDouble":3,"traceId":"${span.traceId}"`)
    }).pipe(isolated))

  it("a guard admits so many label sets a metric, and folds the rest into `__other__`", () => {
    const guard = Observe.cardinalityGuard(2)
    expect(guard.admit("m", { id: "a" })).toEqual({ id: "a" })
    expect(guard.admit("m", { id: "b" })).toEqual({ id: "b" })
    expect(guard.admit("m", { id: "c" })).toEqual({ id: "__other__" })
    expect(guard.admit("m", { id: "a" })).toEqual({ id: "a" })
    expect(guard.admit("n", { id: "c" })).toEqual({ id: "c" })
    expect([guard.admitted("m"), guard.overflowed("m"), guard.overflowed("n")]).toEqual([2, 1, 0])
    expect(Observe.labelKey({ b: "1", a: "2" })).toBe(Observe.labelKey({ a: "2", b: "1" }))
    expect(Observe.metricName("9 draw.ms")).toBe("_9_draw_ms")
  })

  it.effect("counters, gauges and frequencies print as OpenMetrics families", () =>
    Effect.gen(function*() {
      yield* Metric.update(Metric.counter("observe_test_draws_total", { description: "draws", incremental: true }), 2)
      yield* Metric.update(Metric.gauge("observe_test_queue"), 5)
      yield* Metric.update(Metric.frequency("observe_test_kinds"), "flow")
      const snapshots = Array.filter(yield* Metric.snapshot, (s) => String.startsWith(s.id, "observe_test_"))
      const text = Observe.openMetrics(Array.filter(snapshots, (s) => s.type !== "Histogram"))
      expect(text).toContain("# TYPE observe_test_draws counter\n# HELP observe_test_draws draws\n")
      expect(text).toContain("observe_test_draws_total 2\n")
      expect(text).toContain("# TYPE observe_test_queue gauge\nobserve_test_queue 5\n")
      expect(text).toContain(`observe_test_kinds_total{key="flow"} 1\n`)
    }).pipe(isolated))
})

describe("logs, failures and scopes", () => {
  it.effect("the correlated logger writes the W3C trace context of the span a line was written in", () =>
    Effect.gen(function*() {
      const lines: Array<string> = []
      const capture = Logger.map(Observe.correlatedJson, (line) => {
        lines.push(line)
      })
      const logfmt: Array<string> = []
      const captureFmt = Logger.map(Observe.correlatedLogFmt, (line) => {
        logfmt.push(line)
      })
      const span = yield* Effect.log("hello").pipe(
        Effect.annotateLogs("k", 1),
        Effect.andThen(Effect.currentSpan),
        Effect.withSpan("work"),
        Effect.provide(Logger.layer([capture, captureFmt]))
      )
      expect(yield* parseJson(lines[0])).toMatchObject({
        level: "INFO",
        message: "hello",
        annotations: { k: 1 },
        trace_id: span.traceId,
        span_id: span.spanId,
        trace_flags: "01",
        timestamp: "1970-01-01T00:00:00.000Z"
      })
      expect(logfmt[0]).toMatch(
        new RegExp(
          `^timestamp=1970-01-01T00:00:00.000Z level=INFO fiber=#\\d+ message=hello k=1 trace_id=${span.traceId} span_id=${span.spanId} trace_flags=01$`
        )
      )
    }))

  it.effect("recordLogs hands each line to the sink in effect, filed under its span", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.LOG })
      yield* Effect.logWarning("careful").pipe(
        Effect.annotateLogs("n", 2),
        Effect.withSpan("work"),
        Effect.provide(Logger.layer([Observe.recordLogs])),
        Observe.withSink(r)
      )
      expect(r.snapshot()[0]?.event).toMatchObject({
        _tag: "LogLine",
        level: "Warn",
        message: "careful",
        annotations: { n: 2 }
      })
      expect(r.snapshot()[0]?.span).toBeDefined()
    }))

  it.effect("the error reporter hands each reported failure to the sink, and can freeze a flight recorder there", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.ALL })
      r.emit(pass0)
      const boom = new Error("boom")
      boom.name = "Boom"
      yield* ErrorReporter.report(Cause.die(boom)).pipe(
        Effect.provide(ErrorReporter.layer([Observe.flightRecorderErrorReporter({ freeze: true })])),
        Observe.withSink(r)
      )
      expect(r.frozen).toBe(true)
      expect(r.tail(1)[0]?.event).toMatchObject({ _tag: "Failure", tag: "Boom", message: "boom", defect: true })
    }))

  it.effect("trackScope reports a scope's opening, and at its close its time open, finalizers and exit", () =>
    Effect.gen(function*() {
      const r = yield* Observe.make({ mask: Observe.FIBER })
      yield* Effect.scoped(
        Effect.gen(function*() {
          yield* Effect.addFinalizer(() => Effect.void)
          yield* Effect.addFinalizer(() => Effect.void)
          yield* TestClock.adjust(5)
        }).pipe(Observe.trackScope("render"))
      ).pipe(Observe.withSink(r))
      const [open, close] = Array.map(r.snapshot(), (e) => e.event)
      expect([open, close]).toMatchObject([
        { _tag: "ScopeEvent", scope: "render", op: "open" },
        { _tag: "ScopeEvent", scope: "render", op: "close", ms: 5, finalizers: 2, exit: "Success" }
      ])
      assert(isScopeEvent(open) && isScopeEvent(close))
      expect(open.id).toBeDefined()
      expect(close.id).toBe(open.id)
      expect(Observe.openScopes(r.snapshot())).toEqual([])
      const leak = yield* Scope.make()
      yield* Effect.void.pipe(Observe.trackScope("leak"), Scope.provide(leak), Observe.withSink(r))
      expect(Array.map(Observe.openScopes(r.snapshot()), (s) => s.scope)).toEqual(["leak"])
      yield* Scope.close(leak, Exit.void)
      expect(Observe.openScopes(r.snapshot())).toEqual([])
    }))
})

const decodeLine = Schema.decodeUnknownEffect(Observe.BundleLineJson)
const encodeLine = Schema.encodeEffect(Observe.BundleLineJson)

describe("capture", () => {
  it.effect("keeps the spans that end, their events and links, and decodes `ed.obs.*` events into entries", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const drag = Observe.toSpanEvent(examples[8] ?? pass0)
      const first = yield* Effect.currentSpan.pipe(
        Effect.tap(() => TestClock.adjust(2)),
        Effect.withSpan("pointer")
      )
      yield* Effect.gen(function*() {
        const span = yield* Effect.currentSpan
        span.event(drag.name, 0n, { ...drag.attributes })
        span.event("note", 0n, { a: 1 })
        yield* Observe.emit(cacheHit)
        yield* TestClock.adjust(3)
      }).pipe(Effect.withSpan("render", { links: [{ span: first, attributes: {} }] }))
      const bundle = capture.bundle({ cmd: "test" })
      expect(Array.map(bundle.spans, (s) => [s.name, s.start, s.ms])).toEqual([["pointer", 0, 2], ["render", 2, 3]])
      expect(bundle.spans[1]?.links).toEqual([{ trace: first.traceId, span: first.spanId }])
      expect(bundle.spans[1]?.events).toEqual([{ name: "note", ms: 0 - 2, attrs: { a: 1 } }])
      expect(Array.map(bundle.entries, (e) => e.event._tag)).toEqual(["DragFrame", "CacheOp"])
      expect(bundle.entries[0]?.span).toBe(bundle.spans[1]?.id)
      expect(bundle).toMatchObject({ service: "test", run: "r", started: 0, dropped: 0, meta: { cmd: "test" } })
      const lines = Observe.linesOf(bundle)
      const read = yield* Effect.forEach(lines, (line) => Effect.flatMap(encodeLine(line), decodeLine), {
        concurrency: 1
      })
      expect(Observe.bundleOfLines(read)).toEqual(bundle)
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", run: "r", spans: 8 }))))

  it.effect("keeps the last spans it can hold, and counts the rest as dropped", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      for (const name of ["a", "b", "c"]) yield* Effect.void.pipe(Effect.withSpan(name))
      expect(Array.map(capture.spans(), (s) => s.name)).toEqual(["b", "c"])
      expect(capture.bundle().dropped).toBe(1)
      capture.clear()
      expect(capture.spans()).toEqual([])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", spans: 2 }))))

  it.effect("keeps a span a fiber's interruption ended as ok, marked interrupted, as OTLP has it; a failure as failed", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const fiber = yield* Effect.never.pipe(Effect.withSpan("actor"), Effect.forkChild)
      yield* Effect.yieldNow
      yield* Fiber.interrupt(fiber)
      yield* Effect.exit(Effect.fail("no").pipe(Effect.withSpan("failed")))
      yield* Effect.void.pipe(Effect.withSpan("done"))
      expect(Array.map(capture.spans(), (s) => [s.name, s.ok, s.attrs["effect.fiber.interrupted"]])).toEqual([
        ["actor", true, true],
        ["failed", false, undefined],
        ["done", true, undefined]
      ])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test", spans: 8 }))))
})

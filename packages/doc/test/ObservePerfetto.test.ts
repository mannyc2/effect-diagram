/**
 * The Perfetto and speedscope exports at their edges: a span of negative length, a bundle of no spans, a child whose
 * end reads past its parent's at the epoch's precision, flow arrows bound inside the span they leave, a span's own
 * events, spans of one id in two traces, and `meta` beside what the bundle holds. Every number worked by hand.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const decodePerfetto = Schema.decodeUnknownEffect(Observe.PerfettoTrace)
const decodeSpeedscope = Schema.decodeUnknownEffect(Observe.SpeedscopeFile)

const span = (
  trace: string,
  id: string,
  start: number,
  ms: number,
  more?: Partial<Observe.SpanData>
): Observe.SpanData => ({ name: id, trace, id, start, ms, ok: true, attrs: {}, ...more })

const bundleOf = (
  started: number,
  spans: ReadonlyArray<Observe.SpanData>,
  more?: Partial<Observe.TraceBundle>
): Observe.TraceBundle => ({ version: 1, service: "test", run: "r", started, spans, entries: [], dropped: 0, ...more })

/** A profile's events as `O<frame>@<at>` and `C<frame>@<at>`. */
const opened = (file: Observe.SpeedscopeFile, i: number) =>
  Array.map(file.profiles[i]?.events ?? [], (e) => `${e.type}${e.frame}@${e.at}`)

describe("speedscope", () => {
  it.effect("a span of negative length opens and closes at its start, so the events stay in order", () =>
    Effect.gen(function*() {
      const file = yield* decodeSpeedscope(
        Observe.toSpeedscope(bundleOf(1000, [span("t", "root", 1000, 10), span("t", "bad", 1002, -5)]))
      )
      expect(opened(file, 0)).toEqual(["O0@0", "O1@2", "C1@2", "C0@10"])
      expect(file.profiles[0]?.endValue).toBe(10)
    }))

  it.effect("a bundle of no spans is one empty profile, the one it says is active", () =>
    Effect.gen(function*() {
      const file = yield* decodeSpeedscope(Observe.toSpeedscope(bundleOf(1000, [])))
      expect(file.activeProfileIndex).toBe(0)
      expect(file.profiles).toEqual([
        { type: "evented", name: "lane 0: ", unit: "milliseconds", startValue: 0, endValue: 0, events: [] }
      ])
    }))
})

describe("lanes", () => {
  // Both end at the same instant: the parent began at .0019 (kept as .001), the child at .0020, so the child's end
  // reads 0.9 µs past the parent's (0.98 µs as doubles hold it at the epoch's scale).
  const parent = span("t", "parent", 1_700_000_000_000.001, 10.0015)
  const child = span("t", "child", 1_700_000_000_000.002, 10.0014)

  it("a child that ends with its parent nests in it, though its end reads a microsecond past", () => {
    const { lane, lanes } = Observe.lanesOf([parent, child])
    expect(lanes).toBe(1)
    expect([lane.get("parent"), lane.get("child")]).toEqual([0, 0])
  })

  it.effect("and speedscope closes the parent no earlier than the child", () =>
    Effect.gen(function*() {
      const file = yield* decodeSpeedscope(Observe.toSpeedscope(bundleOf(parent.start, [parent, child])))
      expect(file.profiles.length).toBe(1)
      const events = file.profiles[0]?.events ?? []
      expect(Array.map(events, (e) => `${e.type}${e.frame}`)).toEqual(["O0", "O1", "C1", "C0"])
      expect(events[3]?.at).toBe(events[2]?.at)
    }))

  it("a span that starts right when another ends takes its lane, one that starts before it ends another", () => {
    const lanes = (...spans: ReadonlyArray<Observe.SpanData>) => {
      const { laneOf } = Observe.lanesOf(spans)
      return Array.map(spans, (s) => laneOf(s.trace, s.id))
    }
    expect(lanes(span("t", "a", 0, 10), span("t", "b", 10, 5))).toEqual([0, 0])
    expect(lanes(span("t", "a", 0, 10), span("t", "b", 9, 5))).toEqual([0, 1])
    // Two lanes are busy until 10 and 14: the next span takes the first that is free.
    expect(lanes(span("t", "a", 0, 10), span("t", "b", 9, 5), span("t", "c", 12, 9))).toEqual([0, 1, 0])
    // A child may read up to two microseconds past its parent's end, no more.
    expect(lanes(span("t", "a", 0, 10), span("t", "b", 5, 5.0019))).toEqual([0, 0])
    expect(lanes(span("t", "a", 0, 10), span("t", "b", 5, 5.0021))).toEqual([0, 1])
  })

  it("spans of one id in two traces each have their own lane", () => {
    const placed = Observe.lanesOf([span("t1", "s", 1000, 10), span("t2", "s", 1002, 20)])
    expect(placed.lanes).toBe(2)
    expect([placed.laneOf("t1", "s"), placed.laneOf("t2", "s")]).toEqual([0, 1])
  })
})

describe("perfetto", () => {
  it.effect("a link's `s` is inside the span it leaves: its last nanosecond before the linking span, never before it", () =>
    Effect.gen(function*() {
      const a = span("t", "a", 1000, 4)
      // b starts after a ended; c started before a did.
      const b = span("t", "b", 1005, 1, { links: [{ trace: "t", span: "a" }] })
      const c = span("t", "c", 995, 1, { links: [{ trace: "t", span: "a" }] })
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundleOf(990, [a, b, c])))
      const flows = Array.filter(trace.traceEvents, (e) => e.ph === "s" || e.ph === "f")
      expect(Array.map(flows, (e) => [e.ph, e.ts, e.id, e.tid])).toEqual([
        ["f", 5000, 2, 0],
        ["s", 10_000, 2, 0],
        ["s", 13_999.999, 1, 0],
        ["f", 15_000, 1, 0]
      ])
    }))

  it.effect("times are microseconds from the run's start, to the nanosecond, and no length is below nothing", () =>
    Effect.gen(function*() {
      const spans = [span("t", "a", 1000.001234, 2.000001), span("t", "b", 1003, 0), span("t", "c", 1004, -1)]
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundleOf(1000, spans)))
      expect(Array.flatMap(trace.traceEvents, (e) => (e.ph === "X" ? [[e.name, e.ts, e.dur]] : []))).toEqual([
        ["a", 1.234, 2000.001],
        ["b", 3000, 0],
        ["c", 4000, 0]
      ])
    }))

  it.effect("a span's own events are instants on its lane, so many ms into it", () =>
    Effect.gen(function*() {
      const root = span("t", "root", 1000, 10, { events: [{ name: "hello", ms: 2, attrs: { k: 1 } }] })
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundleOf(1000, [root])))
      expect(Array.filter(trace.traceEvents, (e) => e.ph === "i")).toEqual([
        { name: "hello", cat: "span.event", ph: "i", s: "t", ts: 2000, pid: 1, tid: 0, args: { k: 1 } }
      ])
    }))

  it.effect("spans, entries and links are known by trace and id: one id in two traces is two spans", () =>
    Effect.gen(function*() {
      const one = span("t1", "s", 1000, 10)
      const two = span("t2", "s", 1002, 20)
      const linking = span("t1", "c", 1012, 1, { links: [{ trace: "t1", span: "s" }] })
      const entry: Observe.Entry = {
        seq: 0,
        at: 1003,
        trace: "t1",
        span: "s",
        event: { _tag: "FitRung", rung: 0, form: "wide", width: 800, outcome: "fits" }
      }
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundleOf(1000, [one, two, linking], { entries: [entry] })))
      const of = (ph: string) => Array.filter(trace.traceEvents, (e) => e.ph === ph)
      expect(Array.map(of("X"), (e) => [e.args?.["trace"], e.ts, e.tid])).toEqual([
        ["t1", 0, 0],
        ["t2", 2000, 1],
        ["t1", 12_000, 0]
      ])
      expect(Array.map(of("i"), (e) => [e.name, e.tid])).toEqual([["fit wide fits", 0]])
      // The link is to t1's `s`, which ends at 1010: its last nanosecond, on its lane.
      expect(Array.map(of("s"), (e) => [e.ts, e.tid])).toEqual([[9999.999, 0]])
    }))

  it.effect("`meta` cannot hide what the bundle holds in `otherData`", () =>
    Effect.gen(function*() {
      const bundle = bundleOf(1000, [span("t", "a", 1000, 1)], { meta: { service: "evil", spans: 99, cmd: "draw" } })
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundle))
      expect(trace.otherData).toEqual({
        service: "test",
        run: "r",
        started: 1000,
        spans: 1,
        entries: 0,
        dropped: 0,
        cmd: "draw"
      })
    }))
})

describe("processes and threads", () => {
  const on = (name: string, id: string, start: number, ms: number, more?: Partial<Observe.SpanData>) =>
    span("t", id, start, ms, { name, ...more })
  /** Each thread as `<pid> <process> / <tid> <thread>`, in the order the trace names them. */
  const threads = (trace: Observe.PerfettoTrace) => {
    const metas = (name: string) => Array.filter(trace.traceEvents, (e) => e.ph === "M" && e.name === name)
    const said = (e: Observe.PerfettoEvent) => globalThis.String(e.args?.["name"])
    const process = new Map(Array.map(metas("process_name"), (e) => [e.pid, said(e)] as const))
    return Array.map(metas("thread_name"), (e) => `${e.pid} ${process.get(e.pid)} / ${e.tid} ${said(e)}`)
  }
  const placed = (trace: Observe.PerfettoTrace, ph: string) =>
    Array.map(Array.filter(trace.traceEvents, (e) => e.ph === ph), (e) => `${e.name} ${e.pid}/${e.tid}`)

  it.effect("a process for each part of the library, its id the same in every trace, and a thread for each fiber", () =>
    Effect.gen(function*() {
      const spans = [
        on("effect-diagram/draw", "d", 1000, 10, { fiber: "#12" }),
        on("effect-diagram/Elk/layout", "l", 1001, 4, { fiber: "#12" }),
        on("effect-diagram/draw", "d2", 1001, 4, { fiber: "#9" }),
        on("effect-diagram/zeta/x", "z", 1001, 1),
        on("effect-diagram/alpha/x", "a", 1001, 1),
        on("http.request", "h", 1000, 1, { attrs: { subsystem: "board" } }),
        on("main", "m", 1000, 20, { fiber: "#1" })
      ]
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundleOf(1000, spans, { meta: { process: "worker" } })))
      expect(threads(trace)).toEqual([
        "1 worker / 0 lane 0 (events)",
        "1 worker / 1 fiber #1",
        "2 draw / 2 fiber #9",
        "2 draw / 3 fiber #12",
        "5 layout / 4 fiber #12",
        "8 board / 5 lane 0",
        "15 alpha / 6 lane 0",
        "16 zeta / 7 lane 0"
      ])
      expect(placed(trace, "X")).toEqual([
        "effect-diagram/draw 2/3",
        "http.request 8/5",
        "main 1/1",
        "effect-diagram/Elk/layout 5/4",
        "effect-diagram/draw 2/2",
        "effect-diagram/zeta/x 16/7",
        "effect-diagram/alpha/x 15/6"
      ])
      const alone = yield* decodePerfetto(
        Observe.toPerfetto(bundleOf(1000, [on("effect-diagram/board/x", "b", 1000, 1)]))
      )
      expect(threads(alone)).toEqual(["1 test / 0 lane 0 (events)", "8 board / 1 lane 0"])
    }))

  it.effect("spans of one fiber that overlap without nesting take a thread more, so each thread is a stack", () =>
    Effect.gen(function*() {
      const fiber = { fiber: "#3" }
      const spans = [
        on("effect-diagram/drag/session", "s", 1000, 10, fiber),
        on("effect-diagram/drag/render", "r1", 1001, 4, fiber),
        on("effect-diagram/drag/render", "r2", 1003, 5, fiber)
      ]
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundleOf(1000, spans)))
      expect(Array.drop(threads(trace), 1)).toEqual(["7 drag / 1 fiber #3", "7 drag / 2 fiber #3 (2)"])
      expect(placed(trace, "X")).toEqual([
        "effect-diagram/drag/session 7/1",
        "effect-diagram/drag/render 7/1",
        "effect-diagram/drag/render 7/2"
      ])
    }))

  it.effect("an arrow crosses from one process to another, named by its link; one to nothing held, or itself, is none", () =>
    Effect.gen(function*() {
      const links = [
        { trace: "t", span: "ask", attrs: { "ed.link": "pool" } },
        { trace: "t", span: "ask" },
        { trace: "t", span: "gone" },
        { trace: "t", span: "run" }
      ]
      const spans = [
        on("effect-diagram/draw", "ask", 1000, 2),
        on("effect-diagram/Frames/stream", "run", 1005, 1, { links })
      ]
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundleOf(1000, spans)))
      const flows = Array.filter(trace.traceEvents, (e) => e.ph === "s" || e.ph === "f")
      expect(Array.map(flows, (e) => [e.ph, e.name, e.cat, e.id, e.ts, e.pid, e.tid, e.bp])).toEqual([
        ["s", "pool", "pool", 1, 1999.999, 2, 1, undefined],
        ["s", "flow", "flow", 2, 1999.999, 2, 1, undefined],
        ["f", "pool", "pool", 1, 5000, 6, 2, "e"],
        ["f", "flow", "flow", 2, 5000, 6, 2, "e"]
      ])
    }))

  it.effect("a span still open is an instant on its fiber's thread, with what was told in it; a reading is a counter", () =>
    Effect.gen(function*() {
      const open: Observe.SpanData = {
        trace: "t",
        id: "hung",
        parent: "d",
        name: "effect-diagram/Elk/layout",
        start: 1002,
        ms: 0,
        ok: true,
        fiber: "#4",
        attrs: { nodes: 9 }
      }
      const rung: Observe.Entry = {
        seq: 0,
        at: 1003,
        trace: "t",
        span: "hung",
        event: { _tag: "FitRung", rung: 0, form: "wide", width: 800, outcome: "tried" }
      }
      const reading: Observe.MetricRecord = {
        name: "draws",
        kind: "counter",
        value: 3,
        tags: { type: "flow", host: "cli" },
        timestampMs: 999
      }
      const bundle = bundleOf(1000, [], { entries: [rung], breadcrumbs: [open], metrics: [reading] })
      const trace = yield* decodePerfetto(Observe.toPerfetto(bundle))
      expect(threads(trace)).toEqual(["1 test / 0 lane 0 (events)", "5 layout / 1 fiber #4"])
      // The reading is the earliest thing the bundle holds, so times are from it.
      expect(Array.filter(trace.traceEvents, (e) => e.ph !== "M")).toMatchObject([
        { ph: "C", name: "metric draws{host=cli,type=flow}", ts: 0, pid: 1, tid: 0, args: { value: 3 } },
        {
          ph: "i",
          cat: "breadcrumb",
          name: "effect-diagram/Elk/layout",
          ts: 3000,
          pid: 5,
          tid: 1,
          args: { trace: "t", id: "hung", parent: "d", nodes: 9 }
        },
        { ph: "i", name: "fit wide tried", ts: 4000, pid: 5, tid: 1 }
      ])
      expect(trace.otherData).toMatchObject({ breadcrumbs: 1, metrics: 1 })
    }))

  it.effect("a captured run's links keep what they were given", () =>
    Effect.gen(function*() {
      const capture = yield* Observe.Captures
      const ask = yield* Effect.currentSpan.pipe(Effect.withSpan("effect-diagram/draw"))
      yield* Effect.void.pipe(
        Effect.withSpan("effect-diagram/Elk/layout", { links: [{ span: ask, attributes: { "ed.link": "solver" } }] })
      )
      expect(capture.spans()[1]?.links).toEqual([
        { trace: ask.traceId, span: ask.spanId, attrs: { "ed.link": "solver" } }
      ])
      const trace = yield* decodePerfetto(Observe.toPerfetto(capture.bundle()))
      expect(Array.map(Array.filter(trace.traceEvents, (e) => e.ph === "f"), (e) => e.name)).toEqual(["solver"])
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test" }))))
})

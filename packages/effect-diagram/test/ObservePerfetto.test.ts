/**
 * The Perfetto and speedscope exports at their edges: a span of negative length, a bundle of no spans, a child whose
 * end reads past its parent's at the epoch's precision, flow arrows bound inside the span they leave, a span's own
 * events, spans of one id in two traces, and `meta` beside what the bundle holds. Every number worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Observe from "effect-diagram/Observe"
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

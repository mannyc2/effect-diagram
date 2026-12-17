import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Tracer from "effect/Tracer"
import * as Spans from "../../src/dev/spans.ts"
import * as Telemetry from "../../src/dev/telemetry.ts"

const span = (
  id: string,
  name: string,
  ms: number,
  parent: string | undefined,
  attrs: Spans.SpanRecord["attrs"],
  start = 0
): Spans.SpanRecord => ({ name, trace: "t", id, ...(parent !== undefined && { parent }), start, ms, ok: true, attrs })

const LAW = { law: "fitSound", seed: 1 }
const OF = { ...LAW, type: "packet" }

// One law over two models: the first draws twice (2 ms and 3 ms), the second once (1 ms); each draw is a layout and
// a paint. The law's own span names no type, as a law called outside `Testing.laws` does not.
const log: Spans.Log = [
  span("d0l", "effect-diagram/layout", 0.5, "d0", { ...OF, run: 0 }),
  span("d0p", "effect-diagram/paint", 1, "d0", { ...OF, run: 0 }),
  span("d0", "effect-diagram/draw", 2, "m0", { ...OF, run: 0, width: 390, marks: 10 }, 1),
  span("d1l", "effect-diagram/layout", 1, "d1", { ...OF, run: 0 }),
  span("d1p", "effect-diagram/paint", 1.5, "d1", { ...OF, run: 0 }),
  span("d1", "effect-diagram/draw", 3, "m0", { ...OF, run: 0, width: 768, marks: 30 }, 3),
  span("m0", "effect-diagram/law/model", 6, "law", { ...LAW, run: 0 }, 1),
  span("d2l", "effect-diagram/layout", 0.25, "d2", { ...OF, run: 1 }),
  span("d2p", "effect-diagram/paint", 0.5, "d2", { ...OF, run: 1 }),
  span("d2", "effect-diagram/draw", 1, "m1", { ...OF, run: 1, width: 390, marks: 20 }, 7),
  span("m1", "effect-diagram/law/model", 3, "law", { ...LAW, run: 1 }, 7),
  span("law", "effect-diagram/law", 10, undefined, LAW)
]

describe("the span log's questions (src/dev/spans.ts)", () => {
  it("laws: a law's cost is its models, the draws they made, and a draw's time by stage", () => {
    // 3 draws over 2 models is 1.5 a model; 6 ms of draws is 2 ms a draw; of [1, 2, 3] ms the median is 2 and the
    // 95th percentile 3; the scenes hold 10, 30 and 20 marks, 20 on average; layout is 0.5 + 1 + 0.25, paint 1 + 1.5
    // + 0.5. The law and its models take the type of the draws under them.
    expect(Spans.laws(log)).toEqual([{
      type: "packet",
      law: "fitSound",
      ms: 10,
      models: 2,
      msPerModel: 5,
      draws: 3,
      drawsPerModel: 1.5,
      drawMs: 6,
      msPerDraw: 2,
      p50: 2,
      p95: 3,
      max: 3,
      marks: 20,
      stages: { check: 0, measure: 0, layout: 1.75, engine: 0, paint: 3 }
    }])
  })

  it("count: totals by any field, the group that took the most time first, within a limit", () => {
    const byWidth = Spans.count(log, { name: "draw", by: ["width"] })
    expect(Array.map(byWidth.groups, (g) => [g.key, g.count, g.ms])).toEqual([
      [{ width: "390" }, 2, 3],
      [{ width: "768" }, 1, 3]
    ])
    expect(byWidth.matched).toBe(3)
    const first = Spans.count(log, { by: ["name"], limit: 1 })
    expect(Array.map(first.groups, (g) => g.key)).toEqual([{ name: "effect-diagram/law" }])
    expect(first.more).toBe(4)
  })

  it("list: a filter's spans, the slowest first when asked, each with its index", () => {
    const page = Spans.list(log, { where: { run: "0" }, name: "effect-diagram/draw", sort: "slowest" })
    expect(Array.map(page.spans, (s) => [s.index, s.id])).toEqual([[5, "d1"], [2, "d0"]])
    expect(Spans.list(log, { minMs: 6 }).matched).toBe(2)
  })

  it("get: a span with those under it to a depth, its children in the order they began", () => {
    const tree = Option.getOrThrow(Spans.get(log, 11, 1))
    expect(Array.map(tree.children, (c) => c.id)).toEqual(["m0", "m1"])
    // Two models, three draws and their six stages.
    expect(tree.under).toBe(11)
    expect(Array.map(tree.children, (c) => [c.children.length, c.more])).toEqual([[0, 2], [0, 1]])
    expect(Option.isNone(Spans.get(log, 12))).toBe(true)
  })

  it("diff: two logs' totals side by side, the group whose time changed the most first", () => {
    const slower = Array.map(log, (s) => (s.name === "effect-diagram/draw" ? { ...s, ms: s.ms * 2 } : s))
    const { changes } = Spans.diff(log, slower, { by: ["name"], limit: 1 })
    expect(changes).toEqual([{
      key: { name: "effect-diagram/draw" },
      before: { count: 3, ms: 6, mean: 2 },
      after: { count: 3, ms: 12, mean: 4 },
      count: 0,
      ms: 6,
      ratio: 2
    }])
  })
})

const NO_KNOBS: Telemetry.Knobs = {
  devtools: Option.none(),
  otlp: Option.none(),
  spanLog: Option.none(),
  spanLogMax: ByteSize.mebibytes(1),
  metrics: Option.none()
}

describe("the dev telemetry (src/dev/telemetry.ts)", () => {
  it("asks for nothing with no knob set", () => {
    expect(Telemetry.asked(NO_KNOBS)).toBe(false)
  })

  it.effect("a tapped tracer tells of each span that ends, with its attributes, its parent and its log lines", () =>
    Effect.gen(function*() {
      const seen: Array<Spans.SpanRecord> = []
      const tapped = Telemetry.tap(Tracer.nativeTracer, [(ended) => seen.push(Telemetry.recordOf(ended))])
      yield* Effect.logWarning("slow").pipe(
        Effect.withSpan("inner", { attributes: { width: 390 } }),
        Effect.withSpan("outer"),
        Effect.annotateSpans({ law: "fitSound" }),
        Effect.provideService(Tracer.Tracer, tapped)
      )
      expect(Array.map(seen, (s) => [s.name, s.attrs, s.ok])).toEqual([
        ["inner", { law: "fitSound", width: 390 }, true],
        ["outer", { law: "fitSound" }, true]
      ])
      expect(seen[0]?.parent).toBe(seen[1]?.id)
      expect(seen[0]?.trace).toBe(seen[1]?.trace)
      expect(Array.map(seen[0]?.events ?? [], (e) => [e.name, e.attrs["effect.logLevel"]])).toEqual([["slow", "WARN"]])
      expect(seen[1]?.events).toBeUndefined()
    }))

  it.effect("the span log holds every span that ended once its scope closes, and reads back as a log", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const service = { name: "effect-diagram-test", run: "run" }
      yield* Effect.forEach(Array.range(1, 300), (n) => Effect.withSpan(Effect.void, "draw", { attributes: { n } }), {
        concurrency: 1,
        discard: true
      }).pipe(
        Effect.provide(Telemetry.layerOf({ ...NO_KNOBS, spanLog: Option.some(folder) }, service))
      )
      const log = yield* Spans.read(`${folder}/effect-diagram-test-run`)
      expect(log.length).toBe(300)
      expect(Spans.count(log, {}).groups[0]?.count).toBe(300)
    }).pipe(Effect.provide(Layer.mergeAll(BunFileSystem.layer, Path.layer, FetchHttpClient.layer))))
})

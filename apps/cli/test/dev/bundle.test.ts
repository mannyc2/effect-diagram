import * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Fibers from "../../src/dev/fibers.ts"

const Platform = Layer.mergeAll(BunFileSystem.layer, Path.layer)

const T0 = 1_700_000_000_000

/**
 * A run with something of each kind a bundle holds: a span with an event and a fiber, a failed one with a parent and a
 * link, a span in another trace; a pass's boxes and routes, a fitting rung's patch (any JSON), a cache's answers filed
 * under a span, a wide event and a fiber's end; drops; and what the run was.
 */
const BUNDLE: Observe.TraceBundle = {
  version: 1,
  service: "effect-diagram-test",
  run: "r1",
  started: T0,
  spans: [
    {
      name: "effect-diagram/layout",
      trace: "t1",
      id: "s2",
      parent: "s1",
      start: T0 + 1,
      ms: 2,
      ok: false,
      attrs: {},
      links: [{ trace: "t0", span: "s0" }]
    },
    {
      name: "effect-diagram/draw",
      trace: "t1",
      id: "s1",
      start: T0 + 0.5,
      ms: 4.25,
      ok: true,
      attrs: { type: "packet", width: 390, cold: false },
      events: [{ name: "slow", ms: 1.5, attrs: { "effect.logLevel": "WARN" } }],
      fiber: "#3"
    },
    { name: "effect-diagram/law", trace: "t2", id: "s3", start: T0 + 6, ms: 1, ok: true, attrs: { law: "fitSound" } }
  ],
  entries: [
    {
      seq: 0,
      at: T0 + 1.5,
      trace: "t1",
      span: "s2",
      event: {
        _tag: "PassSnapshot",
        stage: "layout",
        pass: 1,
        boxes: [{ id: "a", part: "nodes/a", x: 0, y: 0, w: 10.5, h: 5 }],
        routes: [{ id: "e", points: [0, 0, 10, 5] }]
      }
    },
    {
      seq: 1,
      at: T0 + 2,
      event: {
        _tag: "FitRung",
        rung: 0,
        form: "wide",
        width: 390,
        outcome: "chosen",
        scale: 0.8,
        patch: [{ op: "replace", path: "/nodes/0/label", value: { text: "A, \"b\"", n: [1, null, true] } }]
      }
    },
    { seq: 2, at: T0 + 3, trace: "t1", span: "s1", event: { _tag: "CacheOp", cache: "visual", op: "hit", key: "k" } },
    { seq: 3, at: T0 + 3.5, trace: "t1", span: "s1", event: { _tag: "CacheOp", cache: "visual", op: "miss" } },
    { seq: 4, at: T0 + 4, event: { _tag: "WideEvent", unit: "draw", ms: 4.25, ok: true, fields: { type: "packet" } } },
    { seq: 5, at: T0 + 5, event: { _tag: "FiberEvent", fiber: "#3", op: "end", exit: "Success" } }
  ],
  dropped: 2,
  meta: { pid: 1, script: "bench/gates/pure.ts" }
}

/** A run stopped in the middle: a span still open as a breadcrumb, and a metric's reading tied to it. */
const STOPPED: Observe.TraceBundle = {
  ...BUNDLE,
  breadcrumbs: [{
    traceId: "t1",
    spanId: "s9",
    parentSpanId: "s1",
    name: "effect-diagram/engine",
    startMs: T0 + 3,
    fiberId: "#4",
    subsystem: "engine",
    attributes: { round: 2 }
  }],
  metrics: [{
    name: "effect_diagram_draws_total",
    kind: "counter",
    value: 3,
    tags: { type: "packet" },
    timestampMs: T0 + 7,
    traceId: "t1",
    spanId: "s1"
  }]
}

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

describe("a trace bundle on disk (src/dev/bundle.ts)", () => {
  for (const [format, file] of [["json", "run.json"], ["ndjson", "run.ndjson"], ["binary", "run.bin"]] as const) {
    it.effect(`reads back as written, as ${format}`, () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const folder = yield* fs.makeTempDirectoryScoped()
        const at = `${folder}/${file}`
        expect(Bundle.formatOf(at)).toBe(format)
        yield* Bundle.writeBundle(at, BUNDLE)
        expect(yield* Bundle.readBundle(at)).toEqual(BUNDLE)
        // The spans still open and the metrics' readings are kept in every form.
        yield* Bundle.writeBundle(at, STOPPED)
        expect(yield* Bundle.readBundle(at)).toEqual(STOPPED)
        // Written beside the file first, then moved over it: nothing half written is left.
        expect(yield* fs.readDirectory(folder)).toEqual([file])
      }).pipe(Effect.provide(Platform)))
  }

  it.effect("a line longer than the most a line may hold is left out when written, and refused when read", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const boxes = Array.makeBy(40, (i) => ({ id: `box-${i}`, x: i, y: i, w: 10, h: 10 }))
      const big: Observe.Entry = { seq: 6, at: T0 + 6, event: { _tag: "PassSnapshot", stage: "fit", pass: 2, boxes } }
      const bundle = { ...BUNDLE, entries: [...BUNDLE.entries, big] }

      // The pass's line passes 1 KiB, the others do not: it is left out, and counted with the drops.
      yield* Bundle.writeBundle(`${folder}/small.ndjson`, bundle, "ndjson", { maxLineBytes: 1024 })
      const read = yield* Bundle.readBundle(`${folder}/small.ndjson`)
      expect(read.entries).toEqual(BUNDLE.entries)
      expect(read.dropped).toBe(BUNDLE.dropped + 1)

      // Read with a bound its lines pass, it fails without reading the line whole.
      yield* Bundle.writeBundle(`${folder}/whole.ndjson`, bundle)
      const refused = yield* Effect.flip(Bundle.readBundle(`${folder}/whole.ndjson`, { maxLineBytes: 1024 }))
      expect(refused._tag).toBe("BundleError")
      expect(refused.source).toBe(`${folder}/whole.ndjson`)
      expect(refused.reason).toContain("LineTooLarge")
    }).pipe(Effect.provide(Platform)))

  it.effect("a last line cut short, as a writer stopped in the middle of it leaves it, is left out", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const lines = String.split(yield* Bundle.ndjsonText(BUNDLE), "\n")
      // The header, three spans and six entries, then half the footer: no drops are said.
      yield* fs.writeFileString(`${folder}/torn.ndjson`, `${Array.join(Array.take(lines, 10), "\n")}\n{"_tag":"Foo`)
      const read = yield* Bundle.readBundle(`${folder}/torn.ndjson`)
      expect(read.spans).toEqual(BUNDLE.spans)
      expect(read.entries).toEqual(BUNDLE.entries)
      expect(read.dropped).toBe(0)
      // A broken line before the last fails the read.
      yield* fs.writeFileString(`${folder}/broken.ndjson`, `${Array.join(Array.take(lines, 2), "\n")}\n{"_tag":\n`)
      expect((yield* Effect.flip(Bundle.readBundle(`${folder}/broken.ndjson`))).reason).toContain("InvalidJson")
    }).pipe(Effect.provide(Platform)))

  it.effect("a folder is its span logs and bundles as one run: spans by when they ended, events numbered again", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const span = (id: string, start: number, ms: number) =>
        `{"name":"draw","trace":"t9","id":"${id}","start":${T0 + start},"ms":${ms},"ok":true,"attrs":{"n":1}}`
      // A worker's span log, its last line torn, with a line that is not a span (skipped), beside another process's
      // bundle, whose events come between this one's by time.
      yield* fs.makeDirectory(`${folder}/run-1`)
      yield* fs.writeFileString(
        `${folder}/run-1/101.jsonl`,
        `${span("w1", 0, 20)}\n{"not":"a span"}\n${span("w2", 1, 1)}\n{"name":"dr`
      )
      const other: Observe.TraceBundle = {
        ...BUNDLE,
        spans: [],
        entries: [{ seq: 0, at: T0 + 1.75, event: { _tag: "CacheOp", cache: "solver", op: "store" } }],
        dropped: 1
      }
      yield* Bundle.writeBundle(`${folder}/a.ndjson`, BUNDLE)
      yield* Bundle.writeBundle(`${folder}/b.ndjson`, other)
      const read = yield* Bundle.readBundle(folder)
      expect([read.service, read.run, read.started, read.dropped]).toEqual(["effect-diagram-test", "r1", T0, 3])
      expect(Array.map(read.spans, (s) => s.id)).toEqual(["w2", "s2", "s1", "s3", "w1"])
      expect(Array.map(read.entries, (e) => [e.seq, e.event._tag])).toEqual([
        [0, "PassSnapshot"],
        [1, "CacheOp"],
        [2, "FitRung"],
        [3, "CacheOp"],
        [4, "CacheOp"],
        [5, "WideEvent"],
        [6, "FiberEvent"]
      ])
      // A span log alone is a run of spans, named for its file.
      const log = yield* Bundle.readBundle(`${folder}/run-1/101.jsonl`)
      expect([log.service, log.run, log.started, log.spans.length, log.entries]).toEqual(["span-log", "101", T0, 2, []])
    }).pipe(Effect.provide(Platform)))

  it.effect("a source that is not there fails as a BundleError naming it", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Bundle.readBundle("/nonexistent/run.ndjson"))
      expect(error.source).toBe("/nonexistent/run.ndjson")
      expect(error.message).toContain("/nonexistent/run.ndjson: ")
    }).pipe(Effect.provide(Platform)))
})

describe("bundles as one (Bundle.merge)", () => {
  it("keeps the breadcrumbs and the metrics' readings, in order, each fiber qualified by its process", () => {
    const later: Observe.TraceBundle = {
      ...STOPPED,
      meta: { pid: 2 },
      breadcrumbs: Array.map(STOPPED.breadcrumbs ?? [], (c) => ({ ...c, spanId: "s8", startMs: c.startMs - 1 })),
      metrics: Array.map(STOPPED.metrics ?? [], (m) => ({ ...m, value: 1, timestampMs: m.timestampMs - 1 }))
    }
    const merged = Bundle.merge([STOPPED, later], "both")
    expect(Array.map(merged.breadcrumbs ?? [], (c) => [c.spanId, c.fiberId])).toEqual([["s8", "2:#4"], ["s9", "1:#4"]])
    expect(Array.map(merged.metrics ?? [], (m) => m.value)).toEqual([1, 3])
    // A run with neither has neither: its bundle reads as one written before there were any.
    const plain = Bundle.merge([BUNDLE, BUNDLE], "both")
    expect([plain.breadcrumbs, plain.metrics]).toEqual([undefined, undefined])
  })

  it("begins when the earliest bundle with something in it did, a breadcrumb being something", () => {
    const hung: Observe.TraceBundle = { ...STOPPED, started: T0 - 50, spans: [], entries: [] }
    const empty: Observe.TraceBundle = { ...BUNDLE, started: T0 - 100, spans: [], entries: [] }
    expect(Bundle.merge([BUNDLE, hung, empty], "both").started).toBe(T0 - 50)
  })
})

describe("a trace bundle as Jaeger's JSON (src/dev/bundle.ts)", () => {
  it("a trace for each trace, its spans with their parents, links, tags and logs, times in microseconds", () => {
    const { data } = Bundle.toJaeger(BUNDLE)
    expect(Array.map(data, (trace) => [trace.traceID, trace.spans.length])).toEqual([["t1", 2], ["t2", 1]])
    const process = {
      serviceName: "effect-diagram-test",
      tags: [
        { key: "run", type: "string", value: "r1" },
        { key: "pid", type: "int64", value: 1 },
        { key: "script", type: "string", value: "bench/gates/pure.ts" }
      ]
    }
    expect(data[0]?.processes).toEqual({ p1: process })
    const [layout, draw] = data[0]?.spans ?? []
    expect(layout).toEqual({
      traceID: "t1",
      spanID: "s2",
      operationName: "effect-diagram/layout",
      references: [
        { refType: "CHILD_OF", traceID: "t1", spanID: "s1" },
        { refType: "FOLLOWS_FROM", traceID: "t0", spanID: "s0" }
      ],
      startTime: (T0 + 1) * 1000,
      duration: 2000,
      tags: [{ key: "error", type: "bool", value: true }],
      logs: [{
        timestamp: (T0 + 1.5) * 1000,
        fields: [
          { key: "event", type: "string", value: "ed.obs.PassSnapshot" },
          { key: "seq", type: "int64", value: 0 },
          { key: "stage", type: "string", value: "layout" },
          { key: "pass", type: "int64", value: 1 },
          {
            key: "boxes",
            type: "string",
            value: "[{\"id\":\"a\",\"part\":\"nodes/a\",\"x\":0,\"y\":0,\"w\":10.5,\"h\":5}]"
          },
          { key: "routes", type: "string", value: "[{\"id\":\"e\",\"points\":[0,0,10,5]}]" }
        ]
      }],
      processID: "p1",
      flags: 1
    })
    expect(draw).toMatchObject({
      spanID: "s1",
      references: [],
      startTime: (T0 + 0.5) * 1000,
      duration: 4250,
      tags: [
        { key: "type", type: "string", value: "packet" },
        { key: "width", type: "int64", value: 390 },
        { key: "cold", type: "bool", value: false },
        { key: "fiber", type: "string", value: "#3" }
      ],
      // Its own event, then the events filed under it, by time.
      logs: [
        {
          timestamp: (T0 + 2) * 1000,
          fields: [{ key: "event", type: "string", value: "slow" }, {
            key: "effect.logLevel",
            type: "string",
            value: "WARN"
          }]
        },
        {
          timestamp: (T0 + 3) * 1000,
          fields: [
            { key: "event", type: "string", value: "ed.obs.CacheOp" },
            { key: "seq", type: "int64", value: 2 },
            { key: "cache", type: "string", value: "visual" },
            { key: "op", type: "string", value: "hit" },
            { key: "key", type: "string", value: "k" }
          ]
        },
        {
          timestamp: (T0 + 3.5) * 1000,
          fields: [
            { key: "event", type: "string", value: "ed.obs.CacheOp" },
            { key: "seq", type: "int64", value: 3 },
            { key: "cache", type: "string", value: "visual" },
            { key: "op", type: "string", value: "miss" }
          ]
        }
      ]
    })
  })
})

describe("tables as CSV (src/dev/bundle.ts)", () => {
  it("a header of the first row's keys, each value quoted where it needs to be", () => {
    expect(Bundle.csv([{ rule: "a,b", n: 1, ok: true }, { rule: "say \"hi\"", n: 2.5, ok: false }])).toBe(
      "rule,n,ok\r\n\"a,b\",1,true\r\n\"say \"\"hi\"\"\",2.5,false\r\n"
    )
    expect(Bundle.csv([])).toBe("")
  })

  it("no rows: the header alone, when the columns are given", () => {
    expect(Bundle.csv([], ["rule", "n"])).toBe("rule,n\r\n")
    expect(Bundle.csv([{ rule: "a", n: 1, extra: 2 }], ["rule", "n"])).toBe("rule,n\r\na,1\r\n")
  })
})

describe("a reproducer (src/dev/bundle.ts)", () => {
  it.effect("one zip with the bundle, its other forms, the leaderboards, a README and what else it is given", () =>
    Effect.gen(function*() {
      const zip = yield* Bundle.repro(BUNDLE, {
        "report.html": "<p>run</p>",
        "../up/notes.md": new Uint8Array([104, 105])
      })
      const files = yield* Bundle.unzip(zip)
      expect(Array.map(files, (f) => f.path)).toEqual([
        "README.md",
        "bundle.ndjson",
        "perfetto.json",
        "speedscope.json",
        "jaeger.json",
        "match-stats.csv",
        "caches.csv",
        "report.html",
        "up/notes.md"
      ])
      const contents = new Map(Array.map(files, (f) => [f.path, text(f.content)]))
      const content = (name: string): string => contents.get(name) ?? ""
      expect(content("bundle.ndjson")).toBe(yield* Bundle.ndjsonText(BUNDLE))
      const decoded = <S extends Schema.Top>(schema: S, name: string) =>
        Schema.decodeEffect(Schema.fromJsonString(schema))(content(name))
      expect(yield* decoded(Schema.Unknown, "jaeger.json")).toEqual(Bundle.toJaeger(BUNDLE))
      expect(yield* decoded(Observe.PerfettoTrace, "perfetto.json")).toEqual(Observe.toPerfetto(BUNDLE))
      expect(yield* decoded(Observe.SpeedscopeFile, "speedscope.json")).toEqual(Observe.toSpeedscope(BUNDLE))
      expect(content("caches.csv")).toBe(
        "cache,hit,miss,store,evict,invalidate,clone,hitRate\r\nvisual,1,1,0,0,0,0,0.5\r\n"
      )
      expect(content("match-stats.csv")).toBe(
        "subsystem,rule,passes,matched,missed,overridden,ns,applied,lost,unhonored\r\n"
      )
      expect(content("README.md")).toContain("# Reproducer: effect-diagram-test, run r1")
      expect(content("README.md")).toContain("- `up/notes.md`")
      expect(content("up/notes.md")).toBe("hi")
      // Every entry is dated alike, so the same bundle makes the same bytes.
      expect(yield* Bundle.repro(BUNDLE, { "report.html": "<p>run</p>", "../up/notes.md": new Uint8Array([104, 105]) }))
        .toEqual(zip)
    }))
})

describe("writing a bundle, bounded and atomic (src/dev/bundle.ts)", () => {
  it.effect("a header that would pass the bound leaves its meta out; a header or footer that cannot fit is left out", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const bare = { ...BUNDLE, spans: [], entries: [], meta: { note: String.repeat(200)("x") } }
      // The header with its meta is over 200 bytes, without it under 100: it is written without, the run still named.
      yield* Bundle.writeBundle(`${folder}/meta.ndjson`, bare, "ndjson", { maxLineBytes: 150 })
      expect(yield* Bundle.readBundle(`${folder}/meta.ndjson`, { maxLineBytes: 150 })).toEqual({
        version: 1,
        service: "effect-diagram-test",
        run: "r1",
        started: T0,
        spans: [],
        entries: [],
        dropped: 2
      })
      // 20 bytes hold no line, not even the footer (`{"_tag":"Footer","dropped":2}` is 29): none is written, and the
      // file reads back with the bound it was written with.
      yield* Bundle.writeBundle(`${folder}/tiny.ndjson`, bare, "ndjson", { maxLineBytes: 20 })
      expect(yield* fs.readFileString(`${folder}/tiny.ndjson`)).toBe("")
      expect((yield* Bundle.readBundle(`${folder}/tiny.ndjson`, { maxLineBytes: 20 })).spans).toEqual([])
    }).pipe(Effect.provide(Platform)))

  it.effect("a write that fails leaves nothing behind", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      // A span's time that is not finite does not encode: the header is written, then the span's line fails.
      const bad = { ...BUNDLE, spans: [{ ...BUNDLE.spans[0]!, ms: Number.NaN }] }
      const error = yield* Effect.flip(Bundle.writeBundle(`${folder}/run.ndjson`, bad))
      expect(error).toMatchObject({ _tag: "BundleError", source: `${folder}/run.ndjson` })
      expect(yield* fs.readDirectory(folder)).toEqual([])
    }).pipe(Effect.provide(Platform)))

  it.effect("two writes of one file at once each write their own partial file, and one of them wins whole", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const other = { ...BUNDLE, run: "r2", spans: Array.makeBy(500, (i) => ({ ...BUNDLE.spans[2]!, id: `x${i}` })) }
      yield* Effect.all(
        [Bundle.writeBundle(`${folder}/run.ndjson`, BUNDLE), Bundle.writeBundle(`${folder}/run.ndjson`, other)],
        { concurrency: 2 }
      )
      const read = yield* Bundle.readBundle(`${folder}/run.ndjson`)
      expect([BUNDLE, other]).toContainEqual(read)
      expect(yield* fs.readDirectory(folder)).toEqual(["run.ndjson"])
    }).pipe(Effect.provide(Platform)))
})

describe("bundles merged as one run (Bundle.merge)", () => {
  /** A process's bundle: one span on its fiber #1, and its events. */
  const processOf = (pid: number | undefined, entries: ReadonlyArray<Observe.Entry>): Observe.TraceBundle => ({
    version: 1,
    service: "effect-diagram-test",
    run: `run-${pid}`,
    started: T0,
    spans: [{ ...BUNDLE.spans[2]!, id: `law-${pid}`, fiber: "#1" }],
    entries,
    dropped: 0,
    ...(pid === undefined ? {} : { meta: { pid } })
  })
  const fiber = (seq: number, at: number, event: Omit<Observe.Event & { _tag: "FiberEvent" }, "_tag">) => ({
    seq,
    at: T0 + at,
    event: { _tag: "FiberEvent" as const, ...event }
  })

  it("begins at the earliest start of a bundle with something in it: an empty one, or one that knew none, is passed over", () => {
    const empty = { ...BUNDLE, started: T0 - 5000, spans: [], entries: [] }
    expect(Bundle.merge([BUNDLE, empty, { ...BUNDLE, started: 0 }], "run").started).toBe(T0)
    // None holds anything: the earliest any says; none says: 0.
    expect(Bundle.merge([empty, { ...empty, started: T0 }], "run").started).toBe(T0 - 5000)
    expect(Bundle.merge([{ ...empty, started: 0 }, { ...empty, started: 0 }], "run").started).toBe(0)
  })

  it("two processes' fibers of one id are two fibers: a wait of each on the other's is no deadlock", () => {
    const one = processOf(1, [fiber(0, 1, { fiber: "#1", op: "block", on: "fiber:#2" })])
    const two = processOf(2, [fiber(0, 2, { fiber: "#2", op: "block", on: "fiber:#1" })])
    expect(Fibers.deadlocks(Bundle.merge([one, two], "run").entries)).toEqual([])
    // In one process the same two waits are one.
    const both = processOf(1, [...one.entries, { ...two.entries[0]!, seq: 1 }])
    expect(Fibers.deadlocks(Bundle.merge([both, processOf(1, [])], "run").entries)).toEqual([["#1", "#2"]])
  })

  it("qualifies every fiber a bundle names by its process: events' fibers, parents, waits and cycles, logs', spans'", () => {
    const one = processOf(1, [
      fiber(0, 1, { fiber: "#2", op: "start", parent: "#1" }),
      fiber(1, 2, { fiber: "#1", op: "block", on: "fiber:#2,#3" }),
      { seq: 2, at: T0 + 5, event: { _tag: "LogLine", level: "INFO", message: "hi", fiber: "#1" } }
    ])
    const two = processOf(2, [
      fiber(0, 3, { fiber: "#2", op: "block", on: "fiber:#1" }),
      fiber(1, 4, { fiber: "#7", op: "deadlock", on: "#4 -> #5 -> #4" }),
      fiber(2, 6, { fiber: "#2", op: "block", on: "deferred:1" })
    ])
    const merged = Bundle.merge([one, two, processOf(undefined, [])], "run")
    expect(merged.entries).toEqual([
      fiber(0, 1, { fiber: "1:#2", op: "start", parent: "1:#1" }),
      fiber(1, 2, { fiber: "1:#1", op: "block", on: "fiber:1:#2,1:#3" }),
      fiber(2, 3, { fiber: "2:#2", op: "block", on: "fiber:2:#1" }),
      fiber(3, 4, { fiber: "2:#7", op: "deadlock", on: "2:#4 -> 2:#5 -> 2:#4" }),
      { seq: 4, at: T0 + 5, event: { _tag: "LogLine", level: "INFO", message: "hi", fiber: "1:#1" } },
      fiber(5, 6, { fiber: "2:#2", op: "block", on: "deferred:1" })
    ])
    // A bundle that names no process keeps its fibers' ids.
    expect(Array.map(merged.spans, (s) => [s.id, s.fiber])).toEqual([
      ["law-1", "1:#1"],
      ["law-2", "2:#1"],
      ["law-undefined", "#1"]
    ])
    // Bundles of one process keep theirs.
    expect(Bundle.merge([one, processOf(1, [])], "run").entries).toEqual(one.entries)
  })

  it.effect("a folder's .json and .bin bundles are read with the rest; a .json that is no bundle is passed over", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const other: Observe.TraceBundle = {
        ...BUNDLE,
        spans: [],
        entries: [{ seq: 0, at: T0 + 1.75, event: { _tag: "CacheOp", cache: "solver", op: "store" } }],
        dropped: 1
      }
      yield* Bundle.writeBundle(`${folder}/a.json`, BUNDLE)
      yield* Bundle.writeBundle(`${folder}/b.bin`, other)
      yield* fs.writeFileString(`${folder}/perfetto.json`, "{\"traceEvents\":[]}")
      const read = yield* Bundle.readBundle(folder)
      expect(Array.map(read.spans, (s) => s.id)).toEqual(["s2", "s1", "s3"])
      expect(read.entries).toHaveLength(BUNDLE.entries.length + 1)
      expect(read.dropped).toBe(3)
    }).pipe(Effect.provide(Platform)))
})

describe("the bundle's other forms, safe to open (src/dev/bundle.ts)", () => {
  it("a span's Jaeger logs are the events of its own trace's span, not of another trace's span of its id", () => {
    const one: Observe.SpanData = { ...BUNDLE.spans[2]!, trace: "t1", id: "s1" }
    const bundle: Observe.TraceBundle = {
      ...BUNDLE,
      spans: [one, { ...one, trace: "t2" }],
      entries: [
        { seq: 0, at: T0 + 7, trace: "t1", span: "s1", event: { _tag: "CacheOp", cache: "c", op: "hit" } },
        { seq: 1, at: T0 + 8, trace: "t2", span: "s1", event: { _tag: "CacheOp", cache: "c", op: "miss" } }
      ]
    }
    const opsOf = (trace: number) => {
      const span = Bundle.toJaeger(bundle).data[trace]?.spans[0] as Bundle.JaegerSpan | undefined
      return Array.flatMap(
        span?.logs ?? [],
        (log) => Array.flatMap(log.fields, (f) => (f.key === "op" ? [f.value] : []))
      )
    }
    expect([opsOf(0), opsOf(1)]).toEqual([["hit"], ["miss"]])
  })

  it("text a spreadsheet would run as a formula is written as text", () => {
    expect(Bundle.csv([
      { rule: "=1+2", n: -1, at: "@cmd", ok: true },
      { rule: "-x", n: 2, at: "\tq", ok: false },
      { rule: "+y", n: 0, at: "\rz", ok: true }
    ])).toBe("rule,n,at,ok\r\n'=1+2,-1,'@cmd,true\r\n'-x,2,'\tq,false\r\n'+y,0,\"'\rz\",true\r\n")
  })

  it.effect("a reproducer's entries: no NUL or drive hides a `..` or a drive, and each name is in it once", () =>
    Effect.gen(function*() {
      const extra = {
        "..\u0000/x.md": "x",
        "\u0000C:/y.md": "y",
        "README.md": "not the readme",
        "notes/a.md": "first",
        "notes\\a.md": "second"
      }
      const files = yield* Bundle.unzip(yield* Bundle.repro(BUNDLE, extra))
      const names = Array.map(files, (f) => f.path)
      expect(names).toEqual([
        "README.md",
        "bundle.ndjson",
        "perfetto.json",
        "speedscope.json",
        "jaeger.json",
        "match-stats.csv",
        "caches.csv",
        "x.md",
        "y.md",
        "notes/a.md"
      ])
      expect(Bundle.reproNames(extra)).toEqual(names)
      const contents = new Map(Array.map(files, (f) => [f.path, text(f.content)]))
      expect(contents.get("README.md")).toContain("# Reproducer")
      expect(contents.get("notes/a.md")).toBe("first")
    }))
})

describe("the codecs compiled (Bundle.enableJit, ED_SCHEMA_JIT)", () => {
  // Last in the file: the JIT is the process's from here on.
  for (const [format, file] of [["json", "run.json"], ["ndjson", "run.ndjson"], ["binary", "run.bin"]] as const) {
    it.effect(`a bundle reads back as written, as ${format}, by the codecs made again after it`, () =>
      Effect.gen(function*() {
        Bundle.enableJit()
        const fs = yield* FileSystem.FileSystem
        const folder = yield* fs.makeTempDirectoryScoped()
        yield* Bundle.writeBundle(`${folder}/${file}`, BUNDLE)
        expect(yield* Bundle.readBundle(`${folder}/${file}`)).toEqual(BUNDLE)
        expect(yield* Bundle.readBundle(folder)).toEqual(BUNDLE)
      }).pipe(Effect.provide(Platform)))
  }
})

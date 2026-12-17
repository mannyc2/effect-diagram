import * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import * as Bundle from "../../src/dev/bundle.ts"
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
  metrics: Option.none(),
  observe: Option.none(),
  bundle: Option.none(),
  fibers: false,
  watchdogMs: Option.none(),
  schemaJit: false
}

const Platform = Layer.mergeAll(BunFileSystem.layer, Path.layer)

const SERVICE = { name: "effect-diagram-test", run: "run" }

/** The telemetry the knobs in `env` ask for, read as the environment would be. */
const layerFrom = (env: Record<string, string>) =>
  Telemetry.layer(SERVICE).pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))

/** `event` said on the span in effect, as a package that may not import `Observe` says it (`ed.obs.<Tag>`). */
const said = (event: Observe.Event) =>
  Effect.flatMap(Effect.orDie(Effect.currentSpan), (span) =>
    Effect.sync(() => {
      const form = Observe.toSpanEvent(event)
      span.event(form.name, 0n, { ...form.attributes })
    }))

/** Fiber events with their fibers numbered in the order first named, so two runs read alike. */
const numbered = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<string> => {
  const ids = new Map<string, string>()
  const idOf = (id: string): string => {
    const known = ids.get(id)
    if (known !== undefined) return known
    const made = `#${ids.size + 1}`
    ids.set(id, made)
    return made
  }
  // Split on each `#<id>`, kept as a part of its own.
  const renamed = (text: string): string =>
    Array.join(Array.map(String.split(text, /(#\d+)/), (part) => /^#\d+$/.test(part) ? idOf(part) : part), "")
  return Array.flatMap(entries, ({ event }) =>
    event._tag === "FiberEvent"
      ? [
        renamed(
          Array.join(
            Array.filter([event.fiber, event.op, event.parent, event.on, event.exit], Predicate.isNotUndefined),
            " "
          )
        )
      ]
      : [])
}

describe("the dev telemetry (src/dev/telemetry.ts)", () => {
  it("asks for nothing with no knob set", () => {
    expect(Telemetry.asked(NO_KNOBS)).toBe(false)
    expect(Telemetry.layerOf(NO_KNOBS, SERVICE)).toBe(Layer.empty)
  })

  it.effect("with no knob set, the layer installs nothing: the runtime's services and references are as they were", () =>
    Effect.gen(function*() {
      const before = yield* Effect.context<never>()
      const after = yield* Effect.context<never>().pipe(Effect.provide(layerFrom({})))
      expect([...after.mapUnsafe.keys()]).toEqual([...before.mapUnsafe.keys()])
      // Each `Effect.provide` builds its layer in a memo map of its own; nothing else may change.
      for (const [key, value] of before.mapUnsafe) {
        if (key !== Layer.CurrentMemoMap.key) expect(after.mapUnsafe.get(key)).toBe(value)
      }
    }).pipe(Effect.provide(Platform)))

  it.effect("reads its knobs from the ConfigProvider in effect, and refuses a category it does not know", () =>
    Effect.gen(function*() {
      const read = (env: Record<string, string>) => Telemetry.knobs.parse(ConfigProvider.fromUnknown(env))
      const knobs = yield* read({ ED_OBSERVE: "pass, Match", ED_FIBERS: "true", ED_WATCHDOG_MS: "250" })
      expect([knobs.observe, knobs.fibers, knobs.watchdogMs]).toEqual([
        Option.some(Observe.PASS | Observe.MATCH),
        true,
        Option.some(250)
      ])
      expect(Telemetry.asked(knobs)).toBe(true)
      expect((yield* read({ ED_OBSERVE: "1" })).observe).toEqual(Option.some(Observe.FLIGHT))
      expect(Telemetry.asked(yield* read({ ED_SCHEMA_JIT: "1" }))).toBe(true)
      expect(Exit.isFailure(yield* Effect.exit(read({ ED_OBSERVE: "pass,bogus" })))).toBe(true)
      expect(Exit.isFailure(yield* Effect.exit(read({ ED_WATCHDOG_MS: "0" })))).toBe(true)
    }))

  it.effect("with ED_OBSERVE and ED_BUNDLE set, an ed.obs span event of a category asked for is kept, under its span", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      yield* Effect.all([
        said({ _tag: "CacheOp", cache: "visual", op: "hit", key: "k" }),
        // Not a category asked for: not kept.
        said({ _tag: "FitRung", rung: 0, form: "wide", width: 390, outcome: "chosen" })
      ], { concurrency: 1 }).pipe(
        Effect.withSpan("effect-diagram/draw", { attributes: { type: "packet" } }),
        Effect.provide(layerFrom({ ED_OBSERVE: "cache,wide", ED_BUNDLE: folder }))
      )
      const bundle = yield* Bundle.readBundle(folder)
      expect([bundle.service, bundle.run, bundle.meta?.["pid"]]).toEqual(["effect-diagram-test", "run", process.pid])
      const draw = Array.findFirst(bundle.spans, (s) => s.name === "effect-diagram/draw")
      expect(Option.map(draw, (s) => [s.attrs, s.events])).toEqual(Option.some([{ type: "packet" }, undefined]))
      expect(Array.map(bundle.entries, (e) => [e.event, e.span])).toEqual([
        [
          { _tag: "CacheOp", cache: "visual", op: "hit", key: "k" },
          Option.getOrUndefined(Option.map(draw, (s) => s.id))
        ]
      ])
    }).pipe(Effect.provide(Platform)))

  it.effect("the fiber timeline: each fiber forked starts under its parent and ends with its exit, the same each run", () =>
    Effect.gen(function*() {
      const timeline = Effect.gen(function*() {
        const recorder = yield* Observe.make({ mask: Observe.ALL, capacity: 256 })
        yield* Effect.gen(function*() {
          const ok = yield* Effect.forkChild(Effect.succeed(1))
          const failed = yield* Effect.forkChild(Effect.fail("no"))
          yield* Fiber.await(ok)
          yield* Fiber.await(failed)
          // Waits on a deferred, while its parent waits on it.
          const gate = yield* Deferred.make<void>()
          const waiting = yield* Effect.forkChild(Deferred.await(gate))
          yield* Effect.yieldNow
          yield* Deferred.succeed(gate, undefined)
          yield* Fiber.await(waiting)
          // Dies with no fiber waiting on it: a defect.
          yield* Effect.forkChild(Effect.die(new Error("boom")))
          yield* Effect.yieldNow
        }).pipe(Effect.withSupervisor(new Telemetry.FiberTimelineSupervisor(recorder)))
        return numbered(recorder.snapshot())
      })
      const first = yield* timeline
      // The fiber that runs the effect (#1) is one `withSupervisor` forks from the test's (#2).
      expect(first).toEqual([
        "#1 start #2",
        "#3 start #1",
        "#4 start #1",
        "#1 block fiber:#3",
        "#3 end Success",
        "#1 unblock",
        "#1 block fiber:#4",
        "#4 end Failure",
        "#1 unblock",
        "#5 start #1",
        "#5 block deferred:1",
        "#5 unblock",
        "#5 end Success",
        "#6 start #1",
        "#6 end Failure",
        "#6 defect boom",
        "#1 end Success"
      ])
      expect(yield* timeline).toEqual(first)
      // A recorder that does not take FIBER is not told.
      const flight = yield* Observe.make({ mask: Observe.WIDE })
      yield* Effect.forkChild(Effect.void).pipe(
        Effect.flatMap(Fiber.await),
        Effect.withSupervisor(new Telemetry.FiberTimelineSupervisor(flight))
      )
      expect(flight.snapshot()).toEqual([])
    }))

  it.effect("the tail reproducer: a defect reported freezes the capture and writes repro-<pid>.zip beside the bundle", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const knobs = { ...NO_KNOBS, observe: Option.some(Observe.ALL), bundle: Option.some(folder) }
      const exit = yield* Effect.die(new Error("boom")).pipe(
        Effect.withSpan("effect-diagram/draw"),
        Effect.withErrorReporting,
        Effect.exit,
        Effect.provide(Telemetry.layerOf(knobs, SERVICE))
      )
      expect(Exit.hasDies(exit)).toBe(true)
      const files = yield* Bundle.unzip(yield* fs.readFile(`${folder}/repro-${process.pid}.zip`))
      expect(Array.map(files, (f) => f.path)).toContain("bundle.ndjson")
      const readme = new TextDecoder().decode(
        Array.findFirst(files, (f) => f.path === "README.md").pipe(
          Option.map((f) => f.content),
          Option.getOrElse(() => new Uint8Array())
        )
      )
      expect(readme).toContain("- defect: boom")
      expect(readme).toMatch(/- defect \(.*\): boom/)
      // The bundle written when the run ended says the capture froze at the failure.
      const bundle = yield* Bundle.readBundle(`${folder}/effect-diagram-test-run-${process.pid}.ndjson`)
      expect(Array.map(Array.filter(bundle.entries, (e) => e.event._tag === "Failure"), (e) => e.event)).toMatchObject([
        { _tag: "Failure", defect: true, message: "boom" }
      ])
    }).pipe(Effect.provide(Platform)))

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
      yield* Effect.forEach(Array.range(1, 300), (n) => Effect.withSpan(Effect.void, "draw", { attributes: { n } }), {
        concurrency: 1,
        discard: true
      }).pipe(
        Effect.provide(Telemetry.layerOf({ ...NO_KNOBS, spanLog: Option.some(folder) }, SERVICE))
      )
      const log = yield* Spans.read(`${folder}/effect-diagram-test-run`)
      expect(log.length).toBe(300)
      expect(Spans.count(log, {}).groups[0]?.count).toBe(300)
    }).pipe(Effect.provide(Layer.mergeAll(BunFileSystem.layer, Path.layer, FetchHttpClient.layer))))
})

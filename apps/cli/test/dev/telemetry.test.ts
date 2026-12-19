import * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as ErrorReporter from "effect/ErrorReporter"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberSet from "effect/FiberSet"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import * as TestConsole from "effect/testing/TestConsole"
import * as Tracer from "effect/Tracer"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Flame from "../../src/dev/flamegraph.ts"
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

/** A fiber started, waited, woke or ended, as the timeline tells it. */
const isFiberEvent = /*#__PURE__*/ Observe.Event.isAnyOf(["FiberEvent"])
/** A failure reported. */
const isFailure = /*#__PURE__*/ Observe.Event.isAnyOf(["Failure"])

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
    isFiberEvent(event)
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

/** Numbered fiber events (`numbered`) by fiber: each fiber's in its own order, the fiber left off. */
const perFiber = (lines: ReadonlyArray<string>): Record<string, ReadonlyArray<string>> => {
  const by: Record<string, Array<string>> = {}
  for (const line of lines) {
    const [fiber, ...rest] = String.split(line, " ")
    ;(by[fiber] ??= []).push(Array.join(rest, " "))
  }
  return by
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
      const first = perFiber(yield* timeline)
      // The fiber that runs the effect (#1) is one `withSupervisor` forks from the test's (#2). Each fiber's own events
      // come in its order; how two fibers' events interleave is the scheduler's, and not asked.
      expect(first).toEqual({
        "#1": ["start #2", "block fiber:#3", "unblock", "block fiber:#4", "unblock", "end Success"],
        "#3": ["start #1", "end Success"],
        "#4": ["start #1", "end Failure"],
        "#5": ["start #1", "block deferred:1", "unblock", "end Success"],
        "#6": ["start #1", "end Failure", "defect boom"]
      })
      expect(perFiber(yield* timeline)).toEqual(first)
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
      expect(Array.map(Array.filter(bundle.entries, (e) => isFailure(e.event)), (e) => e.event)).toMatchObject([
        { _tag: "Failure", defect: true, message: "boom" }
      ])
    }).pipe(Effect.provide(Platform)))

  it.effect("an ED_FREEZE_ON_* knob freezes the run's capture, and its bundle's meta says why", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      yield* Effect.gen(function*() {
        yield* Observe.emit({ _tag: "WideEvent", unit: "draw", ms: 30, ok: true, fields: {} })
        yield* Observe.emit({ _tag: "WideEvent", unit: "draw", ms: 1, ok: true, fields: {} })
      }).pipe(Effect.provide(layerFrom({ ED_BUNDLE: folder, ED_FREEZE_ON_LATENCY_MS: "20" })))
      const bundle = yield* Bundle.readBundle(`${folder}/effect-diagram-test-run-${process.pid}.ndjson`)
      expect(bundle.entries.length).toBe(1)
      expect(bundle.meta).toMatchObject({ triggerReason: "latency: draw 30 ms > 20 ms", exit: "Success" })
      // The knobs change a run that is captured and ask for nothing of one that is not.
      expect(Telemetry.asked({ ...NO_KNOBS, freezeOn: { freezeOnLatencyMs: 20 } })).toBe(false)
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

/** A collector that answers each post with the next of `statuses` (the last, once they run out), and its posts counted. */
const answering = (statuses: ReadonlyArray<number>, headers: Record<string, string> = {}) => {
  const posts = { count: 0 }
  const fetch = (_input: string | URL | Request, _init?: RequestInit): Promise<Response> => {
    const status = statuses[Math.min(posts.count, statuses.length - 1)] ?? 200
    posts.count += 1
    return Promise.resolve(new Response(null, { status, headers }))
  }
  return { posts, fetch: Object.assign(fetch, { preconnect: globalThis.fetch.preconnect }) }
}

/** `n` posts, one after another, through the fetch in effect: each one's status, or `refused`. */
const post = (n: number) =>
  Effect.gen(function*() {
    const fetch = yield* FetchHttpClient.Fetch
    return yield* Effect.forEach(
      Array.range(1, n),
      () =>
        Effect.tryPromise({
          try: () => fetch("http://collector.test/v1/traces", { method: "POST" }),
          catch: () => "refused" as const
        }).pipe(
          Effect.match({ onFailure: (refused): number | "refused" => refused, onSuccess: (answer) => answer.status })
        ),
      { concurrency: 1 }
    )
  })

/** `self` with the collector's posts through the circuit (`layerGuardedFetch`) to `collector`. */
const guarded = <A, E>(self: Effect.Effect<A, E>, collector: ReturnType<typeof answering>) =>
  self.pipe(
    Effect.provide(Telemetry.layerGuardedFetch),
    Effect.provideService(FetchHttpClient.Fetch, collector.fetch),
    Effect.provide(TestConsole.layer)
  )

describe("the collector's circuit (layerGuardedFetch)", () => {
  it.effect("opens after three answers of HTTP 5xx in a row: the next post is refused, the collector not asked", () =>
    Effect.gen(function*() {
      const collector = answering([500])
      expect(yield* guarded(post(4), collector)).toEqual([500, 500, 500, "refused"])
      expect(collector.posts.count).toBe(3)
    }))

  it.effect("opens on HTTP 429 too, for as long as the collector's Retry-After asks", () =>
    Effect.gen(function*() {
      const collector = answering([429, 429, 429, 200], { "retry-after": "5" })
      const told = yield* guarded(
        Effect.gen(function*() {
          const tripped = yield* post(4)
          yield* TestClock.adjust("2 seconds")
          const early = yield* post(1)
          yield* TestClock.adjust("3 seconds")
          return [...tripped, ...early, ...(yield* post(1))]
        }),
        collector
      )
      // Refused at once, and after 2 s (the circuit's own wait is 1 s); after 5 s, a probe gets through.
      expect(told).toEqual([429, 429, 429, "refused", "refused", 200])
      expect(collector.posts.count).toBe(4)
    }))

  it.effect("stays closed while failures are not three in a row", () =>
    Effect.gen(function*() {
      const collector = answering([500, 503, 200, 500, 500, 404, 500, 500, 200])
      expect(yield* guarded(post(9), collector)).toEqual([500, 503, 200, 500, 500, 404, 500, 500, 200])
      expect(collector.posts.count).toBe(9)
    }))
})

describe("the watchdog", () => {
  it.live("once the fibers go quiet, dumps every fiber, names a cycle of joins, and keeps it as a deadlock", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make({ mask: Observe.ALL, capacity: 256 })
      const timeline = new Telemetry.FiberTimelineSupervisor(recorder)
      const dumped = yield* Deferred.make<string>()
      yield* Telemetry.watchdog(timeline, {
        quietFor: "20 millis",
        sink: recorder,
        onDump: (dump) => Deferred.doneUnsafe(dumped, Effect.succeed(dump))
      })
      const dump = yield* Effect.gen(function*() {
        const pair = yield* Deferred.make<readonly [Fiber.Fiber<unknown>, Fiber.Fiber<unknown>]>()
        const a = yield* Effect.forkChild(Effect.flatMap(Deferred.await(pair), ([, b]) => Fiber.join(b)))
        const b = yield* Effect.forkChild(Effect.flatMap(Deferred.await(pair), ([a]) => Fiber.join(a)))
        yield* Deferred.succeed(pair, [a, b])
        const dump = yield* Deferred.await(dumped)
        yield* Fiber.interruptAll([a, b])
        return dump
      }).pipe(Effect.withSupervisor(timeline))
      expect(dump).toMatch(/^hang: no fiber started, waited, woke or ended for 20ms /)
      expect(dump).toMatch(/^deadlock: (#\d+) -> (#\d+) -> \1$/m)
      const deadlocks = Array.filter(
        recorder.snapshot(),
        (e) => isFiberEvent(e.event) && e.event.op === "deadlock"
      )
      expect(deadlocks.length).toBe(1)
    }).pipe(Effect.scoped))

  it.live("ED_WATCHDOG_MS with ED_FIBERS: the dump in hang-<pid>.txt and on stderr, the deadlock in the bundle", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const quiet = yield* TestConsole.make
      const hung = yield* Deferred.make<void>()
      // Stderr, told when the dump is said.
      const console: Console.Console = {
        ...quiet,
        error: (...args) => {
          quiet.error(...args)
          if (String.startsWith(globalThis.String(args[0]), "hang:")) Deferred.doneUnsafe(hung, Effect.void)
        }
      }
      yield* Effect.gen(function*() {
        const pair = yield* Deferred.make<readonly [Fiber.Fiber<unknown>, Fiber.Fiber<unknown>]>()
        const a = yield* Effect.forkChild(Effect.flatMap(Deferred.await(pair), ([, b]) => Fiber.join(b)))
        const b = yield* Effect.forkChild(Effect.flatMap(Deferred.await(pair), ([a]) => Fiber.join(a)))
        yield* Deferred.succeed(pair, [a, b])
        yield* Deferred.await(hung)
        yield* Fiber.interruptAll([a, b])
      }).pipe(
        Effect.provide(layerFrom({ ED_WATCHDOG_MS: "20", ED_FIBERS: "1", ED_BUNDLE: folder })),
        Effect.provideService(Console.Console, console)
      )
      const dump = yield* fs.readFileString(`${folder}/hang-${process.pid}.txt`)
      expect(dump).toMatch(/^hang: no fiber started/)
      expect(dump).toMatch(/^deadlock: #\d+ -> #\d+ -> #\d+$/m)
      const bundle = yield* Bundle.readBundle(`${folder}/effect-diagram-test-run-${process.pid}.ndjson`)
      expect(Array.some(bundle.entries, (e) => isFiberEvent(e.event) && e.event.op === "deadlock")).toBe(true)
    }).pipe(Effect.scoped, Effect.provide(Platform)))

  it.effect("the hang dumper: at most three dumps in any minute, in the order told, then again a minute on", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const file = `${folder}/hang.txt`
      const writes = yield* FiberSet.make<void, never>()
      const dump = Telemetry.hangDumper(file, yield* FiberSet.runtime(writes)<FileSystem.FileSystem | Path.Path>())
      const told = (dumps: ReadonlyArray<string>) =>
        Effect.andThen(Effect.sync(() => Array.forEach(dumps, dump)), FiberSet.awaitEmpty(writes))
      yield* told(["one"])
      yield* TestClock.adjust("30 seconds")
      yield* told(["two", "three", "four"])
      // A minute after the first: one more, and only one, for the two of 30 s ago are within the minute.
      yield* TestClock.adjust("30 seconds")
      yield* told(["five", "six"])
      yield* TestClock.adjust("30 seconds")
      yield* told(["seven"])
      expect(yield* fs.readFileString(file)).toBe("one\n\ntwo\n\nthree\n\nfive\n\nseven\n\n")
      const refused = `hang: more than ${Telemetry.HANG_DUMPS} in a minute, not dumped`
      expect(yield* TestConsole.errorLines).toEqual(["one", "two", "three", refused, "five", refused, "seven"])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))

  it("a sliding window admits at most so many in any window, and keeps nothing older", () => {
    const admits = Telemetry.slidingWindow(2, 1000)
    expect(Array.map([0, 10, 20, 999, 1000, 1009, 1010, 1011], admits)).toEqual([
      true,
      true,
      false,
      false,
      true,
      false,
      true,
      false
    ])
  })
})

describe("the dev telemetry's knobs at work", () => {
  it.effect("ED_METRICS: each draw counted by type, at most 256 types a metric and the rest as __other__", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const file = `${folder}/metrics.txt`
      yield* Effect.forEach(
        Array.range(1, 300),
        (n) => Effect.withSpan(Effect.void, "effect-diagram/draw", { attributes: { type: `t${n}`, law: "fitSound" } }),
        { concurrency: 1, discard: true }
      ).pipe(
        Effect.provide(layerFrom({ ED_METRICS: file })),
        Effect.provideService(Metric.MetricRegistry, new Map())
      )
      const series = Array.filter(
        String.split(yield* fs.readFileString(file), "\n"),
        (line) => String.startsWith(line, "effect_diagram_draws_total")
      )
      expect(series.length).toBe(257)
      expect(series).toContain(`effect_diagram_draws_total{law="fitSound",type="t1"} 1`)
      expect(series).toContain(`effect_diagram_draws_total{law="__other__",type="__other__"} 44`)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))

  it.effect("ED_METRICS naming a file that cannot be written says so on stderr", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      yield* fs.writeFileString(`${folder}/taken`, "")
      const file = `${folder}/taken/metrics.txt`
      yield* Effect.void.pipe(Effect.withSpan("work"), Effect.provide(layerFrom({ ED_METRICS: file })))
      const said = Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line))
      expect(Array.some(said, (line) => String.startsWith(line, `metrics: not written to ${file}: `))).toBe(true)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))

  it.effect("ED_SPAN_LOG_MAX counts UTF-8 bytes: the log stops at the first line that takes it to the most", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const most = 4096
      // 'é' is one UTF-16 unit and two UTF-8 bytes.
      const wide = String.repeat("é", 200)
      yield* Effect.forEach(
        Array.range(1, 40),
        (n) => Effect.withSpan(Effect.void, "draw", { attributes: { n, wide } }),
        {
          concurrency: 1,
          discard: true
        }
      ).pipe(
        Effect.provide(
          Telemetry.layerOf({ ...NO_KNOBS, spanLog: Option.some(folder), spanLogMax: ByteSize.bytes(most) }, SERVICE)
        )
      )
      const bytes = yield* fs.readFile(`${folder}/effect-diagram-test-run/${process.pid}.jsonl`)
      const lines = Array.filter(String.split(new TextDecoder().decode(bytes), "\n"), (l) => l !== "")
      const sizes = Array.map(lines, (line) => new TextEncoder().encode(`${line}\n`).length)
      const total = Number.sumAll(sizes)
      expect(total).toBe(bytes.length)
      expect(total).toBeGreaterThanOrEqual(most)
      expect(total - (sizes.at(-1) ?? 0)).toBeLessThan(most)
      const said = Array.map(yield* TestConsole.errorLines, (line) => globalThis.String(line))
      expect(said[0]).toMatch(new RegExp(`^span log: ${lines.length} spans .*, ${40 - lines.length} more not kept`))
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))

  it.effect("ED_SCHEMA_JIT: the decoders compiled ahead read a bundle as the interpreted ones do", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      yield* said({ _tag: "CacheOp", cache: "visual", op: "miss", key: "k" }).pipe(
        Effect.withSpan("effect-diagram/draw"),
        Effect.provide(layerFrom({ ED_SCHEMA_JIT: "1", ED_OBSERVE: "cache", ED_BUNDLE: folder }))
      )
      const bundle = yield* Bundle.readBundle(folder)
      expect(Array.map(bundle.spans, (s) => s.name)).toEqual(["effect-diagram/draw"])
      expect(Array.map(bundle.entries, (e) => e.event)).toEqual([{
        _tag: "CacheOp",
        cache: "visual",
        op: "miss",
        key: "k"
      }])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))

  it.effect("a bundle's meta anchors the spans' clock to the CPU profiler's, read at one instant", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      yield* Effect.void.pipe(Effect.withSpan("work"), Effect.provide(layerFrom({ ED_BUNDLE: folder })))
      const { meta } = yield* Bundle.readBundle(folder)
      expect(Record.keys(meta ?? {})).toEqual(expect.arrayContaining([Flame.CLOCK_WALL_MS, Flame.CLOCK_MONOTONIC_US]))
      expect(globalThis.Number.isFinite(Flame.clockOffsetMs(meta))).toBe(true)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))
})

describe("the capture", () => {
  it.effect("reads an ed.obs event's case and checks its category before decoding it; an unknown case is let be", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const reads = { count: 0 }
      // A FitRung (`match`) whose fields count their reads: the capture takes `cache` only.
      const fitRung = Observe.toSpanEvent({ _tag: "FitRung", rung: 0, form: "wide", width: 390, outcome: "chosen" })
      const counted: Record<string, unknown> = {}
      for (const [key, value] of Record.toEntries(fitRung.attributes)) {
        Object.defineProperty(counted, key, {
          enumerable: true,
          get: () => {
            reads.count += 1
            return value
          }
        })
      }
      yield* Effect.gen(function*() {
        const span = yield* Effect.orDie(Effect.currentSpan)
        span.event(fitRung.name, 0n, counted)
        span.event(`${Observe.SPAN_EVENT_PREFIX}NoSuchCase`, 0n, { key: "k" })
        yield* said({ _tag: "CacheOp", cache: "visual", op: "hit", key: "k" })
      }).pipe(
        Effect.withSpan("effect-diagram/draw"),
        Effect.provide(layerFrom({ ED_OBSERVE: "cache", ED_BUNDLE: folder }))
      )
      expect(reads.count).toBe(0)
      const bundle = yield* Bundle.readBundle(folder)
      expect(Array.map(bundle.entries, (e) => e.event._tag)).toEqual(["CacheOp"])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))

  it.effect("keeps a span only when it is sampled", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      yield* Effect.void.pipe(
        Effect.withSpan("unsampled", { sampled: false }),
        Effect.andThen(Effect.withSpan(Effect.void, "sampled")),
        Effect.provide(layerFrom({ ED_OBSERVE: "all", ED_BUNDLE: folder }))
      )
      expect(Array.map((yield* Bundle.readBundle(folder)).spans, (s) => s.name)).toEqual(["sampled"])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))

  it.effect("files a fiber's events under its span, and under none where the tracer is off (no `noop` span)", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make({ mask: Observe.FIBER, capacity: 64 })
      const span = yield* Effect.gen(function*() {
        yield* Effect.forkChild(Effect.void).pipe(
          Effect.flatMap(Fiber.await),
          Effect.withSpan("off"),
          Effect.withTracerEnabled(false)
        )
        yield* Effect.forkChild(Effect.void).pipe(Effect.flatMap(Fiber.await))
        return yield* Effect.orDie(Effect.currentSpan)
      }).pipe(Effect.withSpan("on"), Effect.withSupervisor(new Telemetry.FiberTimelineSupervisor(recorder)))
      const starts = Array.filter(recorder.snapshot(), (e) => isFiberEvent(e.event) && e.event.op === "start")
      // The fiber `withSupervisor` forks, outside the span; the one forked with the tracer off; the one in the span.
      expect(Array.map(starts, (e) => [e.trace, e.span])).toEqual([
        [undefined, undefined],
        [undefined, undefined],
        [span.traceId, span.spanId]
      ])
    }))

  it.effect("names a part's bundle for its part: a test file's, before the extension", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const knobs = { ...NO_KNOBS, observe: Option.some(Observe.FLIGHT), bundle: Option.some(`${folder}/run.ndjson`) }
      yield* Effect.void.pipe(
        Effect.withSpan("work"),
        Effect.provide(Telemetry.layerOf(knobs, { ...SERVICE, part: "apps/cli/test/A b.test.ts" }))
      )
      expect(yield* fs.readDirectory(folder)).toEqual(["run.apps-cli-test-A-b.test.ts.ndjson"])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Platform, TestConsole.layer))))
})

describe("around a test (aroundTest)", () => {
  it.effect("runs it in a root span of its own, with the runtime's sink where the test gives none, its failure kept", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make({ mask: Observe.ALL, capacity: 64 })
      const runtime = Context.make(Observe.Current, recorder).pipe(
        Context.add(
          ErrorReporter.CurrentErrorReporters,
          new Set([Observe.flightRecorderErrorReporter({ freeze: true })])
        )
      )
      const around = Telemetry.aroundTest(runtime)
      const test = { name: "a test", file: "a.test.ts" }
      const exit = yield* Effect.exit(
        around(
          Effect.gen(function*() {
            const span = yield* Effect.orDie(Effect.currentSpan)
            expect([span.name, Option.isNone(span.parent), span.attributes.get("file")]).toEqual([
              "a test",
              true,
              "a.test.ts"
            ])
            expect(yield* Observe.Current).toBe(recorder)
            return yield* Effect.fail("no")
          }),
          test
        ).pipe(Effect.withSpan("outer"))
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(Array.map(recorder.snapshot(), (e) => e.event._tag)).toEqual(["Failure"])
      expect(recorder.frozen).toBe(true)
      // A sink the test gives its own is the one it keeps.
      const own = yield* Observe.make({ mask: Observe.ALL })
      const kept = yield* around(Effect.service(Observe.Current), test).pipe(
        Effect.provideService(Observe.Current, own)
      )
      expect(kept).toBe(own)
    }))
})

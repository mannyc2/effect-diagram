/**
 * What observing a draw costs: the same draw unobserved, into a flight recorder, with full provenance, and captured
 * as `--observe` captures it (spans and events into a trace bundle). Proof of the observability ADR's budget: under 1%
 * with the flight recorder, about nothing when off (`docs/observability-adr.md`).
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts bench/micro/observe.bench.ts'
 *   ED_BENCH_TYPES=flowchart,c4 bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts observe'
 *
 * The modes, each on the type's corpus input (`bench/fixtures/types.json`), the same model every call:
 *
 *   off      no sink in effect (`Observe.Current` unset): what every draw pays for its instrumentation, a field read
 *            and a branch at each site
 *   flight   a flight recorder in effect (`Observe.FLIGHT`: kernel slices, interactions, fibers, wide events, logs),
 *            reused across calls as a host keeps one
 *   full     a recorder taking every category (`Observe.ALL`): pass snapshots, rule matches, cache ops, solver steps
 *   capture  `Observe.layerCapture` with every category: the tracer wrapped, each span kept with the events filed under
 *            it, as `effect-diagram --observe` runs (Effect draws only)
 *
 * Each recorder is made once and kept, as a host keeps one, and holds what a host would keep for good: the default
 * 4096 events, and for the capture 1024 spans. A run's capture holds far more (`Observe.ENTRIES`, `Observe.SPANS`), but
 * for one run; timed over thousands of draws, a ring that size full of pass snapshots times the collector, not a draw.
 *
 * Each type is timed twice: the plain stages (`Pipeline.prepare`, `fit`, `finish`, the hot path a sink is handed to
 * directly) and the whole Effect draw (`Diagram.drawTotal`, which reads the sink from `Observe.Current`).
 *
 * The overhead rounds (the "overhead" test) time every mode in turn, a batch of calls at a time, and set each against
 * the reference mode of its own round ("off", or `ED_BENCH_AGAINST`): the median of those ratios, with its 95%
 * bootstrap interval, is the number the budget is held to, printed and written to `bench/runs/observe.json`.
 *
 * What instrumenting cost when off is "off" against the code before it. `ED_BENCH_CHECKOUTS` adds checkouts to the
 * stages' rounds, each a mode under its label (`baseOf` says how a checkout is set up). A checkout's code runs as a
 * second copy of the packages beside this one's, and a second copy runs slower than the first (about 30% on
 * flowchart): so set the code before against a checkout of this commit, never against "off", and check the two copies
 * of one commit against each other first.
 *
 *   ED_BENCH_CHECKOUTS=a=<this commit>,b=<this commit> ED_BENCH_AGAINST=a bash -lc 'bunx vitest bench ... observe'
 *   ED_BENCH_CHECKOUTS=head=<this commit>,base=<the commit before> ED_BENCH_AGAINST=head bash -lc '...'
 *
 * `ED_BENCH_TYPES` names the types (`all` for every built-in one; flowchart, architecture, c4, packet and sequence unless
 * set), `ED_BENCH_MS` how long each benchmark samples (1000), `ED_BENCH_ROUNDS` the overhead rounds (41, the first a
 * warm-up), `ED_BENCH_BATCH` the calls a batch (25), and `ED_BENCH_ALLOCS` the single calls of each mode whose
 * allocation is measured (201: the heap in use before and after each, the median of those the collector did not run in).
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Observe from "effect-diagram/Observe"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as fs from "node:fs"
import * as path from "node:path"
import { afterAll, describe, test } from "vitest"
import * as Draw from "../../packages/core/src/internal/run/draw.ts"
import * as Pipeline from "../../packages/core/src/internal/run/pipeline.ts"

const DEFAULT_TYPES = ["flowchart", "architecture", "c4", "packet", "sequence"]

const count = (name: string, fallback: number): number => {
  const given = globalThis.Number(process.env[name] ?? globalThis.Number.NaN)
  return globalThis.Number.isInteger(given) && given > 0 ? given : fallback
}

const asked = Array.filter(String.split(process.env["ED_BENCH_TYPES"] ?? "", ","), String.isNonEmpty)
const codecs = Array.filter(
  Types.all,
  (codec) =>
    Array.contains(asked, "all") || Array.contains(asked.length === 0 ? DEFAULT_TYPES : asked, codec.diagram.name)
)
const options = { time: count("ED_BENCH_MS", 1000), warmupTime: 200 }

/** The corpus inputs `typeDraw` measures: one documented Mermaid example a type. */
const Fixtures = Schema.fromJsonString(Schema.Struct({
  types: Schema.Array(Schema.Struct({
    name: Schema.String,
    fixture: Schema.Struct({ mermaid: Schema.String })
  }))
}))
const decodeFixtures = Schema.decodeEffect(Fixtures)
const fixtures = Effect.map(
  Effect.suspend(() =>
    decodeFixtures(fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/types.json"), "utf8"))
  ),
  (read) => read.types
)

/** The recorders, made once and kept, as a host keeps its flight recorder: a call overwrites the oldest events. */
const flight = Observe.ringBuffer({ mask: Observe.FLIGHT })
const full = Observe.ringBuffer({ mask: Observe.ALL })

/** The laws' text service, built once: a draw is timed, not the layer. */
const runtime = ManagedRuntime.make(Testing.fixedText())
/** The same with each recorder in effect as the sink, as a host provides one: once, not a draw at a time. */
const flightRuntime = ManagedRuntime.make(Layer.merge(Testing.fixedText(), Observe.layer(flight)))
const fullRuntime = ManagedRuntime.make(Layer.merge(Testing.fixedText(), Observe.layer(full)))
/** The same, with a capture in effect: every span kept, every event filed under its span. */
const captured = ManagedRuntime.make(
  Layer.merge(
    Testing.fixedText(),
    Observe.layerCapture({
      service: "effect-diagram-bench",
      mask: Observe.ALL,
      capacity: Observe.CAPACITY,
      spans: 1024
    })
  )
)

type Codec = (typeof Types.all)[number]

/** One model's runs in each mode: what they need is made here, outside the timing. */
const runsOf = (codec: Codec, model: unknown) =>
  Effect.map(Draw.measureFor(Look.standard), (measure) => {
    const diagram: Diagram.Diagram<unknown, unknown> = codec.diagram
    const look = Look.standard
    const units = Kernel.limits().maxUnits
    const stages = (sink: Observe.Sink | undefined) => () => {
      const prepared = Pipeline.prepare(diagram, model, { look, measure, sink })
      const fitted = Option.getOrThrow(Kernel.drain(Pipeline.fit(diagram, model, prepared), units))
      return Pipeline.finish(diagram, model, prepared, fitted).scene.marks.length
    }
    const draw = Diagram.drawTotal(diagram, model, { look })
    return {
      marks: stages(undefined)(),
      stages: { off: stages(undefined), flight: stages(flight), full: stages(full) },
      draws: {
        off: () => runtime.runPromise(draw),
        flight: () => flightRuntime.runPromise(draw),
        full: () => fullRuntime.runPromise(draw),
        capture: () => captured.runPromise(draw)
      }
    }
  })

/**
 * The checkouts the stages' rounds take as well, `label=path` each: a checkout of a commit with its packages'
 * `node_modules` links as this checkout's and its `node_modules` this one's, so it runs on the same Effect, and reads
 * the corpus input itself. Its modules are reached by path and typed loosely, as a probe reaches a worktree's
 * (`bench/probe.ts`).
 */
const CHECKOUTS = Array.filterMap(
  Array.filter(String.split(process.env["ED_BENCH_CHECKOUTS"] ?? "", ","), String.isNonEmpty),
  (pair) => {
    const [label, at] = String.split(pair, "=")
    return label === undefined || at === undefined ? Result.failVoid : Result.succeed([label, at] as const)
  }
)
/** The mode every other is set against. */
const AGAINST = process.env["ED_BENCH_AGAINST"] ?? "off"

interface BaseModules {
  readonly types: { readonly all: ReadonlyArray<{ readonly diagram: { readonly name: string } }> }
  readonly mermaid: {
    readonly read: (codecs: ReadonlyArray<unknown>) => (text: string) => Result.Result<{ model: unknown }, unknown>
  }
  readonly look: { readonly standard: unknown }
  readonly kernel: {
    readonly limits: () => { readonly maxUnits: number }
    readonly drain: (run: unknown, units: number) => Option.Option<unknown>
  }
  readonly draw: { readonly measureFor: (look: unknown) => Effect.Effect<unknown, never, never> }
  readonly pipeline: {
    readonly prepare: (diagram: unknown, model: unknown, options: unknown) => unknown
    readonly fit: (diagram: unknown, model: unknown, prepared: unknown) => unknown
    readonly finish: (diagram: unknown, model: unknown, prepared: unknown, fitted: unknown) => {
      readonly scene: { readonly marks: ReadonlyArray<unknown> }
    }
  }
}

/** A checkout's stages for type `name`, under its label: none when it has no such type or its input does not read. */
const baseOf = async (
  label: string,
  base: string,
  name: string,
  text: string
): Promise<Record.ReadonlyRecord<string, () => number>> => {
  const at = (file: string): Promise<unknown> => import(path.join(base, file))
  const [types, mermaid, look, kernel, draw, pipeline] = await Promise.all([
    at("packages/effect-diagram/src/Types.ts"),
    at("packages/effect-diagram/src/Mermaid.ts"),
    at("packages/effect-diagram/src/Look.ts"),
    at("packages/effect-diagram/src/Kernel.ts"),
    at("packages/core/src/internal/run/draw.ts"),
    at("packages/core/src/internal/run/pipeline.ts")
  ])
  const m = { types, mermaid, look, kernel, draw, pipeline } as BaseModules
  const codec = Array.findFirst(m.types.all, (c) => c.diagram.name === name)
  if (Option.isNone(codec)) return {}
  const read = m.mermaid.read([codec.value])(text)
  if (Result.isFailure(read)) return {}
  const model = read.success.model
  const diagram = codec.value.diagram
  const measure = await runtime.runPromise(m.draw.measureFor(m.look.standard))
  const units = m.kernel.limits().maxUnits
  return {
    [label]: () => {
      const prepared = m.pipeline.prepare(diagram, model, { look: m.look.standard, measure })
      const fitted = Option.getOrThrow(m.kernel.drain(m.pipeline.fit(diagram, model, prepared), units))
      return m.pipeline.finish(diagram, model, prepared, fitted).scene.marks.length
    }
  }
}

/** The overhead rounds: each a batch of `BATCH` calls of every mode, the modes' order turned each round. */
const ROUNDS = count("ED_BENCH_ROUNDS", 41)
const BATCH = count("ED_BENCH_BATCH", 25)

/**
 * A full collection, when the process was started with the collector callable (`--expose-gc`, as `./vitest.config.ts`
 * starts it): a call whose allocation is measured starts on a collected heap, so no collection runs in it. Batches are
 * not collected first: a heap just collected is a young space shrunk back, and every draw after it pays to grow it.
 */
const collect = (): void => {
  const gc: unknown = Reflect.get(globalThis, "gc")
  if (typeof gc === "function") gc()
}

/** The mean ms of one call over a batch. */
const batchOf = async (run: () => unknown): Promise<number> => {
  const start = performance.now()
  for (const _ of Array.range(1, BATCH)) await run()
  return (performance.now() - start) / BATCH
}

const median = (xs: ReadonlyArray<number>): number => {
  const sorted = Array.sort(xs, Order.Number)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] ?? 0 : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/** A seeded generator (mulberry32), so the interval is the same for the same rounds. */
const seeded = (seed: number) => {
  const state = { s: seed >>> 0 }
  return (): number => {
    state.s = (state.s + 0x6d2b79f5) >>> 0
    const a = Math.imul(state.s ^ (state.s >>> 15), 1 | state.s)
    const b = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a
    return ((b ^ (b >>> 14)) >>> 0) / 4294967296
  }
}

/** The 95% percentile bootstrap interval of the median of `xs`: 2000 resamples. */
const interval = (xs: ReadonlyArray<number>): readonly [number, number] => {
  const random = seeded(xs.length)
  const medians = Array.sort(
    Array.makeBy(2000, () => median(Array.makeBy(xs.length, () => xs[Math.floor(random() * xs.length)] ?? 0))),
    Order.Number
  )
  return [medians[49] ?? 0, medians[1949] ?? 0]
}

/** A mode's overhead over the reference mode: the median of its per-round ratio, as a percent, with its interval. */
interface Overhead {
  readonly mode: string
  readonly ms: number
  readonly overhead: number
  readonly low: number
  readonly high: number
  /** The bytes one call allocates (the median of `ALLOCS` calls), and its difference from the reference mode's. */
  readonly bytes: number
  readonly extra: number
}

/** The single calls of each mode whose allocation is measured, the modes in turn. */
const ALLOCS = count("ED_BENCH_ALLOCS", 201)

/**
 * The bytes one call of `run` allocates: what the heap in use grew by across it. A call the collector ran in shrinks
 * it and is not counted; the median of the rest is the call's.
 */
const allocOf = async (run: () => unknown): Promise<number | undefined> => {
  collect()
  const before = process.memoryUsage().heapUsed
  await run()
  const grew = process.memoryUsage().heapUsed - before
  return grew >= 0 ? grew : undefined
}

/**
 * Every mode in rounds, each round's order turned so none runs first every time, and each mode set against the
 * reference mode of its own round: what a round shares (the machine's load, the collector) divides out of the ratio.
 */
const overheadOf = async (modes: Record.ReadonlyRecord<string, () => unknown>): Promise<ReadonlyArray<Overhead>> => {
  const names = Record.keys(modes)
  const against = Record.has(modes, AGAINST) ? AGAINST : "off"
  const rounds = await Effect.runPromise(Effect.forEach(Array.range(0, ROUNDS - 1), (round) =>
    Effect.forEach(
      Array.map(names, (_, i) => names[(i + round) % names.length] ?? "off"),
      (mode) =>
        Effect.map(Effect.promise(() => batchOf(modes[mode] ?? (() => undefined))), (ms) => [mode, ms] as const),
      { concurrency: 1 }
    ).pipe(Effect.map(Record.fromEntries)), { concurrency: 1 }))
  const kept = Array.drop(rounds, 1)
  const allocs = await Effect.runPromise(Effect.forEach(Array.range(1, ALLOCS), (k) =>
    Effect.forEach(
      Array.map(names, (_, i) => names[(i + k) % names.length] ?? "off"),
      (mode) => Effect.map(Effect.promise(() => allocOf(modes[mode] ?? (() => undefined))), (b) => [mode, b] as const),
      { concurrency: 1 }
    ), { concurrency: 1 }))
  const bytesOf = (mode: string) =>
    Math.round(
      median(Array.filterMap(Array.flatten(allocs), ([m, b]) =>
        m === mode && b !== undefined ? Result.succeed(b) : Result.failVoid))
    )
  const reference = bytesOf(against)
  return Array.map(names, (mode) => {
    const ratios = Array.map(kept, (round) => ((round[mode] ?? 0) / (round[against] ?? 1) - 1) * 100)
    const [low, high] = interval(ratios)
    const ms = median(Array.map(kept, (round) => round[mode] ?? 0))
    const round2 = (n: number) => Number.round(n, 2)
    return {
      mode,
      ms: Number.round(ms, 4),
      overhead: round2(median(ratios)),
      low: round2(low),
      high: round2(high),
      bytes: bytesOf(mode),
      extra: bytesOf(mode) - reference
    }
  })
}

describe("observe", () => {
  /** What the overhead rounds found, a type and form at a time: `bench/runs/observe.json`. */
  const found: Array<{ readonly type: string; readonly form: string; readonly modes: ReadonlyArray<Overhead> }> = []

  afterAll(() => {
    if (found.length === 0) return
    const out = path.resolve(import.meta.dirname, "../runs/observe.json")
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, `${globalThis.JSON.stringify({ rounds: ROUNDS, batch: BATCH, found }, null, 2)}\n`)
  })

  for (const codec of codecs) {
    const name = codec.diagram.name
    describe(name, () => {
      const textOf = async () =>
        Option.map(
          Array.findFirst(await Effect.runPromise(fixtures), (type) => type.name === name),
          (type) => type.fixture.mermaid
        )
      const model = async () => {
        const text = await textOf()
        if (Option.isNone(text)) return Option.none()
        const read = Mermaid.read([codec])(text.value)
        return Result.isFailure(read) ? Option.none() : Option.some(read.success.model)
      }

      test("overhead", async ({ skip }) => {
        const read = await model()
        if (Option.isNone(read)) return skip(`no ${name} corpus input that reads`)
        const runs = await runtime.runPromise(runsOf(codec, read.value))
        const text = Option.getOrElse(await textOf(), () => "")
        const checkouts = await Promise.all(Array.map(CHECKOUTS, ([label, at]) => baseOf(label, at, name, text)))
        const base = Record.fromEntries(Array.flatMap(checkouts, Record.toEntries))
        for (const [form, modes] of [["stages", { ...runs.stages, ...base }], ["draw", runs.draws]] as const) {
          const each: Record.ReadonlyRecord<string, () => unknown> = modes
          const modesOf = await overheadOf(each)
          found.push({ type: name, form, modes: modesOf })
          const rows = Array.map(
            modesOf,
            (m) =>
              `  ${String.padEnd(m.mode, 8)} ${m.ms.toFixed(4)} ms  ${m.overhead.toFixed(2)}% [${m.low.toFixed(2)}, ${
                m.high.toFixed(2)
              }]  ${m.bytes} B a call (${m.extra >= 0 ? "+" : ""}${m.extra})`
          )
          console.log(
            `${name} ${form} (${runs.marks} marks, ${ROUNDS - 1} rounds of ${BATCH}, against ${
              Record.has(each, AGAINST) ? AGAINST : "off"
            }):\n${Array.join(rows, "\n")}`
          )
        }
      })

      test("stages", async ({ bench, skip }) => {
        const read = await model()
        if (Option.isNone(read)) return skip(`no ${name} corpus input that reads`)
        const runs = await runtime.runPromise(runsOf(codec, read.value))
        const marks = `${runs.marks} marks`
        await bench.compare(
          bench(`${name} stages off (${marks})`, runs.stages.off),
          bench(`${name} stages flight (${marks})`, runs.stages.flight),
          bench(`${name} stages full (${marks})`, runs.stages.full),
          options
        )
      })

      test("draw", async ({ bench, skip }) => {
        const read = await model()
        if (Option.isNone(read)) return skip(`no ${name} corpus input that reads`)
        const runs = await runtime.runPromise(runsOf(codec, read.value))
        const marks = `${runs.marks} marks`
        await bench.compare(
          bench(`${name} draw off (${marks})`, runs.draws.off),
          bench(`${name} draw flight (${marks})`, runs.draws.flight),
          bench(`${name} draw full (${marks})`, runs.draws.full),
          bench(`${name} draw capture (${marks})`, runs.draws.capture),
          options
        )
      })
    })
  }
})

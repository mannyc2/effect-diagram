/**
 * The tests' telemetry: a vitest setup file, listed in `vitest.config.ts` only when a dev knob is set
 * (`../../src/dev/telemetry.ts`: `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_SPAN_LOG`, `ED_METRICS`, `ED_OBSERVE`, `ED_BUNDLE`,
 * `ED_FIBERS`, `ED_WATCHDOG_MS`, `ED_SCHEMA_JIT`), so a run without one loads none of this. It runs once for each test
 * file, in the file's worker, as the service `effect-diagram-vitest`; what the knobs ask to be written (the span log, the
 * metrics, the bundle) is written when the file's runtime is disposed, after its last test.
 *
 * A test has no place to provide a tracer from outside: `it.effect` runs each effect on a runtime of its own, and so
 * does a test that calls `Effect.runPromise`. Every such run, though, makes its spans with Effect's native tracer
 * unless one is in its context, so this puts the telemetry's tracer in the native tracer's place for the file's
 * length, and puts it back after. Each test is then one trace: a span named for the test (its describes, then its
 * name) with the test's file, and every span the test makes with no parent of its own under it. Tests that run at
 * once (`it.concurrent`) share the span of whichever began last. Spans are timed by the wall's clock, since
 * `it.effect` runs on a test clock that stands still.
 *
 * Only the tracer reaches a test's own runtime this way. The capture (`ED_OBSERVE`, `ED_BUNDLE`) still keeps every span
 * that ends and each library event said on one as an `ed.obs.<Tag>` span event, but not the events a test's code emits
 * to the sink in effect (`Observe.Current`), its log lines or its failures, and the fibers' supervisor and watchdog
 * (`ED_FIBERS`, `ED_WATCHDOG_MS`) see only this file's own runtime: a test that wants those provides them itself.
 * A drag session traces nothing here at all: the drag traces only to a tracer other than the native one, and the
 * tracer in a test's context is still the native one, its method replaced. A host's tracer is its own, so a host
 * that observes (`bench/lib/host.ts`, the command) sees each session.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Tracer from "effect/Tracer"
import { afterAll, afterEach, beforeEach } from "vitest"
import * as Telemetry from "../../src/dev/telemetry.ts"

/** Now, in nanoseconds since the epoch, as a span's times are. */
const now = (): bigint => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1_000_000))

/** A test's name with its describes before it. */
const titleOf = (task: { readonly name: string; readonly suite?: { readonly name: string } | undefined }): string => {
  const suite = task.suite
  return suite === undefined || suite.name === "" ? task.name : `${titleOf(suite)} > ${task.name}`
}

const runtime = ManagedRuntime.make(
  // The workers of one run have the process that runs the tests as their parent, and `it.effect` runs on a test
  // clock, which stands still: the spans are timed by the wall's.
  Telemetry.layer({ name: "effect-diagram-vitest", run: `${process.ppid}`, now }).pipe(
    Layer.provideMerge(Layer.merge(BunFileSystem.layer, Path.layer))
  )
)
const tracer = await runtime.runPromise(Effect.service(Tracer.Tracer))
const native = Tracer.nativeTracer.span.bind(Tracer.nativeTracer)
const state: { test: Tracer.Span | undefined; making: boolean } = { test: undefined, making: false }

if (tracer !== Tracer.nativeTracer) {
  // An exporter that makes its spans with the native tracer itself (DevTools') finds the native one, not this, while
  // a span is being made.
  Tracer.nativeTracer.span = (options) => {
    if (state.making) return native(options)
    state.making = true
    try {
      return tracer.span(
        Option.isNone(options.parent) && state.test !== undefined
          ? { ...options, parent: Option.some(state.test), root: false }
          : options
      )
    } finally {
      state.making = false
    }
  }

  beforeEach((context) => {
    const span = tracer.span({
      name: titleOf(context.task),
      parent: Option.none(),
      annotations: Context.empty(),
      links: [],
      startTime: now(),
      kind: "internal",
      root: true,
      sampled: true
    })
    span.attribute("test", true)
    span.attribute("file", context.task.file.name)
    state.test = span
  })

  afterEach((context) => {
    const span = state.test
    state.test = undefined
    if (span === undefined) return
    const failed = context.task.result?.state === "fail"
    span.end(now(), failed ? Exit.fail(context.task.result?.errors?.[0]?.message ?? "failed") : Exit.void)
  })

  afterAll(() => {
    Tracer.nativeTracer.span = native
    return runtime.dispose()
  })
}

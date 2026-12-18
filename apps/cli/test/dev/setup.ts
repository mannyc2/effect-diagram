/**
 * The tests' telemetry: a vitest setup file, listed in `vitest.config.ts` only when a dev knob is set
 * (`../../src/dev/telemetry.ts`: `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_SPAN_LOG`, `ED_METRICS`, `ED_OBSERVE`, `ED_BUNDLE`,
 * `ED_FIBERS`, `ED_WATCHDOG_MS`, `ED_SCHEMA_JIT`), so a run without one loads none of this. It runs once for each test
 * file, in the file's worker, as the service `effect-diagram-vitest`, the file its part; what the knobs ask to be
 * written (the span log, the metrics, the file's own bundle) is written when the file's runtime is disposed, after its
 * last test, whatever the knobs.
 *
 * `it.effect` runs each effect on a runtime of its own, so this wraps `@effect/vitest` (`vi.mock`): each test body of
 * `it.effect`, `it.live`, `it.layer` and `layer(...)` (and their `skip`, `only`, `each`, `prop`, …) runs inside
 * `Telemetry.aroundTest`, with the telemetry's tracer, the capture's sink (`Observe.Current`), loggers and error
 * reporters where the test gives none of its own, the fibers' supervisor, its failure reported (kept, and the capture
 * frozen there), and a root span of its own named for the test (its describes, then its name) with its file. So the
 * library's events, log lines, failures and a drag's session (which traces only to a tracer other than the native one)
 * are kept, and tests run at once each keep their own trace.
 *
 * A plain `it` that runs an effect itself (`Effect.runPromise`) makes its spans with Effect's native tracer: for the
 * file's length the telemetry's tracer takes the native one's place, and each such span with no parent of its own goes
 * under a span named for the test, made when the test makes its first. Plain tests run at once share the span of
 * whichever began last. Spans are timed by the wall's clock, since `it.effect` runs on a test clock that stands still.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Tracer from "effect/Tracer"
import { relative } from "node:path"
import { afterAll, afterEach, beforeEach, expect, type TestContext, vi } from "vitest"
import * as Telemetry from "../../src/dev/telemetry.ts"

/** Now, in nanoseconds since the epoch, as a span's times are. */
const now = (): bigint => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1_000_000))

/** A test's name with its describes before it. */
const titleOf = (task: { readonly name: string; readonly suite?: { readonly name: string } | undefined }): string => {
  const suite = task.suite
  return suite === undefined || suite.name === "" ? task.name : `${titleOf(suite)} > ${task.name}`
}

/** The test file this runs for, from the root of the repository. */
const testFile = relative(process.cwd(), expect.getState().testPath ?? "unknown")

const runtime = ManagedRuntime.make(
  // The workers of one run have the process that runs the tests as their parent, and `it.effect` runs on a test
  // clock, which stands still: the spans are timed by the wall's. A worker runs several files in turn, each a part.
  Telemetry.layer({ name: "effect-diagram-vitest", run: `${process.ppid}`, now, part: testFile }).pipe(
    Layer.provideMerge(Layer.merge(BunFileSystem.layer, Path.layer))
  )
)
const native = Tracer.nativeTracer.span.bind(Tracer.nativeTracer)

// Registered whatever the knobs ask, so the runtime's scope (a capture, a watchdog, a span log) always closes.
afterAll(() => {
  Tracer.nativeTracer.span = native
  return runtime.dispose()
})

const context = await runtime.context()
const around = Telemetry.aroundTest(context)
const tracer = Context.get(context, Tracer.Tracer)

// ── @effect/vitest, wrapped ───────────────────────────────────────────────────────────────────────────────────────────

/** Any function, as `@effect/vitest`'s testers, blocks and test bodies are here. */
type Fn = (...args: Array<unknown>) => unknown

const isFn = (u: unknown): u is Fn => Predicate.isFunction(u)

const isTestContext = (u: unknown): u is TestContext => Predicate.hasProperty(u, "task") && Predicate.isObject(u.task)

/** The test a body runs for, from the context vitest calls it with, its last argument. */
const testOf = (args: ReadonlyArray<unknown>): Telemetry.TestName => {
  const last = args[args.length - 1]
  return isTestContext(last)
    ? { name: titleOf(last.task), file: last.task.file.name }
    : { name: "test", file: testFile }
}

/**
 * A test body run inside `Telemetry.aroundTest`. Vitest reads the fixtures a test asks for from its function's source,
 * so the wrapper shows the body's.
 */
const body = (self: unknown): unknown => {
  if (!isFn(self)) return self
  const wrapped: Fn = (...args) =>
    around(
      Effect.suspend(() => {
        const made = self(...args)
        // @effect-diagnostics-next-line anyUnknownInErrorContext:off -- a test body's effect: whatever it fails with
        return Effect.isEffect(made) ? made : Effect.succeed(made)
      }),
      testOf(args)
    )
  return Object.defineProperty(wrapped, "toString", { value: () => self.toString() })
}

/** A tester's register (`(name, body, timeout)`), its body wrapped. */
const registerFn = (test: Fn): Fn => (name, self, timeout) => test(name, body(self), timeout)

/** `test`, a register, wrapped (`registerFn`); anything else as it is. */
const register = (test: unknown): unknown => (isFn(test) ? registerFn(test) : test)

/** A tester called with `arg`, and the register it gives wrapped: `skipIf`, `runIf`, `each`. */
const registerOf = (tester: Fn, key: string) => (arg: unknown): unknown => {
  const make = Reflect.get(tester, key)
  return isFn(make) ? register(make(arg)) : undefined
}

/** `it.effect` or `it.live`, each way to register with it wrapped. */
const tester = (original: unknown): unknown => {
  if (!isFn(original)) return original
  const prop = Reflect.get(original, "prop")
  return Object.assign(registerFn(original), {
    skip: register(Reflect.get(original, "skip")),
    only: register(Reflect.get(original, "only")),
    fails: register(Reflect.get(original, "fails")),
    skipIf: registerOf(original, "skipIf"),
    runIf: registerOf(original, "runIf"),
    each: registerOf(original, "each"),
    prop: (name: unknown, arbitraries: unknown, self: unknown, timeout: unknown) =>
      isFn(prop) ? prop(name, arbitraries, body(self), timeout) : undefined
  })
}

/** `layer(...)`: the block's methods, handed to its function, wrapped too. */
const block = (original: unknown): unknown =>
  isFn(original)
    ? (...layerArgs: Array<unknown>) => {
      const made = original(...layerArgs)
      return isFn(made)
        ? (...args: Array<unknown>) =>
          made(...Array.map(args, (arg) => (isFn(arg) ? (it: unknown) => arg(methods(it)) : arg)))
        : made
    }
    : original

/** `it`, or a block's `it`: its `effect`, `live` and `layer` wrapped, the rest as they are. */
const methods = (original: unknown): unknown => {
  if (!isFn(original) && !Predicate.isObject(original)) return original
  const overrides: Record<string, unknown> = {
    effect: tester(Reflect.get(original, "effect")),
    live: tester(Reflect.get(original, "live")),
    layer: block(Reflect.get(original, "layer"))
  }
  return new Proxy(original, {
    get: (target, key, receiver) =>
      Predicate.isString(key) && Record.has(overrides, key) ? overrides[key] : Reflect.get(target, key, receiver)
  })
}

vi.mock("@effect/vitest", async (importOriginal) => {
  const original = await importOriginal<typeof import("@effect/vitest")>()
  const it = methods(original.it)
  return {
    ...original,
    it,
    effect: Reflect.get(Object(it), "effect"),
    live: Reflect.get(Object(it), "live"),
    layer: Reflect.get(Object(it), "layer"),
    describeWrapped: (name: string, f: (it: unknown) => void) =>
      original.describeWrapped(name, (wrapped) => f(methods(wrapped))),
    makeMethods: (base: Parameters<typeof original.makeMethods>[0]) => methods(original.makeMethods(base))
  }
})

// ── Plain tests ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The test running, and its span once it made one; whether a span is being made right now. */
const state: {
  test: { readonly name: string; readonly file: string; span: Tracer.Span | undefined } | undefined
  making: boolean
} = { test: undefined, making: false }

/** The span of the test running, made now if it has none yet. */
const testSpan = (test: NonNullable<typeof state.test>): Tracer.Span => {
  if (test.span !== undefined) return test.span
  const span = tracer.span({
    name: test.name,
    parent: Option.none(),
    annotations: Context.empty(),
    links: [],
    startTime: now(),
    kind: "internal",
    root: true,
    sampled: true
  })
  span.attribute("test", true)
  span.attribute("file", test.file)
  test.span = span
  return span
}

if (tracer !== Tracer.nativeTracer) {
  // An exporter that makes its spans with the native tracer itself (DevTools') finds the native one, not this, while
  // a span is being made.
  Tracer.nativeTracer.span = (options) => {
    if (state.making) return native(options)
    state.making = true
    try {
      const test = state.test
      return tracer.span(
        Option.isNone(options.parent) && test !== undefined
          ? { ...options, parent: Option.some(testSpan(test)), root: false }
          : options
      )
    } finally {
      state.making = false
    }
  }

  beforeEach((context) => {
    state.test = { name: titleOf(context.task), file: context.task.file.name, span: undefined }
  })

  afterEach((context) => {
    const span = state.test?.span
    state.test = undefined
    if (span === undefined) return
    const failed = context.task.result?.state === "fail"
    span.end(now(), failed ? Exit.fail(context.task.result?.errors?.[0]?.message ?? "failed") : Exit.void)
  })
}

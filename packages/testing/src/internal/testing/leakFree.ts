/**
 * How a law sees the fibers a region left running (spec 03 §4, spec 04 §4.2): the region run under a
 * `FiberDiagnostics` of its own, its finishing fibers given their turns, then the fibers it started still running
 * counted. `FiberDiagnostics` is the one way to see them, and Effect 4 marks it experimental, so the laws reach it here
 * alone.
 */
import * as Effect from "effect/Effect"
import * as FiberDiagnostics from "effect/FiberDiagnostics"

/** What a region gave, how many fibers it started, and how many of them were still running once it settled. */
export interface Leaks<A> {
  readonly value: A
  readonly started: number
  readonly left: number
}

/** `region` run under a `FiberDiagnostics` of its own, then settled: what it gave and the fibers it left running. */
export const leakFree = <A, E, R>(region: Effect.Effect<A, E, R>): Effect.Effect<Leaks<A>, E, R> =>
  Effect.gen(function*() {
    // @effect-diagnostics-next-line experimentalApiUsage:off -- the one way to see fibers a region left running
    const diagnostics = yield* FiberDiagnostics.make()
    // @effect-diagnostics-next-line experimentalApiUsage:off -- FiberDiagnostics is installed as a supervisor
    const value = yield* Effect.withSupervisor(region, diagnostics)
    // @effect-diagnostics-next-line experimentalApiUsage:off -- finishing fibers get their turns before the count
    yield* FiberDiagnostics.settle(diagnostics)
    // @effect-diagnostics-next-line experimentalApiUsage:off -- the fibers the region left running
    const left = yield* FiberDiagnostics.snapshot(diagnostics)
    // @effect-diagnostics-next-line experimentalApiUsage:off -- how many fibers the region started
    const { started } = yield* FiberDiagnostics.stats(diagnostics)
    return { value, started, left: left.length }
  })

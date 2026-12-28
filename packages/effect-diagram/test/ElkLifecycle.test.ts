/** ELK in process lives as long as its layer's scope: its worker is ended once, then; a plan's attempts each end theirs. */
import { describe, expect, it } from "@effect/vitest"
import * as Elk from "effect-diagram/Elk"
import * as Solver from "effect-diagram/Solver"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Scope from "effect/Scope"
import Bundled from "elkjs/lib/elk.bundled.js"
import { vi } from "vitest"

const request: Solver.Request = {
  kind: "layered",
  spacing: { node: 32, rank: 48, edge: 16 },
  direction: "TB",
  nodes: [{ id: "a", width: 100, height: 50 }, { id: "b", width: 60, height: 30 }],
  edges: [{ id: "ab", from: "a", to: "b" }],
  groups: [],
  rules: []
}

/** What every in-process ELK inherits `terminateWorker` from. */
const prototype: { terminateWorker: () => void } = Object.getPrototypeOf(new Bundled())
/** Counts the ELKs ended while a test runs. */
const spied = Effect.acquireRelease(
  Effect.sync(() => vi.spyOn(prototype, "terminateWorker")),
  (spy) => Effect.sync(() => spy.mockRestore())
)

/** Whether a solver is ELK's: only it keeps `Port`, which some built-in engines do not. */
const isElk = (solver: typeof Solver.Solver.Service) => solver.capabilities.honours.has("Port")

/** A program ELK never suits: it fails under ELK and lays out under any other solver; `seen` is each solver it ran with. */
const withoutElk = (seen: Array<typeof Solver.Solver.Service>) =>
  Effect.gen(function*() {
    const solver = yield* Solver.Solver
    seen.push(solver)
    if (isElk(solver)) {
      return yield* new Solver.LayoutError({
        reason: "SolverFailed",
        node: "elk",
        dimensions: [],
        owners: [],
        detail: "x"
      })
    }
    return yield* solver.solve(request)
  })

describe("ELK's lifecycle", () => {
  it.effect("is ended once, when its layer's scope closes, though in process it has no worker to end", () =>
    Effect.gen(function*() {
      const ended = yield* spied
      const scope = yield* Scope.make()
      const solver = yield* Effect.provide(Solver.Solver, yield* Layer.buildWithScope(Elk.layerElk, scope))
      expect((yield* solver.solve(request)).x[1]).toBeGreaterThan(0)
      expect(ended).not.toHaveBeenCalled()
      expect(Exit.isSuccess(yield* Effect.exit(Scope.close(scope, Exit.void)))).toBe(true)
      expect(ended).toHaveBeenCalledTimes(1)
      // elkjs's stand-in for a worker has no `terminate`; were this to stop throwing, the layer need not ignore it.
      expect(ended.mock.results[0]?.type).toBe("throw")
    }))

  it.effect("is ended when the program that holds it fails or is interrupted", () =>
    Effect.gen(function*() {
      const ended = yield* spied
      yield* Effect.exit(Effect.provide(withoutElk([]), Elk.layerElk))
      expect(ended).toHaveBeenCalledTimes(1)
      const laidOut = yield* Deferred.make<void>()
      const held = yield* Effect.forkChild(
        Solver.solve(request).pipe(
          Effect.andThen(Deferred.succeed(laidOut, undefined)),
          Effect.andThen(Effect.never),
          Effect.provide(Elk.layerElk)
        )
      )
      yield* Deferred.await(laidOut)
      expect(ended).toHaveBeenCalledTimes(1)
      yield* Fiber.interrupt(held)
      expect(ended).toHaveBeenCalledTimes(2)
    }))

  it.effect("the plan ends each attempt's ELK before the next, then lays out with the built-in engines", () =>
    Effect.gen(function*() {
      const ended = yield* spied
      const seen: Array<typeof Solver.Solver.Service> = []
      const placed = yield* withoutElk(seen).pipe(Effect.withExecutionPlan(Elk.planElkThenBuiltin))
      expect(placed.x[1]).toBeGreaterThan(0)
      expect(Array.map(seen, isElk)).toEqual([true, true, false])
      expect(seen[1]).not.toBe(seen[0])
      expect(ended).toHaveBeenCalledTimes(2)
    }))

  it.effect("the plan's attempts share the ELK provided around the run, ended after it", () =>
    Effect.gen(function*() {
      const ended = yield* spied
      const seen: Array<typeof Solver.Solver.Service> = []
      yield* Effect.gen(function*() {
        yield* withoutElk(seen).pipe(Effect.withExecutionPlan(Elk.planElkThenBuiltin))
        expect(ended).not.toHaveBeenCalled()
      }).pipe(Effect.provide(Elk.layerElk))
      expect(Array.map(seen, isElk)).toEqual([true, true, false])
      expect(seen[1]).toBe(seen[0])
      expect(ended).toHaveBeenCalledTimes(1)
    }))
})

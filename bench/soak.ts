/**
 * The soak: every law over every built-in type, from seeds other than the gate's (the gate keeps seed 1, so its runs
 * repeat). Run it outside the gate, for as long as there is time, on gpu for a long one.
 *
 *   bun bench/soak.ts [--seeds 10] [--from <seed>] [--runs 50] [--types flowchart,sequence]
 *
 * Seeds run from `--from` (a random start unless given) upwards. Each type is checked with what the gate's tests tell
 * the laws about its drawing (test/law-options.ts: the parts it gives no mark by design). A failure prints the type,
 * the law, the seed, the message and the replay token that checks only the failing model; its shrunk model then
 * becomes a regression case in the gate's tests. Laws that take no options yet (morph, motion, render) join as their
 * suites are repaired.
 *
 * Each seed is a root span (`effect-diagram/soak/seed`, its `seed` and `types`), so a traced run (the dev knobs,
 * `bench/lib/host.ts`) groups by seed. Each seed's laws run under a `FiberDiagnostics` supervisor: after the seed, the
 * fibers it left running, blocked or pending, and the defects of fibers that died with no one waiting on them, are
 * printed, when there are any. They fail nothing: the laws' failures alone set the exit code.
 */
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as Formatter from "effect/Formatter"
import * as Random from "effect/Random"
import * as References from "effect/References"
import * as String from "effect/String"
import { lawOptions } from "../packages/effect-diagram/test/law-options.ts"
import { flag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import { finish } from "./lib/workspace.ts"

const count = (name: string, fallback: number): number => {
  const given = globalThis.Number(flag(name) ?? globalThis.Number.NaN)
  return globalThis.Number.isInteger(given) && given > 0 ? given : fallback
}

/** What a fiber a seed left is doing: running, waiting on what (a fiber by its id), or waiting outside the program. */
const doing = (state: FiberDiagnostics.FiberState): string => {
  switch (state._tag) {
    case "Running":
      return "running"
    case "Pending":
      return "pending (waits outside the program)"
    case "Blocked":
      return Fiber.isFiber(state.blockedOn)
        ? `blocked on fiber #${state.blockedOn.id}`
        : `blocked on ${Formatter.format(state.blockedOn)}`
  }
}

/** A fiber a seed left, in one line: its id, the `Effect.fn` it runs in (if named), and what it is doing. */
const left = (state: FiberDiagnostics.FiberState): string => {
  const frame = Context.get(state.fiber.context, References.CurrentStackFrame)?.name
  return `#${state.fiber.id}${frame === undefined ? "" : ` ${frame}`}: ${doing(state)}`
}

/**
 * After a seed: the fibers its laws left (settled first, so fibers that are finishing finish), and the defects of
 * fibers that died with no one waiting on them, printed when there are any.
 */
const diagnosed = (seed: number, diagnostics: FiberDiagnostics.FiberDiagnostics) =>
  Effect.gen(function*() {
    yield* FiberDiagnostics.settle(diagnostics)
    const fibers = yield* FiberDiagnostics.snapshot(diagnostics)
    const defects = yield* FiberDiagnostics.unjoinedDefects(diagnostics)
    if (fibers.length > 0) {
      yield* Console.log(
        `soak: seed ${seed} left ${fibers.length} fibers: ${Array.join(Array.map(fibers, left), "; ")}`
      )
    }
    yield* Effect.forEach(
      defects,
      (defect) =>
        Console.log(`soak: seed ${seed}, fiber #${defect.fiberId} died unjoined: ${Cause.pretty(defect.cause)}`),
      { concurrency: 1, discard: true }
    )
  })

Host.main(Effect.gen(function*() {
  const seeds = count("--seeds", 10)
  const runs = count("--runs", 50)
  const from = count("--from", yield* Random.nextIntBetween(2, 1_000_000))
  const only = Array.filter(String.split(flag("--types") ?? "", ","), String.isNonEmpty)
  const types = Array.filter(
    Array.map(Types.all, (codec) => codec.diagram),
    (d) => only.length === 0 || Array.contains(only, d.name)
  )
  yield* Console.log(`soak: seeds ${from}..${from + seeds - 1}, ${runs} runs each, ${types.length} types`)
  const names = Array.join(Array.map(types, (d) => d.name), ",")
  const soaked = (seed: number) =>
    Effect.forEach(types, (d) =>
      Effect.map(Testing.laws(d, { ...lawOptions(d), seed, runs }), (results) =>
        Array.map(
          Array.filter(results, (r) => !r.ok),
          (r) =>
            `${d.name} ${r.law} seed ${seed}: ${r.message ?? ""}${
              r.replay === undefined ? "" : ` (replay ${r.replay})`
            }`
        )), { concurrency: 1 })
  const failures = yield* Effect.forEach(
    Array.range(from, from + seeds - 1),
    (seed) =>
      Effect.gen(function*() {
        const diagnostics = yield* FiberDiagnostics.make()
        const found = yield* Effect.withSpan(
          Effect.withSupervisor(soaked(seed), diagnostics),
          "effect-diagram/soak/seed",
          { attributes: { seed, types: names }, captureStackTrace: false, root: true }
        )
        yield* diagnosed(seed, diagnostics)
        return found
      }),
    { concurrency: 1 }
  ).pipe(Effect.provide(Testing.fixedText()))
  yield* finish("soak", Array.flatten(Array.flatten(failures)), `${seeds} seeds over ${types.length} types`)
}))

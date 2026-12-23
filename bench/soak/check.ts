/**
 * One soak check in a process of its own, on Bun: a type's laws over a few seeds in turn, run by a shard (shard.ts).
 *
 *   bun --conditions=@effect-diagram/source bench/soak/check.ts <type> <runs> <seed>...
 *
 * Prints each seed's result as it ends, a line of JSON (soak.ts, `Seeded`): the seed, its failed laws' lines
 * (`failures`), none when every law held, and what it left (`left`). A type no built-in type is named is one line a
 * seed.
 *
 * Each seed is a root span (`effect-diagram/soak/seed`, its `seed` and `types`), so a traced run (the dev knobs,
 * `bench/lib/host.ts`) groups by seed. Each seed's laws run under a `FiberDiagnostics` supervisor: after the seed, the
 * fibers it left running, blocked or pending, and the defects of fibers that died with no one waiting on them, are what
 * it left, which the shard prints and fails on none of.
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
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import * as References from "effect/References"
import * as Schema from "effect/Schema"
import * as Host from "../lib/host.ts"
import { failures, Seeded } from "./soak.ts"

const encodeSeeded = Schema.encodeEffect(Seeded)
const argv = Array.drop(process.argv, 2)
const type = Option.getOrElse(Array.get(argv, 0), () => "")
const runs = globalThis.Number(Option.getOrElse(Array.get(argv, 1), () => ""))
const seeds = Array.map(Array.drop(argv, 2), globalThis.Number)
const diagram = Option.map(Array.findFirst(Types.all, (codec) => codec.diagram.name === type), (codec) => codec.diagram)

/** One seed's failed laws' lines. */
const check = (seed: number) =>
  Option.match(diagram, {
    onNone: () => Effect.succeed([`${type} seed ${seed}: no built-in type is named so`]),
    onSome: (d) =>
      Effect.matchCauseEffect(Testing.laws(d, { seed, runs }), {
        onSuccess: () => Effect.succeed([]),
        // A defect is the check's own, and ends its process.
        onFailure: (cause) =>
          Array.every(cause.reasons, Cause.isFailReason)
            ? Effect.succeed(failures(type, seed, cause))
            : Effect.die(Cause.squash(cause))
      })
  })

/** What a fiber a seed left is doing: running, waiting on what (a fiber by its id), or waiting outside the program. */
const doing = /*#__PURE__*/ Match.typeTags<FiberDiagnostics.FiberState, string>()({
  Running: () => "running",
  Pending: () => "pending (waits outside the program)",
  Blocked: (state) =>
    Fiber.isFiber(state.blockedOn)
      ? `blocked on fiber #${state.blockedOn.id}`
      : `blocked on ${Formatter.format(state.blockedOn)}`
})

/** A fiber a seed left, in one line: its id, the `Effect.fn` it runs in (if named), and what it is doing. */
const fiberLine = (state: FiberDiagnostics.FiberState): string => {
  const frame = Context.get(state.fiber.context, References.CurrentStackFrame)?.name
  return `#${state.fiber.id}${frame === undefined ? "" : ` ${frame}`}: ${doing(state)}`
}

/**
 * What a seed left, a line each: the fibers its laws left (settled first, so fibers that are finishing finish), and the
 * defects of fibers that died with no one waiting on them; none when there are none.
 */
const leftBy = (seed: number, diagnostics: FiberDiagnostics.FiberDiagnostics) =>
  Effect.gen(function*() {
    yield* FiberDiagnostics.settle(diagnostics)
    const fibers = yield* FiberDiagnostics.snapshot(diagnostics)
    const defects = yield* FiberDiagnostics.unjoinedDefects(diagnostics)
    const name = `soak: ${type} seed ${seed}`
    return [
      ...(fibers.length === 0
        ? []
        : [`${name} left ${fibers.length} fibers: ${Array.join(Array.map(fibers, fiberLine), "; ")}`]),
      ...Array.map(defects, (d) => `${name}, fiber #${d.fiberId} died unjoined: ${Cause.pretty(d.cause)}`)
    ]
  })

/** One seed's result, its laws run in a root span under a supervisor of their own. */
const soaked = (seed: number) =>
  Effect.gen(function*() {
    const diagnostics = yield* FiberDiagnostics.make()
    const lines = yield* Effect.withSpan(
      Effect.withSupervisor(check(seed), diagnostics),
      "effect-diagram/soak/seed",
      { attributes: { seed, types: type }, captureStackTrace: false, root: true }
    )
    return { seed, lines, left: yield* leftBy(seed, diagnostics) }
  })

Host.main(
  Effect.forEach(
    seeds,
    (seed) => soaked(seed).pipe(Effect.flatMap(encodeSeeded), Effect.flatMap(Console.log)),
    { concurrency: 1, discard: true }
  ).pipe(Effect.provide(Testing.fixedText()), Effect.orDie)
)

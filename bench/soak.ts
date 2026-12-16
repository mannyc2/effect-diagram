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
 */
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Random from "effect/Random"
import * as String from "effect/String"
import { lawOptions } from "../packages/effect-diagram/test/law-options.ts"
import { flag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import { finish } from "./lib/workspace.ts"

const count = (name: string, fallback: number): number => {
  const given = globalThis.Number(flag(name) ?? globalThis.Number.NaN)
  return globalThis.Number.isInteger(given) && given > 0 ? given : fallback
}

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
  const failures = yield* Effect.forEach(
    Array.range(from, from + seeds - 1),
    (seed) =>
      Effect.forEach(types, (d) =>
        Effect.map(Testing.laws(d, { ...lawOptions(d), seed, runs }), (results) =>
          Array.map(
            Array.filter(results, (r) => !r.ok),
            (r) =>
              `${d.name} ${r.law} seed ${seed}: ${r.message ?? ""}${
                r.replay === undefined ? "" : ` (replay ${r.replay})`
              }`
          )), { concurrency: 1 }),
    { concurrency: 1 }
  ).pipe(Effect.provide(Testing.fixedText()))
  yield* finish("soak", Array.flatten(Array.flatten(failures)), `${seeds} seeds over ${types.length} types`)
}))

/**
 * One soak check in a process of its own, on Bun: a type's laws over a few seeds in turn, run by a shard (shard.ts).
 *
 *   bun --conditions=@effect-diagram/source bench/soak/check.ts <type> <runs> <seed>...
 *
 * Prints each seed's result as it ends, a line of JSON (soak.ts, `Seeded`): the seed and its failed laws' lines
 * (`failures`), none when every law held. A type no built-in type is named is one line a seed.
 */
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { lawOptions } from "../../packages/effect-diagram/test/law-options.ts"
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
      Effect.map(Testing.laws(d, { ...lawOptions(d), seed, runs }), (results) => failures(type, seed, results))
  })

Host.main(
  Effect.forEach(
    seeds,
    (seed) => Effect.flatMap(check(seed), (lines) => Effect.flatMap(encodeSeeded({ seed, lines }), Console.log)),
    { concurrency: 1, discard: true }
  ).pipe(Effect.provide(Testing.fixedText()), Effect.orDie)
)

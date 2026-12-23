/**
 * The soak: every law over every built-in type, from seeds other than the gate's (the gate keeps seed 1, so its runs
 * repeat). Its vitest project (project.ts) runs the shard files beside this one on vitest's workers, each shard a share
 * of the checks (a type's laws over up to `CHUNK` seeds), one test a check; `bun run soak` runs it (bench/soak.ts).
 *
 * Each check runs in a process of its own, on Bun (check.ts), as the soak ran before it was a project. Under Node
 * (vitest's host) V8 misreads a JSON key once another one had been parsed in its place (docs/archive/NOTES.md, the
 * engine bug `laws` works around by running `roundTrip` first): a type's laws after another's in one process failed
 * where they pass alone (sequence over seed 910001, after info). Bun's engine reads them right, and a process over a
 * few seeds keeps its compiled code warm: a process a seed took twice the CPU. The process says each seed's result as
 * it ends, so a seed that hangs (a law stuck in a loop) is named, and the seeds after it are said to be unchecked.
 *
 * Each type is checked with what the gate's tests tell the laws about its drawing (test/law-options.ts: the parts it
 * gives no mark by design). A failure says the type, the law, the seed, the message and the replay token that checks
 * only the failing model; its shrunk model then becomes a regression case in the gate's tests. Laws that take no
 * options yet (morph, motion, render) join as their suites are repaired.
 */
import type * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Schema from "effect/Schema"
import type { Settings } from "./project.ts"

/** How many shard files there are (`shard-00.test.ts` on): twice the most workers, so the slowest even out. */
export const SHARDS = 12

/** The most seeds one check (one process) takes. */
export const CHUNK = 5

/** One check: a type's laws over a few seeds, in turn. */
export interface Check {
  readonly type: string
  readonly seeds: Array.NonEmptyReadonlyArray<number>
}

/**
 * Every check, a type's seeds `chunk` at a time, dealt to the shards in turn: the `shard`th of `shards` takes every
 * `shards`th check from its own. A type's checks land on neighbouring shards, so a slow type's spread out. `types`
 * are the built-in types' names, for settings that name none.
 */
export const deal = (
  settings: Settings,
  types: ReadonlyArray<string>,
  shard: number,
  shards: number = SHARDS,
  chunk: number = CHUNK
): ReadonlyArray<Check> => {
  const seeds = Array.chunksOf(Array.range(settings.from, settings.from + settings.seeds - 1), chunk)
  const all = Array.flatMap(
    settings.types.length === 0 ? types : settings.types,
    (type) => Array.map(seeds, (some) => ({ type, seeds: some }))
  )
  return Array.filter(all, (_, i) => i % shards === shard)
}

/** A check's name: its type and its seeds. */
export const named = (c: Check): string =>
  c.seeds.length === 1
    ? `${c.type} seed ${c.seeds[0]}`
    : `${c.type} seeds ${c.seeds[0]}..${Array.lastNonEmpty(c.seeds)}`

/**
 * The lines for a check's seeds that have no result: the first said `why` (it hung, or the process ended), the rest
 * unchecked after it.
 */
export const unchecked = (c: Check, done: ReadonlyArray<number>, why: string): ReadonlyArray<string> =>
  Array.match(Array.filter(c.seeds, (seed) => !Array.contains(done, seed)), {
    onEmpty: () => [],
    onNonEmpty: (left) => [
      `${c.type} seed ${Array.headNonEmpty(left)}: ${why}`,
      ...Array.map(Array.tailNonEmpty(left), (seed) => `${c.type} seed ${seed}: not checked, after seed ${left[0]}`)
    ]
  })

/** A line for each law a run failed: the type, the law, the seed, the message and the replay token. */
export const failures = (
  type: string,
  seed: number,
  cause: Cause.Cause<Testing.LawError>
): ReadonlyArray<string> =>
  Array.map(
    Array.filter(cause.reasons, Cause.isFailReason),
    ({ error }) =>
      `${type} ${error.law} seed ${seed}: ${error.message}${
        error.replay === undefined ? "" : ` (replay ${error.replay})`
      }`
  )

/**
 * A seed's result as a check's process prints it, a line of JSON: the seed, its failure lines (`failures`), as a
 * message may hold a line break, and what its laws left (fibers still there, defects no one waited on), which fails
 * nothing.
 */
export const Seeded = /*#__PURE__*/ Schema.fromJsonString(
  /*#__PURE__*/ Schema.Struct({
    seed: Schema.Int,
    lines: /*#__PURE__*/ Schema.Array(Schema.String),
    left: /*#__PURE__*/ Schema.Array(Schema.String)
  })
)

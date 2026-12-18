/**
 * A soak shard's tests (soak.ts): one a check, each run in a process of its own on Bun (check.ts) and failing with its
 * failed laws' lines.
 */
import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { describe, expect, it } from "@effect/vitest"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { inject } from "vitest"
import { codeOf, text } from "../lib/proc.ts"
import { ROOT } from "../lib/workspace.ts"
import { type Check, CHUNK, deal, named, Seeded, unchecked } from "./soak.ts"

/** How long a seed may go without a result before its check is taken to hang (one takes seconds; 30 s at load 46). */
const HANG_SECONDS = 180

const decodeSeeded = Schema.decodeEffect(Seeded)
const services = /*#__PURE__*/ Layer.provideMerge(
  BunChildProcessSpawner.layer,
  Layer.mergeAll(BunFileSystem.layer, BunPath.layer)
)
const TYPES = /*#__PURE__*/ Array.map(Types.all, (codec) => codec.diagram.name)

/**
 * A check's failed laws' lines, read from its process as each seed ends; a seed with no result for `HANG_SECONDS`
 * hangs, and one the process ended before says how it ended. What a seed left (`Seeded`) is printed. The process is then ended, by SIGKILL when SIGTERM does
 * not end it: a law stuck in a loop never yields to the signal's handler.
 */
const check = (c: Check, runs: number) =>
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const child = yield* spawner.spawn(ChildProcess.make(
      "bun",
      [
        "--conditions=@effect-diagram/source",
        `${ROOT}/bench/soak/check.ts`,
        c.type,
        `${runs}`,
        ...Array.map(c.seeds, (s) => `${s}`)
      ],
      { cwd: ROOT, stdin: "ignore", forceKillAfter: "2 seconds" }
    ))
    const stderr = yield* Effect.forkScoped(text(child.stderr))
    // A line that is no seed's result (something a law printed) is not one.
    const seeded = Array.getSomes(
      yield* child.stdout.pipe(
        Stream.decodeText,
        Stream.splitLines,
        Stream.mapEffect((line) => Effect.option(decodeSeeded(line))),
        Stream.timeout(`${HANG_SECONDS} seconds`),
        Stream.runCollect
      )
    )
    yield* Effect.forEach(Array.flatMap(seeded, (s) => s.left), (line) => Console.log(line), {
      concurrency: 1,
      discard: true
    })
    const done = Array.map(seeded, (s) => s.seed)
    if (done.length === c.seeds.length) return Array.flatMap(seeded, (s) => s.lines)
    const ended = yield* Effect.timeoutOption(child.exitStatus, "1 second")
    const why = yield* Option.match(ended, {
      onNone: () => Effect.succeed(`no result in ${HANG_SECONDS} s: it hangs`),
      onSome: (status) => Effect.map(Fiber.join(stderr), (said) => `the check exited ${codeOf(status)}: ${said}`)
    })
    return [...Array.flatMap(seeded, (s) => s.lines), ...unchecked(c, done, why)]
  }).pipe(Effect.scoped, Effect.provide(services), Effect.orDie)

/**
 * The `index`th shard's tests. A shard with no check (fewer checks than shards) has one skipped test, as vitest fails
 * a file with none.
 */
export const shard = (index: number): void => {
  const settings = inject("soak")
  const checks = deal(settings, TYPES, index)
  describe(`soak shard ${index}`, () => {
    if (checks.length === 0) it.skip("no check on this shard", () => {})
    for (const c of checks) {
      it.live(named(c), () => Effect.map(check(c, settings.runs), (lines) => expect(lines).toEqual([])), {
        // Past every seed's hang guard: vitest's own guard, for a check the reading above never ends.
        timeout: (CHUNK * HANG_SECONDS + 60) * 1000
      })
    }
  })
}

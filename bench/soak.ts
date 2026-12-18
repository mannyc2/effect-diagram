/**
 * The soak: every law over every built-in type, from seeds other than the gate's, on vitest's workers (bench/soak,
 * its own project, which neither `vitest run` nor `bun run ready` runs). Run it outside the gate, for as long as there
 * is time, on gpu for a long one.
 *
 *   bun bench/soak.ts [--seeds 10] [--from <seed>] [--runs 50] [--types flowchart,sequence] [--workers 4]
 *
 * Seeds run from `--from` (a random start unless given) upwards. The flags are the project's SOAK_* variables
 * (bench/soak/project.ts); `--workers` is vitest's `--maxWorkers`, READY_WORKERS (at most 6) or 4 unless given. A
 * failure prints the type, the law, the seed, the message and the replay token that checks only the failing model.
 *
 * Each seed of a type is a root span (`effect-diagram/soak/seed`, its `seed` and `types`) in its check's process
 * (bench/soak/check.ts), which takes the dev knobs this one is given (`bench/lib/host.ts`), so a traced run groups by
 * seed, in a span log or a bundle a process. The fibers a seed left and the defects no one waited on are printed, when
 * there are any. They fail nothing: the laws' failures alone set the exit code.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Record from "effect/Record"
import { flag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import { codeOf } from "./lib/proc.ts"
import { ROOT } from "./lib/workspace.ts"
import * as Soak from "./soak/project.ts"

/** The flags given, as the project's variables. */
const VARIABLES = { "--seeds": "SOAK_SEEDS", "--from": "SOAK_FROM", "--runs": "SOAK_RUNS", "--types": "SOAK_TYPES" }

Host.main(Effect.gen(function*() {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const env = Record.fromEntries(
    Array.flatMap(Record.toEntries(VARIABLES), ([name, variable]) => {
      const given = flag(name)
      return given === undefined ? [] : [[variable, given] as const]
    })
  )
  // Unless given, the project's own cap (READY_WORKERS, at most 6, or 4).
  const workers = flag("--workers")
  const status = yield* spawner.spawn(
    ChildProcess.make(
      `${ROOT}/node_modules/.bin/vitest`,
      ["run", "--project", Soak.NAME, ...(workers === undefined ? [] : [`--maxWorkers=${workers}`])],
      { cwd: ROOT, env, extendEnv: true, stdin: "ignore", stdout: "inherit", stderr: "inherit" }
    )
  ).pipe(Effect.flatMap((child) => child.exitStatus), Effect.scoped)
  if (codeOf(status) !== 0) return yield* new Host.Stop({ code: codeOf(status) })
}))

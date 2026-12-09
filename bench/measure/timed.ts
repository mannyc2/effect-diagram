/**
 * The yardstick's timed regions, plain: nothing of the harness runs between their clock reads. firstDraw's and
 * firstBoard's spawns (one untimed warm spawn, one empty, then empty and real spawns in turn, each timed from Bun.spawn
 * to its exit as the parent sees it), and a child process timed from its spawn to its exit with its output (the test
 * script, each ready stage, the dist build).
 */
// pattern-exception: PAT-04 — firstDraw's and firstBoard's spawn loop with its empty-spawn baseline, and the test script, each ready stage and the dist build timed from spawn to exit (bench: measure.ts firstDraw, firstBoard, tests and ready; no harness code inside a measurement)
/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/async-function, effecttsgo/global-json */
import * as fs from "node:fs"
import type { Loose } from "./common.ts"

/** One wall-clock spawn: from Bun.spawn to exit, as the parent sees it. */
const spawnTimed = async (cmd: ReadonlyArray<string>, cwd: string) => {
  const t0 = performance.now()
  const proc = Bun.spawn([...cmd], { cwd, stdout: "ignore", stderr: "pipe" })
  const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()])
  const ms = performance.now() - t0
  return { ms, code, stderr: code === 0 ? "" : stderr }
}

/** firstDraw's or firstBoard's spawns: the real process, the empty one, where the real one writes, and how many. */
export interface FirstSpawns {
  readonly real: ReadonlyArray<string>
  readonly empty: ReadonlyArray<string>
  readonly out: string
  readonly spawns: number
  readonly cwd: string
}

/**
 * What the spawns gave: the warm spawn's failure (what it wrote, or its stderr), or each timed real and empty spawn
 * with what each real one wrote, and what a failed real spawn wrote or said.
 */
export type Spawned =
  | { readonly warmFailed: { readonly result: Loose; readonly stderr: string } }
  | {
    readonly warmFailed: undefined
    readonly realMs: ReadonlyArray<number>
    readonly emptyMs: ReadonlyArray<number>
    readonly inside: ReadonlyArray<Loose>
    readonly failed: Loose
  }

/** firstDraw's and firstBoard's spawns: one untimed warm spawn, an empty one, then `spawns` empty and real in turn. */
export const firstSpawns = async ({ cwd, empty, out, real, spawns }: FirstSpawns): Promise<Spawned> => {
  const read = (stderr: string): Loose =>
    fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { ok: false, error: stderr }
  // One untimed spawn of each warms the OS file cache and Bun's transpiler cache, as a second run of any script has them.
  const warm = await spawnTimed(real, cwd)
  const warmResult = read(warm.stderr)
  if (warm.code !== 0 || warmResult.ok !== true) return { warmFailed: { result: warmResult, stderr: warm.stderr } }
  await spawnTimed(empty, cwd)
  const realMs: Array<number> = []
  const emptyMs: Array<number> = []
  const inside: Array<Loose> = []
  for (let i = 0; i < spawns; i++) {
    const e = await spawnTimed(empty, cwd)
    emptyMs.push(e.ms)
    fs.rmSync(out, { force: true })
    const r = await spawnTimed(real, cwd)
    const got = read(r.stderr)
    if (r.code !== 0 || got.ok !== true) {
      return { warmFailed: undefined, realMs, emptyMs, inside, failed: got.error ?? r.stderr }
    }
    realMs.push(r.ms)
    inside.push(got)
  }
  return { warmFailed: undefined, realMs, emptyMs, inside, failed: undefined }
}

/** A finished timed run: its wall time from spawn to exit, its exit code, and its output. */
export interface Timed {
  readonly ms: number
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** A child process run in `cwd` (with `env` over this process's), timed from its spawn to its exit and output. */
export const runTimed = async (
  cmd: ReadonlyArray<string>,
  options: { readonly cwd: string; readonly env?: Readonly<Record<string, string>> }
): Promise<Timed> => {
  const started = performance.now()
  const proc = Bun.spawn([...cmd], {
    cwd: options.cwd,
    stdout: "pipe",
    stderr: "pipe",
    ...(options.env === undefined ? {} : { env: { ...process.env, ...options.env } })
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  return { ms: performance.now() - started, code, stdout, stderr }
}

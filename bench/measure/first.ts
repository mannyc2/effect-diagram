/**
 * firstDraw and firstBoard: a fresh process's wall time from its start to its first output (the flowchart fixture's
 * SVG, or an interactive board's server-rendered HTML), less an empty process's, per runtime and source. The spawns
 * themselves are timed in measure/timed.ts, plain.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as String from "effect/String"
import * as Json from "../lib/json.ts"
import { median, spread } from "../lib/stats.ts"
import { type Loose, round, tail } from "./common.ts"
import { conditionFlags, runSpec } from "./probes.ts"
import type { Dist, FirstRun, Setup } from "./setup.ts"
import { firstSpawns, runTimed, type Spawned } from "./timed.ts"

type What = "firstDraw" | "firstBoard"

/** The flowchart fixture's Mermaid text (fixtures/types.json). */
const flowchartMermaid = Effect.fn("bench/measure/first/flowchart")(function*(s: Setup) {
  const path = yield* Path.Path
  const types = ((yield* Json.read(path.join(s.fixturesDir, "types.json"))) as Loose).types as ReadonlyArray<
    { name: string; fixture: { mermaid: string } }
  >
  return Option.getOrThrow(Array.findFirst(types, (t) => t.name === "flowchart")).fixture.mermaid
})

/** The config's dist build, run once a run (firstDraw and firstBoard share it); none when the config names none. */
const ensureDist = Effect.fn("bench/measure/first/dist")(function*(s: Setup) {
  const done = yield* Ref.get(s.dist)
  if (Option.isSome(done)) return done.value
  const cmd = s.config.first?.build
  if (cmd === undefined) return undefined
  const ran = yield* Effect.promise(() => runTimed(["sh", "-c", cmd], { cwd: s.scriptsDir }))
  const dist: Dist = {
    ok: ran.code === 0,
    seconds: round(ran.ms / 1000, 2),
    ...(ran.code === 0 ? {} : { tail: tail(ran.stdout + ran.stderr, 20) })
  }
  yield* Ref.set(s.dist, Option.some(dist))
  return dist
})

/** The runtimes and sources to time: the config's (its quick ones on --quick), else bun and node from source. */
const runsOf = (s: Setup): ReadonlyArray<FirstRun> =>
  s.quick
    ? (s.config.first?.quickRuns ?? [{ runtime: "bun", from: "source" }])
    : (s.config.first?.runs ?? [{ runtime: "bun", from: "source" }, { runtime: "node", from: "source" }])

/** A median and spread of spawn times, each rounded to 2 decimals. */
const timesOf = (ms: ReadonlyArray<number>) => ({
  median: round(median(ms), 2),
  ...spread(Array.map(ms, (v) => round(v, 2)))
})

/** A mode's row from its spawns: the warm spawn's failure, a timed spawn's, or the times. */
const rowOf = (label: string, mode: FirstRun, spawns: number, spawned: Spawned) => {
  if (spawned.warmFailed !== undefined) {
    const { result, stderr } = spawned.warmFailed
    return {
      label,
      ...mode,
      status: result.unsupported ? "unsupported" : "failed",
      ...(result.unsupported
        ? { reason: result.reason ?? "the probe has no loader" }
        : { error: String.slice(globalThis.String(result.error ?? stderr), 0, 1500) })
    }
  }
  if (spawned.failed !== undefined) {
    return { label, ...mode, status: "failed", error: String.slice(globalThis.String(spawned.failed), 0, 1500) }
  }
  const { emptyMs, inside, realMs } = spawned
  const inProcess = (key: string) => round(median(Array.map(inside, (x) => x[key])), 2)
  return {
    label,
    ...mode,
    status: "ok",
    spawns,
    netMs: round(median(realMs) - median(emptyMs), 2),
    wallMs: timesOf(realMs),
    emptyMs: timesOf(emptyMs),
    inProcessMs: {
      sinceOrigin: inProcess("sinceOriginMs"),
      probeImport: inProcess("probeMs"),
      libraryImport: inProcess("importMs"),
      operation: inProcess("opMs")
    },
    outputBytes: inside[0]?.bytes ?? null
  }
}

/** One runtime and source: the build it needs, then lib/first.ts spawned against lib/empty.ts. */
const modeRow = Effect.fn("bench/measure/first/mode")(
  function*(s: Setup, what: What, mermaid: string, spawns: number, mode: FirstRun) {
    const label = `${mode.runtime}, ${mode.from}${
      mode.flags !== undefined && mode.flags.length > 0 ? ` (${Array.join(mode.flags, " ")})` : ""
    }`
    if (mode.from === "dist") {
      const build = yield* ensureDist(s)
      if (build === undefined) return { label, ...mode, status: "skipped", reason: "the config names no build command" }
      if (!build.ok) return { label, ...mode, status: "failed", reason: "the build failed", tail: build.tail }
    }
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const bin = mode.runtime === "bun" ? process.execPath : "node"
    const flags = [...conditionFlags(s, mode.from), ...(mode.flags ?? [])]
    const out = path.join(s.tmp, `first-${what}-${mode.runtime}-${mode.from}.json`)
    const specFile = path.join(s.tmp, `first-${what}-${mode.runtime}-${mode.from}-spec.json`)
    yield* fs.writeFileString(
      specFile,
      yield* Json.line({ what, probe: s.probeFile, run: runSpec(s, mode.runtime, mode.from), mermaid, out })
    )
    const spawned = yield* Effect.promise(() =>
      firstSpawns({
        real: [bin, ...flags, path.join(s.here, "lib/first.ts"), specFile],
        empty: [bin, ...flags, path.join(s.here, "lib/empty.ts")],
        out,
        spawns,
        cwd: s.packageDir
      })
    )
    return rowOf(label, mode, spawns, spawned)
  }
)

export const measureFirst = Effect.fn("bench/measure/first")(function*(s: Setup, what: What) {
  if (s.probeFile === undefined) return { status: "unsupported", reason: "no probe given" }
  const spawns = s.quick ? 3 : (s.config.first?.spawns ?? 10)
  const mermaid = yield* flowchartMermaid(s)
  const modes = yield* Effect.forEach(runsOf(s), (mode) => modeRow(s, what, mermaid, spawns, mode), {
    concurrency: 1
  })
  return {
    status: Array.every(modes, (m) => m.status === "unsupported") ? "unsupported" : "ok",
    method: `wall time of a fresh process (${
      what === "firstDraw"
        ? "start to the flowchart fixture's first SVG string"
        : "start to the first server-rendered HTML of an interactive Effect UI board of the flowchart fixture"
    }), median of ${spawns} spawns after one untimed warm spawn, minus the median of as many empty spawns (the same runtime and flags on an empty script), interleaved empty/real. Spawned by Bun.spawn from measure.ts, cwd the package; in-process times are performance.now() at each point (ms since the process's time origin).`,
    fixture: "fixtures/types.json flowchart (flowchart-docs.json#6)",
    build: Option.getOrNull(yield* Ref.get(s.dist)),
    modes
  }
})

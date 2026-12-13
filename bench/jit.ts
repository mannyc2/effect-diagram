/**
 * Effect's Schema JIT against its interpreter, on the documented Mermaid corpus (specs/07 §2.5): whether
 * `effect/schema/SchemaJITCompiler/enable` makes the library's checks faster enough to switch on in the command.
 *
 *   bun bench/jit.ts [--rounds 7] [--warm 3] [--runs 9] [--out <file.json>]
 *
 * Each round runs lib/jit-arm.ts twice, once per arm, each in a fresh process (`plain`: the interpreter; `jit`: the
 * enable import first), the order flipped every round so a drift in the machine's load falls on both arms alike. An arm
 * times the library's load, one document's first read (the command's case) and the corpus's first read (cold), then
 * the median of `runs` passes after `warm` over every model, for Mermaid.read, Data.check, Data.salvage and
 * Patch.apply (warm). This prints each row's median over the rounds, per arm, the change, and the noise: the wider
 * interquartile spread of the two arms' rounds, as a share of its median.
 *
 * The verdict (specs/07 §2.5): adopt when the corpus's warm throughput (check, salvage and apply together) is at least
 * 15% higher with the JIT and the gain is larger than its noise, every answer is the same in both arms, and no row is
 * slower with the JIT by more than its noise. Rows slower by over 5% but inside their noise are listed as well.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as os from "node:os"
import { flag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import * as Json from "./lib/json.ts"
import * as Proc from "./lib/proc.ts"
import { median, spread } from "./lib/stats.ts"
import { ROOT, SOURCE } from "./lib/workspace.ts"

const ARMS = ["plain", "jit"] as const
type Arm = (typeof ARMS)[number]
/** The ops each arm times warm, the first three being the corpus throughput the verdict reads. */
const THROUGHPUT = ["check", "salvage", "apply"] as const
const OPS = [...THROUGHPUT, "read"] as const
/** The verdict's row: one pass of check, salvage and apply, summed in each process before the rounds' median. */
const THROUGHPUT_ROW = "warm: check + salvage + apply"

const number = (name: string, fallback: number): number =>
  Option.getOrElse(Option.flatMap(Option.fromUndefinedOr(flag(name)), Number.parse), () => fallback)
const rounds = number("--rounds", 7)
const warm = number("--warm", 3)
const runs = number("--runs", 9)
const out = flag("--out")

const Op = Schema.Struct({ firstMs: Schema.Finite, medianMs: Schema.Finite, digest: Schema.String })
const Run = Schema.Struct({
  arm: Schema.Literals(ARMS),
  texts: Schema.Finite,
  entries: Schema.Finite,
  loadedMs: Schema.Finite,
  firstDocMs: Schema.Finite,
  firstReadMs: Schema.Finite,
  readyMs: Schema.Finite,
  ops: Schema.Record(Schema.String, Op)
})
const decodeRun = Schema.decodeUnknownEffect(Schema.fromJsonString(Run))

/** One arm in a fresh process: what it printed, and its wall time from spawn to exit. */
const once = Effect.fnUntraced(function*(arm: Arm) {
  const [took, ran] = yield* Effect.timed(
    Proc.run([process.execPath, `--conditions=${SOURCE}`, "bench/lib/jit-arm.ts", arm, `${warm}`, `${runs}`], {
      cwd: ROOT
    })
  )
  if (ran.code !== 0) return yield* Effect.die(new Error(`jit-arm.ts ${arm} exited ${ran.code}: ${ran.stderr}`))
  const run = yield* decodeRun(String.trim(ran.stdout))
  return { ...run, wallMs: Duration.toMillis(took) }
})

/** The rows: a name, and how to read its figure from one arm's run. */
const ROWS: ReadonlyArray<readonly [string, (run: Effect.Success<ReturnType<typeof once>>) => number]> = [
  ["cold: process, spawn to exit", (r) => r.wallMs],
  ["cold: library loaded", (r) => r.loadedMs],
  ["cold: one document, the first read", (r) => r.firstDocMs],
  ["cold: corpus's first read (after it)", (r) => r.firstReadMs],
  ["cold: loaded and first read", (r) => r.readyMs],
  ...Array.map(
    OPS,
    (op) => [`warm: ${op}`, (r: Effect.Success<ReturnType<typeof once>>) => r.ops[op]?.medianMs ?? NaN] as const
  ),
  [THROUGHPUT_ROW, (r) => Number.sumAll(Array.map(THROUGHPUT, (op) => r.ops[op]?.medianMs ?? NaN))]
]

const pct = (x: number): string => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`

Host.main(Effect.gen(function*() {
  const load = os.loadavg()
  const results: Record<Arm, Array<Effect.Success<ReturnType<typeof once>>>> = { plain: [], jit: [] }
  for (let round = 0; round < rounds; round++) {
    const order: ReadonlyArray<Arm> = round % 2 === 0 ? ARMS : Array.reverse(ARMS)
    for (const arm of order) results[arm].push(yield* once(arm))
  }
  const loadAfter = os.loadavg()
  const rows = Array.map(ROWS, ([name, read]) => {
    const [plain, jit] = [Array.map(results.plain, read), Array.map(results.jit, read)]
    const [p, j] = [median(plain), median(jit)]
    /** An arm's interquartile spread over its rounds, as a share of its median. */
    const noise = (values: ReadonlyArray<number>, mid: number): number => {
      const { p25, p75 } = spread(values)
      return (p75 - p25) / mid
    }
    return { name, plainMs: p, jitMs: j, change: (j - p) / p, noise: Math.max(noise(plain, p), noise(jit, j)) }
  })
  const digests = Record.fromEntries(Array.map(OPS, (op) => [
    op,
    Array.dedupe(
      Array.flatMap(
        [...results.plain, ...results.jit],
        (r) => Option.toArray(Option.fromUndefinedOr(r.ops[op]?.digest))
      )
    )
  ]))
  const same = Array.every(Record.values(digests), (each) => each.length === 1)
  const throughput = Option.getOrThrow(Array.findFirst(rows, (row) => row.name === THROUGHPUT_ROW))
  const gain = throughput.plainMs / throughput.jitMs - 1
  // The gain counts only when the JIT's arm is faster by more than the spread of either arm's rounds.
  const clear = -throughput.change > throughput.noise
  const slower = Array.filter(rows, (row) => row.change > Math.max(row.noise, 0.05))
  const maybe = Array.filter(rows, (row) => row.change > 0.05 && row.change <= row.noise)
  const adopt = gain >= 0.15 && clear && same && slower.length === 0

  yield* Console.log(`Schema JIT A/B: ${rounds} rounds per arm, interleaved; ${warm} warm and ${runs} timed passes`)
  yield* Console.log(
    `corpus: ${results.plain[0]?.texts ?? 0} texts, ${results.plain[0]?.entries ?? 0} models; load average ${
      Array.join(Array.map(load, (x) => x.toFixed(1)), " ")
    } before, ${Array.join(Array.map(loadAfter, (x) => x.toFixed(1)), " ")} after\n`
  )
  yield* Console.log("| row | interpreter (ms) | JIT (ms) | change | noise |")
  yield* Console.log("| --- | ---: | ---: | ---: | ---: |")
  for (const row of rows) {
    yield* Console.log(
      `| ${row.name} | ${row.plainMs.toFixed(2)} | ${row.jitMs.toFixed(2)} | ${pct(row.change)} | ${
        (row.noise * 100).toFixed(0)
      }% |`
    )
  }
  const names = (each: ReadonlyArray<{ readonly name: string }>): string =>
    each.length === 0 ? "none" : Array.join(Array.map(each, (row) => row.name), ", ")
  yield* Console.log(
    `\nwarm throughput (check + salvage + apply): ${pct(gain)} with the JIT, ${
      clear ? "clear of" : "inside"
    } the noise (${(throughput.noise * 100).toFixed(0)}%); answers ${
      same ? "identical in both arms" : "DIFFER between arms"
    }; slower beyond noise: ${names(slower)}; slower by over 5% but inside the noise: ${names(maybe)}`
  )
  yield* Console.log(`verdict: ${adopt ? "adopt" : "keep the interpreter"}`)
  if (out !== undefined) {
    yield* Json.write(out, { rounds, warm, runs, load, loadAfter, rows, digests, gain, clear, same, adopt, results })
  }
}))

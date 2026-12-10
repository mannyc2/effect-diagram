/**
 * One key press with nothing held, on a board of the yardstick's chain (bench/behind.ts's model), through
 * `TestSession`: from the input to the board settled, each round on a fresh board.
 *
 *   bun --conditions=@effect-diagram/source bench/press.ts <nodes> [rounds]
 *
 * The cases: ArrowDown with nothing selected (on a layered chain no node moves, so the walk passes every node to the
 * first line), ArrowDown with a line selected, ArrowUp with nothing selected, End with a line selected.
 */
// First: it stops the script, before any module of the library runs, without the source condition.
import "./lib/source.ts"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { loadavg } from "node:os"
import { TestSession } from "../packages/effect-diagram/src/testing/index.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import { Flowchart } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import type { Model_ } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import * as Host from "./lib/host.ts"
import { spread, upperMedian } from "./lib/stats.ts"
import { modelOf } from "./probes/drag-algebra.ts"

const nodes = Number(process.argv[2] ?? 100)
const rounds = Number(process.argv[3] ?? 5)
const model: Model_ = modelOf(undefined, nodes, "chain")
const cases: ReadonlyArray<readonly [string, ReadonlyArray<TestSession.Key>, TestSession.Key]> = [
  ["ArrowDown, nothing selected", [], "ArrowDown"],
  ["ArrowDown, a line selected", ["ArrowDown"], "ArrowDown"],
  ["ArrowUp, nothing selected", [], "ArrowUp"],
  ["End, a line selected", ["ArrowDown"], "End"]
]
const press = (before: ReadonlyArray<TestSession.Key>, key: TestSession.Key) =>
  Effect.gen(function*() {
    const s = yield* TestSession.make(Flowchart)(model)
    for (const k of before) yield* s.key(k)
    // pattern-exception: PAT-04 — the key press, from the input to the board settled, alone between the clock reads (bench: press.ts, each case's rounds; no harness code inside a measurement)
    const began = performance.now()
    yield* s.key(key)
    const ms = performance.now() - began
    return { ms, selected: Array.join((yield* s.state).selection, ",") }
  }).pipe(Effect.scoped, Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))

const load = () => Array.join(Array.map(loadavg(), (l) => l.toFixed(2)), " ")

Host.main(Effect.gen(function*() {
  yield* Console.log(`a chain of ${nodes} nodes, ${rounds} rounds, each on a fresh board; load ${load()}`)
  for (const [name, before, key] of cases) {
    const ms: Array<number> = []
    let selected = ""
    for (let r = 0; r < rounds; r++) {
      const out = yield* press(before, key)
      ms.push(out.ms)
      selected = out.selected
    }
    const { min, max } = spread(ms)
    yield* Console.log(
      `  ${String.padEnd(name, 28)} median ${(upperMedian(ms) || 0).toFixed(2)} ms, least ${min.toFixed(2)}, most ${
        max.toFixed(2)
      }; selects ${selected}`
    )
  }
  yield* Console.log(`load ${load()}`)
}))

/**
 * One key press with nothing held, on a board of the yardstick's chain (bench/behind.ts's model), through
 * `TestSession`: from the input to the board settled, each round on a fresh board.
 *
 *   bun bench/press.ts <nodes> [rounds]
 *
 * The cases: ArrowDown with nothing selected (on a layered chain no node moves, so the walk passes every node to the
 * first line), ArrowDown with a line selected, ArrowUp with nothing selected, End with a line selected.
 */
import * as Effect from "effect/Effect"
import { loadavg } from "node:os"
import { TestSession } from "../packages/effect-diagram/src/testing/index.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import { Flowchart } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import type { Model_ } from "../packages/effect-diagram/src/types/flowchart/index.ts"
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
    const began = performance.now()
    yield* s.key(key)
    const ms = performance.now() - began
    return { ms, selected: (yield* s.state).selection.join(",") }
  }).pipe(Effect.scoped, Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))

const load = () => loadavg().map((l) => l.toFixed(2)).join(" ")
console.log(`a chain of ${nodes} nodes, ${rounds} rounds, each on a fresh board; load ${load()}`)
for (const [name, before, key] of cases) {
  const ms: Array<number> = []
  let selected = ""
  for (let r = 0; r < rounds; r++) {
    const out = await Effect.runPromise(press(before, key))
    ms.push(out.ms)
    selected = out.selected
  }
  const sorted = [...ms].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0
  console.log(
    `  ${name.padEnd(28)} median ${median.toFixed(2)} ms, least ${sorted[0]?.toFixed(2)}, most ${
      sorted[sorted.length - 1]?.toFixed(2)
    }; selects ${selected}`
  )
}
console.log(`load ${load()}`)

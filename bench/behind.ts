/**
 * What runs behind the pointer (BUDGETS `drag.behind`), which bench/measure.ts's drag rows do not see: s5's
 * spike/background.ts, on the step's engine.
 *
 *   bun --conditions=@effect-diagram/source bench/behind.ts <nodes> [chain|nested] [node|line]
 *
 * - draw: one state's render (Diagram.draw with the scene on screen as `previous`), p50 and max over every state;
 * - ready (`nearReadyMs`, `allReadyMs`): with the pointer still where it pressed, the render work spent until the 8
 *   states whose rendered targets are nearest the pointer are drawn, in the engine's own order (nearest by guess,
 *   adopted targets after), and until all are; the engine's fiber does exactly this work, in slices. `near8Tied`:
 *   until any 8 are drawn within 8 px of the 8th nearest's distance (`within8` states are), which the pointer
 *   cannot tell apart. `readyRenders` counts the renders until each, which the machine's load does not change;
 * - stretch (`stretchMs`): the real engine (`Drag.start`, run by Effect.runPromise) drawing every state while a
 *   setTimeout ticker runs: the longest and the 99th-percentile gap between ticks, what a frame would wait. It runs
 *   first, after a full collection, so the other measures' garbage is not collected inside it;
 * - held (`heldKB`): what one drag holds once every state is drawn, between two full collections, before the
 *   measures that keep every render.
 */
// First: it stops the script, before any module of the library runs, without the source condition.
import "./lib/source.ts"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as String from "effect/String"
import * as Engine from "../packages/drag/src/internal/dragV1/engine.ts"
import * as Land from "../packages/drag/src/internal/dragV1/land.ts"
import * as Match from "../packages/drag/src/internal/dragV1/match.ts"
import * as Memory from "../packages/drag/src/internal/dragV1/memory.ts"
import * as Diagram from "../packages/effect-diagram/src/Diagram.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import { Flowchart } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import type { Model_ } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import * as Json from "./lib/json.ts"
import { modelOf } from "./probes/drag-algebra.ts"

const nodes = globalThis.Number(process.argv[2] ?? 100)
const kind = process.argv[3] ?? "chain"
const which = process.argv[4] ?? "node"
const provide = <A, E>(e: Effect.Effect<A, E, Text.TextMetrics>) =>
  Effect.provideService(e, Text.TextMetrics, Text.metricsBuiltin)
const run = <A, E>(e: Effect.Effect<A, E, Text.TextMetrics>): A => Effect.runSync(provide(e))
const model: Model_ = modelOf(undefined, nodes, kind)
const scene = run(Diagram.draw(Flowchart, model)).scene
const at41 = Math.floor(nodes * 0.41)
const key = which === "node" ? `nodes/n${at41}` : `edges/n${at41 - 1}->n${at41}`
const leafTarget = <M>(l: Memory.Leaf<M>) => (l.geom._tag === "Point" ? l.geom.target : undefined)
const at = Memory.grabIn(scene, key, which === "node" ? Memory.CENTER_GRAB : { _tag: "End", end: "to" })
if (at === undefined) throw new Error(`no mark for ${key}`)
const pct = (xs: ReadonlyArray<number>, f: number) => {
  const sorted = Array.sort(xs, Number.Order)
  return sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] ?? NaN
}
const distance = <M>(l: Memory.Leaf<M>) => Memory.hyp(leafTarget(l) ?? at, at)
const draw = (next: Model_) => run(Diagram.draw(Flowchart, next, { previous: scene, width: scene.fit.given })).scene
const fresh = () => {
  const grab = Memory.grabOf(scene, key, at)
  const root = Engine.specFor(Diagram.dragTargetV1(Flowchart), undefined, grab)(model, scene, key)
  return Match.press({
    model,
    scene,
    part: key,
    at,
    root,
    check: Engine.checkOf(Diagram.dragTargetV1(Flowchart)),
    grab
  })
}

// The real engine with a ticker: the longest wait a frame would see while every state is drawn.
// pattern-exception: PAT-04 — the ticker and the engine run between the stretch's clock reads (bench: behind.ts stretchMs; no harness code inside a measurement)
const ticker = () => {
  const gaps: Array<number> = []
  let last = performance.now()
  let ticking = true
  const tick = () => {
    const now = performance.now()
    gaps.push(now - last)
    last = now
    // The ticker is the stretch's instrument: a bare timer, so that only the engine runs between two ticks.
    // oxlint-disable-next-line effecttsgo/global-timers
    if (ticking) setTimeout(tick, 0)
  }
  const stop = () => {
    ticking = false
  }
  return { gaps, tick, stop }
}
const ticks = ticker()
const [collection, ...path] = String.split(key, "/")
const part = { collection, id: Array.join(path, "/") }
const engine = Effect.scoped(Effect.gen(function*() {
  const session = yield* Engine.start(Diagram.dragTargetV1(Flowchart), model, scene, part, at)
  const began = performance.now()
  while (!session.idle() && performance.now() - began < 120_000) yield* Effect.sleep(5)
  return performance.now() - began
}))
Bun.gc(true)
// oxlint-disable-next-line effecttsgo/global-timers
setTimeout(ticks.tick, 0)
const wall = await Effect.runPromise(provide(engine))
ticks.stop()
const g = ticks.gaps.slice(1)

// The heap one drag holds with every state drawn.
// pattern-exception: PAT-04 — one drag's states landed between two full collections (bench: behind.ts heldKB; no harness code inside a measurement)
Bun.gc(true)
const before = process.memoryUsage().heapUsed
const held = fresh()
for (let job = Land.next(held); job !== undefined && "leaf" in job; job = Land.next(held)) {
  const next = Land.nextModel(held, job.leaf)
  Land.land(held, job.leaf, next === undefined ? undefined : draw(next))
}
Bun.gc(true)
const heldKB = (process.memoryUsage().heapUsed - before) / 1000

// Every state's render once, timed; its rendered target.
// pattern-exception: PAT-04 — each state's render alone between its clock reads (bench: behind.ts drawMs and readyMs; no harness code inside a measurement)
const truth = fresh()
const draws: Array<number> = []
const cost = new Map<string, number>()
const scenes = new Map<string, ReturnType<typeof draw>>()
for (const leaf of truth.list) {
  if (leaf.choice.patch.length === 0) continue
  const next = Land.nextModel(truth, leaf)
  if (next === undefined) continue
  const t = performance.now()
  const s = draw(next)
  const ms = performance.now() - t
  draws.push(ms)
  cost.set(leaf.key, ms)
  scenes.set(leaf.key, s)
  Land.land(truth, leaf, s)
}
const ranked = Array.sort(
  Array.filter(truth.list, (l) => leafTarget(l) !== undefined && l.choice.patch.length > 0),
  Order.mapInput(Number.Order, (l: Memory.Leaf<Model_>) => distance(l))
)
const near = Array.map(Array.take(ranked, 8), (l) => l.key)
const targets = new Map(Array.map(ranked, (l) => [l.key, leafTarget(l)] as const))
const tie = Memory.hyp(
  (ranked[Math.min(7, ranked.length - 1)] && leafTarget(ranked[Math.min(7, ranked.length - 1)]!)) ?? at,
  at
)
// The engine's order with the pointer still: render work until the 8 nearest are in, and until all are.
const readiness = () => {
  const m = fresh()
  let tied = 0
  let tiedDone = ranked.length === 0 ? 0 : NaN
  let tiedRenders = ranked.length === 0 ? 0 : NaN
  let spent = 0
  let renders = 0
  let nearDone = near.length === 0 ? 0 : NaN
  let nearRenders = near.length === 0 ? 0 : NaN
  const want = new Set(near)
  for (let job = Land.next(m); job !== undefined && "leaf" in job; job = Land.next(m)) {
    const leaf = job.leaf
    spent += cost.get(leaf.key) ?? 0
    renders++
    Land.land(m, leaf, Land.nextModel(m, leaf) === undefined ? undefined : scenes.get(leaf.key) ?? scene)
    want.delete(leaf.key)
    if (want.size === 0 && globalThis.Number.isNaN(nearDone)) [nearDone, nearRenders] = [spent, renders]
    // Ties: any 8 drawn as near as the 8th nearest (within 8 px of it), which the pointer cannot tell apart.
    const tl = truth.leaves.get(leaf.key)
    const d = Memory.hyp((tl ? leafTarget(tl) : undefined) ?? targets.get(leaf.key) ?? at, at)
    if (d <= tie + 8 && ++tied === 8) [tiedDone, tiedRenders] = [spent, renders]
  }
  return { spent, renders, nearDone, nearRenders, tiedDone, tiedRenders }
}
const { nearDone, nearRenders, renders, spent, tiedDone, tiedRenders } = readiness()
scenes.clear()

await Effect.runPromise(Effect.flatMap(
  Json.line({
    nodes,
    kind,
    part: key,
    states: truth.list.length,
    marks: scene.marks.length,
    drawMs: {
      p50: +pct(draws, 0.5).toFixed(3),
      max: +Math.max(0, ...draws).toFixed(3),
      sum: +Number.sumAll(draws).toFixed(1)
    },
    readyMs: { near8: +nearDone.toFixed(1), near8Tied: +tiedDone.toFixed(1), all: +spent.toFixed(1) },
    // The same in renders, which the machine's load does not change.
    readyRenders: { near8: nearRenders, near8Tied: tiedRenders, all: renders },
    within8: Array.filter(ranked, (l) => distance(l) <= tie + 8).length,
    engineWallMs: +wall.toFixed(1),
    stretchMs: { max: +Math.max(0, ...g).toFixed(2), p99: +pct(g, 0.99).toFixed(2), ticks: g.length },
    heldKB: +heldKB.toFixed(0),
    heldStates: held.list.length
  }),
  (line) => Console.log(line)
))

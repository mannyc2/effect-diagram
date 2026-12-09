/**
 * What runs behind the pointer (BUDGETS `drag.behind`), which bench/measure.ts's drag rows do not see: s5's
 * spike/background.ts, on the step's engine.
 *
 *   bun bench/behind.ts <nodes> [chain|nested] [node|line]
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
import * as Effect from "effect/Effect"
import * as Diagram from "../packages/effect-diagram/src/Diagram.ts"
import * as Engine from "../packages/effect-diagram/src/internal/drag/engine.ts"
import * as Land from "../packages/effect-diagram/src/internal/drag/land.ts"
import * as Match from "../packages/effect-diagram/src/internal/drag/match.ts"
import * as Memory from "../packages/effect-diagram/src/internal/drag/memory.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import { Flowchart } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import type { Model_ } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import { modelOf } from "./probes/drag-algebra.ts"

const nodes = Number(process.argv[2] ?? 100)
const kind = process.argv[3] ?? "chain"
const which = process.argv[4] ?? "node"
const provide = <A, E>(e: Effect.Effect<A, E, Text.TextMetrics>) =>
  Effect.provideService(e, Text.TextMetrics, Text.metricsBuiltin)
const run = <A>(e: Effect.Effect<A, never, Text.TextMetrics>): A => Effect.runSync(provide(e))
const model: Model_ = modelOf(undefined, nodes, kind)
const scene = run(Diagram.draw(Flowchart)(model)).scene
const at41 = Math.floor(nodes * 0.41)
const key = which === "node" ? `nodes/n${at41}` : `edges/n${at41 - 1}->n${at41}`
const leafTarget = <M>(l: Memory.Leaf<M>) => (l.geom._tag === "Point" ? l.geom.target : undefined)
const at = Memory.grabIn(scene, key, which === "node" ? Memory.CENTER_GRAB : { _tag: "End", end: "to" })
if (at === undefined) throw new Error(`no mark for ${key}`)
const pct = (xs: Array<number>, f: number) => {
  xs.sort((a, b) => a - b)
  return xs[Math.min(xs.length - 1, Math.floor(f * xs.length))] ?? NaN
}
const draw = (next: Model_) => run(Diagram.draw(Flowchart)(next, { previous: scene, width: scene.fit.given })).scene
const fresh = () => {
  const grab = Memory.grabOf(scene, key, at)
  const root = Engine.specFor(Flowchart, undefined, grab)(model, scene, key)
  return Match.press({ model, scene, part: key, at, root, check: Engine.checkOf(Diagram.draggable(Flowchart)), grab })
}

// The real engine with a ticker: the longest wait a frame would see while every state is drawn.
const gaps: Array<number> = []
let last = performance.now()
let ticking = true
const tick = () => {
  const now = performance.now()
  gaps.push(now - last)
  last = now
  if (ticking) setTimeout(tick, 0)
}
const part = { collection: key.slice(0, key.indexOf("/")), id: key.slice(key.indexOf("/") + 1) }
const engine = Effect.scoped(Effect.gen(function*() {
  const session = yield* Engine.start(Diagram.draggable(Flowchart), model, scene, part, at)
  const began = performance.now()
  while (!session.idle() && performance.now() - began < 120_000) yield* Effect.sleep(5)
  return performance.now() - began
}))
Bun.gc(true)
setTimeout(tick, 0)
const wall = await Effect.runPromise(provide(engine))
ticking = false
const g = gaps.slice(1)

// The heap one drag holds with every state drawn.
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
const ranked = truth.list.filter((l) => leafTarget(l) !== undefined && l.choice.patch.length > 0)
  .sort((a, b) => Memory.hyp(leafTarget(a) ?? at, at) - Memory.hyp(leafTarget(b) ?? at, at))
const near = ranked.slice(0, 8).map((l) => l.key)
const targets = new Map(ranked.map((l) => [l.key, leafTarget(l)]))
const tie = Memory.hyp(
  (ranked[Math.min(7, ranked.length - 1)] && leafTarget(ranked[Math.min(7, ranked.length - 1)]!)) ?? at,
  at
)
let tied = 0
let tiedDone = ranked.length === 0 ? 0 : NaN
let tiedRenders = ranked.length === 0 ? 0 : NaN

// The engine's order with the pointer still: render work until the 8 nearest are in, and until all are.
const m = fresh()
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
  if (want.size === 0 && Number.isNaN(nearDone)) [nearDone, nearRenders] = [spent, renders]
  // Ties: any 8 drawn as near as the 8th nearest (within 8 px of it), which the pointer cannot tell apart.
  const tl = truth.leaves.get(leaf.key)
  const d = Memory.hyp((tl ? leafTarget(tl) : undefined) ?? targets.get(leaf.key) ?? at, at)
  if (d <= tie + 8 && ++tied === 8) [tiedDone, tiedRenders] = [spent, renders]
}
scenes.clear()

console.log(JSON.stringify({
  nodes,
  kind,
  part: key,
  states: truth.list.length,
  marks: scene.marks.length,
  drawMs: {
    p50: +pct(draws, 0.5).toFixed(3),
    max: +Math.max(0, ...draws).toFixed(3),
    sum: +draws.reduce((a, b) => a + b, 0).toFixed(1)
  },
  readyMs: { near8: +nearDone.toFixed(1), near8Tied: +tiedDone.toFixed(1), all: +spent.toFixed(1) },
  // The same in renders, which the machine's load does not change.
  readyRenders: { near8: nearRenders, near8Tied: tiedRenders, all: renders },
  within8: ranked.filter((l) => Memory.hyp(leafTarget(l) ?? at, at) <= tie + 8).length,
  engineWallMs: +wall.toFixed(1),
  stretchMs: { max: +Math.max(0, ...g).toFixed(2), p99: +pct(g, 0.99).toFixed(2), ticks: g.length },
  heldKB: +heldKB.toFixed(0),
  heldStates: held.list.length
}))

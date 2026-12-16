/** TestMotion on real types: the bars-to-pie morph (step 8e), a flowchart's edit, a sequence on a live timeline. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { TestMotion } from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import type { Flowchart as FlowchartModel } from "effect-diagram/types/flowchart/model"
import { Pie } from "effect-diagram/types/pie"
import { Sequence } from "effect-diagram/types/sequence"
import type { Model_ as SequenceModel } from "effect-diagram/types/sequence"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import { XyChart } from "effect-diagram/types/xychart"
import type { Model_ as XyChartModel } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

const read = <M>(codec: Mermaid.Codec<M>, text: string): M => {
  const r = Mermaid.read([codec])(text)
  if (Result.isFailure(r)) throw new Error("does not read")
  return r.success.model as M
}
const draw = <M, E>(diagram: Diagram.Diagram<M, E>, model: M) =>
  Effect.map(Diagram.draw(diagram, model, { width: 600 }), (drawn) => drawn.scene)
const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  effect.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

/** A mark's box as drawn. */
const box = (scene: Scene.Scene, id: string): Scene.Box => {
  const mark = Option.getOrUndefined(Scene.find(scene, id))
  if (mark === undefined) throw new Error(`no mark ${id}`)
  return Scene.bounds([mark])
}
/** The box spanning two boxes, and the box halfway between them. */
const hull = (a: Scene.Box, b: Scene.Box): Scene.Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y
  }
}
const halfway = (a: Scene.Box, b: Scene.Box): Scene.Box => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  width: (a.width + b.width) / 2,
  height: (a.height + b.height) / 2
})

describe("TestMotion", () => {
  const chart: XyChartModel = {
    series: [{ kind: "bar" }],
    rows: [{ label: "a", values: [1] }, { label: "b", values: [2] }, { label: "c", values: [3] }]
  }

  it.effect("halfway through the bars-to-pie morph, each bar is on its way to its slice", () =>
    run(Effect.gen(function*() {
      const bars = yield* draw(XyChart, chart)
      const pie = yield* draw(Pie, {
        slices: Array.map(chart.rows, (r) => ({ label: r.label, value: r.values[0] ?? 0 }))
      })
      const timeline = Motion.timeline([
        { _tag: "Show", scene: bars },
        { _tag: "Show", scene: pie, transition: { duration: 600 } }
      ])
      const motion = yield* TestMotion.make(timeline)
      expect(Testing.geometry(yield* motion.scene, "rows/a.#0", { inside: box(bars, "rows/a.#0") }).ok).toBe(true)

      // 300 ms is the 18th frame at 60 fps, shown exactly: the bar, now the slice's outline, has left the bar's
      // place and not reached the slice's; it lies in the box between them (ease-in-out is halfway at the middle).
      const mid = yield* motion.advance(300)
      expect(mid).toEqual(timeline.at(300))
      for (const row of ["a", "b", "c"]) {
        const from = box(bars, `rows/${row}.#0`)
        const to = box(pie, `slices/${row}`)
        expect(Testing.geometry(mid, `slices/${row}`, { inside: hull(from, to) }).ok).toBe(true)
        expect(Testing.geometry(mid, `slices/${row}`, { inside: halfway(from, to) }, 1).ok).toBe(true)
        expect(Testing.geometry(mid, `slices/${row}`, { inside: from }).message).toMatch(/px outside/)
        expect(Testing.geometry(mid, `slices/${row}`, { inside: to }).message).toMatch(/px outside/)
      }
      // Mid-way the shapes cross, as a morph's do; once settled the slices touch and no more.
      expect(Testing.geometry(mid, "slices/a", { apart: ["slices/b"] }).message).toMatch(
        /^slices\/a overlaps slices\/b by [\d.]+ px$/
      )

      const end = yield* motion.advance(300)
      expect(yield* motion.done).toBe(true)
      expect(end).toBe(pie)
      expect(Testing.geometry(end, "slices/a", { inside: box(pie, "slices/a") }).ok).toBe(true)
      expect(Testing.geometry(end, "slices/a", { apart: ["slices/b", "slices/c"] }).ok).toBe(true)
      expect(yield* motion.frames).toHaveLength(37)
    })))

  it.effect("a flowchart's edit, played as a transition: a node that moves is halfway at half the time", () =>
    run(Effect.gen(function*() {
      const flow = read(
        flowchart as Mermaid.Codec<FlowchartModel>,
        "flowchart TD\n  a[Start] --> b[Check]\n  b --> c[Done]"
      )
      const before = yield* draw(Flowchart, flow)
      const after = yield* draw(Flowchart, {
        ...flow,
        nodes: [{ id: "z", label: "First of all" }, ...flow.nodes],
        edges: [{ from: "z", to: "a" }, ...flow.edges]
      })
      const motion = yield* TestMotion.make(Transition.between(before, after, { duration: 200, curve: "linear" }))
      const from = box(before, "nodes/c")
      const to = box(after, "nodes/c")
      expect(from.y).toBeLessThan(to.y)
      const mid = yield* motion.advance(100)
      expect(Testing.geometry(mid, "nodes/c", { inside: halfway(from, to) }).ok).toBe(true)
      expect(Testing.geometry(mid, "nodes/c#label", { inside: "nodes/c" }).ok).toBe(true)
      expect(Testing.geometry(mid, "edges/b->c#head0", { near: "nodes/c" }).ok).toBe(true)
      expect(yield* motion.done).toBe(false)
      expect(yield* motion.advance(100)).toBe(after)
      expect(yield* motion.done).toBe(true)
    })))

  it.effect("a sequence on a player: a message moves down for a note put before it, then settles", () =>
    run(Effect.gen(function*() {
      const talk = (note: string) =>
        read(
          sequence as Mermaid.Codec<SequenceModel>,
          `sequenceDiagram\n${note}  Alice->>Bob: Hi\n  Bob-->>Alice: Hello`
        )
      const before = yield* draw(Sequence, talk(""))
      const after = yield* draw(Sequence, talk("  Note over Alice: first\n"))
      const scope = yield* Scope.make()
      const player = yield* Motion.player(Motion.show(before)).pipe(Scope.provide(scope))
      const motion = yield* TestMotion.make(player.frames)
      expect(yield* motion.scene).toBe(before)
      yield* player.append(Motion.show(after, { transition: { duration: 200 } }))
      const from = box(before, "steps/Bob->Alice")
      const to = box(after, "steps/Bob->Alice")
      const mid = yield* motion.advance(100)
      expect(Testing.geometry(mid, "steps/Bob->Alice", { inside: hull(from, to) }).ok).toBe(true)
      expect(Testing.geometry(mid, "steps/Bob->Alice", { inside: from }).ok).toBe(false)
      expect(Testing.geometry(mid, "steps/Bob->Alice", { inside: to }).ok).toBe(false)
      expect(Testing.geometry(yield* motion.advance(200), "steps/Bob->Alice", { inside: to }).ok).toBe(true)
      yield* Scope.close(scope, Exit.void)
      expect(yield* motion.done).toBe(true)
    })))

  it.effect("plays any stream of scenes; a frame not yet shown is a defect, not a guess", () =>
    run(Effect.gen(function*() {
      const later = Stream.fromEffect(Effect.as(Effect.sleep(50), Scene.empty(10, 10)))
      const motion = yield* TestMotion.make(later)
      expect(yield* motion.frames).toEqual([])
      expect(yield* Effect.exit(motion.scene)).toMatchObject({ _tag: "Failure" })
      expect(yield* motion.advance(50)).toEqual(Scene.empty(10, 10))
      expect(yield* motion.done).toBe(true)
    })))
})

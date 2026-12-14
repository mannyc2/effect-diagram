/**
 * The v1 feel laws (U-drag-algebra) by the v1 drag fuzzer, for every built-in type that drags. `dragFeelV1` lands the
 * renders nearest first, in a random order and slower than the pointer, by turns; each law must check something.
 */
import { expect, layer } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/DragV1"
import * as Testing from "effect-diagram/testing"
import { EventModeling } from "effect-diagram/types/eventmodeling"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import { Gantt } from "effect-diagram/types/gantt"
import { GitGraph } from "effect-diagram/types/gitgraph"
import { Ishikawa } from "effect-diagram/types/ishikawa"
import { Journey } from "effect-diagram/types/journey"
import { Kanban } from "effect-diagram/types/kanban"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Pie } from "effect-diagram/types/pie"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { Sankey } from "effect-diagram/types/sankey"
import { Sequence } from "effect-diagram/types/sequence"
import { Timeline } from "effect-diagram/types/timeline"
import { Treemap } from "effect-diagram/types/treemap"
import { TreeView } from "effect-diagram/types/treeview"
import { XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import { branching, free, nested } from "../drag-models.ts"

const checked = (r: Testing.LawResult): number => ("checked" in r && typeof r.checked === "number" ? r.checked : 0)

const expectAll = (results: ReadonlyArray<Testing.LawResult>, laws: ReadonlyArray<string>) => {
  for (const r of results) {
    expect(r, `${r.law}: ${Formatter.format(r.counterexample)}`).toMatchObject({ ok: true })
    if (laws.includes(r.law)) expect(checked(r), `${r.law} checked nothing`).toBeGreaterThan(0)
  }
}

const always = ["reach", "still", "small", "order", "escape"]

layer(Testing.TestTextMetrics.layer())("the feel laws, by the drag fuzzer", (it) => {
  it.effect(
    "hold for the generated drags of a flowchart: ranks, groups in groups, the rail",
    () =>
      Effect.gen(function*() {
        const rail = { ...nested(14), layout: { engine: "rail" } } as Model
        const grid = { ...branching(12), layout: { engine: "grid" } } as Model
        const models = Array.map([branching(14), nested(14), rail, grid], (m) => m as Model)
        expectAll(yield* Testing.dragFeelV1(Flowchart, { models, runs: 48 }), always)
      }),
    240_000
  )

  it.effect("follow: a free move keeps the grabbed point under the pointer", () =>
    Effect.gen(function*() {
      expectAll(yield* Testing.dragFeelV1(Flowchart, { models: [free(8) as Model], runs: 12 }), [...always, "follow"])
    }), 120_000)

  it.effect("blend: between moves every mark continuously", () =>
    Effect.gen(function*() {
      const blend: Drag.Override<Model> = (g) =>
        g.move === undefined
          ? g.all
          : Drag.between([g.stay, ...Array.map(Drag.reach(g.move), (c) => Drag.fixed<Model>(c))], { sharpness: 2 })
            .pipe(
              Drag.withFloating
            )
      const results = yield* Testing.dragFeelV1(Flowchart, { models: [branching(10) as Model], runs: 12, drag: blend })
      expectAll(results, ["reach", "still", "blend"])
    }), 120_000)

  // The types whose drags reach a state: pie's and sankey's values, quadrant's points and single-series xychart rows
  // are varies; radar and venn drag nothing.
  const feelTypes: ReadonlyArray<readonly [string, Diagram.Any]> = [
    ["EventModeling", EventModeling],
    ["Gantt", Gantt],
    ["GitGraph", GitGraph],
    ["Ishikawa", Ishikawa],
    ["Journey", Journey],
    ["Kanban", Kanban],
    ["Mindmap", Mindmap],
    ["Pie", Pie],
    ["QuadrantChart", QuadrantChart],
    ["Sankey", Sankey],
    ["Sequence", Sequence],
    ["Timeline", Timeline],
    ["Treemap", Treemap],
    ["TreeView", TreeView],
    ["XyChart", XyChart]
  ]
  it.effect.each(feelTypes)(
    "hold for %s's generated drags, on its example and generated models",
    ([, type]) =>
      Effect.gen(function*() {
        expectAll(yield* Testing.dragFeelV1(type, { runs: 8 }), ["reach", "still", "small"])
      }),
    240_000
  )
})

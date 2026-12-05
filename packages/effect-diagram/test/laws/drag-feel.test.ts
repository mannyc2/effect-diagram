/**
 * The feel laws (U-drag-algebra) by the drag fuzzer, for every built-in type that drags. `dragFeel` lands the
 * renders nearest first, in a random order and slower than the pointer, by turns; each law must check something.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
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
import * as Effect from "effect/Effect"
import { branching, free, nested } from "../drag-models.ts"

const checked = (r: Testing.LawResult): number => ("checked" in r && typeof r.checked === "number" ? r.checked : 0)

const expectAll = (results: ReadonlyArray<Testing.LawResult>, laws: ReadonlyArray<string>) => {
  for (const r of results) {
    expect(r, `${r.law}: ${JSON.stringify(r.counterexample)}`).toMatchObject({ ok: true })
    if (laws.includes(r.law)) expect(checked(r), `${r.law} checked nothing`).toBeGreaterThan(0)
  }
}

const always = ["reach", "still", "small", "order", "escape"]

describe("the feel laws, by the drag fuzzer", () => {
  it.effect(
    "hold for the generated drags of a flowchart: ranks, groups in groups, the rail",
    () =>
      Effect.gen(function*() {
        const rail = { ...nested(14), layout: { engine: "rail" } } as Model
        const grid = { ...branching(12), layout: { engine: "grid" } } as Model
        const models = [branching(14), nested(14), rail, grid].map((m) => m as Model)
        expectAll(yield* Testing.dragFeel(Flowchart, { models, runs: 48 }), always)
      }).pipe(Effect.provide(Testing.fixedText())),
    240_000
  )

  it.effect("follow: a free move keeps the grabbed point under the pointer", () =>
    Effect.gen(function*() {
      expectAll(yield* Testing.dragFeel(Flowchart, { models: [free(8) as Model], runs: 12 }), [...always, "follow"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)

  it.effect("blend: between moves every mark continuously", () =>
    Effect.gen(function*() {
      const blend: Drag.Override<Model> = (g) =>
        g.move === undefined
          ? g.all
          : Drag.between([g.stay, ...Drag.reach(g.move).map((c) => Drag.fixed<Model>(c))], { sharpness: 2 }).pipe(
            Drag.withFloating
          )
      const results = yield* Testing.dragFeel(Flowchart, { models: [branching(10) as Model], runs: 12, drag: blend })
      expectAll(results, ["reach", "still", "blend"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)

  // The types whose drags reach a state: pie's and sankey's values, quadrant's points and single-series xychart rows
  // are varies; radar and venn drag nothing.
  const feel = <M, E>(name: string, type: Diagram.Diagram<M, E>) =>
    it.effect(`hold for ${name}'s generated drags, on its example and generated models`, () =>
      Effect.gen(function*() {
        expectAll(yield* Testing.dragFeel(type, { runs: 8 }), ["reach", "still", "small"])
      }).pipe(Effect.provide(Testing.fixedText())), 240_000)
  feel("EventModeling", EventModeling)
  feel("Gantt", Gantt)
  feel("GitGraph", GitGraph)
  feel("Ishikawa", Ishikawa)
  feel("Journey", Journey)
  feel("Kanban", Kanban)
  feel("Mindmap", Mindmap)
  feel("Pie", Pie)
  feel("QuadrantChart", QuadrantChart)
  feel("Sankey", Sankey)
  feel("Sequence", Sequence)
  feel("Timeline", Timeline)
  feel("Treemap", Treemap)
  feel("TreeView", TreeView)
  feel("XyChart", XyChart)
})

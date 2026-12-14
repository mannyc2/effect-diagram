/**
 * The feel laws v1's fuzzer held the built-in types' drags to, on the new drag (`Testing.dragFeel`): a flowchart's
 * generated drags, laid out by rank, in groups in groups, on the rail and on the grid; a free layout's, whose moves are
 * varies that `follow` reads; a page's `between` over those moves, sharp and floating, which `blend` reads; and every
 * other type that drags, on its guide example and 8 models its Schema draws. At zoom 1, as v1's fuzzer ran; the suite's
 * other zooms run on m2-feel's targets. A law holds, having checked something, where it reaches, and says it checked
 * nothing elsewhere; that a laid-out flowchart gives `follow` and `blend` nothing is `../DragTesting.test.ts`'s. A law
 * that finds a bug is `it.fails` where it shows, naming the bug and the lane to fix it; when the fix lands its entry
 * goes.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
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
import * as Option from "effect/Option"
import { branching, free, nested } from "../drag-models.ts"

/** Ranks, groups in groups, the rail and the grid: every node and line a flowchart's catalog drags. */
const LAID: ReadonlyArray<Model> = [
  branching(8),
  nested(9),
  { ...nested(9), layout: { engine: "rail" } },
  { ...branching(8), layout: { engine: "grid" } }
] as ReadonlyArray<Model>

/** A free layout: each node's move is a vary. */
const FREE: ReadonlyArray<Model> = [free(8)] as ReadonlyArray<Model>

/** Between where a node is and each place its move nudges it to, sharp and floating; any other part drags as it does. */
const blending: Diagram.Override<Model> = (generated) =>
  generated.move === undefined
    ? generated.all
    : Drag.between([
      generated.stay,
      ...Array.map(Drag.reach(generated.move), (choice) => Drag.fixed<Model, Diagram.Choice>(choice))
    ], { sharpness: 2 }).pipe(Drag.withFloating)

/** One target: a type, the models it runs on (or `runs` its Schema draws), a page's drags, and the laws to check. */
interface Target {
  readonly name: string
  readonly run: (law: DragTesting.Law) => Effect.Effect<ReadonlyArray<Testing.LawResult & { readonly checked: number }>>
  readonly laws: ReadonlyArray<DragTesting.Law>
  /** The laws that have nothing to check on it. */
  readonly none?: ReadonlyArray<DragTesting.Law>
}

const onModels = (models: ReadonlyArray<Model>, drag?: Diagram.Override<Model>) => (law: DragTesting.Law) =>
  Testing.dragFeel(Flowchart, { models, drag, laws: [law], zoomLevels: [1] }).pipe(
    Effect.provide(Testing.TestTextMetrics.layer())
  )

const onType = (type: Diagram.Any) => (law: DragTesting.Law) =>
  Testing.dragFeel(type, { runs: 8, laws: [law], zoomLevels: [1] }).pipe(
    Effect.provide(Testing.TestTextMetrics.layer())
  )

/** v1's per-type laws: a drop reaches its state, a drag held still is still, and a little move moves a little. */
const PER_TYPE: ReadonlyArray<DragTesting.Law> = ["reach", "still", "small"]

const TARGETS: ReadonlyArray<Target> = [
  { name: "the laid-out flowcharts", run: onModels(LAID), laws: ["reach", "still", "small", "order", "escape"] },
  {
    name: "a free layout",
    run: onModels(FREE),
    laws: ["reach", "still", "small", "follow", "blend", "order", "escape"]
  },
  { name: "a page's between on a free layout", run: onModels(FREE, blending), laws: ["reach", "still", "blend"] },
  ...Array.map(
    [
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
    ] as const,
    ([name, type]): Target => ({
      name,
      run: onType(type),
      laws: PER_TYPE,
      // A single-series row is a vary alone: `small` walks between two states a spec lists, and it lists none.
      none: name === "XyChart" ? ["small"] : []
    })
  )
]

/** A bug a law finds, on the targets that show it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: ReadonlyArray<string>
  readonly bug: string
}

// Found moving these laws off v1; none was named by another lane. A planted pick that makes the start's own state the
// closest's winner at the press clears the free layout's chatter (and, at other zooms, Ishikawa's, Kanban's and
// TreeView's), not the ones below it, which the decided rule (a tremor sample never makes the first match) may or
// may not reach. The free layout's `small` then fails on a line moving at rest, as its `blend` does, and with a vary's
// render planted to show at once as well, on something not diagnosed.
const FIRST_MATCH = "the first match is made with no stickiness toward the start: at the press no state is the " +
  "closest's winner, so a line's end a hair nearer than its own place takes the match on the first sample, and the " +
  "start takes it back 5.5 px on, under the 8 px stickiness (match.ts pick; m2-drag, M2); behind it, a vary's " +
  "render fading in moves a line 4.6 px at rest, and more not diagnosed"
const CHATTER = "the match leaves the start for a nearby state (a line's end, a group's nest, a slot) and comes back " +
  "within the 8 px stickiness, every render landed: the first match's missing stickiness, and more not diagnosed " +
  "(m2-drag, M2)"
const STILL_JUMPS = "at rest, a mark the landed render moves (an arrowhead, a commit's chip, a label, a card's meta, " +
  "a line) jumps up to 45% past the fade's pace, the scene's diagonal per admitMs, though the fade is linear in " +
  "time (undiagnosed; m2-drag, M2)"
const VARY_FADES = "a vary's newest render fades in as a landed state's does (the kernel's `fadeIn`), so a line " +
  "moves 4.6 px with the pointer at rest, past glides' bound; with it off the line jumps 45 px for 1.5 px of the " +
  "pointer's (m2-drag, M2)"
const VARY_FIRST_SAMPLE = "a vary's match is made by the first sample, tremor or not: pressed and held still, the " +
  "press's preview matches nothing and the next the vary (m2-drag's first-sample bug on a between, on a vary; " +
  "m2-drag, M2)"
const RACED_REACH = "a drop racing a move lands on the vary the move matched, and the reach law reads whether the " +
  "drag showed a continuous state before the drop's own preview comes in, so it reads the vary's value as unreached " +
  "(feel/laws/stamps.ts dropChecked; the suite's, M2)"
const HALO = "dragging a point, another point's halo jumps 30.75 px as the pointer moves 2.36 px (undiagnosed: the " +
  "chart's drawing or the engine's; m2-drag, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "small", on: ["the laid-out flowcharts", "EventModeling", "Sequence"], bug: CHATTER },
  { law: "still", on: ["a free layout", "a page's between on a free layout"], bug: STILL_JUMPS },
  { law: "small", on: ["a free layout"], bug: FIRST_MATCH },
  { law: "blend", on: ["a free layout"], bug: VARY_FADES },
  { law: "still", on: ["GitGraph", "Ishikawa", "Kanban", "Mindmap"], bug: STILL_JUMPS },
  { law: "reach", on: ["Pie"], bug: RACED_REACH },
  { law: "small", on: ["QuadrantChart"], bug: HALO },
  { law: "still", on: ["Sankey"], bug: VARY_FIRST_SAMPLE }
]

/** `law` on `target`: where it reaches the target it holds, having checked something; elsewhere it checked nothing. */
const holdsOn = (target: Target, law: DragTesting.Law) =>
  Effect.map(target.run(law), ([result]) => {
    if (target.none?.includes(law)) return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
    expect(result?.message).toBeUndefined()
    expect(result?.ok).toBe(true)
    expect(result?.checked).toBeGreaterThan(0)
  })

describe("the feel laws on the built-in types' drags", () => {
  for (const target of TARGETS) {
    for (const law of target.laws) {
      const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on.includes(target.name))
      if (Option.isSome(known)) {
        it.effect.fails(`${law} on ${target.name} fails: ${known.value.bug}`, () => holdsOn(target, law))
      } else {
        it.effect(`${law} on ${target.name}`, () => holdsOn(target, law))
      }
    }
  }
})

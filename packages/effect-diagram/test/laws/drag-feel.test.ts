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

// Found moving these laws off v1, and as m2-drag's second round moved the first match out of the tremor radius
// (36847ac6); none was named by another lane. A planted pick that makes the start's own state the closest's winner at
// the first match clears Gantt's chatter, not the ones `CHATTER` names. The second round fixed Sankey's `still` (a
// vary's first sample made its match), and the free layout's first-match chatter gave way to `ROUTE_JUMPS`.
// m2-diagnose found the causes of the rest: one the engine's (`CHATTER`), cut down to the slider in
// `../drag/diagnosed.test.ts`; one the law's reading of spec 04 law 2, or the engine's fade (`SCENE_GROWS`), the
// lead's to say; and two a drawing's, a layout's routing and a chart's halo, reported as too large to fix there. None
// is `JOIN_FADES` in disguise: no join draws any of them, and the fade only spreads each jump (with the kernel's
// `fadeIn` off, the route's is 80.80 px). m2-interaction's catalog fixes (a part keyed by its place followed through an
// order move, a free node's pins in the engine's frame) cleared Gantt's `small`, Kanban's `still` and the free
// layout's `small`; with the held key right, the pointer reached the order moves of Gantt and Journey, whose labels
// snapped as a landing's fade mixed them (`TEXT_SNAPS`, cut down to the slider too). Morph now crossfades a text whose
// words change (m2-diagnose's fix), which clears `still` on Gantt, GitGraph, Ishikawa and Journey; it shows Sankey's
// label crossfading as its number changes, which `small` reads as no listed change lets it (`WORDS_UNCOUNTED`). The
// free layout's `blend` meets the router's swap on another line (`ROUTE_JUMPS`); its `still` is `RE_GRID`.
// m2-feel-laws' `order`, which holds a drag's renders to its stop against their landing as asked, found `SNAP_TIMING`:
// the engine's, closest's pick held through whenFar's far, cut down to the slider in `../drag/diagnosed.test.ts`.
const CHATTER = "whenFar undoes a switch its closest made inside the stickiness: the type's drag, " +
  "whenFar(closest([stay, ...]), stay, 40 to 48 px), leaves the start for a nearby state (a group's nest, a slot) " +
  "with the nearest gap between 40 and 48 px, and goes far to the start under 8 px on, as whenFar's hysteresis is " +
  "apart from closest's (match.ts evalWhenFar and pick; drag/diagnosed.test.ts CHATTER; m2-drag, M2)"
const SCENE_GROWS = "at rest, a render that lands on a larger scene moves a mark farther than the press's scene's " +
  "diagonal in its admitMs fade, and still bounds it by that diagonal: an arrowhead 29.90 px a sample against 29.25 " +
  "as the free layout grows from 290 px wide past 470, a Mindmap line 138.89 px against 95.88 (1994.5 px in 120 ms) " +
  "as the map grows from 1144 px wide to 3080 (spec 04 law 2 bounds it by the start's diagonal, as rests.ts reads: " +
  "the engine fades for longer, m2-drag, M2)"
const RE_GRID = "at rest on a free layout, dragging nodes/n2, node n3's label jumps 32.64 px: SCENE_GROWS, or the " +
  "manual engine placing the unpinned nodes again once one is pinned (m2-interaction's finding); m2-diagnose, M2"
const ROUTE_JUMPS = "the free layout's router swaps a line whole for a detour: as a dragged node's pin moves 0.4 px, " +
  "edge n1->n3's curve meets a node's box and detour.ts's `around` puts a bracket round n1's far side in its place, " +
  "80.80 px off (12.55 px a sample through the fade), and the bracket's leg steps 4 px as the pin moves 0.2 px " +
  "(packages/layout detour.ts around and throughBoxes; the layout's, moved to M5). Since m2-interaction's pin fix, " +
  "blend meets it first on edge n0->n2: as n0's pin moves from y 37.8 to 38.2, the line from n0's foot under n1 to " +
  "n2's foot gives way to a bracket from n0's side round n2's far side, 45 px off, which the fade spreads at 3.84 px " +
  "as the pointer moves 1.50 px, against 3.15"
const WORDS_UNCOUNTED = "a landing's fade crossfades a label whose words change (morph text.ts, since TEXT_SNAPS), " +
  "and glides counts the fade's opacity at the scene's diagonal while the rate it allows counts no change of " +
  "words between the listed renders, only their boxes: Sankey's vary on links/Power->Homes fades 'Power 69.5' for " +
  "'Power 65', 84.11 px of the 930.8 px diagonal a sample as the pointer moves 5.78 px, against 2 x 2.94 px a px " +
  "(feel/laws/continuous.ts spread and glides; the law's, m2-feel-laws, or the lead's to say)"
const HALO = "QuadrantChart puts a label on a halo only while a dot's disc touches its spot: dragging a dot under " +
  "another point's label adds the 22 x 16 halo whole, between x 0.033 and 0.034 (0.75 px), and the fade's first " +
  "0.0369 of it counts 30.75 px of the 832.9 px diagonal (types quadrant/draw.ts; the chart's, moved to M5)"

const SNAP_TIMING = "closest holds its pick through whenFar's far, where the start is shown, so the tour past gapOut " +
  "never picks afresh: dragging edges/n0->n2's end to (246.2, 148.0), where the re-layout draws it for nodes/n3 and " +
  "nodes/n4 alike (it swaps their rows), renders landing as asked tie the two and pick the first, n3; held, the " +
  "guesses (each node's centre on the press's scene, n4's 41.5 px off and n3's 82.7) pick n4 while whenFar is far, " +
  "and either pick is held through the tour (match.ts evalWhenFar over evalClosest's winners; " +
  "drag/diagnosed.test.ts SNAP_TIMING; not JOIN_FADES: with the kernel's fadeIn off it fails alike; m2-drag, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "small", on: ["the laid-out flowcharts", "EventModeling", "Sequence"], bug: CHATTER },
  { law: "still", on: ["a free layout"], bug: RE_GRID },
  { law: "still", on: ["a page's between on a free layout"], bug: SCENE_GROWS },
  { law: "blend", on: ["a free layout"], bug: ROUTE_JUMPS },
  { law: "still", on: ["Mindmap"], bug: SCENE_GROWS },
  { law: "small", on: ["Sankey"], bug: WORDS_UNCOUNTED },
  { law: "small", on: ["QuadrantChart"], bug: HALO },
  { law: "order", on: ["the laid-out flowcharts"], bug: SNAP_TIMING }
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

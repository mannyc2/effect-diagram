/**
 * The feel laws v1's fuzzer held the built-in types' drags to, on the new drag (`Testing.dragFeel`): a flowchart's
 * generated drags, laid out by rank, in groups in groups, on the rail and on the grid; a free layout's, whose moves are
 * varies that `follow` reads and whose edits `rebase` lands under a drag; a page's `between` over those moves, sharp
 * and floating, which `blend` reads; and every other type that drags, on its guide example and 8 models its Schema
 * draws. At zoom 1, as v1's fuzzer ran; the suite's other zooms run on m2-feel's targets. A law holds, having checked
 * something, where it reaches, and says it checked nothing elsewhere; that a laid-out flowchart gives `follow` and
 * `blend` nothing is `../DragTesting.test.ts`'s. A law that finds a bug is `it.fails` where it shows, naming the bug
 * and the lane to fix it; when the fix lands its entry goes.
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
    // `rebase` too: an edit under a drag pins a node, which must move no other.
    laws: ["reach", "still", "small", "follow", "blend", "order", "escape", "rebase"]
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
// label crossfading as its number changes, which `small` read as no listed change let it (`WORDS_UNCOUNTED`): the
// law's, its rate reading the listed renders' boxes and not their words. It now counts a text they draw in other words
// as a whole fade, for a text's fade alone (feel/rate.ts; `./drag-feel-rate.test.ts`), and `small` holds. The free
// layout's `still` was the manual engine's: pinning the dragged node placed every other node again, right of it,
// which `still` read on the free layout (`RE_GRID`) and on a page's between there, as `SCENE_GROWS` (the scene grew
// from 290 px wide past 470 as the other nodes moved right). With pinning one node moving no other (m2-interaction's
// third round), both hold, and so does `rebase`, which met it too; its `blend` is still the router's (`ROUTE_JUMPS`).
// m2-feel-laws' `order`, which holds a drag's renders to its stop against their landing as asked, found `SNAP_TIMING`:
// the engine's, closest's pick held through whenFar's far, cut down to the slider in `../drag/diagnosed.test.ts`.
// m2-drag's third round's `still` reads colours (43aba9c2), and found `TOKEN_SWAP`, a palette token swapped at a fade's
// half: morph's, fixed (a paint mix reads tokens through each palette). Its fourth keeps a match from changing back
// within the stickiness past where it changed, whichever combinator would change it: `CHATTER` is gone. Its colour
// reading took OKLab's lightness as it stands, with no toe near black, and read Journey's step out of black (a stroke
// from #020101 to #000000) as 0.07 of black to white, a jump; it reads lightness as okhsl's toe does, 0.02. It read
// the light palette alone, a colour's alpha only through its colour, and a fill or a stroke one drawing lacks as no
// change (the audit's §2.2); it reads them all, as the engine does, and found `PAINT_SNAPS`: morph's. Its fifth fades
// a landing that would move a mark farther than the press's scene's diagonal in `admitMs` over as many whole fades as
// it moves the diagonals (`SCENE_GROWS`, the engine's, as spec 04 law 2's "at least" allows): still holds on Mindmap.
// m2-diagnose fixed `PAINT_SNAPS` in morph: a paint one state lacks mixes with clear by the weights. It fades in, and
// Mindmap's `still` met its alpha written to three places (`ALPHA_ROUNDS`, the scene's Color, fixed: four). `still`
// fails on Gantt, GitGraph and Pie as before, now at the fade's first frame: `FAINT_WHOLE`, the measure's.
// m2-feel-laws reads a grab where the pointer holds it, the press's offset from it (`OFFSET_ANCHORS`), so `rebase` now
// checks a line pressed off its end, which it passed as never under the pointer, and found `REGENERATED_END`.
const ROUTE_JUMPS = "the free layout's router swaps a line whole for a detour: as a dragged node's pin moves 0.4 px, " +
  "edge n1->n3's curve meets a node's box and detour.ts's `around` puts a bracket round n1's far side in its place, " +
  "80.80 px off (12.55 px a sample through the fade), and the bracket's leg steps 4 px as the pin moves 0.2 px " +
  "(packages/layout detour.ts around and throughBoxes; the layout's, moved to M5). Since m2-interaction's fixes (a " +
  "free node's pins in the engine's frame, and pinning one node moving no other), blend's first case is " +
  "edges/n0->n2 jumping 2.78 px for 1.50 px, the router's: as n0's pin moves from 37.0, 102.0 to 37.1, 102.1, the " +
  "line's box goes from 196 px wide to 110"
const HALO = "QuadrantChart puts a label on a halo only while a dot's disc touches its spot: dragging a dot under " +
  "another point's label adds the 22 x 16 halo whole, between x 0.033 and 0.034 (0.75 px), and the fade's first " +
  "0.0369 of it counts 30.75 px of the 832.9 px diagonal (types quadrant/draw.ts; the chart's, moved to M5)"

const FAINT_WHOLE = "a stroke a landing's fade brings in counts as a whole change at the fade's first frame: the " +
  "frame before draws none, the first draws it at the fade's first weight (alpha 0.069, a 120 Hz frame of " +
  "admitMs' 120), and `still` reads a paint one drawing has and the other lacks as whole at any alpha (a fade out " +
  "alike, at its last frame). Gantt's tasks/#3/bar, GitGraph's commits/#6/dot and Pie's slices/Rats.swatch take a " +
  "stroke so, each read as the scene's diagonal (880.95, 573.08 and 556.70 px) for 0.069 of it. Read as clear, " +
  "the lacking stroke moves 0.069 of a whole change and `still` holds on all three (feel/space.ts tintMove, as " +
  "seen.ts paintMove reads it too and spec 04 law 2's 'a paint one drawing lacks' says; morph's part, the paint " +
  "turning at the fade's half, is fixed: drag/diagnosed.test.ts PAINT_SNAPS; the measure's, m2-drag's, M2)"

const SNAP_TIMING = "closest holds its pick through whenFar's far, where the start is shown, so the tour past gapOut " +
  "never picks afresh: dragging edges/n0->n2's end to (246.2, 148.0), where the re-layout draws it for nodes/n3 and " +
  "nodes/n4 alike (it swaps their rows), renders landing as asked tie the two and pick the first, n3; held, the " +
  "guesses (each node's centre on the press's scene, n4's 41.5 px off and n3's 82.7) pick n4 while whenFar is far, " +
  "and either pick is held through the tour (match.ts evalWhenFar over evalClosest's winners; " +
  "drag/diagnosed.test.ts SNAP_TIMING; not JOIN_FADES: with the kernel's fadeIn off it fails alike; m2-drag, M2)"

const REGENERATED_END = "an edit under the drag of a line pressed off its end, decided `Regenerate`, makes the " +
  "drag's spec afresh where the pointer is (actor.ts: `specAt` at `m.pointer`), not where the grab sits, as a switch " +
  "or a chain's step does (engine.ts respec: `grabIn`): since m2-drag's item 20 the grabbed end is held the press's " +
  "offset from the pointer, which may lie nearer the line's other end, and the page drags that one: edges/n2->n6, " +
  "pressed 116.33 px from its from-end and joined to n1 by it, shows its to-end joined to n1 after the edit " +
  "(`end:to:nodes/n1`), whose line, n2->n1, the frame does not draw, so the grab is nowhere near the pointer; made " +
  "where the grab sits, the rebase holds (the engine's; m2-drag, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "blend", on: ["a free layout"], bug: ROUTE_JUMPS },
  { law: "rebase", on: ["a free layout"], bug: REGENERATED_END },
  { law: "still", on: ["Gantt", "GitGraph", "Pie"], bug: FAINT_WHOLE },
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

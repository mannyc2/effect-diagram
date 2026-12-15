/**
 * The feel laws v1's fuzzer held the built-in types' drags to, on the new drag (`Testing.dragFeel`): a flowchart's
 * generated drags, laid out by rank, in groups in groups, on the rail and on the grid; a free layout's, whose moves are
 * varies that `follow` reads and whose edits `rebase` lands under a drag; a page's `between` over those moves, sharp
 * and floating, which `blend` reads; and every other type that drags, on its guide example and 8 models its Schema
 * draws. At zoom 1, as v1's fuzzer ran; the suite's other zooms run on m2-feel's targets. A law holds, having checked
 * something, where it reaches, and says it checked nothing elsewhere; that a laid-out flowchart gives `follow` and
 * `blend` nothing is `../DragTesting.test.ts`'s. A law that finds a bug is `it.fails` where it shows, naming the bug
 * and the lane to fix it; when the fix lands its entry goes.
 *
 * The targets are split over four test files (`./drag-feel-flowcharts.test.ts` and `./drag-feel-types-1.test.ts` to
 * `-3`), so the gate's workers run them side by side, and a target's laws run in one `dragFeel`, shared through
 * `@effect/vitest` `layer(...)`, so its models are drawn and pressed once, not once per law. The suite judges each law
 * on its own seed, so a law's result is the one it has run alone.
 */
import { describe, expect, layer } from "@effect/vitest"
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
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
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

type Laws = ReadonlyArray<DragTesting.Law>

/** A law's result on a target, with the moves it checked. */
type Entry = Testing.LawResult & { readonly checked: number }

/** One target: a type, the models it runs on (or `runs` its Schema draws), a page's drags, and the laws to check. */
interface Target {
  readonly name: string
  /** `laws` in one run of the suite: a result each, in their order. */
  readonly run: (laws: Laws) => Effect.Effect<ReadonlyArray<Entry>>
  readonly laws: Laws
  /** The laws that have nothing to check on it. */
  readonly none?: Laws
}

const onModels = (models: ReadonlyArray<Model>, drag?: Diagram.Override<Model>) => (laws: Laws) =>
  Testing.dragFeel(Flowchart, { models, drag, laws, zoomLevels: [1] }).pipe(
    Effect.provide(Testing.TestTextMetrics.layer())
  )

const onType = (type: Diagram.Any) => (laws: Laws) =>
  Testing.dragFeel(type, { runs: 8, laws, zoomLevels: [1] }).pipe(
    Effect.provide(Testing.TestTextMetrics.layer())
  )

/** v1's per-type laws: a drop reaches its state, a drag held still is still, and a little move moves a little. */
const PER_TYPE: Laws = ["reach", "still", "small"]

/** Every other type that drags, on v1's per-type laws. */
const onTypes = (types: ReadonlyArray<readonly [string, Diagram.Any]>): ReadonlyArray<Target> =>
  Array.map(types, ([name, type]): Target => ({
    name,
    run: onType(type),
    laws: PER_TYPE,
    // A single-series row is a vary alone: `small` walks between two states a spec lists, and it lists none.
    none: name === "XyChart" ? ["small"] : []
  }))

/** The test files the targets are split over. */
export type Part = "flowcharts" | "types-1" | "types-2" | "types-3"

/**
 * The targets by test file. The laid-out flowcharts' run is the longest, about 35 s on one worker, so they have a file
 * to themselves; the free layout's two go with the first of the types, so the other three take about 28 s each.
 */
const TARGETS: Readonly<Record<Part, ReadonlyArray<Target>>> = {
  flowcharts: [
    { name: "the laid-out flowcharts", run: onModels(LAID), laws: ["reach", "still", "small", "order", "escape"] }
  ],
  "types-1": [
    {
      name: "a free layout",
      run: onModels(FREE),
      // `rebase` too: an edit under a drag pins a node, which must move no other.
      laws: ["reach", "still", "small", "follow", "blend", "order", "escape", "rebase"]
    },
    { name: "a page's between on a free layout", run: onModels(FREE, blending), laws: ["reach", "still", "blend"] },
    ...onTypes([
      ["EventModeling", EventModeling],
      ["GitGraph", GitGraph],
      ["Ishikawa", Ishikawa],
      ["Sankey", Sankey],
      ["XyChart", XyChart]
    ])
  ],
  "types-2": onTypes([
    ["Journey", Journey],
    ["Kanban", Kanban],
    ["Mindmap", Mindmap],
    ["Pie", Pie],
    ["Timeline", Timeline],
    ["Treemap", Treemap]
  ]),
  "types-3": onTypes([
    ["Gantt", Gantt],
    ["QuadrantChart", QuadrantChart],
    ["Sequence", Sequence],
    ["TreeView", TreeView]
  ])
}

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
// the engine's, a pick held where two nodes' states tie, cut down to the slider in `../drag/diagnosed.test.ts`. Since
// m2-drag's sixth round two states drawn at one place are the first listed's from the pointer's next move, whatever
// was shown: `order` holds there.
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
// failed on Gantt, GitGraph and Pie as before, now at the fade's first frame, which brings a stroke in at alpha 0.069
// where the frame before draws none, read as a whole change (`FAINT_WHOLE`, the measure's). m2-drag's sixth round
// reads a paint that draws nothing (none named, or `none`) as clear, and a text's or an icon's fill it names none of
// as the ink it is drawn in (as morph mixes it since `INK_SNAPS`), in the engine's measure and in the law's alike:
// `still` holds on all three.
// m2-feel-laws reads a grab where the pointer holds it, the press's offset from it (`OFFSET_ANCHORS`), so `rebase` now
// checks a line pressed off its end, which it passed as never under the pointer, and found `REGENERATED_END`: a
// regenerating rebase asked for its spec at the pointer, not at the grab, as m2-diagnose found on the docs' body
// (REGRABBED). Since the engine asks at the drag's grab in the edit's scene (28590835), `rebase` holds there.
// m2-feel-laws' `follow` rests at each end of its walk past the anchors, where a preview stands for the state it
// shows, and found `PAST_REACH` on the free layout, m2-diagnose's (`../drag/diagnosed.test.ts`).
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

// m2-drag's sixth round draws a vary's part where the numbers shown put it (view.ts placedOf): past its pin's reach a
// node is drawn where the pin stops, its centre half its size in from the frame's top and left, and follow's rest at
// (70.52, 36.26), by the frame's top, holds, where the preview drew n0 28.28 px above its render (`PAST_REACH`). At
// its other end follow met the solve cycling at rest (`REST_CYCLE`, `../drag/diagnosed-varies.test.ts`): at (5.95,
// 100.83), the pin's x stopped at 35, each solve, corrected by the last landed render, whose pin is rounded to a tenth
// of a px, answered new numbers, the pin's y 56.3320, 56.3163 and on down by 0.0157, then round again, so a render
// landed at every sample at rest and faded in, edges/n0->n2 drawn 4.12 px from the render of the state shown. Its
// seventh round paces the numbers shown by the pointer's move (`FOLD_JUMPS`): at rest they keep still, and follow
// holds.

const KNOWN: ReadonlyArray<Known> = [
  { law: "blend", on: ["a free layout"], bug: ROUTE_JUMPS },
  { law: "small", on: ["QuadrantChart"], bug: HALO }
]

/** A target's laws, each one's result by name. */
class FeelResults extends Context.Service<FeelResults, ReadonlyMap<DragTesting.Law, Entry>>()("drag-feel/Results") {}

/** `target`'s laws in one run. */
const resultsLayer = (target: Target) =>
  Layer.effect(
    FeelResults,
    Effect.map(target.run(target.laws), (results) => new Map(Array.zip(target.laws, results)))
  )

/** `law` on `target`: where it reaches the target it holds, having checked something; elsewhere it checked nothing. */
const holdsOn = (target: Target, law: DragTesting.Law) =>
  Effect.gen(function*() {
    const result = (yield* FeelResults).get(law)
    if (target.none?.includes(law)) return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
    expect(result?.message).toBeUndefined()
    expect(result?.ok).toBe(true)
    expect(result?.checked).toBeGreaterThan(0)
  })

/**
 * The feel laws on `part`'s targets, a test each: `it.fails` where `KNOWN` names the bug a law finds there. A target's
 * run gets the guard each of its laws had alone (the config's 120 s).
 */
export const feelLawsOn = (part: Part): void => {
  describe("the feel laws on the built-in types' drags", () => {
    for (const target of TARGETS[part]) {
      layer(resultsLayer(target), { timeout: 120_000 * target.laws.length })((it) => {
        for (const law of target.laws) {
          const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on.includes(target.name))
          if (Option.isSome(known)) {
            it.effect.fails(`${law} on ${target.name} fails: ${known.value.bug}`, () => holdsOn(target, law))
          } else {
            it.effect(`${law} on ${target.name}`, () => holdsOn(target, law))
          }
        }
      })
    }
  })
}

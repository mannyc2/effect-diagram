# Finishing v2, with the test suite built in

Written 2026-12-14. Base: `v2/phases` @ 06718968 (`bun run ready` green), plus `v2/gate-speed`.
Evidence: four read-only surveys run on 2026-12-14 and the outside audit of the same day. Sizes are estimates, not
measurements.

## Goals

Each goal has a test that says when it is met.

| Goal                     | Met when                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. v2 is complete        | Every MUST and acceptance item in specs 01–07 either links to a test that proves it or is struck from the spec by the user's decision. A script confirms each curation sheet's export list matches the built API. All six golden programs and every row of the bad-usage matrix pass. |
| 2. A test suite we trust | Every law rejects its planted mutants, and none passes having checked nothing. Every audited bug has a regression test. Each package's mutation score meets a bar set after the first measurement. A long random-seed run finds nothing.                                              |
| 3. v2 shipped            | v2 is merged into main, the docs app and examples are written against v2, and the release notes are done. Publishing to npm is the user's call.                                                                                                                                       |
| 4. The thesis holds      | The specs' core promise: neither agents nor humans have to check pixels or drag feel by eye. Test: a fresh agent given only the docs writes each golden program, and the library's own checks (laws, audits, problems) catch its mistakes.                                            |

One rule throughout: the gate stays fast. Full `bun run ready` is about 84 s today. Extra test volume goes to soak runs
outside the gate.

M0–M5 deliver most of goal 2 and the part of goal 1 that the golden programs touch. M6 closes goal 1, and M7 closes
goals 3 and 4.

## Where it stands

_Updated 2026-12-17 on `v2/phases`: the seven RC lanes plus `v2/lane-soak-bugs`, `v2/lane-release-gate`,
`v2/lane-goal2-mutants`, and the `heldAfter` line-drag start fix (`3ab92b32`) merged and gated together ("RC
integration" under Milestones). `v2/explainer` is left out, by the user's call._

| Phase        | Spec    | Real state                         | Main gaps                                                                                                                                                                                 |
| ------------ | ------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0            | 01      | Done (4/4 ticked)                  | Zero `Effect.runSync` remains in `packages/*/src` (enforced by `architecture/runs.test.ts`; `Data.csv` returns `Effect` in 3.0).                                                          |
| 1 Visual     | 02      | Done (4/4 ticked)                  | B5 closed (`OverrideSchema` keeps one-level `types`); `metrics.density` read (0.75/1/1.3). `traceAffine` fails at 2000 runs on thin `Spur` (v2.1).                                        |
| 2 Morph      | 03      | Done (3/3 ticked)                  | Fading text guarded at its steady state. `tween.ts` unification, `pose` blending and `Finding.clipId` deferred to v2.1.                                                                   |
| 3 Diagram    | 05      | Done (4/4 ticked)                  | Box 2 ticked under D1's scope note (3-type pilot; "across all 33 types" and 1.5× move to v2.1 with the other 30 types). REQUIREMENT_SHIFTS fixed; `info` exempt; huge-`Size` hangs fixed. |
| 3 Render     | 06      | Done (4/4 ticked)                  | Box 4: the reel counts buffers past the stream's kept `2 × concurrency` (0.0 KB a frame on the 31-worker pool).                                                                           |
| 4 Drag/Board | 04      | Done (5/5 ticked)                  | v2.1 deferrals named in §5: real COBYLA, hull drop zones, natural-neighbour weights, `BOX_BLEND`, `TWIN_TREMOR`, `ROUTE_JUMPS`, `HALO`, `SIDE_FLIPS`, Safari pinch, real phone.           |
| 5 Ecosystem  | 07      | Done (3/3 ticked)                  | `v2/explainer` still pinned at `9289af73`, skipped here by the user's call.                                                                                                               |
| Golden       | 08      | 6/6 green; G2 8/8, 0 `.fails`      | All bad-usage rows (`T1`–`T8`, `B1`–`B7`, `E1`–`E3`) pass with 96 pinned directives.                                                                                                      |
| Curation     | c/01–05 | Gate green (`curation` in `ready`) | 0 unrecorded, 0 stale.                                                                                                                                                                    |

Specs 01–07: **27/27 acceptance boxes ticked.**

Landed on `v2/phases` (each lane's branch merged cleanly with `--no-ff`):

- [x] `v2/lane-g2-green`: fading text's contrast guard at steady state (morph); `Motion.audit` holds only the subject's
      text to the safe area under a zoom onto it; `bench/reel.ts` counts buffers past the stream's cap (spec 06 box 4).
- [x] `v2/lane-look-b5-density`: B5 and `Look.metrics.density` (`kits/density.ts`, G4's density check).
- [x] `v2/lane-spec05-close`: REQUIREMENT_SHIFTS (`layered/state.ts` `newLast`, `smallEdit` `KNOWN = {}`); the
      `agentflow 710020` / `c4 710017` hangs, shrunk in `soak-regressions.test.ts`; spec 05 boxes 2 and 4.
- [x] `v2/lane-soak-fast`: `bun run soak` is an opt-in vitest project (`bench/soak/`), checks on Bun, parallel
      workers; packet's generated `bits`/`bitsPerRow` bounded (decoding unchanged).
- [x] `v2/devtools`: one telemetry switch for the command, the bench and the tests; repo-only `effect-diagram dev`;
      `bench/micro`; [docs/profiling.md](../docs/profiling.md).
- [x] `v2/schema-first` (with `v2/sf-defaults`, `v2/sf-jsonpatch`; not `v2/sf-opaque`, reverted): a look's types and
      ten types' defaults and parser ranges read off their Schemas; Parcel's `Build.make`.
- [x] `v2/perf-abstractions` (P0–P4): interval `nearestClear`, `Layout.sizes` in the graph kit (sizes kept to
      0..65,536 px), `Time.calendar`, `Scene.Index` with a packed R-tree and 1D sweep, `CompiledSchema`, batched
      `connect`, `Parts.compiled`, `effect/Graph` walks. The 596 docs snapshots are unchanged.
- [x] `v2/lane-soak-bugs`: `architecture` reports `Align` `start`/`end` `unmet` when a 10 px junction dot misses a
      48 px service icon (`architecture layoutHonest` seed `910009` + Mermaid `align row`); `Scene.outline` `finer`
      capped at `4096` segments; `c4` seed `910003` diagnosed as `detour.ts` `scanOut` and pinned in
      `soak-regressions.test.ts`.
- [x] `v2/lane-release-gate`: `bench/probes/rewrite.ts` `hot.check` updated for dual `Diagram.check`; Linux Chrome
      auto-discovery in `bench/audit/chrome.ts`; `bench/release/report.ts` omits empty `pmset` power clause;
      `RELEASING.md` & `.github/workflows/ci.yml` reconciled; 18-package pack, `packed.ts`, `bun run api` (17 reports),
      and `npm publish --dry-run` (18/18) rehearsed clean.
- [x] `v2/lane-goal2-mutants`: 52 runnable planted mutants across all 51 laws in `EffectLaws`, `ContextLaws`,
      `SceneLaws`, `TraceLaws`, `VisualLaws`, `MorphLaws`, `MotionLaws`, and `RenderLaws` (5 new test files, 1.2 s;
      zero toothless laws found).
- [x] `heldAfter` optimization (`3ab92b32`): WeakMap per-list key index + O(log k) single-op replace fast path in
      `packages/core/src/internal/catalog/generate.ts`, cutting 500-node line drag start from 48.9 ms to 2.49 ms (all
      4 line-drag start budget rows now pass).

Tests & gates: see "RC integration" under Milestones. Active `.fails`: **7**, the v2.1 drag/visual deferrals (down from
11: G2 × 3 and `requirement` `smallEdit` closed); 0 `.skip` / `.only`.

Goal 2 gaps remaining for v2.1 / user decision: every law suite now has runnable planted mutants; only the T6 mutation
score bar still awaits a larger sample and user sign-off.

## The test standard

A test earns its place when:

1. It states a behaviour someone relies on: a user, a golden program, or a spec MUST.
2. Its expected answer doesn't come from the code under test. The answer is worked by hand, a closed form, or an
   independent oracle. A helper shared with the code (like `Color.ratio` in both the guard and its law) doesn't count,
   and neither does a counter the code reports about itself.
3. Its generators reach the hard cases: degenerate, extreme, coalesced, interrupted, scope closed mid-flight.
4. It is shown to fail on broken code: every law ships planted mutants that it must reject.

Working rules:

- Every bug fix comes with a test that fails without it. Through M2, the red test was its own commit, before the fix.
  From M3 on, the fix and its test are committed together (see "Lane process").
- A law that checked nothing fails. Zero cases, zero edits or zero moves is a failure, not a pass.
- A spec box is ticked only with a link to the law or golden test that proves it.
- A milestone first turns red the audited bugs its work stands on, and fixes them before building on top.

## Test infrastructure (built in M0)

- **T1 Seeds.** The gate keeps seed 1, so a run is reproducible. `bun run soak` (`bench/soak.ts`) runs every type's
  laws over many random seeds outside the gate, on gpu for a long run: `--seeds`, `--from`, `--runs`, `--types`. A
  failure prints the type, law, seed and replay token; its shrunk model becomes a named regression case in that
  suite's tests, not a seed in a list. Morph, motion and render laws join the soak as their suites take options.
- **T2 Planted mutants for every suite.** Generalise `mutants.test.ts`: each law suite exports its mutants (a broken
  implementation plus the law that must reject it), and the `laws` stage runs them. A law can only be shown failing
  where it takes the thing it checks as an argument, so each suite gets its mutants when it is repaired (M1–M5), not
  all at once in M0. Done in M0: a law that checked no model fails (`run.ts` `check`), with its own test.
- **T3 Pinned type errors.** Every `@ts-expect-error` names its codes first: `// @ts-expect-error TS2345 <reason>`.
  The `pinned` stage (`bench/gates/pinned.ts`) compiles copies of the type tests with the directives blanked and fails
  on a directive with no code, a line that compiles, a different code, or an error under no directive. tsgo has no JS
  API, so it reads `tsc` output. Done: 63 directives in 11 type tests.
- **T4 Golden tests.** G1–G6 go in `packages/effect-diagram/test/golden/`; the existing vitest glob and the types stage
  pick them up. Each program lands once it compiles, carrying the hand-worked assertions below.
- **T5 Honest measures.** Allocation and timing claims read the runtime (heap deltas, buffer identity), never a counter
  the code keeps about itself.
- **T6 Mutation scores.** `bun run mutate <pkg>`, on demand and outside the gate, scores how many generated mutants a
  package's tests kill. It runs first in M5, where its first measurement sets goal 2's bar.

## Contracts to freeze before fanning out

Frozen means the types are written, have T3 type tests, and the lead has committed them to `v2/phases` before any lane
builds on them.

- **C1 Drawing.** What `Diagram.Drawing<M>` returns and what `DrawAttempt.previous` holds. Depends on decision D1.
- **C2 Drag.** Frozen (M1): `packages/effect-diagram/test/contracts/drag.ts`, `dragTesting.ts` and, core's side,
  `diagram.ts`, held by `test/types/drag-board.type.test.ts`.
  - `Target`, `Session`, `Preview` and `StartOptions`.
  - The diagram's action type `A`; core never defined it.
  - `Diagram.dragTarget`'s signature.
  - What `Session.rebase` returns, which `Conflict.decide` needs.
  - `BoardInput` carries a `PointerSample`.
  - `VarySolver` is a Service, not a Reference.
  - `Stage` names the interactive runtime; motion's is `Page` (D5, settled).
  - Drag renders a `Scene`, the end product under any D1 outcome, so C2 doesn't wait on D1.
- **C3 Layers.** `effect-diagram/Layers` (`headless`, `render`, `browser`, `test`), which every golden program imports.
- **C4 Board.** Frozen (M1): `packages/effect-diagram/test/contracts/board.ts`, `stage.ts` and `boardView.ts`, held by
  the same type test.
  - One `TxRef<BoardDoc>`, with `accept` run outside the transaction.
  - History marks keyed by id.
  - The `Board.make`, `batch` and `Binding` signatures.
  - `BoardView.make` and `plugins`.

## Milestones

### M0: one base and the test infrastructure

_Done 2026-12-14._ Step 8 (`v2/m0-assets`): all eight audited holes were real, each red then green
(`test/AssetsHttp.test.ts`, `test/AssetsSniff.test.ts`); spec 07 §2.2 restated: the library checks the addresses and
hands them to the host's client (`Assets.PinnedHost`), and pinning is the client's. Not built: a pinning client for a
host. `apps/cli` builds no asset layer (a config's `assets` slot supplies one), so it has no default to give.

1. Commit `v2/gate-speed` and merge it into `v2/phases`.
2. Commit the uncommitted work on `v2/p4-drag` and `v2/p4-board` to their lane branches as is, so a working tree is no
   longer its only copy.
3. Merge `v2/p2-seam`. Correct spec 03's ticks to what really landed.
4. `v2/p3-story`: red tests, then fixes, for the duplicate ids (`story.ts:192`), `fromSpec` ignoring `spec.type`, and
   the dropped last keyframe (`animate.ts:118`). Merge, with spec 05 item 3 marked partial until the `film` verb exists.
5. `v2/p3-kits-a2`: fix its type, lint and format failures; check the four C4 snapshots it changes (`elements/lib`
   width 211 → 186). Merge.
6. Build T1–T3 and the no-vacuous-pass rule. Write the standard into specs/README.md.
7. Fix spec 08's program texts (list below).
8. Side lane: the `Assets.layerHttp` security holes, red then green. They are a P0 in spec 07, independent of
   everything else, and about 1–2 days of work.

### M1: contracts and the first golden programs

_Done 2026-12-14._ Item 1: C2 and C4 are frozen as compiled declarations (see "Contracts to freeze"); G3 and G4
already compile against them, after small fixes to their own spec text.

- `Layers` lives in `@effect-diagram/board/Layers`, re-exported as `effect-diagram/Layers`.
- G1, G5 and G6 are golden tests. G1 and G6 pass whole; G5's spy solver is `it.fails` until M4.
- G6 changed `drawTotal`: a text service that dies is now a defect, not an "omitted" problem, for every stream, actor
  and board built on it (a drawing that throws still gives an "omitted" scene).
- `Visual.prepare` draws in `Look.Current` when given no look, so `Look.withOverride` reaches a compiled visual.
- `v2/m1-scene`: all ten audited Phase 1 bugs were real, each red then green, and each red commit carries the law change
  that reaches it (posed groups, sealed roots, id-less relations, modifier order, negative places, nested aligns, concave
  and ringed shapes, trace spurs and zero-area marks, deep-zoom flights in a new `flightLaw`, backdrops round a scene).
  No mutant was planted: the visual laws cannot be pointed at another implementation, so each red commit stands in for
  one. Commits 96f0fca1..c76e1374 fail types and lint (fixed at ef970b20): do not bisect into them. Left open: callout
  content and connector labels fall outside the root's bounds; `strokeScaling` has a unit test and no law.
- Under load (load average over 100, five lanes on one Mac) parcel's laws hit their 120 s timeout twice; each passed
  alone. Capped workers on gpu should end it; if not, it is a flaky test to fix, not to retry.
- D5's rename is in (`v2/m1-page`): motion's `Stage` is `Page`, `Board.stage` is `Board.page`, a film's `stage` field
  is `page`, and `effect-diagram/Stage` is free for M2.

1. Freeze C2–C4 with T3 type tests:
   - curation/04's B1–B7;
   - spec 08's T5 and T6, which no test covers yet;
   - T2 at `Drag.Feel` and `PointerSample`.
2. Build `Layers`, pulled forward from Phase 4.
3. Red then green, for the Phase 1 bugs G1 stands on:
   - root sealing;
   - hash order;
   - relation ids;
   - posed connectors;
   - negative coordinates and `surround([])`;
   - `strokeScaling` dropped in `leaf.ts`;
   - `fromScene` group duplication.

   Each comes with a VisualLaws case and a planted mutant.
4. G1 green: `Layers.headless`, and `Look.withOverride`'s `palette` → `light`.
5. G6 green: the corrected program (`Problem.fixes` and `Patch.applyUnknown`; no `Patch.applyAll` is needed).
6. G5 compiles: add `PngError.cause`.

### M2: Phase 4, drag and board (G3 green)

_Closed 2026-12-15 (see "The close" at the end of "Merged so far"). Led from gpu from 2026-12-14._

- **Merged so far:**
  - The v1 drag set aside as `DragV1`/`DragTestingV1` (4e477800), so C2 is built at its final paths while every
    consumer stays on v1 until it moves.
  - `v2/m2-drag`: C2's algebra and the single-owner actor, held to the contract export by export.
  - `Stage`'s contract types, so the stage and the board's drags can be built against them at once.
  - `v2/m2-board`: the board's commit core on one `TxRef<BoardDoc>`, with `accept` outside the transaction. It adds
    history marks by id, persistence that subscribes before it reads, and interrupt-safe commits. All seven audited
    p4-board bugs were real, and each is held by a test with its mutant.
  - `v2/m2-core`: core's catalog over the new Drag (`Diagram.dragTarget`, `generate`, `moves`, `valueSpec`,
    `Diagram.actor`). Core's v1 API stands aside as `dragTargetV1`/`dragV1` until its callers move.
  - `v2/m2-feel` phase 1: the 18 feel laws, stated over previews and proven on hand-built engines (one correct, 27
    broken).
  - `v2/m2-stage`: `Stage`, `ToolState`, the browser services in `Layers.browser`, `effect-diagram/A11y`, and G3's
    Stage half. It fixed two scene bugs: `withId` now names a part, and a backdrop's own size counts.
  - `v2/m2-feel` phase 2: the feel laws on the real engine, on a 1-D slider and on a flowchart's drags, each law shown
    rejecting the engine's planted kernel mutants. The laws the engine fails are `it.fails`, each naming its fix.
  - G3's feel half: 14 of the 18 laws assert on the kanban; the four continuous laws report that they checked nothing.
  - `v2/m2-board-drags`: the board's drags on the new Drag. `Options.target` replaces `Options.drag`, previews reach
    `State.interaction`, and a drop is one commit, one event and one undo step. A drag held through another fiber's
    change is rebased by `Conflict.decide`, which reads positions as ids (spec 04 §3.2).
  - `v2/m2-drag`'s follow-up:
    - the rebase display (law 14) and the fade of a landed render (law 2);
    - the press as the velocity's first sample;
    - an unguessed start known at the press;
    - a floating part's grab offset;
    - `between` with one live member;
    - a free part's nudge;
    - a page's defects never swallowed.

    Its second round added:
    - the tremor rule;
    - a `between`'s blend kept through a rebase;
    - small landings shown at once;
    - a chain that never goes on from a state that draws no held part (it used to livelock);
    - law 14(c): a reflow pairs marks by part.

    Its third round:
    - `Visual` numbers each mark under the id above it, so a reorder no longer hands one card's ids to the next;
    - `VisualLaws.idsOnce`: no id names two marks or two groups;
    - a continuous drag back at its start lands nothing.

    Every feel list is empty, the slider's, the flowchart's and G3's.
  - **M2's G3 check is met** (757ee0ac). `g3.stage.test.ts` has FINISH.md's two hand-worked assertions, b to column
    2's slot 1 and a release past 56 px. `g3.feel.test.ts` asserts 14 of the 18 laws with no `it.fails`; the four
    continuous laws report that they checked nothing.
  - `v2/m2-view`: `effect-diagram/BoardView`. `make` reads the board through its public `ViewAdapter` alone, through
    one `UiAtom` family. The six plugins (`zoomHud`, `minimap`, `snapGuides`, `build`, `cards`, `copy`) are values a
    page loads one by one. It also fixed the board's camera, which ignored its `CameraOptions`, and a build that kept
    playing in a hidden tab, and added `viewAdapterProxyLaw`. v1's view and its closed `BoardFeature` union are gone.
  - **M2's type check is met** (a101805d): `test/types/drag-board.type.test.ts` passes against the real `Drag`,
    `Board`, `Stage`, `BoardView` and `Diagram`, with only its imports switched. C4 records what M2 added for the view,
    and `boardView-contract.type.test.ts` holds BoardView to it.
  - `v2/m2-view`'s wheel round: the view gives the board only the wheels its `wheelBehavior` says are the board's.
    "zoom" or "pan" takes a plain wheel, "none" takes none, and where it is not given a plain wheel scrolls the page
    and Ctrl or Cmd with the wheel zooms. C4's `ViewAdapter` records `wheelBehavior`, the fourth member M2 added
    (b372c6a8).
  - `v2/m2-interaction`: the six `InteractionLaws` suites, eleven laws, each shown rejecting planted mutants. It fixed
    two real bugs:
    - `ToolState.pointer` was out of step with the board: it dragged inside the 3 px slop, ignored Enter and Space,
      and lost the press that ends a pinch.
    - A press during a film dragged from the state's drawing while the film played on over it. Now the press ends the
      film, whose `play` completes, and drags from the scene on screen. `Stage.play` also ends with its caller and
      with the stage's scope.

    Three `keyboardDragLaw` runs are `it.fails`, each naming a bug in core's catalog or the engine. The interaction
    lane's second round and m2-drag's item 20 fix them.

    Its second round fixed three of core's catalog bugs, each red first with a hand-worked table:
    - a part keyed by its place is now followed through an order move;
    - no line's end is moved onto a group that holds its other end where the layout draws no such line;
    - a free node's pins are in the engine's frame (graph scenes carry `points.origin`).

    It also fixed the layered engine, which never kept an `Order` across its first rank. `capabilitiesHonestLaw` now
    asks for that. The kanban and free-chart `keyboardDragLaw` runs hold. The flowcharts' run waits on m2-drag's item
    20 and on repeat lines (round 3).
  - `v2/m2-v1-out`: every caller is on the new Drag, and v1 is deleted: `DragV1`, `DragTestingV1`, `internal/dragV1`
    and `Diagram.dragTargetV1`. drag imports only scene, morph and motion, and `layers.test.ts` holds it there. v1's
    drag tests were ported, not dropped: the built-in types' feel tests, DragClock, DragPress, docs' posing and
    Parcel's laws. They found 36 bugs the M2 suites missed, each an `it.fails` naming it:
    - the engine's, diagnosed: FIRST_MATCH, JOIN_FADES, HALF_PX and `targetOf`, queued to m2-drag;
    - the laws' own: RACED_REACH, TREMOR_FIRST and REST_IN_TREMOR, for m2-feel-laws, which also gives `blend` on
      Parcel's flaps and `order` the teeth to reject real faults;
    - undiagnosed: CHATTER, STILL_JUMPS, ROUTE_JUMPS, HALO, a rebase over a `between` blended by its join, and docs'
      and Parcel's own, for m2-diagnose.
  - `v2/m2-diagnose` phase 1 found the root cause of every undiagnosed entry on the built-in types and the hand:
    - **The engine's,** each cut down to a slider repro (`test/drag/diagnosed.test.ts`) and queued to m2-drag:
      - CHATTER: `whenFar` undoes a switch its `closest` made inside the stickiness.
      - REBASED_BLEND: a guess-less `between` is matched before its members are placed, so a rebase lets the kept
        scene go at once.
    - **Morph's** (TEXT_SNAPS): `Morph.between` takes a text's words, widths, font and anchor whole from the heavier
      side, so a label snaps halfway through a landing's fade.
    - **The law's or the engine's** (SCENE_GROWS): a landing whose scene grows past the start's moves marks faster than
      the start's diagonal per `admitMs`.
    - **Drawing's:**
      - ROUTE_JUMPS: the router's detour swaps a route whole once a sampled point enters another node's box.
      - HALO: the quadrant chart draws a label's halo only while a dot touches its spot.
  - `v2/m2-feel-laws` fixed the faults the port found in the laws themselves, each red first on a hand-built engine:
    - `reach` checks a drop against the preview it lands from. A drop that races a move lands on the vary the move
      matched, so RACED_REACH flipped on Pie and on Parcel's flaps.
    - `jitter` and `still` reach their still points by a move past the tremor radius, so the first match is a move's.
      Behind them, docs' face finds MOUTH_OUTRUNS and Parcel's box FINGER_AT_REST.
    - `blend` holds a fading frame to the fade the pointer pays for (`paced`), and holds the states the spec doesn't
      list to glide (`statesGlide`). On Parcel's flaps it rejects the lid opening in 10° and 45° steps and a flicker.
    - `order` sets renders that land as soon as asked against renders held to the stop. It now rejects Feel-4,
      Feel-4′ and a kept-weights plant, and it found SNAP_TIMING (a flowchart line's end) and BOX_ORDER (Parcel's
      box).
    - Parcel's feel laws run a test file per group: 68 s on four workers, from 180.
  - `v2/m2-interaction`'s third round, with its answers to the outside audit (9fa0b028):
    - C2's `heldAfter` is told the state its action applies to, and reads the whole patch, chains included. A line that
      an end move makes a repeat is held as `a->b#2`. Bug #15's old test had encoded the wrong key.
    - `Diagram.moves` offers only moves the model takes (`offeredMovesApplyLaw`, in suite 5), and the law fails a part
      offered nothing. A step with no ends (an id'd else) is pressed by its body, and a sequence block's order move
      carries the steps it holds.
    - A line's end is judged by every form the fit may draw a move in, under the target's own layout layer.
    - On a free (manual) layout, pinning one node moves no other. The grid is laid over every node, and an engine that
      honours `Pin` keeps its own frame. RE_GRID and the free layout's SCENE_GROWS flipped.
    - On a board, an edit that lands under a drag shows through the drag's rebase, and a change that plays follows a
      target that moves while it plays.
    - It found SIDE_FLIPS: as a pin moves 1 px, the router turns line a->c onto another side of node c, and the line's
      head jumps 31.66 px.
  - `v2/m2-diagnose`'s phases 1b and 2, with its answers to the outside audit (de0e5bab):
    - **Morph:**
      - a text whose words or face differ crossfades (TEXT_SNAPS flipped);
      - a group blends its transform and opacity by weight (FINGER_AT_REST, HANDS_JUMP and BOX_SMALL flipped);
      - paint reads palette tokens through each state's palette (TOKEN_SWAP);
      - every mix draws each id once, and names its copies past every id;
      - a text past either end is floored as a shape is.
    - **Every docs and Parcel entry has a diagnosed cause,** each cut down to an `it.fails` repro in
      `test/drag/diagnosed-rigs.test.ts`:
      - Eight are the engine's, queued to m2-drag after its current round: SNAP_TIMING, UNASKED (BOX_ORDER),
        FIRST_NO_HOLD, JOINED_REBASE, REGRABBED, COALESCED, THIN_BLEND and GROUP_SHIFT. On 2026-12-15, REGRABBED
        (`actor.ts`'s `Regenerate`) and COALESCED (`kernel.ts`'s `matched`) moved to m2-diagnose's phase 4. Both sit
        outside the files m2-drag is changing.
      - Three are the laws', for m2-feel-laws: WORDS_UNCOUNTED, MOUTH_OUTRUNS's `glides` part, and BOX_BLEND.
      - OPEN_INTO_CLOSED (morph) and FACE_BLEND (Parcel's glint) are m2-diagnose's.
  - `v2/m2-interaction`'s round 4 (4e23aae9):
    - C2's `hasEnds` is told the state pressed, so the engine grabs an id'd else by its body. The red drags it through
      the engine into a narrower nested block.
    - A move into or out of a block carries the part and its run to the nearest place the block holds them.
    - On a board:
      - a look that only paints lands under a drag with nothing played;
      - a change still playing as a drag begins ends there, and the drag's own 120 ms change plays on from the screen.
    - The forms of a board with no width are drawn in an effect wherever its document changes, reading the document
      in a transaction. `formsOf`'s `Effect.runSync` is gone (audit §5.2).
    - `Solver.Placed` carries its `frame`, so `visualGraph` keeps a box that the manual engine pinned past the top-left.
    - `Patch.apply(diagram)` encodes a model once per part, not once per choice: one encode where there were 8.
  - `v2/m2-diagnose`'s phase 3 (5fb0b4e3):
    - **OPEN_INTO_CLOSED fixed in morph.** A line met by a closed outline is retraced out and back, then fitted closed
      to closed, with its ends on the outline's nearest corners. Over many fades its count stays bounded: before the
      fix it reached 510–566 segments in 2,000 fades, after it 27–33.
    - **The docs face's small, blend and jitter entries came out.** MOUTH_OUTRUNS is left only as the law's part,
      which shows with `fadeIn` off (m2-feel-laws).
    - **FACE_BLEND fixed in Parcel.** The pupil and the glint grade with the openness, never faster than it moves.
      PUPIL_AT_REST is restated as EYE_AT_REST (THIN_BLEND's).
  - `v2/m2-drag`'s items 18–27 and its answers to the outside audit's §2 (3e732c1f):
    - **One measure of what one sees,** shared by the engine and `still`. It counts paint, words, path points and
      corners through their maps. A colour is read in OKLab, with lightness through okhsl's toe, premultiplied by its
      alpha. Spec 04's law 2 and law 13 say so.
    - **Ids drawn once.**
    - **The grabbed point is read where it is held,** everywhere the engine reads it.
    - **JOIN_FADES:** a continuous landing that the pointer's travel explains shows at once, and a join's blend is
      drawn by its renders.
    - **Engine fixes:** FIRST_MATCH, HALF_PX, `targetOf` on the start's scene, CHATTER, REBASED_BLEND, SCENE_GROWS (a
      landing that outruns a whole fade fades over as many), NEAR_BLACK and LANDED_BY_IDENTITY.
    - **Audit fixes:** the solver holds an active set of constraints; `startAmong` holds the start only while the start
      shows; a nested `between` is unplaced until its members are.
    - **Audit rebuttals, accepted:** invisible marks, `whenFar`'s hold, a stale `from`, `blendedOf` through fast moves,
      and 2.4's ids (`data-group`).
    - **New KNOWN entries, each owned:**
      - morph's PAINT_SNAPS (`still` on Gantt, GitGraph and Pie) goes to m2-diagnose;
      - FACE_FOLLOW, undiagnosed, goes to m2-diagnose;
      - the laws' PACED_LEVERAGE, OFFSET_ANCHORS, PRESS_OFF_FLAP and OFF_FLAP_WALK (`boxOf` applies a placed mark's
        map twice) go to m2-feel-laws.
    - **Still m2-drag's:** SNAP_TIMING, UNASKED (with TREMOR and BOX_ORDER), GROUP_SHIFT, THIN_BLEND and JOINED_REBASE,
      plus D6 and the toe's slope near white, in its round 5.
  - **The rebuilt explainer** (`v2/explainer`, never merged) is published to the user's artifact. Making it, in Chrome,
    found four browser bugs:
    - a drop announced "put back", because a browser's `lostpointercapture` after `pointerup` was taken as a cancel.
      Fixed on m2-interaction's round 5;
    - a live drawing that stays light under the `attribute` scheme in dark mode;
    - a dragged kanban card drawn under the cards after it;
    - a mind map's mid-drag preview cut off at the board's top edge.

    The last three are the new m2-ui lane's.
  - `v2/m2-ui`'s round 1 (7614bc5b):
    - **Dark mode under the `attribute` scheme:** a drawing and its board now resolve dark under a dark `data-theme`.
      The inline `color-scheme` reads `--ed_scheme`, and the test reads the result from the cascade.
    - **A held part carried past the drawing's edge** shows whole while the camera is at home and the drawing fits.
    - **A held kanban card painted under the cards after it** is the engine's (`view.ts`'s `placedOf`). It is pinned as
      an `it.fails` for m2-drag's round 5.
    - **Still open:** `DiagramView` used on its own under `attribute`. It is m2-ui's round 2, along with real Chrome
      event sequences checked against `ui/testing`.
  - `v2/m2-interaction`'s round 5 (a2a2955a):
    - C4's `forms` doc.
    - A drop is announced from what the board landed. A browser's `lostpointercapture` after a release is no longer
      read as a cancel.
    - A page's `tools` are started and stepped with the board.
    - A defect in one input ends that input alone, logged, and the board answers the inputs after it. Before, a page's
      drag throwing on a press left the board deaf.
    - **D7, by pointer:** a line pressed within an end's 24 px least target (12 px around the end, at the fit's
      scale) takes that end. Pressed elsewhere, it takes its body where its type moves it by its body (C2's optional
      `Target.hasBody`; of the built-in types, only sequence messages qualify). Otherwise it takes the nearer end.
    - **D7, by keys:** Space or Enter picks a message up by its body, and Shift with either picks it up by its `from`
      end.
    - **Spec 04 §5 evidence:** box 4 is met except `A11y.Announcer`, which is built but never called, and box 5 is met
      (`~/Documents/effect-diagram-v2-notes/m2/s5-boxes-4-5.md`).
  - `v2/m2-diagnose`'s phase 4 (5c9630c7):
    - **REGRABBED fixed in the engine:** a regenerating rebase asks for the spec at the drag's grab, in the edit's
      scene. The kernel's `regrab` seam is the mutant.
    - **COALESCED fixed in the engine:** a move is matched at each point coalesced into it, then at its own, as law 12
      asks. RATE_MATCHES is out, and `bugs.test.ts`'s test 4 now holds this.
    - **PAINT_SNAPS fixed in morph:** a paint that one state lacks mixes with clear by the weights.
    - **ALPHA_ROUNDS fixed in scene's `Color.ts`:** alpha is written to four places, because three stepped a whole fade
      by up to 1.37 px of a large diagonal.
    - **New repros:**
      - EDIT_MOVES_HELD (now behind docs' BODY_REBASE) goes to m2-drag;
      - FAINT_WHOLE, what's left of PAINT_SNAPS on Gantt, GitGraph and Pie, goes to m2-drag;
      - FACE_FOLLOW, the laws', goes to m2-feel-laws.
    - **Spec 04 §5, box 1:** met, with runtime tests added for seven pieces that had none
      (`~/Documents/effect-diagram-v2-notes/m2/s5-boxes-1-2.md`). FINISH's three M6 deferrals are confirmed.
    - **Box 2:** met as worded, but only the slider runs under both solvers, and "zero reads of internal memory" isn't
      enforced. Phase 5 adds a vary that isn't linear in its numbers, and the `feel-blind` architecture test.
  - `v2/m2-ui`'s round 2 (992bfc45):
    - **`DiagramView` alone turns dark under `attribute`.** It brings the views' rule for a dark `data-theme` beside its
      svg, in a `span` that draws no box (`display:contents`).
    - **A board's box never takes the page's scroll.** It scrolls a wide drawing across, and nothing up or down
      (`overflow-y:hidden`).
    - **`TestBoard` fires Chrome's own events.** Where a test has a DOM, a press, drag, wheel or pinch reaches the
      view's gesture mount as Chrome's events, in Chrome's order (`ui/hands.ts`). So an event the mount misreads
      reaches the board as it would in Chrome.
    - **Recorded Chrome event sequences:** 19 gestures, with a table of what each does to the board, in
      `~/Documents/effect-diagram-v2-notes/m2/ui-events.md`. Three bugs in m2-interaction's files are pinned as
      `it.fails` for its next round:
      - UNMOUNT_HELD: a view unmounted mid-drag leaves the board holding the part.
      - REMOVED_HELD: a box taken out of the page mid-press leaves the board holding the part.
      - PINCH_SELECTS: a pinch's first finger selects.
    - **Found and routed:**
      - A Kanban card let go over a lane can be put back; it goes to m2-diagnose.
      - A trackpad pinch zooms 1.06× for the fingers' 1.5×; it goes to m2-ui's round 3.
  - `v2/m2-ui`'s round 3 (9f6068d3): **a trackpad pinch follows the fingers.** A wheel with Control zooms by
    `exp(-deltaY / 100)`, which is how Chrome encodes a pinch. Each wheel is capped at what a plain wheel zooms for its
    own delta, or for 100 px if that's more, so a mouse notch zooms as much with Control as without it. The board and
    the stage share the camera, so both change. `unifiedCameraLaw`'s model was restated in step, and it rejects the
    old rule, an uncapped `exp` and a fixed cap.
  - `v2/m2-diagnose`'s phase 5 (fa65f6c7):
    - **INK_SNAPS fixed in morph.** When one state lacks a text's or an icon's fill, it mixes with the ink the text is
      drawn in (the palette's `text`, `text2` for an icon, or black), by the weights. A fill of `none` mixes with clear.
    - **`feel-blind`:** an architecture test that holds the feel laws to reading an engine through `Drag` alone, never
      its memory.
    - **Spec 04 §5 box 2 evidence:** a two-link arm, a vary that isn't linear in its numbers, runs all 18 laws under
      both solvers, and every verdict agrees. A planted solver that moves only the first number holds every law on the
      slider, but the arm rejects it.
    - **Two engine bugs found, pinned as `it.fails` for m2-drag:**
      - PAST_REACH: past a vary's reach, the held part is drawn under the pointer, not where the shown state puts it.
      - FRESH_NUMBERS: a solver that answers unchanged numbers in a new array asks for a render on every sample at rest.
    - **Kanban's put-back is the catalog's spec, not a bug.** Each lane offers one `into` state anchored at its top
      slot, so `whenFar`'s 48 px puts back a card let go over a lane's foot. See Decided.
  - `v2/m2-drag`'s round 5 (6a0a5686):
    - **D6:** `whenFar`'s gaps are optional. A missing one comes from the feel at the press: `gapOut` is `farPx`, and
      `gapIn` is `farPx` less `stickinessPx`. Core's catalog names neither.
    - **SNAP_TIMING:** two states drawn at one place belong to the first listed from the pointer's next move. The side of
      a `whenFar` that the match doesn't show lets go of its picks.
    - **Engine fixes:** UNASKED (with TREMOR and BOX_ORDER), GROUP_SHIFT, THIN_BLEND and JOINED_REBASE.
    - **A landing's fade is paced by the toe:** by how fast it moves what one sees. A fade near white therefore lasts up
      to 1.165 × `admitMs`.
    - **A part on the pointer is drawn over every other mark,** as `withFloating` promises.
    - **EDIT_MOVES_HELD** (law 14(a)): an edit that moves the held part leaves it under the pointer while the pointer
      rests. Once the pointer moves past the jitter, the part glides home as the pointer pays for it.
    - **FAINT_WHOLE:** both measures read a paint that draws nothing as clear, and a text's or an icon's unnamed fill as
      its ink. `still` holds on Gantt, GitGraph and Pie.
    - **Pinned:**
      - MOUTH_FILLS, the docs face, goes to m2-drag's round 6.
      - BYTE_ROUNDS, `still`'s reading of a written byte, goes to m2-feel-laws.
  - `v2/m2-interaction`'s round 6 (cace8748):
    - **One voice.** The board and the stage say what they do through the page's `A11y.Announcer`, once per step, keyed
      "selection", "drag" and "zoom", each throttled to one announcement per 250 ms. Given no announcer, the board makes
      its own, and its view hears it (`Heard`) and shows it in the live region. Spec 04 §5 box 4 is met whole.
    - **A drop's end is settled before the board lets go of it.** Only the drop's own commit settles it, landed or not.
      So a drop the page refuses after another change landed is put back, never dropped. `acceptEffectServicesLaw`
      also drives a keyboard drop held in `accept`.
    - **The keys take a line's other end.** Shift with Space or Enter, again, switches the end held, on a board and on
      a stage. Since `keyboardDragLaw` found it, the keys take a line by an end wherever the line can move.
  - `v2/m2-feel-laws`, merged second (65969152):
    - **`paced` restated:** it bounds only what exceeds `glides`' bound, by the fade the pointer pays for, on every
      frame, fading ones included.
    - **What the laws read, made right:**
      - a mark's box has its whole map applied once;
      - `statesGlide` draws each epoch's states from that epoch's own start;
      - `glides`' rate counts a text's words, a mark's outline points, and what the listed renders move or fade, read
        where the frame's state is as well as at the press;
      - each listed state's anchor is where the pointer finds it, and the grab is held off it.
    - **Twins:** two listed renders whose anchors lie under 1 px apart can't be told apart by the pointer. A step that
      passes within 1 px of both may change each mark by as much more as those two renders change it.
    - **`jitter`** is restated to follow a mark's rate (see Decided). **Law 12** loses its 60 Hz clause, and tests a
      faster run.
    - **Cleared:** PRESS_OFF_FLAP, OFF_FLAP_WALK, OFFSET_ANCHORS, PACED_LEVERAGE, REGENERATED_END (fixed by
      m2-diagnose's REGRABBED), and the docs face's `jitter`.
    - **Pinned:**
      - SEEN_BY_BOX, for m2-drag: the engine's `seenMove` reads boxes alone;
      - FACE_FOLLOW, now Parcel's, for m2-drag's twins fade and `follow`'s twins;
      - LID_JUMPS and LID_SHUTS, Parcel's lid, for m2-diagnose.
  - `v2/m2-interaction`'s round 7 (4ded154f):
    - **PINCH_SELECTS fixed in the board.** A press shows its selection at once, and says it at the release. A cancel or
      Escape before the press moves past the slop puts the selection back as it was, and says nothing. A drag the press
      starts says only the drag's words. `escapeNoHistoryLaw` holds it, and rejects a planted `keepsPress`.
    - **C4's docs, additively:** `ViewAdapter.changes` carries the board's words, through `Heard`, when the page gives
      no announcer. `make` reads `A11y.Announcer` if given.
  - `v2/m2-interaction`'s round 8 (bbc079df): `escapeNoHistoryLaw` draws a press kept within the slop on every model it
    checks. Its random drags reach one rarely, so it now rejects `keepsPress` on the Kanban too, not just the flowchart.
    C4's `Stage.make` reads the page's `A11y.Announcer` if given. m2-interaction has nothing left in M2.
  - `v2/m2-ui`'s round 4 (3604119e):
    - **UNMOUNT_HELD and REMOVED_HELD fixed.** A view unmounted mid-drag ends its drag: the board cancels and puts the
      part back. A view mounted again over the board carries nothing while no button is held. If the board's box is
      taken out of the page mid-press, the board hears the capture lost at the document, and cancels.
    - **Command apart from Control on the wheel.** Command zooms at the plain wheel's rate, under `"pan"` too. Control,
      Chrome's pinch, keeps the pinch's rate. Spec 04 §3's `wheelBehavior` bullet says so. Until C4's `Input` names
      `meta`, `camera.ts`'s `CameraWheel` carries it; m2-ui's round 5 adds it to the contract.
    - **The view's samples carry their events' times and the browser's coalesced points.** A sample's time is its
      event's on the Effect Clock: the Clock's now, less the event's age. A move's sample carries the points
      `getCoalescedEvents()` gives before the move's own, each at its time.
    - **The view's `ChangedBoard` is removed,** and the stale docs on the parts' boxes and the zoom HUD are fixed.
  - `v2/m2-diagnose`'s phase 6 (5c8efa54):
    - **The contrast guard reads a palette token,** and a mix of one with a written colour, at its light and its dark
      colours, each against its own floor. Spec 03 and M5 list what it still skips.
    - **The drop zone over a container is not in yet.** The catalog's zone failed `keyboardDragLaw` and was reverted.
      Three faults block it:
      - LANE_ZONE (pinned): a zone is read off the container's main mark. A Kanban column's main mark is its heading,
        and Cynefin's domains have none.
      - NESTED_HOLDS (pinned): a zone shown holds the pointer even over a smaller zone inside it.
      - A zone as pressed misses where the move draws the part.

      The catalog's walks into containers are `it.fails` in `zones.test.ts`. m2-diagnose's phase 7 takes all of it.
    - **FOLD_JUMPS diagnosed.** With the pointer off a vary's reach, the vary's miss has two minima. When a move ends
      the minimum the solve is in, the solve shows the other at once: 70 px for a 1.5 px move on an L-shaped track.
      Parcel's LID_JUMPS and LID_SHUTS are this, and BOX_BLEND looks like it. It is m2-drag's round 7.
  - `v2/m2-ui`'s round 5 (418fa5e6):
    - **C4's `Input` names `meta` on the wheel,** beside `ctrl`, additively. The board and the stage pass Command
      through their own `Input`, and `CameraWheel` is gone.
    - **`unifiedCameraLaw` draws Command wheels** beside Control's, and states Command's rule: a plain wheel's rate,
      and a zoom under `"pan"`. It rejects a camera that gives Command the pinch's rate, and one that pans a Command
      wheel under `"pan"`.
    - **A real Chrome pass over the merged board** (`ui-events.md`, 21 rows) found no new bug. Rows 2 and 4, a card
      let go mid-lane, wait on the drop zones. It found three warts, all three in m2-ui's round 6:
      - a touch's press blinks the selection;
      - switching a held line's ends shows the board `Idle` for about 2 ms;
      - a wheel under a still mouse leaves the hover on the part that was there.
  - `v2/m2-feel-laws`' round 2 (8ac192d4):
    - **`follow` counts twins:** the grabbed point may lie at the farther of two anchors under a px apart, both within a
      px of the pointer (`twinReach`).
    - **`rateInvariance` rejects the `matched` mutant.** Where the match first changes, the law sends its path again,
      back a step, so a point merged into a 60 Hz frame crosses into a state alone.
    - **`order`'s landings at the stop are bounded.** A drag that asks for another render each time one lands, for
      `2 · admitMs` of samples in a row, fails law 6 with a message instead of hanging (FRESH_NUMBERS).
    - **`follow` reads PAST_REACH.** At rest, 40 screen px past the outermost anchors at each end of its walk, every mark
      lies within 0.5 px of where the shown state's render draws it, the held part included. It reads at rest, not on
      every settled frame, since a settled frame may still be fading a landing in (law 2). Its finds, on the slider,
      the wire, the free chart, the free layout and Parcel's flaps, are pinned for m2-drag's PAST_REACH fix.
      `follow` can't yet tell a part under `withFloating` from one drawn wrongly; that is m2-feel-laws' round 3.
    - **TWIN_TREMOR pinned:** tremor carries the lamp's blend across two twins 0.51 px apart, and dims it 83.04 px
      against the 79.97 its rate allows. It is m2-drag's, with the twins fade.
  - `v2/m2-diagnose`'s phase 7 (b65fc327), the drop zones end to end:
    - **What a zone covers:** the box round every mark that draws its part, not its main mark alone (LANE_ZONE). A
      Kanban card let go anywhere over a lane lands in it. A Cynefin domain, drawn with no main mark, has a zone.
    - **Nested zones:** of two zones that hold the pointer, the smaller takes it (NESTED_HOLDS). `flick` and
      `nestedReflow` find no period-2 over nested zones.
    - **A zone's reach:**
      - Past its box, a zone's gap is the distance to where its move draws the part, as a `fixed`'s is there. It is
        read when the render lands, and owes the admission until then.
      - A zone shown gives the pointer up within the stickiness of where another move draws the part, unless its own
        move draws it there too.
      - The keys aim at a zone's reach.
    - **The catalog's `into` is a drop zone** over the container as pressed, on all 20 types with a parent reference.
      - A container round the part's own keeps its state, guessed at its middle.
      - The moves, their keys and their order are unchanged.
      - `dropTarget`'s doc, in `Drag.ts` and C2, says what a zone is.
    - **Open:**
      - The gate runs `keyboardDragLaw` on Kanban and Flowchart alone. Run on every type, it fails on Quadrant,
        Treemap and Wardley.
      - A move into Cynefin's full confusion has no place the keys reach.

      Both are m2-diagnose's phase 8. A zone's reach isn't carried across a rebase (`rebase.ts:91`); that is
      m2-drag's round 7.
  - `v2/m2-ui`'s round 6 (94892c2e):
    - **A touch's press waits in the gesture mount until it is known** (decided):
      - a touch scroll gives the board nothing, and a pinch gives it only the pinches, so neither blinks the
        selection;
      - a tap selects at its release;
      - a touch drag gives the press, at its own point and time, at its first move.

      `TestBoard`'s hands gain fingers.
    - **Switching a held line's ends goes straight from one hold to the other,** on a board and on a stage, never
      `Idle` between.
    - **A wheel or a pinch moves the hover with the board,** in the state that shows the camera: `publish` moves the
      camera under the state's lock.
    - **Open, m2-ui's round 7:**
      - a touchscreen pinch hovers the part under its midpoint;
      - a zoom key, the page's camera or a page scroll leaves the hover stale;
      - a mouse's press joined by a finger reads as a pinch.
  - `v2/m2-feel-laws`' round 3 (2d859b08):
    - **BYTE_ROUNDS cleared.** `still` allows a written colour its rounding. For a fill's or a stroke's change, the
      bound's 0.5 px becomes, where that is more, the most that half a byte in each channel of each of the two frames
      moves the colour as the law reads it. A fade 2 bytes a frame past pace still fails.
    - **`follow` knows a floating part.** `Driver.floats`, which is optional, says which matches float, and
      `DragTesting`'s engine answers it from the spec. Past the reach, at rest, a floating part's grabbed point lies
      within 0.5 px of the pointer, and every other mark within 0.5 px of its render.
    - m2-feel-laws had nothing left in M2 until TWIN_TREMOR came back to it (see Decided).
  - `v2/m2-drag`'s round 6 (2805d844):
    - **MOUTH_FILLS fixed in the drawing.** The docs face's mouth is one closed shape at every openness, and its fill
      grows with its area. Shut, the same 7 points run out and back, with round ends.
    - **PAST_REACH:** past a vary's reach, the held part is drawn where the numbers shown put it, gliding there as the
      pointer pays. A floating part stays on the pointer. `follow`'s finds on the slider, the wire, the free chart and
      Parcel hold.
    - **FRESH_NUMBERS:** a solve's numbers are new only where they move the grabbed point, so a solver that copies
      them asks for no render at rest.
    - **SEEN_BY_BOX:** a blend's leverage reads its members' outlines' points, as `glides` reads the listed renders.
    - **SWITCH_SHOWN:** a vary takes the grabbed point's offset from its guess where its start draws it, before its
      first render lands.
    - **FACE_FOLLOW:** a landing may change each mark as much as the twins the pointer passed change it. `follow`
      holds on the face.
    - **EDGE_STUCK:** a vary solved to its constraints' edge reads its slope a step back, and follows the pointer back.
    - **Pinned:** REST_CYCLE. At rest past its anchors, the free layout's vary is recalibrated against a render rounded
      to 0.1 px, so it asks for a render at every sample.
    - **Open, m2-drag's round 7:**
      - FOLD_JUMPS, with Parcel's LID_JUMPS, LID_SHUTS, LID_FOLLOW and BOX_FOLLOW;
      - BOX_BLEND: a steady walk under the jitter is read as tremor;
      - REST_CYCLE;
      - the zone's reach across a rebase;
      - TWIN_TREMOR.
  - `v2/m2-diagnose`'s phase 8 (deeb6521), the keys reach every move a pointer can make:
    - **`keyboardDragLaw` runs on every type with moves,** at 50 runs each; Kanban and Flowchart stay at 200. Info,
      Radar and Venn have no moves, and their tests say so. It adds 17 s to the keyboard file on one worker, and
      nothing to the gate, since that file runs beside `drag-feel`'s.
    - **Quadrant and XY chart:** a key steps along the grid a drop rounds to, from where a drop leaves the value. So a
      key's move is the edit its drop lands, as `Diagram.moves` offers it. A value's states are drawn to a millionth
      of that grid.
    - **Cynefin's full confusion:** each item it counts is drawn at its "+N more" as a box with no paint, its place.
      An item moved into a full confusion lands there, by the pointer or by the keys. A press on the "+N more" takes
      the last item it counts.
    - **Pinned for m2-drag's round 7:**
      - PLACELESS: three moves draw no held part. They are a Treemap node out of its section, a Wardley link's `to`
        end onto its own pipeline, and a Swimlane line onto an empty lane. None can have a place today, so the pointer
        must not make them either. The engine is to refuse a state or a zone whose render draws no held part, as it
        already refuses a state the drag would go on from that draws none. Wardley's 50-run test waits on it too.
      - REBASED_REACH: a zone shown by its reach loses it across an edit, and owes the 64 px admission again.
    - **Open, M5:** `Diagram.moves` still offers the three moves PLACELESS bars, so an agent can make an edit the
      drawing leaves out (see M5).
  - **The close (2026-12-15), by the user's call.** M2's two criteria, G3 green and the type test against the real
    modules, had been met for some 15 hours while the lanes kept finding edge cases. An outside audit
    (`audit-2026-12-15.md`) counted 700 full gates. The user closed M2 and set the lean process (see "Lane process").
    The last batch merged:
    - m2-feel-laws' round 4 (64beaccd): `betweenExactAtVertices` allows twins, each mark as far off as they draw it
      apart, plus 0.05 px; TWIN_TREMOR pinned on a lamp that winks with the twin that weighs (94.87 px against 75.89);
    - the gate speed-up (`origin/v2/m2-gate-speed`, 914de4d9): the feel laws cache pure scene reads, skip what has no
      pairs, short-circuit identical frames, and posing's feel tests run one `dragFeel` per part;
    - m2-drag's FOLD_JUMPS (5e14fdcf): a vary's numbers shown are paced to what the pointer's move explains;
    - m2-ui's items 1 and 2 (4d826cf8): the hover follows the mouse, and a pinch is two fingers;
    - the speed-up's follow-ups (c3988608): `drag-feel.test.ts` split by target into four files that run side by side
      (127 s on one worker, 39 s on four); Parcel's feel laws one `dragFeel` per group (the same results, no faster:
      checking the laws is the cost); `keyboardDragLaw` at 20 runs, where Wardley still fails, on another case.

    m2-drag's and m2-ui's unfinished work is parked on `v2/m2-drag-parked` and `v2/m2-ui-parked`. Everything left
    open is in M5's "Parked at M2's close".
- **Decided:**
  - After a rebase, the engine keeps the shown scene until the fresh render lands, and it animates the reflow over at
    least 150 ms. Spec 04 §3.2 asks for both, and law 14 is stated over the previews, so this is the engine's work,
    not the host's.
  - A render that lands while the pointer rests fades in by time (law 2, `still`: no jumps), as spec 04 says. Spec 04
    is not loosened.
  - Until the engine follow-up lands, the feel suite marks the laws it fails `it.fails`, each naming its fix.
  - A tremor sample never makes the first match: while the pointer stays within the tremor radius of the press, the
    match stays the start's, even over a `between`. So a press held still changes nothing (law 2, `still`).
  - A landing whose marks all move under 0.5 screen px from what is on screen is shown at once, unfaded.
  - A continuous drag whose scene is back within 0.5 screen px of its start's lands nothing. A drag out and back is
    no edit; `chainRoundTrip` loses its continuous escape.
  - The drag in hand owns the screen: a `Stage.play` begun during a drag shows no frame and completes at once, as a
    press ends the films already playing.
  - Wherever the engine reads where a grabbed point is, it reads where the point is drawn: the pointer less the press's
    offset, as `Drag.targetOf` and the floating part already do. A press inside a part's box has no offset; a line's
    end has one, and so does a press beside a small mark (the board's 24 px least target, WCAG 2.5.8).
  - Core's catalog offers no move of a line's end onto a group that holds its other end wherever the layout draws no
    such line.
  - A fade hides a discontinuity. A continuous match (a vary at new numbers, a `between`'s blend at new weights)
    tracks the pointer while it moves and doesn't trail it. A switch of match, a landing at rest, and a landing that
    moves marks further than the pointer's movement explains still fade. This replaces the earlier call to judge blend
    trailing by hand in M6, because `follow` and `blend` catch it on the hand, docs' face and Parcel's flaps.
  - M2 fixes the feel bugs the ported v1 tests found before it closes. They are bugs in M2's own engine and laws.
    ROUTE_JUMPS, HALO and SIDE_FLIPS are the exceptions. Each is a drawing that is discontinuous by design (SIDE_FLIPS:
    the router turns a line onto another side of a node), and fixing it changes what a layout or a chart shows. They
    move to M5, and their `it.fails` stay until then.
  - Law 2's `v_max` is the diagonal of the scene the drag started on, per `admitMs` (spec 04 §4.1, amended). A landing
    whose marks would outrun it fades in for longer than `admitMs`, as the spec's "at least" allows. So SCENE_GROWS is
    the engine's: bounded speed is the point of the law, and a re-layout that grows the scene doesn't raise the limit.
  - A text mix is continuous. Where two texts' words or font differ, `Morph.between` crossfades them, so a label
    doesn't snap halfway through a fade. This is fixed in M2 because law 2 catches it. M5's morph work is unchanged.
  - C2's `Target.heldAfter` gains the state its action applies to, as a fourth parameter. A line keyed by its ends
    that becomes a repeat is drawn as `a->b#2`, and only the model can say so. The change is additive: a target that
    ignores the parameter still type-checks.
  - The drag in hand owns the board's screen too: a change that lands under a drag shows through the drag's rebase
    (law 14), never as a board film over it.
  - In a free (manual) layout, pinning one node moves no other: each unpinned node keeps the place the grid gave it.
  - `order` (spec 04 §4.1 item 6) reads arrival as when each render lands, not only the order renders land in.
    Renders that land as soon as asked and renders held to the stop must settle on the same match, with continuous
    marks within 0.5 screen px. An engine that renders one at a time can differ only in when its renders land, so the
    narrower reading could reject no fault of it. A drag's outcome must not depend on its renders' latency.
  - `blend`'s `paced` agrees with a continuous match that tracks the pointer. A continuous landing within `glides`'
    bound (twice the listed rate per px of the pointer, plus 0.5 px) is explained by the pointer, and may land
    unfaded. `paced` bounds only what exceeds that, by the fade the pointer pays for, on every frame, fading ones
    included. The fade turned off is then caught by `still`, where a landing at rest shows whole, rather than by
    `blend` on a continuous walk. m2-feel-laws restates it. m2-drag merged first, at 3e732c1f, with its branch green
    and the laws' entries named (PACED_LEVERAGE among them). So m2-feel-laws merges second, and clears those entries.
  - TOKEN_SWAP, WORDS_UNCOUNTED, SNAP_TIMING and BOX_ORDER are M2's, like the ported tests' other bugs. Each is a
    discontinuity or a timing dependence in M2's engine, morph mix, catalog or solver, and M2's laws catch it.
  - C2's `Target.hasEnds` gains the state, as `heldAfter` did, and the change is additive. An id'd else in a sequence is
    a step with no ends, and only the model can say so, so the engine grabs it by its body, as the catalog does.
  - The engine's "nothing visible changed" measure and the laws' colour reading measure lightness with okhsl's toe.
    OKLab's L reads the first 8-bit step out of black (#020101 to #000000) as 62 px of a 120 Hz frame's 64, a change
    nobody can see. With the toe it reads 15 px.
  - A text mixed between different line counts keeps its id's box continuous, so its size dips in the middle of the
    mix (7.45 where both ends are 10). Centring at the mixed size would jump the box 6.25 px, which `small` and `blend`
    reject. M5's morph work may revisit it.
  - An example's look may change to clear a feel law. Parcel's glint used to fade 0.6 in one 1.39 px step
    (FACE_BLEND). Now the glint and the pupil grade with the eye's openness, half shown at each band's old middle and
    reaching nothing 0.6 below it. So a shut eye shows a faint, thin pupil (0.36) and glint (0.2) inside its sliver.
  - On a board, a drag that begins while a change plays replaces it with its own 120 ms change from the screen, the
    held part at the pointer. A stage freezes the change instead. The board can't, because its drag runs on the
    state's drawing, which is the change's end. A look that only paints, landed under a drag, shows as the drag ends.
    Spec 04 law 14 states both.
  - `ViewAdapter.forms` is drawn where the document changes, never on the read. It is empty once the board has a
    width. Every document write goes through `committing`, which draws the forms, so a new write path must too.
  - `Patch.apply(diagram)` keeps each model's encoding, which assumes a model is never mutated in place.
    `Solver.Placed.frame` is optional. A custom solver that keeps content past the top-left edge must set it.
  - **One voice:** the board speaks through `A11y.Announcer`, and `BoardView` shows the announcer's words in place of
    its own live region. So a board with no view, and the stage, speak too, as `A11y.ts`'s doc and spec 04 §3.3 say.
    A drop is announced from whether the board landed it, never from the version having moved, since an async
    `accept` can refuse a drop while another edit commits. Both are m2-interaction's round 6, so that box 4 is ticked
    whole in M2.
  - **D7's keys reach both ends of a line,** as the pointer does. Round 6 gives the keys the `to` end.
  - **Law 14(a) covers an edit that moves the held part.** While the part is still drawn, the drag in hand keeps the
    grab within 0.5 px of the pointer, whatever the edit does to it (EDIT_MOVES_HELD).
  - **A paint that one drawing lacks reads as clear,** in the engine's measure and in `still`'s alike (FAINT_WHOLE).
    Before, it read as unread, which hid a snap between none and a colour.
  - **While a drop waits for the page's `accept`,** another change that commits plays on screen, and the part shows in
    hand until the page answers. Holding the screen would delay a collaborator's edit for as long as the page takes.
  - **The view passes the browser's coalesced points, at the events' own times** (m2-ui's round 4). Today no sample from
    a browser carries any, so the engine's coalesced matching (law 12) runs only in tests.
  - **MOUTH_FILLS is the drawing's to fix.** A fill that turns from nothing to whole, with no travel to explain it, is a
    discontinuity, and the engine is right to fade it in. So the docs face draws its mouth as one closed shape at every
    openness, and its fill grows with its area. Both measures count a paint change as whole, whatever the mark's area.
    Weighing a change by area is not M2's.
  - **A written colour is allowed its rounding.** Colours are written to whole sRGB bytes, the format every SVG consumer
    reads. Each frame's colour is off by up to half a byte, so a change between two written frames can be off by a
    whole byte. `still` allows a change that much past pace and travel, as a position is allowed its rounding
    (BYTE_ROUNDS, cleared in m2-feel-laws' round 3). Half a byte, decided first, counted one frame only: at mid grey
    the entry runs 0.61 of a byte past.
  - **`jitter` follows a mark's rate.** Tremor may move a mark 4 px × the larger of 1 and the rate at which the listed
    renders move it, with no 0.5 added. A mark at 1 px a px or less keeps 4 px. The docs face's mouth, at 2.26 px a px,
    gets 9.05 px; the engine moves it 4.26 px.
  - **`follow` counts twins** (FACE_FOLLOW). Within 1 px of the pointer, its bound reaches the farther of two listed
    anchors under 1 px apart. The pointer can't tell them apart, so the engine may show either. The engine's fade
    counts twins too (m2-drag's round 6).
  - **Twins under tremor** (TWIN_TREMOR). The engine holds one twin under tremor and doesn't swing between them.
    `betweenExactAtVertices` allows twins, as `follow` and `blend` do. A drawing that changes faster than the pointer
    can resolve, such as a lamp that dims between two values whose anchors lie 0.25 px apart, is the drawing's fault,
    as MOUTH_FILLS was. So TWIN_TREMOR's rig lights its lamp by which twin weighs. The law and rig changes are
    m2-feel-laws' round 4, and the hold is m2-drag's round 7.
  - **Command with the wheel keeps the plain wheel's rate.** Only Control, which is Chrome's pinch, zooms at the
    pinch's rate. A Mac trackpad's two-finger scroll with Command then zooms 1.5× for 300 px, not about e³ with its
    momentum on top. The gesture mount reports Command apart from Control. m2-ui's round 4 did it (3604119e).
  - **A press cancelled before it moves leaves the selection as it was** (PINCH_SELECTS). A pinch's first finger, or a
    touch the page takes for a scroll, neither selects nor clears.
  - **A part let go anywhere over a container lands in it.** Core's catalog makes each `into` a drop zone, with
    today's `into` choice.
    - The zone covers the container as drawn at the press, its body as well as its main mark.
    - It also takes the pointer where the move into the container draws the part, so the keys and the pointer agree
      (`keyboardDragLaw`, unchanged).
    - Of two zones that hold the pointer, the smaller takes it.

    A Kanban card let go over a lane lands first in that lane. Placing it among another lane's cards by where it's let
    go (spec 08 G3's one state per slot) comes later; it is not M2's. Phase 6 found the faults this needs (LANE_ZONE,
    NESTED_HOLDS), and phase 7 fixed them (b65fc327).
  - **The keys reach every move a pointer can make** (WCAG 2.1.1). A move with no place gets one the keys reach. If a
    move can't have a place, the pointer can't make it either. `keyboardDragLaw` runs in the gate on every type that
    has moves. This is m2-diagnose's phase 8.
  - **The hover follows the mouse.** The board remembers a mouse's or a pen's last point. Every camera change (a wheel,
    a pinch, a zoom key, the page's camera) and a page scroll re-hover there. A touch never hovers. A pinch is two
    fingers: a finger that lands while a mouse or a pen holds a press is ignored. This is m2-ui's round 7.
  - **A vary doesn't jump at a fold** (FOLD_JUMPS). When a move ends the minimum of its miss that the solve is in, the
    engine paces the solve toward the other, against what the pointer explains. The laws are not loosened.
  - **A touch's press waits until it is known.** The view sends it at the touch's release, or at a move the page
    can't take, each at its own time. A touch the page takes, or one that a second finger joins first, sends nothing.
    A mouse's or a pen's press goes through at once. So a touch scroll or a pinch never blinks the selection, and
    once the board has a press, it still shows its selection at once.
  - **A text's or an icon's missing fill is its ink,** not clear, in morph's mix and in both measures. A fill of `none`
    reads as clear.
  - **Under `attribute`, `DiagramView`'s root is a `span`,** so that it brings its own dark rule. It can't then sit
    inside another svg. Under the other schemes it is the svg, as before.
  - **The feel is read in screen px at the press's zoom,** and a drag session's camera is fixed for the drag's life.
    Spec 04 is amended to say so, not the engine (`engine.ts:57`). M3's page tools must end a drag or carry the
    camera into it.
- **Outside audit** (2026-12-14, of `v2/phases` @ 606c4649 and the running lanes): the report is
  `~/Documents/effect-diagram-v2-notes/m2/audit-2026-12-14.md`. Each lane has its findings, to fix red first or to
  answer with evidence:
  - **m2-feel-laws:**
    - `paced`, as decided above;
    - `statesGlide` draws across epochs from the press's state;
    - `boxOf` in `feel/space.ts`.
  - **m2-drag:**
    - the solver's `heldBy` probe, and constraints that are coupled;
    - `seen.ts` measured against `still`'s measure;
    - `match.ts`'s hold and `startAmong`;
    - duplicate SVG ids from `ids.ts`.
  - **m2-diagnose** (answered at de0e5bab):
    - A three-way nested blend that pops a carried copy: fixed. A blend's copies are told apart by how much each is
      drawn, not by how their ids are spelled.
    - Duplicate `~k` ids: fixed.
    - Authored `foo~1` marks taken for copies: fixed.
    - `laidIn`'s widths: the audit is wrong, because glyphs are drawn to the widths, as `textLength`.
    - `laidIn`'s font size across different line counts: right, and kept (see "Decided").
    - `text.ts` missing from morph's `etc/files.txt`: fixed.
  - **m2-interaction** (answered at 9fa0b028):
    - `hasEnds`: partly right.
      - An id'd else was grabbed by its end. That is fixed in the catalog, and comes to the engine through C2's
        `hasEnds` in round 4.
      - Notes were offered moves all along.
      - Blocks got none because their order moves left their steps behind. That is fixed, and the law now fails a part
        that is offered nothing.
    - `endAfter` reads only the first patch op: fixed.
    - A stale `ctx` in `carry.ts`: wrong, because `pairsByPart` reads only the tally. The edited `ctx` is passed anyway.
    - The free layout's normalise skip: wrong. The extent starts at the origin, and a pin keeps its own frame.
    - `drawnBy`:
      - It is right to read every form.
      - Not reading the target's own layer was a real bug, now fixed.
      - `movesWith`'s cost, a `Patch.apply` per choice: fixed in round 4.
  - **Debt:**
    - `board.ts`'s `formsOf` (M2, 81fbdf7e) ran `Diagram.responsive` with `Effect.runSync` and read the doc outside a
      transaction. Fixed in m2-interaction's round 4 (4e23aae9), before M4 brings an async solver into `draw`. The
      red was a measure that waits, under which `runSync` died.
    - The board's three others are from before M2, and join M6's Phase 0 list.
  - **Spec 04 §5's boxes:** each is ticked on its own. Two lanes are gathering the evidence (2026-12-15):
    m2-diagnose for boxes 1 and 2, and m2-interaction for boxes 4 and 5. Each box names what M6 still owes:
    - `layerCobyla` is not Powell's COBYLA yet;
    - drop zones are boxes (hulls come in M6);
    - `between` blends by Delaunay (natural neighbour comes in M6).

- **Drag:**
  - Code:
    - A single-owner actor (`Queue.sliding(1)`, `PubSub.sliding`, `TxRef<Status>`) replaces `engine.ts`.
    - Keep the combinators, `between.ts` and the solver maths.
    - Wire the catalog in core and `Diagram.dragTarget`.
  - Feel laws, rewritten:
    - zoom 2 really runs;
    - `small`, `reach` and `still` lose their escape hatches;
    - `rebase` gets a changed scene;
    - coalesced samples are generated;
    - the flick check can actually fire;
    - laws run against any engine, not `Engine.launch`.
  - Planted mutants: no admission cap, no hysteresis, stale `pointerSeq`, float `matchId`.
  - A trivial 1-D slider passes every feel law first, before any diagram target is tested.
- **Board,** in parallel with drag once C2 and C4 are frozen; its commit core doesn't need drag:
  - Restart the commit core.
  - History marks by id.
  - Persistence subscribes before the snapshot.
  - Fix the A11y wedge.
  - An interrupt-safe commit.
  - Wire rebase and ToolState.
  - Build Stage, `effect/ui`, and `BoardView.make` with plugins.
  - InteractionLaws: 6 suites, each with planted mutants.
  - Tests for two commits that contend, an interrupt mid-commit, undo marks after history is trimmed, and appends made
    while persistence is being read.

### M3: Phase 5 (G4 green)

_Done 2026-12-15, in three one-round lanes merged as m3-agui (bc0c24b5), m3-cli (c1812096) and m3-sync (0018b0e1), and gated once._

**Exit bar.** M3 ends the moment these pass. Anything else found on the way goes to M5 or M6 as one bullet.

- [x] EventLog with HLC as `Board.Persistence` (`effect-diagram/Board/EventLog`), plus `eventLogHlcConvergence` with
      non-converging mutants (m3-sync). Boards replay the log in HLC order and ask `accept` again; the law runs on a
      kanban worked by hand, and rejects replay by integer version, replay without `accept`, and a compaction that
      keeps the log's order.
- [x] Type tests E2 and E3 (m3-sync). E2 turns off the Effect language service's `missingEffectContext` on the one
      line whose error it shows, as `motion.type.test.ts` does: `@ts-expect-error` doesn't reach that diagnostic.
- [x] G4 green (m3-sync, `golden/g4.test.ts`). Spec 08's program maps with `effect/Array`, and deletes with
      `Patch.remove`.
- [x] `LayerRef` live reload: a cli `--watch`, and its docs (m3-cli, c1812096). The config's layers live in Effect's
      `LayerRef`; a change invalidates the build, which releases it, and runs again on the next.
- [x] DNS resolve-and-pin by default in apps/cli (m3-cli, c1812096). The host's `HttpClient` resolves each name,
      checks every address with `Assets.isPublicAddress`, and sends to a checked one under the name's Host and SNI.
- [x] AgUi's `animate` verb (m3-agui, bc0c24b5): each call's animation is previewed as keyframes, in a `CUSTOM`
      `effect-diagram/animation` event after its result.

The page tools during a drag, Safari's trackpad pinch and touch on a real phone moved to M5 (see "Parked at M2's
close").

### M4: Phase 3 for real (G5 and G2 green)

_Closed 2026-12-15, in four lanes merged into `v2/phases`: m4-solver, m4-visual, m4-motion and m4-g2._

**Exit bar.** M4 ends the moment these pass. Anything else goes to M5 or M6.

- [x] The Solver wiring, G5 green (m4-solver, 6fd4a72e).
- [x] C1 frozen, and the Visual pilot of D1: flowchart, sequence and pie draw a Visual, measured (m4-visual, 05a8cec1).
- [x] Carry for animated marks, the last frame's overlays, the five `visualSignal` faults, `awaitSettled` when its
      scope closes (m4-motion, 257cff70); also a pinned camera zoom now flies, and the audit skips text wholly off the
      frame (e20d5e38).
- [x] The worker pool on interrupt, `bake` at scale 0, the encoder layer and `Layers.render`, G2, and spec 06
      restated to the measured figure with a recorded v2 reel run (D3; m4-g2, 9ae12a6b). G2 is 3000 ms and 91 frames;
      4 of its 7 tests pass, and 3 are `it.effect.fails` moved to M5: the morph's entering labels (the token contrast
      gap), and the audit at 14 px with the end-to-end run it gates (labels cut at the frame's edge by the 1.65× zoom).

**D1 pilot, measured** (`bench/kits.ts` under node, heap over 20 draws, median of 5). The scenes are byte-identical, so
small-edit movement is unchanged; the gain is a real `PreparedVisual` (Stage 2 by part key, a part's box).

| Type      | Alloc per draw        | Lines                             |
| --------- | --------------------- | --------------------------------- |
| flowchart | 2.17 → 3.40 MB (+56%) | 210 → 216, plus `visual.ts` (122) |
| sequence  | 1.30 → 2.31 MB (+78%) | 317 → 324                         |
| pie       | 0.72 → 1.16 MB (+61%) | 417 → 422                         |

Shared plumbing: `pipeline.ts` 246 → 296 lines. The order and chart kits were already over 1.5× v1 in
`kits.ts --check` before the pilot.

The items below are the detail.

- **Solver wiring.**
  - `draw` reads the optional Solver and runs `solveAll` concurrently, in place of the 32-round loop.
  - `visualGraph` and `prepare` read the context; `prepare` reads `Look.Current`.
  - G5's spy-solver assertion (a 41-node model reaches the solver) goes green. It fails today.
- **The Visual migration**, scoped by D1. Freeze C1 first.
- **Red then green, for the motion and render bugs G2 stands on:**
  - carry for animated marks;
  - the last frame's overlays;
  - the five `visualSignal` faults;
  - `awaitSettled` when its scope closes;
  - the worker pool on interrupt, with the Node skip at `render.test.ts:129` removed;
  - `bake` at scale 0.
- **Spec 06:**
  - an honest allocation figure;
  - the 64 KB/frame target kept or revised (D3);
  - a recorded v2 reel run.
- **G2 green:** the encoder layer and `Layers.render`.

### M5: the rest of the audited bugs and the weak laws

_Closed 2026-12-16, in six lanes merged into `v2/phases`: m5-board-ui-sync (400a2d2f), m5-core-cli (f454f094),
m5-layout-laws (09caac79), m5-morph-motion (0f63ddcf), m5-drag-parked (c5a5a762) and m5-mutate (29bb2903). One solo
gate after the five bug lanes (136 s); its one failure, `Diagram.moves` offering `stay` once an `onDrop` adds to its
patch, was fixed in 5f0bcc0f; one more after m5-mutate (`READY_WORKERS=4`, 257 s). What a lane left goes to M6 ("From M5's lanes") or to the user (scope calls, below)._

- [x] Board and sync (m5-board-ui-sync): the camera's double re-hover and framing race, m2-ui's item 3, the gesture
      catches, a refused write no longer stalls pulls, the replay's author, the setup's misuses, G4's
      `keepEdgesAttached` on a delete; 9 of 13 items.
- [x] Core and CLI (m5-core-cli): `Stream.peel`, `Effect.context` in AgUi and video, `Kanban.move`, AgUi's `fps` bound
      and second compile, the preview's keyframes, the CLI's address fallback and retry, `--watch`, `Cli.Config`'s
      `HttpClient` slot; all 9 items.
- [x] Layout and laws (m5-layout-laws): chart scales, ELK orphans and parent cycles, `FIXED_*` (unhonored ones now
      reported), the M5 laws list; the Solver's part and the D1 allocation cut stay open.
- [x] Morph and motion (m5-morph-motion): the token contrast gaps, `tween.ts`'s keys, the line-count dip, `extend` and
      `loop(loop(s))`, `FontSet` equality, the opacity carry, `strokeWidth`, overlay ids, a Player double-rate bug, 7
      laws strengthened; one morph engine, crossfade/hold and G2's entering text stay open.
- [x] The parked drag work (m5-drag-parked): the rest freeze, `nearestNumbers`, REST_CYCLE, REBASED_REACH, PLACELESS
      (engine, Wardley and Swimlane; new `Diagram.Options.placeless`), the catalog's reach through `onDrop`,
      `betweenExactAtVertices`; BOX_BLEND and TWIN_TREMOR stay `it.fails`.
- [x] Soak run on gpu (`bun run soak`, seeds 624923..624932, 50 runs over 33 types, 9m51s): 42 failing, every one
      already failing at M4's close (1d008edf). Filed under M6 with replay tokens.
- [x] T6 (m5-mutate, 6927a6f1): `bun run mutate <pkg...> | --all [--sample N] [--seed S]`. It generates mutants from
      the TypeScript AST, picks the tests that ran each mutant's statement in one instrumented clean run, and serves
      the mutant through Vite's `load` hook, never into the workspace. The first baseline is below.

**T6 baseline** (`--all --sample 12 --seed 1`, 68.8 min on a loaded box). Score is (killed + timeout) over all but
errors; a mutant no test runs counts against it. With 12 a package the 95% interval is about ±25 points, so goal 2's
bar can only be coarse until a larger sample runs. `effect-diagram`'s src only re-exports.

| Package | Mutants | Score | Package | Mutants | Score | Package | Mutants | Score |
| ------- | ------: | ----: | ------- | ------: | ----: | ------- | ------: | ----: |
| agent   |   1,208 |   58% | grammar |     398 |   92% | scene   |  11,431 |   42% |
| board   |   4,891 |   83% | layout  |  10,338 |   67% | testing |  10,823 |   42% |
| cli     |     790 |   58% | morph   |   3,730 |   67% | text    |   1,786 |   58% |
| core    |   8,814 |   83% | motion  |   6,936 |   67% | types   |  26,649 |   75% |
| doc     |   2,319 |   67% | render  |   4,578 |   58% |         |         |       |
| drag    |   8,315 |   50% | scale   |   1,195 |   75% |         |         |       |

Overall 127 of 180 sampled mutants killed (about 71%). The three weakest:

- scene (42%): geometry constants and comparisons in `visual/route.ts`, `outline.ts`, `space.ts` and `anchors.ts`,
  each run by 1–5 test files; `Camera.ts:119` runs in no test.
- testing (42%): the laws' own tolerances and guards (`visualLaws`, `morphLaws`, `motionLaws`' window check,
  `sceneLaws`, `attached.ts`), thresholds no planted mutant tests.
- drag (50%): feel boundaries (`rate.ts`, `view.ts`, the invariance law) and equality flips in `Drag.ts:269` and
  `glide.ts:162`, run by up to 95 files and pinned by none.

The items below are the detail.

- **Bugs:**
  - morph:
    - one morph engine, `Transition.between` built on `Morph.between`;
    - the contrast guard's gaps: a text whose ends are both tokens, a token background, and a `Transition` text with
      a token end go unguarded; `"crossfade"` can reach zero contrast, and `"hold"` jumps;
    - `tween.ts`'s undefined keys;
  - `extend` on curved signals, and `loop(loop(s))`;
  - `Camera.interpolate` at deep zoom, checked against the `-asinh` closed form;
  - trace's collinear end and zero-area marks;
  - `FontSet` equality;
  - `Stream.peel` before `ExecutionPlan`;
  - `Effect.context` clobbering in AgUi and video;
  - `Kanban.move`;
  - chart scales (inverted domains, NaN, empty Gantt/XyChart);
  - from M2's ported feel tests, kept as `it.fails` in `test/laws/drag-feel.ts` (run by `drag-feel-flowcharts` and
    `drag-feel-types-1` to `-3`):
    - ROUTE_JUMPS: the router's bracket detour (`layout/detour.ts` `around`) is discontinuous in node positions;
    - HALO: a label's halo is drawn only while a dot touches its spot (quadrant; xychart, sankey, gantt and wardley
      halo the same way). Grading it changes what charts show, so decide the look first;
    - SIDE_FLIPS: the router turns a line onto another side of a node as a pin moves 1 px (the free chart's `blend`,
      in `test/laws/drag-feel-diagram.test.ts`);
  - a text mixed between different line counts dips in size mid-mix (M2 kept its box continuous; see M2's "Decided");
  - ELK orphans and parent cycles;
  - kits-a2's `FIXED_*` port constraints.
- **Parked at M2's close** (the user's call, 2026-12-15). m2-drag's unfinished round 7 is on `v2/m2-drag-parked`, with
  its reds at fd830c82 on `v2/m2-drag`. m2-ui's item 3 is on `v2/m2-ui-parked`, with its reds at 505649bb and 68c79506
  on `v2/m2-ui`.
  - The drag engine:
    - the rest freeze: FOLD_JUMPS's pacing allows nothing at rest (`solve.ts:156`), so a vary stopped past a fold
      keeps the numbers it had there, and a drop lands them;
    - `nearestNumbers` scans numbers that break a vary's `m.check` (`solve.ts:96-131`), so a solve can miss a nearer
      minimum that keeps it;
    - BOX_BLEND: resetting the tremor anchor at each sample (`glide.ts:200`) reads a steady walk as tremor;
    - REST_CYCLE: a landing's correction smaller than its render's rounding still counts as a correction;
    - REBASED_REACH: a zone's reach isn't carried across a rebase (`rebase.ts:91`; the red is in
      `diagnosed-places.test.ts`);
    - PLACELESS: a state or a zone whose render draws no held part should be refused (two lines in `land()`; the reds
      are in `diagnosed-places.test.ts` and `keyboard.test.ts`). Its three moves are a Treemap node out of its section,
      a Wardley link's `to` end onto its own pipeline, and a Swimlane line onto an empty lane. `Diagram.moves` still
      offers them, so an agent can make an edit the drawing leaves out. Each type stops offering its move, or its
      drawing gives it a place (Swimlane: a route to an empty lane, in `packages/layout`);
    - TWIN_TREMOR: hold one twin under tremor (the pin is in `drag-feel-twins.test.ts`).
  - The catalog: `values.ts`'s `onGrid` rounds a value's starting numbers, so a pointer drag from an off-grid value
    snaps on press. The root cause is `Nodes.reach` (`nodes.ts:263`), which passes `OnDrop` without applying its `f`,
    so `Diagram.moves` offered unrounded values.
  - The laws: `betweenExactAtVertices` reads a mark against the anchor's render alone, so a mark off by the twins'
    split, away from the twin, passes. Read it against the twin's render too.
  - The board and its gestures:
    - a camera change re-hovers twice (`board.ts:328`; `live.ts:258` and `:362`), and `camera === live.framed` can
      race on back-to-back framings;
    - m2-ui's item 3: a page scroll under a still mouse re-hovers;
    - the audit's gesture catches: the scroll listener's target guard, a scroll that moves the board from under the
      mouse, a wheel updating the remembered point, and `steady` and `spent` leaking when no `pointerleave` fires.
  - Cynefin's "+N more": a press there takes the last item it counts. Decide whether it should.
  - Browser checks:
    - re-record `ui-events.md` rows 2 and 4, and the drops;
    - the page tools during a drag: a tool that moves the camera mid-drag ends the drag or carries the camera into
      the session, as the page-tools contract decides;
    - Safari's trackpad pinch, sent as WebKit's `gesturechange`;
    - touch on a real phone, since under CDP a touch reached the board 70 ms late.
- **From M3's lanes:**
  - AgUi's `animate` takes any finite `fps`, and its audit builds `duration × fps / 1000` sample times, so a huge one
    can exhaust memory;
  - AgUi's preview runs `animate` a second time, as frames: one more compile per call;
  - the preview's keyframes fall at clip ends, so a pulse previews only at rest;
  - the CLI pins to the first checked address only, with no fallback, and a refusal is a `TransportError`, which
    `layerHttp`'s `retryTransient` tries twice more (about 600 ms);
  - `--watch` imports only the config module again (Bun keeps its imports cached), watches no diagram input, and
    restarts `mcp` mid-session;
  - `Cli.Config`'s slots admit only `CliRequirements`, so `satisfies Cli.Config` rejects an `assets` slot on the
    host's `HttpClient` (add `HttpClient` to `SlotLayer`);
  - the CLI resolves names with its own `Resolver` over `Bun.dns.lookup`, as Effect's `effect/net/Dns` is
    experimental;
  - the board's event log:
    - nothing writes snapshots yet, and as a snapshot covers every older event, an older event that arrives late
      would be lost;
    - once the log holds look events, they override the host's live theme;
    - `accept` is asked on replay with `by: "user"`, as the payload carries no author;
    - a write the log refuses is only logged, and that board's pulls then wait forever;
    - of the setup's misuses only "no store" is caught: replica ids are taken to be unique, and boards on one document
      must start from the same model and look;
    - an undo after pulls applies the recorded inverse;
    - the hub keeps entries for boards that never sync, and each sync step reads all of `log.entries` again;
  - G4's `keepEdgesAttached` binding never fires on a delete: a plain remove is refused (`dangling-ref`).
- **From M4's lanes:**
  - Solver: a solver other than the built-in one gets part of the graph (no group padding or labels, no `minlen`, only
    Pin, Order across and Rank; straight routes), small graphs under `Layout.route(..., layerBuiltins)` too;
  - with such a solver set, the wrapped engines fail `engine === Layout.layered` checks (`graphPrepare.ts:251`,
    `needs.ts:18`, `architecture/draw.ts:166`); the 32-pass loop stays (solving forms' graphs ahead would cut passes);
  - D1 pilot: a part's card and label are separate leaves (`nodes/a`, `nodes/a#2`), since the kits paint by layer;
    +56–78% alloc from painting each attempt and two `prepareSync` a draw; `visual.ts` duplicates `parts.ts`; a raw
    user Visual the look repaints falls back to the shim; provisional stream frames never peek a Visual;
    `smallEditSmallMove` makes no edit on pie;
  - motion: opacity carry stops at the mark's own 1; `visualSignal` mirrors scene's id naming, compiles with
    `Look.standard`, and counts `strokeWidth` as paint; the overlay merge can collide group ids with the host's;
  - G2: the first `show` lasts 0 ms whatever its `duration`; the audit flags labels a camera zoom cuts at the frame's
    edge (decide: exempt camera-cropped text, or change the program), which keeps G2's audit and end-to-end tests
    `it.effect.fails`; resvg 2.6 crashes on a half-transparent mark wholly off the frame above or left (`unseen.ts`
    drops them); the pool's 297.9 KB/frame past frame 16 (warm-up or churn: unshown).
- **Laws:**
  - `retargetC1`: a real right derivative.
  - `playerLifecycle`: carry left on, velocities asserted, `awaitSettled` raced against scope close.
  - `contrastNeverBelow`: its own WCAG maths, with opacity and crossfade.
  - `extrapolationModes`: curved signals and `loop`.
  - `frameExactBoundaries`: run through `Frames`.
  - `smallEditSmallMove`: edits for the 13 types it skips.
  - `diagramUsesPublicVisual`, `visualFoldRoundTrip` and `drawSeparatesDefect`.
  - `mixOklabAgrees` and `inGamut`: independent oracles.
  - StoryLaws: a generator.
- **T6:** the first mutation scores per package, which set goal 2's bar. Soak runs on gpu.

### M6: spec sweep (goal 1)

_Closed 2026-12-16, in five lanes merged into `v2/m6-lead`: m6-soak, m6-phase01, m6-phase24, m6-phase35, and m6-docs
(M7's head start)._

- [x] **Soak (goal 2).** The first run's 42 failures were four faults in the laws and the soak's options, none in a
      type (m6-soak, 289eee87): the soak now passes the gate's unmarked parts (`test/law-options.ts`); `reducedCuts`
      takes a pair's `~from` by the later id; `cameraText` skips text cropped whole, as the audit does; `layoutHonest`
      sees the rest move from under a nudged part. Seeds 624923 to 624932 over 33 types: 0 failing on the merged tree.
- [x] **Phase 0** (m6-phase01, 7b056e18): the host knobs are `ED_OTLP_URL`, `ED_WORKERS`, `ED_FFMPEG`,
      `ED_DEVTOOLS_URL` and `ED_LOG_LEVEL`; `Units.millisUnsafe` checks a number as it checks a string; the board's two
      disable comments are gone; `Effect.runSync` is left in two places, held there by `architecture/runs.test.ts`
      (`Data.csv`'s sync boundary, and the deprecated `Figure` form the docs' `PlayRead` island still calls).
- [x] **Phase 1** (m6-phase01): `Scene.CombinerDefs`, `clipAwareHitLaw` and `combinerDefsLaw` with planted mutants,
      `trace` of a flattened mark; `Scene.unproject` (lead, 83f302f2). Specs 01 and 02 gain a proof index.
- [x] **Phase 2** (m6-phase24, 8445ddc5): `Signal` and `Motion` take a `Curve`; a Clip is iterable, so `Motion.gen`
      takes `yield*`; drag imports only scene and morph (`Drag.Unreachable`); a colour that changes to or from a token
      blends in one mark; `playerLifecycleAndZeroLeak` was checked and has no gap. Spec 03's two boxes are ticked.
- [x] **Phase 3 and 5** (m6-phase35, d0dc5f1a): `storyInheritanceLaw` rejects three planted mutants; a story films
      through the CLI's `render` and the agent's `animate`; `EcosystemLaws` is on `effect-diagram/testing/Ecosystem`;
      a write that fails at the journal's commit is taken out of every sync; the agent's README and the root
      command's help. Spec 07's three boxes are ticked, and spec 05's boxes 1 and 3 and spec 06's 1 to 3.
- [x] **Spec 04 §5's boxes** (m6-phase24): all four ticked from M2's evidence, with the deferrals named.
- [x] **Curation** (m6-phase35, 244fe520): `bun bench/audit/curation-diff.ts` reads each entry's source with the
      checker. On the merged tree: ok, 660 names listed in 5 sheets, 0 listed and not built, 266 differences recorded
      in each sheet's "Recorded export differences" (134 of them named in no sheet: recorded as built, not reviewed).
- [x] **Docs** (m6-docs, fcc82af8): two new guides and six extended, each section run by
      `apps/docs/test/guidePrograms.test.ts`; the CLI guide; the docs preview's `--watch` on a `LayerRef`; the 2.0
      release notes in `docs/MIGRATING.md`.

**The gate.** `READY_WORKERS=4 bun run ready` at ea3ea25a (m5-mutate was still running): every stage ok but two tests
of `soak-regressions.test.ts`, which pinned the two-copy fade that m6-phase24's colour blend replaced. They now change
an outline (04002024), and the file passes. The run after it, at 9289af73 with M5's close and m7-docs merged:
`ready: ok in 262.2 s`.

**Boxes left open, for the user:**

- Spec 05 box 2: 3 of 33 types draw a Visual (D1), at 1.56 to 1.78× v1's allocation against the box's 1.5×. Strike
  "across all 33 types" and the ratio, or migrate the rest.
- Spec 05 box 4: `smallEditSmallMove` fails on `requirement` (REQUIREMENT_SHIFTS) and edits nothing on `info`.
- Spec 06 box 4: the reel read 297.9 KB a frame on the 31-worker pool against 64 KB, and G2's three `.fails` stand.
- G2: exempt a text from the contrast guard while it fades (recommended by both lanes) or pop it in; for the 1.65×
  zoom, change G2's framing, not the audit.
- Strict durations throw where morph and motion used to clamp a negative or NaN number; `copy` needs ES2024's
  `Promise.withResolvers`; `ED_DEVTOOLS_URL` and `ED_LOG_LEVEL` are names no spec gave.

**Deferred to v2.1 (closed on `v3/en-3.0` except noted residual edge cases):**

> **Closed on `v3/en-3.0`:** Powell's COBYLA (`Drag.layerCobyla`), convex-hull drop zones (`Drag.dropTarget`), Sibson
> natural-neighbour `Drag.between` + smooth interior twin sharing, `fade.test.ts` `BOX_BLEND`, `QuadrantChart` `HALO`
> (`small` now green without `.fails`), unified morph engine (`Morph` + `Transition`) with closed contrast-guard gaps,
> `pose` blending (`Pose.blend`), `Finding.clipId` (forwarded through `Agent` too), `Signal.extend` / nested `loop` /
> deep-zoom `Camera.interpolate`, type-declared `Diagram.unmarked`, `Story.toSpec` failed-patch preservation,
> `xychart` excess-value axis isolation, `traceAffine` thin-`Spur` fix (40,000 runs), `Png.layerAuto` 4-case
> fall-through tests, `apps/docs` `LayerRef` theme-reload test, full `packages/agent/README.md`, and all Phase-4
> observability items (`docs/observability-adr.md` §3.8). Residual items still open by choice: `ROUTE_JUMPS` /
> `SIDE_FLIPS` (`detour.ts` whole-route swap), `TWIN_TREMOR`, Parcel's `BOX_FOLLOW`/`LID_FOLLOW`/`BOX_BLEND`, and
> `v2/explainer`.

**Original v2.1 deferral list (for history):**

- Phase 4's three (real COBYLA, hull drop zones, natural-neighbour weights with the twins gaps), `BOX_BLEND` and
  `TWIN_TREMOR`: named in spec 04 §5.
- One morph engine (`tween.ts`, 470 lines, onto `Morph.between`); `pose` is not blended, only `transform`;
  `Finding.clipId`.
- A type's own word for a part it gives no mark (today the tests tell the laws); `Story.toSpec` keeping a failed
  patch; a test of `layerAuto`'s fall-through; the proof index's rows with no test (specs 01 §5 and 02 §6).
- `traceAffine` fails at 2000 runs on a thin `Spur` traced along its side (it did before M6; the suite runs 200).
- xychart: a row's value past the series count is not drawn but stretches the axis.

The list below is what M6 started from.

Walk every MUST, every acceptance item and all five curation sheets. Each gets a test, or a spec edit the user decides.
Size it after M5 by counting what is still unlinked. Known items to start from:

- **Phase 0:**
  - the env var names;
  - `Units.millisUnsafe`;
  - `Effect.runSync` in library code, including `packages/board`'s `ui/figure.ts`;
  - the board's two disable comments from before M2: `ui/memo.ts`'s `no-module-let` and `ui/board/copy.ts`'s
    `newPromise:off`.
- **Phase 1:** `Scene.CombinerDefs`; `clipAwareHitLaw`.
- **Phase 2:**
  - `Signal` and `Motion` take `Curve`;
  - drag no longer depends on motion;
  - `Motion.gen` and `yield*`.
- **Phase 3:** Story's `film` verb; the inheritance law.
- **Phase 4:**
  - real COBYLA;
  - hull drop zones;
  - natural-neighbour weights for `between`, which uses Delaunay weights today. Revisit the twins rule's gaps then:
    - twins are read only among the states listed at the press;
    - a step across the thin triangles that twins make farther away, or through a nearly flat triangle of three anchors,
      can still show part of their change (m2-feel-laws, 28f5f123).

    Neither gap shows on Parcel or the docs today.

  M2 built the quadratic velocity fit and the chain stack's pops.
- **Spec 04 §5's boxes:** tick them from the evidence in `s5-boxes-1-2.md` and `s5-boxes-4-5.md` (the M2 notes), and
  name the deferrals: `layerCobyla` isn't COBYLA, zones are boxes with a reach, and `between` uses Delaunay weights.
- **Curation:** a script diffs each sheet's export list against the built API.
- **From M3's lanes:** curation/05 §3.1 describes an old AgUi surface (`PROVISIONAL_SCENE` events, a `stream`
  method); `packages/agent/README.md` lists only `Agent`. `apps/docs` has no `LayerRef` reload (spec 07 §2.4), its CLI
  guide doesn't mention `--watch`, and the root command's description names `--devtools` but not `--watch` or `--otlp`. `Board/EventLog` exports `events`
  and `compact` beyond spec 07's list. `EcosystemLaws` and `effect-diagram/testing` are `@stability unstable`, as the
  law exposes `effect/eventlog`; a subpath of its own would keep `testing` stable.

- **From M4's lanes:** spec 05's "Open" item 1 (`Solver.Solver` is read now) and §2.2's `previous` (C1 has
  `PreparedVisual | undefined`, not `Option`); the `playerLifecycleAndZeroLeak` law turns reduced motion on before it
  interrupts, so it never tests carry (it should assert velocities).

- **From M5's soak (goal 2: a long random-seed run finds nothing).** Each failure's shrunk model becomes a named
  regression test (T1). All were failing before M5.
  - `fitSound`: block (`blocks/#0`), flowchart and swimlane (`edges/.->.`) draw a part neither drawn nor reported
    omitted, at nearly every seed. Replays: flowchart `[0,"624932",33,5,[0,2,4,4,4,2,2,2,2],"PropertyError"]`, block
    `[0,"624932",15,2,[1,2],"PropertyError"]`.
  - `reducedCuts`: xychart (seeds 624927–29), quadrantChart (624930) and eventmodeling (624929): under reduced motion a
    part's start is in neither scene, or is drawn at neither its start nor its end.
- **From M5's T6:** raise the three weakest packages (scene, testing, drag) by pinning the survivors named under M5;
  set goal 2's bar with the user from a larger sample. The tool: results are written only at the end (append each as
  it lands), numeric ±1 in data tables such as `text/geist.ts` makes near-equivalent mutants (skip them?), and tests
  that spawn a subprocess or read source from disk never see a mutant.
- **From M5's lanes:**
  - Morph and motion: one morph engine (`Transition.between` on `Morph.between`; a token fill change is drawn as two
    fading copies until then); `visualSignal` under `Look.Current` (an effectful constructor or a `look` option);
    `"crossfade"` at zero contrast and the `"hold"` jump (dark to light text: no continuous colour keeps 4.5); trace
    returns None for a singular transform, which spec 03 says never happens for finite bounds.
  - Drag: BOX_BLEND (reading the jitter walk as a move clears case 0 but moves Parcel's face `follow` by 0.01 px and
    shows case 2, 27.57 px / 1.49 px); TWIN_TREMOR breaks 7 of M2's pinned twin-anchor tests; PLACELESS for Treemap
    out of its section and Wardley's touching dots (the engine refuses them for now); the public `Drag.reach` still
    ignores `onDrop`; `nearestNumbers` runs `m.check` up to 64 times a number each way on the first solve; ROUNDING
    covers only guessed varies.
  - Layout: placing a `FIXED_POS`/`FIXED_RATIO` end at its offset in layered, grid and tree (needs a Port offset; now
    reported unhonored); REQUIREMENT_SHIFTS `it.fails` (an unrelated requirement ranked first); XyChart's high-first x
    axis draws rows reversed, and a min-or-max-only axis; ELK's INTERACTIVE layering with a previous seed can reverse
    ranks; the D1 pilot's allocation (still 3.40/2.29/1.16 MB: needs the scene cache to keep leaves, or C1 to let a
    drawing hand over its painted scene).
  - Board: EventLog snapshots, with an older event arriving late; an undo after pulls applies the recorded inverse
    (needs versioned history); the hub's entries for boards that never sync and its re-reads of `log.entries` (no
    Persistence close hook); EventLog runs a handler before its journal commits, so a failed commit leaves a sync that
    heard an event the log lacks; `Entry.by` is a plain string on the wire; Cynefin's "+N more" (recommended: a press
    selects the domain or opens the list, never grabs the last item).
  - Core and CLI: AgUi reaches host engines only through the run's own context; the animate audit still samples
    `duration × fps / 1000` (a huge story hold); `--watch` misses a flag-named JSON (`--story s.json`), config imports
    from other folders, and in monorepo dev drops the library's own modules from Bun's cache; `toVideo` draws its
    first frame twice; a config slot on a host without `HttpClient` builds but refuses every fetch.

### M7: ship (goals 3 and 4)

_Closed 2026-12-16 but for the two steps that are the user's: merging `v2/phases` into main, and publishing to npm._

- [x] **Docs on the final API** (m7-docs, 02355903; m7-docs2, bb8cbb98): `yield*` in `Motion.gen`; the docs' playground
      draws its own forms, so `Figure`'s model form and its `Effect.runSync` are gone; the 2.0 release notes with the
      breaking changes in one place (`docs/MIGRATING.md`), and a root `CHANGELOG.md`; each guide's entry point is run
      (`apps/docs/test/guidePrograms.test.ts`, `guideGoal4.test.ts`).
- [x] **The explainer** (m7-explainer, on `v2/explainer`): rebuilt from the library at 9289af73 and republished in
      place; 92 scripts run, 83 cards, one for every export.
- [x] **Goal 4** (m7-goal4, 2d59f1f5 on `v2/m7-goal4`: the programs, their checks and the log, under `goal4/`). An
      agent given the docs and the built declarations alone wrote G1 to G6: all six compile, four on the first type
      check. G1, G3, G5 and G6 pass every check. G2 misses the two open design calls and the run they gate. G4
      passes every check the task names; its own extra check found that a look's density does nothing.
  - What caught it: the type checker, for every slip that had an error. What cost time gave no error: `boxOf` of a
    link answering an empty box, a board's input read before it was handled, the event log read before its write.
  - Thirteen gaps in the guides are closed (m7-docs2), most as run code. Three of the log's own readings were wrong,
    and the guides now say what is so: a plain `yield*` follows the clip before it; a safe area the size of the
    frame silences nothing; the board writes ids only in patches the library builds.
- [x] **Found by the explainer and by Goal 4, and mended** (m7-fix, m7-fix2, m7-fix3):
  - `render story.json --to mp4` failed on entries of different sizes: one frame for the film now (5cafb266);
  - `rateInvariance` asked a 60 Hz page for a match no frame could show: it compares at frame ends (0b9872c7). The
    "float matchIds" mutant is no longer this law's; `still` and `jitter` reject it;
  - a generated value drag had no ceiling (a pie's slice reached 19 thousand million): refused over 100 times the
    collection's total at the press (ebae6ff5);
  - `boxOf` of a link gave an empty box: none now (2e3da7b7);
  - an edge to a missing one-letter id was retargeted to another: a one-letter name has no reach (02790537);
  - a board's last edits never reached the event log when its scope closed at once: the sync's close writes what is
    left (ba9f2337).
- [x] **Main, dry run:** `origin/main` is 364b1a43 (0.1.0-beta.2), an ancestor of `v2/phases`: a fast-forward, no
      conflicts (`git merge-tree` exits 0).
- [x] **Found by the soak on seeds the gate never drew, and mended** (the lead, after M7's gate). Seeds 624933 to
      624942 gave five failures at four causes, each now a case in `test/soak-regressions.test.ts`:
  - `Scene.lint` threw on a colour named `toString`: a palette is read by its own swatches only (c8639eb9);
  - an `Align` along a layered layout's flow lined up its parts' middles whatever its `at` said, and said nothing: it
    lines up the side asked for, and says `unmet` when it cannot (bce8a04f);
  - two were the laws' own: `reducedCuts` read a part named `~0` as a transition's copy (0574e371), and a law that
    draws a model with its edits' donors ran out of the checker's redraws, 40 for each run now (af8b219b).
- [x] **The last gate and soak**, on bce8a04f: `ready: ok in 223.0 s` (`READY_WORKERS=6`, another project's tests
      running beside it); `soak: ok` on seeds 624923 to 624942, 20 seeds over 33 types, 50 runs each.

**For the user, beside M6's list:**

- A look's `metrics.density` is kept, merged and read by nothing (G4 writes `compact`). Kept and documented as so;
  build it in 2.1, or take the field out before the release.
- A retarget's tie still goes to the first id (`n4` beside `n1` to `n3` becomes `n1`), as `Problem.suggest`
  documents; a tie could mean no retarget.
- A story filmed by the command line is centred in its frame; top-left would keep a still node still.
- The value drag's ceiling is a guard: past a pie's edge the slice holds what the solve last reached. A pie drag
  solved from the pointer's angle is the real mend.
- A sync's close waits for the log's write with no time limit, as the board's own close already did.

**Left for 2.1:** a part whose id ends `~from` or `~1` can share a name with a transition's copy of another part
(`a` beside `a~0`); a drop is announced with the label from the press, so a pie's new value is not in it; a board that
had a write refused pulls nothing under a later sync; a board's and a sync's scopes closed at one moment on two
fibers may still hold entries; the AG-UI guide section has no run program; the visual guide shows no picture.

The list below is what M7 started from.

- Merge `v2/phases` into main.
- Move the docs app and the examples onto v2, and write the release notes.
- Goal 4's check: a fresh agent given only the docs writes each golden program; record where it went wrong and what
  caught it.
- Publishing to npm is the user's call.

### Post-M7 Durable Cleanup (Waves 0–4)

_2026-12-16, on `v2/cleanup-lead` over M7's close (24fb66ec), pushed to `v2/phases` wave by wave. Plan and briefs:
`effect-diagram-v2-notes/cleanup/`. 15 lanes plus two integration fixes, 78 commits; nothing on main, no tag, no
publish._

- [x] **Wave 0.** `bench/` loses its dead relics (kits-b, jit, press, report, fx, toy-read: −1,691 lines); `fonts.py`
      moves to `packages/text/scripts`, `library.ts` to `apps/docs/scripts`, `jit.md` to `docs/archive`. Lint: `max-lines`
      800 (was 500), `complexity` 20 set once, three rules of our own (`no-tuple-pack-declaration`,
      `no-unbounded-module-collection`, `no-throw-in-effect`), `no-raw-context-provide` reads the 2-argument form, and
      the plugin's rules filter nodes in plain JS before an Effect runs. Every Schema class carries a type-level brand
      `"~effect-diagram/<pkg>/<Tag>"` (57 opt-outs → 1, motion's `Unreachable`, which drag's own feeds); runtime names
      and encodings unchanged. `effect-diagram/Order` mirrors doc's; LAY-03 checks the umbrella both ways, path for path.
- [x] **Wave 1.** `Visual.sameLayout`/`repaint` replace motion's toJSON mirror (B1); `Fit.runWith` drops pipeline's
      WeakMaps (B11, B12); graph paint says into the draw's own canvas (B13). `@effect-diagram/scene/Geometry` (plain
      vec, affine, cubic, path, box, marker) under scene, core kits, layout and morph; bounded caches (L1–L4, L5); path
      reading (B3), `invert` (B2), pipeable `Look.merge` (B4), one gamut map (B6), `legible` on a ground not a colour
      (B7); categorical colours cycle. Render: `Svg`/`Png`/`Frames` facades, finite numbers (B8), `PngError.cause` (B9),
      `..` paths (B10), a bounds-checked font parser; 2,838 SVGs hashed identical but for B8.
- [x] **Wave 2.** One `Part` ref/mark-id/pointer codec and one scene `Ids`; `Patch.rebase` agrees with `resolve` on
      index tokens (B16). Grammar's typed slots and block scopes, the kit's quoting helpers (10,611 Mermaid texts parse
      and print identically). One `describe()` builder for all 33 types (alt text reworded; 1,677 drawings identical),
      `Diagram.define`/`byName`, `Draw.Board` for graph paint and seven types, an explicit `Graph.Prepared`.
- [x] **Wave 3.** Motion: one clip AST built in linear time, a live replan that copies its plan, 16 files folded
      (8 film scenarios hash identical). Layout: builtins marked by symbol (B14), settle's exhausted budget and one
      size rule (B15), `contract.ts`, `Kernel.drain`/`tap` (positions identical over 7 engines and the corpus). Agent:
      ten verbs from one table, `Agent.classify`, `Problem.summary`/`oneLine`, MCP reports `Agent.VERSION`.
      `Video.layerFfmpeg` moves into render, spawning only through the host's `ChildProcessSpawner`; the CLI's boolean
      flags (B17); EventLog keeps a write only once it commits, with bounded clocks (B18a); BoardView's plugin memo (L6).
- [x] **Wave 4.** `max-lines-per-function` 200, `max-depth` 4, `one-var` "never" and the three rules above are errors
      at the root: about 1,870 findings cleared (1,771 tuple packs), with an override only for the v2.1-fenced drag and
      board kernel files (32 packs). File merges and dead exports in core, scene and types; testing's shared
      `run`/`schemas`/`measure` helpers; the docs' throws become typed failures, its islands share one bootstrap.
      Drawings, mixes and frames hash identical over 5,190 cases.

**The gate** at the push: `ready: ok in 130.0 s`; `check-packed` 97 checks ok; `measure` typeDraw and hot paths flat
against 24fb66ec (interleaved runs); mutation spot-check on scene, doc and grammar: scene 58% (M5: 42%), doc 50% (67%; its six survivors predate the cleanup), grammar 92% (92%), each ±25 points at `--sample 12 --seed 1`; `soak --seeds 10` fails 3, all found below; `docs:build` 287 pages ok. Net: 854 files
touched, +22,143/−16,272 lines (unpacked declarations and new tests; `bench/` −1,217); suppressions
`schemaClassMissingBrand` 57 → 1, `oxlint-disable` 183 → 138, `@effect-diagnostics` 117 → 46.

**Found, not caused, by the cleanup** (each also fails at 24fb66ec): the soak's `paintOnly` law on journey 593849,
usecase 397431, cynefin 320499 and agentflow 320500 (a label or fold "keeps its paint from before"), and class
`layoutHonest` 320498 (a Nudge on `classes/.` neither moves it nor reports it).

**Deferred, for the user or v2.1:** B5 (an override's `types` kept on decode) waits on look colours being checked: the
look Schemas take any string, and drag cannot fade a paint it cannot read; `place()` reads an unplaced `root/x` as
placed; `Units.MarkId`/`GroupId` stay public; parsers stay on regex statements (no typed-slot move kept output); seven
per-type bags still to move onto `Draw.Board`, and `scene.description` from `Drawable.describe`; motion's view onto
`Camera.fitBox`; layered engine/state and motion's type files merge only once their import cycles break; RELEASING.md
should name `Agent.VERSION`.

### Pre-v2.0.0 Audit Polish Pass

_2026-12-16, on `v2/cleanup-lead` over 50e9b663, pushed to `origin/v2/phases`; nothing on main, no tag, no publish._

- [x] **Blockers (C1–C3) & all soak failures closed.** `Scene.legible` rewrites Look's `"ink"` sentinel to `"text"` on
      every early return (gradients, patterns, images, empty text) and `groundOn` no longer overwrites unreadable
      grounds with translucent washes (fixes all 4 `paintOnly` soak failures). `layoutLaws.restMoved` excludes
      structurally coupled parts and accepts non-uniform plot-refit moves on `Nudge` (closes `class` 320498 and
      `wardley` 440253 while keeping ignored-nudge mutants failing). `Scene.{effectsOf,fontKey,grainKey}` unexported;
      `Diagram.{endMoved,valueDrag}` moved to `@effect-diagram/core/kit/Draw` (fixing `:` ID truncation);
      `specs/curation/01..05.md` reconciled (0 unrecorded, 0 stale) and `curation` wired as a stage in `bench/ready.ts`.
      `RELEASING.md` updated for `Agent.VERSION` and version-bearing docs snapshots.
- [x] **Runtime & lint fixes (H1–H10, M2–M4, M6–M7, M9–M13).** `chartPaints` normalizes `categorical.<N>` modulo scheme
      LCM (closing reopened L4); `Scene.place()` walks `parent` chains from an existing `root` group so prefix
      collisions never delete host groups/marks/points; `Layout.route` & `singlePass` evaluate `isBuiltins` per
      request (B14 hybrid routing); `Visual.repaint` clones non-own surround frames; `resvgFace` lowercases MIME kinds;
      `Geometry.shortenEnd` guards short paths; `Diagram.describe` singularizes `classes`/`processes` cleanly;
      `Video.ts` clears `before` and releases mismatched pooled frames; unused Wave 2 Grammar typed slots
      (`Quoted`/`Meta`/`Shape`/`List`/`Arrow` + `list`/`meta`/`shaped`) pruned and `R.metaOf` handles `\"`-escaped
      commas; `Motion.SpecSchema` rejects negative durations and `Agent.animate` catches `fromSpec` errors as problems;
      `compile`/`timeline`/`carry` motion edge cases fixed; `BoardView` evaluates `plugin.chord` once per keypress;
      `EventLog` lowers `MAX_LOGICAL` with safe HLC carry and preserves snapshot `doc.version` across pulls; CLI
      `--watch=false` / repeated flags / `--` positionals fixed; `AgUi` detects `\n` split across chunks;
      `packages/morph/src/**` added to `.oxlintrc.json`; `no-unbounded-module-collection` and `no-throw-in-effect`
      hardened (catching 3 PAT-06 throws in `apps/docs/scripts`); `apps/docs/src/islands/Play.ts` module `let`s removed;
      `CliRender.test.ts` sorts `readDirectory` entries for Linux ext4 determinism.
- [x] **Release docs & package READMEs (H11).** Fixed `docs/MIGRATING.md` (`Drag.closest` `lockPast`, `Diagram.Choice`,
      `Drag.Session.previews` / `Drag.Preview`), updated stale encoder wording for `Video.layerFfmpeg*` across guides,
      specs, README, and `CHANGELOG.md`, updated the 6 incomplete `@effect-diagram/*` package READMEs, fixed stale paths
      in `docs/layout.md`, and listed `Video` in `effect-diagram/src/index.ts`'s `@stability unstable` note.

**The gate** at the push: `ready: ok in 131.1 s` (all 10 stages: `types` 26/26, `lint` 1,809 files × 239 rules +
dprint, `tests` 343 files, `laws` 34 files, `gone` 1 file, `pure` 837 modules, `pinned` 96 directives, `curation` 672
listed / 267 recorded / 0 failing / 0 stale, `build` 17 packages, `packed` 97 checks); `soak --seeds 10` (`440246..440255`,
33 types × 50 runs) **ok, 0 failing**; `docs:build` **287 pages ok in 5.2 s**; `git merge-tree --write-tree origin/main HEAD`
exits 0 (clean fast-forward).

**Intentional v2.1 deferrals left unchanged:** G2's 3 `it.effect.fails` (fading text contrast + 1.65× portrait zoom),
the 3 open acceptance boxes in specs 05/06 (D1 3-type pilot, `REQUIREMENT_SHIFTS`, 31-worker pool warm-up),
`metrics.density` (kept/merged in 2.0 per curation/01 & G4), B5 (`OverrideSchema` `types`), and uncommitted
`effect-diagram-m6/examples/parcel/src/Body.ts` (verbose inline-Schema experiment left out of `v2/phases`).

### RC integration

_2026-12-17, on `v2/rc-integrate` over `039afd09`; the seven lanes above "Where it stands" lists merged with `--no-ff`,
each reviewed against its diff. Nothing on main or `v2/phases`, no tag, no publish, versions still `0.1.0-beta.2`._

- [x] **Overlaps resolved.** `detour.ts`: perf's `nearestClear` (`scanOut` gone) and both lane guards in `past`
      (outward-only, bounded, finite). `lookTypes.ts`: schema-first's Schemas with B5's one-level `types`
      (`LookTypeOverride` inside `LookOverride`). `packet/model.ts`: the default constants and the `drawn` bounds.
      `audit.ts`: the zoom exemption on lint's `checks`/`inFrame`. `laws.ts`: `sharingDraws`, `{ concurrency: 1 }` and
      the `type` span. `vitest.config.ts`: the opt-in soak project and the telemetry setup file.
- [x] **Defects the merge or the review caught, fixed.** `M.bounds` read a field's range off its last check, so
      packet's `drawn(128)` after it dropped `bitsPerRow`'s 1..4096 from Mermaid front matter (3 KitMermaid tests fail
      without the fix); it reads the `range` check wherever it sits. A gantt `includes` weekday no longer beat a date
      excluded by name under perf's calendar (Gantt.test.ts pins it; 0 of 4,000 random configurations differ from the
      old excluder). `agentflow 710020` now expects its `Size` kept to 65,536 px, as `Layout.sizes` keeps every size,
      where it expected `omitted`. The pure gate passes over `apps/cli/src/dev` alone, not every package's `src/dev`.

- [x] **Pre-release lanes merged onto `v2/phases`.** `v2/lane-soak-bugs` (`aa9421a4`), `v2/lane-release-gate`
      (`26aaa773`), `v2/lane-goal2-mutants` (`227b1a19`), and the `heldAfter` key-index optimization (`3ab92b32`)
      merged cleanly with zero conflicts.

**The unified gate** at `3ab92b32` (gpu, Node `v24.14.1`, Bun `1.4.2`):

- `READY_WORKERS=4 bun run ready`: **ok in 228.7 s** (all 10 stages: `pure` 1.7 s / 840 modules, `pinned` 2.0 s / 96
  directives, `curation` 2.9 s / 672 listed / 267 recorded / 0 unrecorded / 0 stale, `types` 7.1 s / 26 tsconfigs,
  `lint` 10.5 s / 1,853 files × 239 rules + `dprint`, `build` 2.2 s / 469 files, `packed` 7.8 s / 97 checks, `tests`
  354 files, `laws` 39 files, `gone` 1 file).
- `bun run docs:build`: **287 pages ok in 4.0 s** (79 scripts, 26,054 B gzip avg, 15 casts).
- 40-seed parallel soak (`33 types × 50 runs/seed`): `710001..710020` **132/132 checks ok in 139.0 s** (0 hangs, 0
  failures); `910001..910020` **132/132 checks ok in 140.4 s** (0 hangs, 0 failures — `architecture 910009` and `c4
  910003` both green).
- `bun bench/release.ts --skip ready --quick` (1.50 min): every stage ran cleanly with no crashes — `behind` **5/5
  pass** (500-node longest wait 12.56 ms ≤ 16 ms, 0 fail, 0 open), `audit` **16/16 pass** (142 drawings, 1,562 Chrome
  page runs, 0 errors), `hydration` **4/4 pass** (81 B ≤ 400 B), `drag` **19/21 pass** (all 4 line-drag start rows
  pass at 0.67–2.73 ms; `drag node 100` worst frame 6.39 ms vs 5.0 ms and `drag heap` 3,265 vs 1,960 kB remain),
  `yardstick` `hot check` now passes (`motion at(t)` 20-node graph 0.204 vs 0.100 ms plus Mac-measured quiet baseline
  misses on gpu), `character` median 0.0348 vs 0.0320 ms (faster than v1 on gpu, Mac baseline).

## Golden program assertions

Every expected answer is worked out by hand from the program's inputs.

| #  | Runs under                                             | Asserts                                                                                                                                                                                                                                                                                  |
| -- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 | node                                                   | The gRPC connector's ends sit on gateway's right edge and worker's left edge (±0.5 px). The cards are 56 px apart. The VPC box holds worker and db with ≥ 16 px padding and leaves gateway out. The SVG's accent is `#2563eb`.                                                           |
| G2 | node, with a fake `Video.Encoder` that captures frames | 3000 ms gives 91 frames, the end itself the last (the first `show` lasts 0 ms). Each frame is 1080×1920×4 bytes. `cache` is drawn at 2.9 s and absent at 0.5 s. Text contrast stays ≥ 4.5 through the morph, computed by the test. The audit is empty at `minText` 14 and reports at 40. |
| G3 | node for the feel laws; happy-dom for Stage            | Press b, drag to column 2 slot 1 and release: the result equals the test's own `moveCard(initial, "b", "col2", 1)`. Release more than 56 px from every slot: the initial state comes back.                                                                                               |
| G4 | node; happy-dom for the view                           | After the batch the label is "Gateway v2", and one undo restores the input exactly. Deleting db removes e2, and one undo restores both. A batch on one of two boards leaves the other untouched.                                                                                         |
| G5 | node                                                   | The PNG bytes are exactly what the custom rasterizer returned, and it was called with `scale: 2`. A spy solver sees the 41-node model; this fails today.                                                                                                                                 |
| G6 | node                                                   | Input with b's shape typed `diamnd` and an edge to a missing `c` comes back with 0 problems: b is a diamond, 2 nodes are kept, and every edge end exists. A failure inside the text service surfaces as a defect, not a problem.                                                         |

Milestone order: G1 and G6 (M1), G3 (M2), G4 (M3), G5 and G2 (M4).

## Spec 08 text fixes

- `Flowchart.diagram` should be `Flowchart.Flowchart`, and the model type is `Model_`.
- G2:
  - `direction` should be `layout.direction`.
  - `Motion.gen` takes `yield`, not `yield*`: a Clip isn't iterable (`Motion.ts:597`). Either fix the text or make Clip iterable.
  - `Story.drawAll` returns an array, so the `[before, after]` destructure must handle `undefined`.
- G3: Drag's `render` takes a Scene; the text hands it a `PreparedVisual`.
- G4: `density` should be `metrics.density`.
- G6:
  - Effect 4's `Array.filterMap` takes a `Result`.
  - The logic is wrong, not just the imports: it applies fixes to the already-salvaged model. The working form is
    `Patch.applyUnknown(Flowchart)(input, Problem.fixes(problems))`.
- `Video.EncoderLayer` (spec 06:57), `BoardView.plugins`, Board's `target` option and `PngError.cause` are missing from
  the audit's list. Each needs either an implementation or a spec edit.

## Open decisions for the user

- **D6 farPx** (asked 2026-12-14).
  - The problem: core's `generate` reads `Feel.defaultValue()`, so `layerFeel({ farPx })` never reaches a drag that
    core generates.
  - Recommended: C2's `Gaps.gapIn`/`gapOut` become optional and are resolved at the press from the feel in hand, with
    out = farPx and in = farPx − stickinessPx (48/40 by default).
  - If this is unanswered when m2-drag's round after items 18–27 starts, the lead goes with the recommendation, and the
    user may overrule it.
  - 2026-12-15: still unanswered, so the recommendation goes ahead as m2-drag's round 5, item 1. The user may still
    overrule it.
- **D7 Moving a sequence message up or down** (2026-12-14).
  - The problem: the engine grabs a line by its nearer end wherever it is pressed (`memory.ts` `grabOf`). So a message
    can be re-pointed, but never moved among the steps, by pointer or by keys.
  - Recommended:
    - A press within the end zone of a line's end (the board's 24 px least target) takes that end.
    - A press elsewhere on the line takes its body, where the type offers body moves (a message's place among the
      steps).
    - Otherwise it takes the nearer end, so a flowchart's lines behave as they do now.
    - The keyboard gets the same two grabs.
  - The alternative: ends only, and a message moves only by editing its source.
  - Held, like D6. 2026-12-15: still unanswered, so the recommendation goes ahead as part of m2-interaction's round 5,
    which owns `grabOf` for it. The user may still overrule it.

- **M5's scope calls** (raised 2026-12-15; the defaults hold until the user answers):
  1. D1's other 30 types keep the shims.
  2. The heavy drag math (real COBYLA, hull zones, natural-neighbour weights) moves to v2.1, and spec 04 says so.
  3. The Layer-0 kernel moves to v2.1.
  4. M5's visual and device edge cases (ROUTE_JUMPS, HALO, SIDE_FLIPS, Safari's pinch, a real phone, the
     re-recordings) move to v2.1.
  5. G2's audit of labels the camera's zoom cuts at the frame's edge: stays `.fails`, decided in M6 (exempt
     camera-cropped text, or change the program).
  6. Look events replace the host's live theme rather than layering over it.
  7. The Solver contract gains no padding, labels, `minlen` or edge spacing in v2.0.
  8. G2's entering text, which fades in by opacity: stays `.fails`, decided in M6 (pop in at about 0.6, or exempt
     fading text from the contrast law).
  9. BOX_BLEND stays `.fails`, deferred.
  10. TWIN_TREMOR keeps M2's behaviour, deferred.

D1 to D5 are settled:

- **D1 Visual migration scope** (2026-12-15): pilot first. Three types (flowchart, sequence and one kit type) draw a
  Visual behind C1, and M4 measures alloc, small-edit movement and code size before the rest is decided.
- **D3 64 KB/frame** (2026-12-15): restated honestly. Spec 06 records the measured steady-state figure; no zero-copy
  research in M4.

- **D2 Commits:** git is left to the lead.
- **D4 How lanes run** (2026-12-14): the M1 lanes finish on the Mac and merge into `v2/phases`; then `v2/phases` is
  pushed, and from M2 the lead and the parallel lanes run on gpu in Rex sessions. Every lane gates with vitest's workers
  capped (`READY_WORKERS=4`, at most 6): gpu has 32 threads but about 17 GiB free, and uncapped fork pools swap.
- **D5 Stage** (2026-12-14): `Stage` is the interactive runtime (spec 04, curation/04, G3). Motion's `@stability
  unstable` `Stage` becomes `Page` (`effect-diagram/Page`, `Page.Page`, `PageError`), and with it `Board.stage` /
  `StageOptions` become `Board.page` / `PageOptions`, so no stale `stage` helper sits beside
  `@effect-diagram/board/Stage`. C2 is frozen with that name.

## Lane process

From M3 on, the process is lean, by the user's standing orders of 2026-12-15: build each milestone's deliverables
first, and hill-climb in M5 and M6.

- **A hard exit bar.** A milestone ends the moment the deliverables in its "Exit bar" pass. An edge case, polish item
  or bug found outside the bar is logged as one bullet under M5 or M6. There are no polish or diagnose rounds inside
  M3 or M4.
- **Fresh lanes.** Each lane is a fresh subagent for one task, retired after one or two rounds (about three
  compactions at most). A lane never pins a bug for another lane as `it.fails`. A fix of 10 lines or fewer that no one
  else is editing lands directly; anything else goes to M5.
- **Fast loops.**
  - A lane runs the test files it touches (`bun run test -- <files>`) and `bun run ready --only types,lint`.
  - Only the lead runs the full `bun run ready`, and regenerates `etc/files.txt`. It runs once per batched integration
    or milestone close, and never twice on the same tree.
- **No per-fix ceremony.**
  - Implementation and tests are committed together. There is no separate red commit, the lead doesn't re-check each
    commit against its parent, and nobody writes throwaway mutation scripts.
  - Planted mutants are written once, for a new law only, such as `eventLogHlcConvergence`.
- **Short records.** FINISH is updated once per milestone, as short checklist bullets. Commit messages are one or two
  lines.

Every lane brief carries these rules:

- **Branches.** One worktree and one branch per lane, made by the lead from the `v2/phases` tip. A lane commits only
  there and never merges into `v2/phases`; the lead does. A lane never pushes, never uses `git stash`, and writes no
  Co-Authored-By lines.
- **Tools.** `bun`, never node/npm/npx; `uv` for Python; `bun x dprint fmt <files>`.
- **Safe commands.** Nothing a permission prompt would flag: no `rm -rf`, `find -delete`, `xargs rm` or deletes in
  loops, and no writes outside the worktree and the session scratchpad.
- **No rule relaxed:** lint (`prefer-effect-*`), the PURE-marker gate, `pinned`, max-lines, complexity ≤ 20, dprint,
  and no disable comments.
  - The lint wants `effect/Array`, `effect/String` and `effect/Number` over native methods. `Array.filterMap` takes a
    `Result`, and JS's `Number` is `globalThis.Number` beside `effect/Number`.
  - `String.replace` takes no callback. There is no `JSON.stringify` in Effect code.
  - `Effect.forEach` needs `{ concurrency }`, and there are no floating promises.
  - Every `@ts-expect-error` starts with its TS codes.
- **Expected answers** are worked out by hand, never read back from the code under test. An assertion a known bug
  blocks is `it.fails`, naming the bug and its milestone.
- **The report:** the commits, what passes, the `ready --only types,lint` line, the deferred bullets, and every spec
  text changed.

Through M2, every fix started as its own red commit, each lane ran the full gate before it reported, and the lead
re-ran each red against its parent before merging. The outside audit of 2026-12-15 (`audit-2026-12-15.md` in the M2
notes) counted 700 full gates in M2, and found a loop of rounds feeding each other.

## Rough size

| Work                            | Estimate                            |
| ------------------------------- | ----------------------------------- |
| M0                              | about 2–3 days                      |
| M1                              | about 1 week                        |
| M2                              | 4–7K lines, 3–5 lane-sized pieces   |
| M3                              | 2–3 weeks (EventLog is 1–2 of them) |
| M4 without the Visual migration | about 2 weeks                       |
| Visual migration (full)         | 6–10 lane-weeks                     |
| M5                              | about 1–2 weeks                     |
| M6, M7                          | sized after M5                      |

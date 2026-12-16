/**
 * Parcel's own drags keep the feel laws v1's fuzzer held them to (`Testing.dragFeel`: a drag reaches its states, holds
 * still, moves a little for a little, follows the pointer, blends, lands alike whenever and in whatever order its
 * renders land, and lets go) on states it starts from: placed, posed, turned, with mittens and without. Law by law and
 * group by group (the box, its flaps, the hands, the face), at zoom 1 as v1's fuzzer ran: a law that finds a bug is
 * `it.fails` on the group that shows it, naming the bug and the lane to fix it. Each group is a test file of its own
 * (`Feel<Group>.test.ts`), so the gate's workers run the groups side by side, and a group's laws run in one
 * `dragFeel`, shared through `@effect/vitest` `layer(...)`, so its starts are drawn and pressed once, not once per law.
 * The suite judges each law on its own seed, so a law's result is the one it has run alone.
 */
import { describe, expect, layer } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { Moving } from "../src/Motion.ts"
import * as Poses from "../src/Poses.ts"
import { offstage, posedAs, type State } from "../src/State.ts"

/** Parcel standing on the page, at ease. */
const standing: State = {
  ...offstage(1, { mittens: true }),
  on: "page",
  place: { x: 200, y: 350, scale: 1, rotate: 0 }
}

/** Parcel in a pose of the table. */
const posed = (state: State, name: string): State => Option.getOrElse(posedAs(state, name), () => state)

/** States Parcel's drags start from: at ease, noticing, placed off the middle and leaning, thinking with no mittens. */
const STARTS: ReadonlyArray<State> = [
  standing,
  posed(standing, "notice"),
  { ...posed(standing, "hello"), place: { x: 420, y: 300, scale: 0.85, rotate: 8 } },
  { ...posed(posed(standing, "left-flap-up"), "thinking"), mittens: false },
  { ...standing, numbers: Poses.setting(standing.numbers, { "body.squash": 1.2, "body.rack": -0.3, "body.turn": 20 }) }
]

/** Parcel's parts a pointer drags, by group: the box's sides, its flaps, its hands, and its face. */
export type Group = "box" | "flaps" | "hands" | "face"

const GROUPS: Readonly<Record<Group, ReadonlyArray<string>>> = {
  box: ["box"],
  flaps: ["flaps"],
  hands: ["hands"],
  face: ["eyes", "brows", "face"]
}

/** A page's drags that leave every part but the group's still: a press elsewhere reaches nothing. */
const only = (group: Group): Diagram.Override<State> => (generated, _model, part) =>
  GROUPS[group].includes(part.collection) ? generated.all : Drag.closest([])

/** The laws v1's fuzzer held Parcel's drags to, in the order the suite reports them. */
const LAWS: ReadonlyArray<DragTesting.Law> = ["reach", "still", "small", "follow", "blend", "order", "escape"]

/**
 * Where a law has something to check: the box drags by a vary, a flap by one far from its poses, and the face blends
 * between faces, each a continuous state; the hands fall into poses only, so the laws that read a continuous state
 * have nothing on them.
 */
const reaches = (law: DragTesting.Law, group: Group): boolean =>
  group !== "hands" || (law !== "follow" && law !== "blend")

/** A bug a law finds, on the group that shows it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: Group
  readonly bug: string
}

// m2-drag's name for the join's fade (`../../../packages/effect-diagram/test/DragClock.test.ts`), where Parcel shows
// the same; the rest found moving this test off v1, named by no lane. m2-drag's second round (36847ac6) fixed the
// face's and the box's first-sample bugs, and with them small on the face; behind them, still on the face a pupil's
// jump, and still on the box a rest across the press's tremor radius, which was the law's (m2-feel-laws now reaches
// its first stop by a move). m2-diagnose found the rest: a landing's fade took each group whole from the heavier side
// (`GROUP_SNAPS`, morph's, fixed), which cleared still on the box and the hands and small on the box; the engine's
// `THIN_BLEND` and `GROUP_SHIFT`, each cut down to the slider in
// `../../../packages/effect-diagram/test/drag/diagnosed-rigs.test.ts`; a glint, and behind it a pupil, Parcel showed
// over narrow bands of the openness, now graded with it (`../src/internal/face.ts`), which cleared blend on the face;
// and a side's fade before it goes edge-on that blend's rate, read at the press, did not count: read where the state is
// too (feel/rate.ts), it holds, and the kernel's fade shows behind it. m2-feel-laws' `order`, which holds a drag's
// renders to its stop against their landing as asked, found the box's vary settling on two shapes 41.42 px apart by its
// renders' timing, which m2-diagnose cut down to the slider as the engine's (`UNASKED`, beside `GROUP_SHIFT`), which
// m2-drag's fifth round fixed: a vary asks for its newest numbers once its first render lands. On the box it was the
// law's too: from the start placed off the middle and leaning, it pressed each of the box's parts beside it, the part's
// placed copy (`Drag.mainMarks`) read with its map applied twice (feel/space.ts boxOf, m2-drag's find for the flaps).
// Pressed on them, order holds on the box. Read once, the marks' boxes are tight round their outlines. Once a fade the
// listed renders show no longer explains a mark's move (feel/rate.ts), blend found the right lid's vary jumping far
// past its anchors, which that fade had let through (`LID_JUMPS`, beside the lid's plants in
// `../../../packages/effect-diagram/test/laws/drag-feel-parcel.test.ts`).
// m2-drag's item 20 (the engine reads the grabbed point where the press holds it) fixed small on the box, and shows the
// feel pressing a placed flap off it; with m2-feel-laws' `blend` (the state shown glides too) and `order`, the
// off-flap press fails those on the flaps as well. Its item 21 draws a between with a join by the join's renders
// alone, the start standing in till the first lands, not by its members' marks mixed by weights the tremor moves:
// `still` holds on the face (the pupil's jump, which `THIN_BLEND` cuts down for a between with no join). It shows at
// once a landing that goes on drawing a blend as far as the pointer's travel explains (`JOIN_FADES`): `follow` on the
// face met the eye's flip (`EYE_FLIP`), whose landing faded in, and `blend` meets `paced` (`PACED_LEVERAGE`).
// m2-diagnose's glint and pupil graded with the openness (`FACE_BLEND`, fixed) clear the eye's flip; merged, `follow`
// on the face meets the mouth held 0.51 px off at a listed state (`FACE_FOLLOW`), and `still` on the face holds, the
// tremor's weights (`EYE_AT_REST` on v2/phases, `THIN_BLEND`'s) not reaching a between drawn by its join's renders.
// Merged with m2-feel-laws' `boxOf`, which reads a placed mark's map once, the feel presses a flap on it: `follow`
// and `order` hold on the flaps (`PRESS_OFF_FLAP`, `OFF_FLAP_WALK`), and `blend` meets `LID_JUMPS`; `order` holds on
// the box (`BOX_ORDER`, which met `UNASKED` there through the same press). On the lid, with both merged, `small`
// meets the lid's vary shut for its first frame (`LID_SHUTS`). `blend` holds on the face: the brows' blend fading
// eye.right.glint 166.03 px in a 1.5 px step that pays 38.31 px of fade (`PACED_LEVERAGE`) is within what `paced`
// allows since it adds what the pointer pays to `glides`' bound, the face's listed renders fading 242.15 px a px; and
// the mouth's step between two faces whose anchors lie 0.47 px apart, the state shown drawing the glint 547.16 px on,
// may change it as much as those two do, which the pointer cannot tell apart (feel/rate.ts `Twins`).
// m2-diagnose cut `FACE_FOLLOW` down to the slider: `follow` against `blend`'s glides at stops under a px apart.
// Since the twins, glides lets a step past two faces under a px apart show at once what they change, and with the
// kernel's `fadeIn` off `follow` and `blend` hold on the face: what is left is the engine's fade, and the walk's rest.
// m2-drag's fifth round shifts a held part through its group's map (`GROUP_SHIFT`): `follow` on the box then met a
// landing's fade, as on the face, box/top's grabbed point 0.86 px from the pointer at a listed state's anchor (case 1,
// noticing). Since `follow` lets the grabbed point lie as far as the farther of two anchors under a px apart (spec 04
// item 4, M2), it holds on the box, and on the face the walk's rest, the mouth 0.51 px off between two faces, is within
// that reach too: what is left on the face is the engine's fade (`FACE_FOLLOW`). m2-diagnose cut `LID_JUMPS` and
// `LID_SHUTS` down to one cause (`FOLD_JUMPS`): off the lid's reach its vary's miss has two minima, and the solve,
// keeping the one it is in till a move ends it, then shows the other at once. A `VarySolver` that cuts LM's answer to
// 1.5 px of the grabbed point a solve, `blend` holds on the flaps; to 3 px, `small` does: what clears them is a vary
// paced to what the pointer explains (m2-drag's).
// m2-drag's sixth round counts the twins a landing's step passes, as glides does (`FACE_FOLLOW` on the rig): `follow`
// holds on the face. It draws a vary's part past its reach where the numbers shown put it (`PAST_REACH`): `follow`'s
// rest past the anchors holds on the box and the flaps, and its walk meets the fold the part drawn under the pointer
// hid, the solve kept in the minimum its way there left it in (`LID_FOLLOW`, `BOX_FOLLOW`). It reads a vary's slope a
// step back where a step on leaves its constraints (`EDGE_STUCK` on the rig): the box's spin comes back off the end
// of its range, and `blend` on the box meets the right side's label fading in (`BOX_BLEND`).
// m2-drag's seventh round paces the numbers a vary shows to what the pointer's move explains, so where a move ends the
// minimum of the miss the solve was in they glide to the other, and starts a switch's first solve from the numbers
// nearest the pointer (`FOLD_JUMPS`): `blend` holds on the flaps, the right lid's numbers gliding where they jumped
// from 87.85° to 150.59° (`LID_JUMPS`), and `small` too, the left lid's vary not starting shut (`LID_SHUTS`).
const BOX_FOLLOW = "pressed by the top's corner from standing (case 0, box/top), follow's sweep 40 px past the " +
  "spin's anchors turns the box -29.60°, the grabbed point's farthest right. Coming back, the solve turns on, to the " +
  "end of its range (-57.30°), not back to the start: at (154.13, 183.17) the miss has two minima, 2.46 px at the " +
  "range's end and under 0.01 px at -2°, the listed state 2° back from the start, with 11.92 px at -30° between " +
  "them, and the solve keeps the one its way there left it in, the grabbed point 2.46 px from the pointer, where the " +
  "listed states 2° either side lie 0.46 px apart (FOLD_JUMPS' fold, as LID_FOLLOW: m2-drag's, M2)"
const BOX_BLEND = "on case 2 (box/top) the state shown jumps: body.right moves 27.57 px as the pointer moves 1.49 px " +
  "(not yet read: M5's m5-drag-parked). Case 0 is cleared, a walk under the jitter read as a walk " +
  "(glide.ts `walks`). " +
  "Before, pressed by the right side's corner from standing (case 0, box/right), the spin came back off the " +
  "end of its range (-16.40°, as far as the side shows), the label on the side showing more as it turns than the " +
  "pointer explains, so the landing fades in as the pointer pays. Blend's walk goes 1.48 px a sample, under the 2 px " +
  "jitter, so every other sample is tremor (glide.ts step), paid by time: 4.44 px (64 px over 120 ms, a 120 Hz " +
  "sample), against 1.48 px by travel. The fade stands at 0.023, 0.093 and 0.116 on three samples running, and " +
  "label.paper jumps 9.22 px in the second, against 5.71 px allowed. With case 0 left out, blend meets the side's " +
  "vary pressed in thinking (case 3), its top slid to the end of its range, kept in a minimum 13.57 px off the " +
  "pointer till a move ends it, then squashing the box from 0.72 to 0.86 at once: body.front jumped 25.56 px against " +
  "8.62 px (FOLD_JUMPS' fold). Before m2-drag's EDGE_STUCK the spin stayed at the end of its range, and blend met " +
  "first the top's vary turned 30.17° and then 57.3° from the start placed off the middle and leaning, body.right " +
  "drawn 35.68 px away against 10.47, 12.98 px under a vary paced to 1.5 px of the grabbed point a solve: the lids' " +
  "fold, it seems (m2-drag's, M2)"

const LID_FOLLOW = "pressed by the left lid from standing, follow's sweep 40 px past the lid's anchors takes the " +
  "pointer to (109.00, 149.82), off the lid's reach, where its miss has two minima: 32.01 px at 22.25° and about " +
  "28.5 px at the range's end, 160.4°, nearer than the listed state 29.63 px off. The solve keeps the one the lid's " +
  "way there left it in, 22.25°, and the lid is drawn where those numbers put it (PAST_REACH), its grabbed point " +
  "31.83 px from the pointer; drawn under the pointer, it hid the fold (FOLD_JUMPS, m2-drag's, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "follow", on: "box", bug: BOX_FOLLOW },
  { law: "follow", on: "flaps", bug: LID_FOLLOW },
  { law: "blend", on: "box", bug: BOX_BLEND }
]

/** A law's result on a group, with the moves it checked. */
type Entry = Testing.LawResult & { readonly checked: number }

/** A group's laws, each one's result by name. */
class FeelResults extends Context.Service<FeelResults, ReadonlyMap<DragTesting.Law, Entry>>()("parcel-feel/Results") {}

/** Every law on the group's drags, in one run. */
const resultsLayer = (group: Group) =>
  Layer.effect(
    FeelResults,
    Effect.map(
      Testing.dragFeel(Moving, { models: STARTS, drag: only(group), laws: LAWS, zoomLevels: [1] }),
      (results) => new Map(Array.zip(LAWS, results))
    )
  ).pipe(Layer.provide(Testing.fixedText()))

/** `law` on the group alone: where it reaches the group it holds, having checked something; else it checked nothing. */
const holdsOn = (law: DragTesting.Law, group: Group) =>
  Effect.gen(function*() {
    const result = (yield* FeelResults).get(law)
    if (!reaches(law, group)) return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
    expect(result?.message).toBeUndefined()
    expect(result?.ok).toBe(true)
    expect(result?.checked).toBeGreaterThan(0)
  })

/**
 * The feel laws on `group`'s drags, a test each: `it.fails` where `KNOWN` names the bug a law finds there. The group's
 * run gets the guard each of its laws had alone (the config's 120 s).
 */
export const feelLawsOn = (group: Group): void => {
  describe("the feel laws on Parcel's own drags, from its starts", () => {
    layer(resultsLayer(group), { timeout: 120_000 * LAWS.length })((it) => {
      for (const law of LAWS) {
        const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on === group)
        if (Option.isSome(known)) {
          it.effect.fails(`${law} on the ${group} fails: ${known.value.bug}`, () => holdsOn(law, group))
        } else {
          it.effect(`${law} on the ${group}`, () => holdsOn(law, group))
        }
      }
    })
  })
}

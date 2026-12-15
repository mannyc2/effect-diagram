/**
 * Parcel's own drags keep the feel laws v1's fuzzer held them to (`Testing.dragFeel`: a drag reaches its states, holds
 * still, moves a little for a little, follows the pointer, blends, lands alike whenever and in whatever order its
 * renders land, and lets go) on states it starts from: placed, posed, turned, with mittens and without. Law by law and
 * group by group (the box, its flaps, the hands, the face), at zoom 1 as v1's fuzzer ran: a law that finds a bug is
 * `it.fails` on the group that shows it, naming the bug and the lane to fix it. Each group is a test file of its own
 * (`Feel<Group>.test.ts`), so the gate's workers run the groups side by side.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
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
// and a side's fade that blend's rate does not count. m2-feel-laws' `order`, which holds a drag's renders to its stop
// against their landing as asked, found `BOX_ORDER`: the engine's, a vary's solved numbers never asked for while its
// first render is out (`UNASKED`, cut down to the slider beside `GROUP_SHIFT`).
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
// m2-diagnose cut `FACE_FOLLOW` down to the slider: `follow` against `blend`'s glides at stops under a px apart.
const BOX_FOLLOW = "the box's vary leaves its grabbed point 0.80 px from the pointer while its renders fade in " +
  "(JOIN_FADES, m2-drag's item 21); with the kernel's `fadeIn` off, the box in its placed group (scaled 0.85, turned " +
  "8°) lands 6.91 px off where a listed state's is 5.93 px off: the held part is shifted by a delta measured where " +
  "it is drawn but added to its own points, inside the group (view.ts placedOf; drag/diagnosed-rigs.test.ts " +
  "GROUP_SHIFT; m2-drag, M2)"
const BOX_BLEND = "dragging the box by its right side, Parcel fades the side out over the last 3.4° before it goes " +
  "edge-on (shapes.ts facing), 0.44 of it in one 1.48 px step: 242 px as blend counts a fade, 16.82 px a frame " +
  "through the render's fade, against a rate read off ±2° nudges where both sides show whole (feel/laws/" +
  "continuous.ts; the law's, m2-feel-laws, M2)"
const FACE_FOLLOW = "dragging the mouth (case 0, face/mouth) from the laughing face's anchor to the grinning one's, " +
  "0.51 px on, the grabbed point stays 0.51 px from the pointer: the grin winks the right eye, its glint dimmed " +
  "0.76 (419.31 px of the 551.73 px diagonal), more than the faces a px apart or more allow for 0.51 px (a spread " +
  "of 328.63, 335.70 px), so the engine fades the grin in, as blend's glides asks (view.ts landingFade), and " +
  "follow reads the fade's first frame, the laugh's. At stops under a px apart one of the two laws gives way " +
  "whatever an engine does (drag/diagnosed-rigs.test.ts FACE_FOLLOW; feel/laws/continuous.ts follow, and spread, " +
  "which skips stops under a px apart where spec 04 law 5 does not; the laws', m2-feel-laws, M2). With the " +
  "kernel's `fadeIn` off, the brows (case 2, brows/left) are 1.39 px off: the feel presses them 200.86 px off on the " +
  "placed case (PRESS_OFF_FLAP)"
const FACE_PACED = "the brows' blend moves eye.right.glint 166.03 px in a frame where `paced` pays 40.31 px, the " +
  "kernel's `fadeIn` on or off"
const PACED_LEVERAGE = "`paced` bounds a frame of a state the spec does not list by a fade's pace and the pointer's " +
  "own travel, mark for px, while a vary's or a blend's marks move by its leverage, as `glides` allows: a landing " +
  "the pointer explains, shown at once (JOIN_FADES), or taken as the end of a fade under way, moves more " +
  "(feel/laws/continuous.ts paced; m2-feel-laws, M2)"

const PRESS_OFF_FLAP = "the feel presses a flap 172 to 189 px off it: `boxOf` maps a placed mark a second time " +
  "(feel/space.ts: `Drag.mainMarks` gives it placed, and `Scene.bounds` already applies its map), so the grab is " +
  "clamped to the flap's edge and held that far from the pointer (drag-semantics 7), while follow reads the grabbed " +
  "point under the pointer (feel/laws/continuous.ts; m2-feel-laws, M2)"
const OFF_FLAP_WALK = "pressed off the flap (`PRESS_OFF_FLAP`), the feel walks the pointer through the poses' " +
  "places, and the held point as far off them, where the open that brings the flap nearest jumps from one side of " +
  "its arc to the other: the state shown moves body.inside 609.32 px as the pointer moves 1.48 px, and renders " +
  "held till the stop put it 719.95 px from where those landing as asked do; pressed on the flap, both hold " +
  "(feel/space.ts boxOf; m2-feel-laws, M2)"
const BOX_ORDER = "dragging the box by its right side from the start placed off the middle and leaning, renders " +
  "held from the press leave the drag on the start's render: the solve puts squash and rack at their ends (1.3, 0.6) " +
  "while the first render, of the start's numbers (1.0, 0), is out, and once it lands nothing asks for theirs " +
  "(match.ts evalVary wants a solve's numbers only when the solve moves them, and not while that render is out; " +
  "land.ts landVary clears it), so flap.right is drawn 41.42 px from where renders landing as asked put it, though " +
  "the drop is 1.3, 0.6; with fadeIn off too, and on m2-drag's branch (45.76 px on box/front) (UNASKED, " +
  "drag/diagnosed-rigs.test.ts; m2-drag, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "follow", on: "box", bug: BOX_FOLLOW },
  { law: "follow", on: "flaps", bug: PRESS_OFF_FLAP },
  { law: "follow", on: "face", bug: FACE_FOLLOW },
  { law: "blend", on: "box", bug: BOX_BLEND },
  { law: "blend", on: "flaps", bug: OFF_FLAP_WALK },
  { law: "blend", on: "face", bug: `${PACED_LEVERAGE}: ${FACE_PACED}` },
  { law: "order", on: "box", bug: BOX_ORDER },
  { law: "order", on: "flaps", bug: OFF_FLAP_WALK }
]

/** `law` on the group alone: where it reaches the group it holds, having checked something; else it checked nothing. */
const holdsOn = (law: DragTesting.Law, group: Group) =>
  Effect.map(
    Testing.dragFeel(Moving, { models: STARTS, drag: only(group), laws: [law], zoomLevels: [1] }),
    ([result]) => {
      if (!reaches(law, group)) return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }
  ).pipe(Effect.provide(Testing.fixedText()))

/** The feel laws on `group`'s drags, a test each: `it.fails` where `KNOWN` names the bug a law finds there. */
export const feelLawsOn = (group: Group): void => {
  describe("the feel laws on Parcel's own drags, from its starts", () => {
    for (const law of LAWS) {
      const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on === group)
      if (Option.isSome(known)) {
        it.effect.fails(`${law} on the ${group} fails: ${known.value.bug}`, () => holdsOn(law, group))
      } else {
        it.effect(`${law} on the ${group}`, () => holdsOn(law, group))
      }
    }
  })
}

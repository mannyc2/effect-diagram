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
// its first stop by a move), and behind that a finger's jump. m2-feel-laws' `order`, which holds a drag's renders to
// its stop against their landing as asked, found `BOX_ORDER`. m2-drag's item 20 (the engine reads the grabbed point
// where the press holds it) fixed small on the box, and shows the feel pressing a placed flap off it; merged with
// m2-feel-laws' `blend` (the state shown glides too) and `order`, the off-flap press fails those on the flaps as well.
// Its item 21 draws a between with a join by the join's renders alone, the start standing in till the first lands, not
// by its members' marks mixed by weights the tremor moves: `still` holds on the face (the pupil's jump). It shows at
// once a landing that goes on drawing a blend as far as the pointer's travel explains (`JOIN_FADES`): `follow` on the
// face meets the eye's flip (`EYE_FLIP`), whose landing fades in, and `blend` meets `paced` (`PACED_LEVERAGE`).
const FINGER_AT_REST = "at rest, dragging the box by its vary, a finger (hands.left/finger.0, from the squashed " +
  "start) jumps 40.80 px in a frame, past a whole fade's pace (38.96 px), as small and blend on the box find " +
  "(undiagnosed; m2-diagnose, M2)"
const HANDS_JUMP = "at rest, a pose the hands fall into shows a finger 104 px from where it was a frame before, with " +
  "the kernel's `fadeIn` on or off (undiagnosed: not a landing's fade; m2-drag, M2)"
const BOX_FOLLOW = "the box's vary leaves its grabbed point 0.8 px from the pointer where a listed state's is on it, " +
  "and 6.9 px where one's is 5.9 px off with the kernel's `fadeIn` off (undiagnosed: the solve, or its render's fade; " +
  "m2-drag, M2)"
const BOX_BLEND = "dragging the box by its vary, a finger jumps 21 px as the pointer moves 1.5 px; with the kernel's " +
  "`fadeIn` off the box's side jumps 242 px (undiagnosed: the solve jumps between solutions; m2-drag, M2)"
const FACE_BLEND = "dragging an eye, the blend moves a palm 6.9 px as the pointer moves 1.5 px; with the kernel's " +
  "`fadeIn` off the glint flips 331 px (undiagnosed: Parcel's join, its drawing's fades, or the engine's; m2-drag, M2)"
const EYE_FLIP = "dragging an eye (case 0, eyes/right), Parcel's join draws two blends 1.46 px of the pointer apart " +
  "348.78 px apart (the glint `FACE_BLEND` names), so that landing fades in as a jump does, and the grab lags 2.43 " +
  "px from the pointer where a listed state's is 0.87 px off (Parcel's join or drawing; m2-diagnose, M2)"
const FACE_PACED = "the brows' blend moves eye.right.pupil 551.72 px in a frame where `paced` pays 39.97 px"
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
  "landing as asked and renders held till the pointer stops settle the vary on two shapes 41.42 px apart: held, " +
  "the body is 159 px tall, not 200, 147 px wide, not 134, and the lid 36 px lower (undiagnosed: the solve finds " +
  "another solution by where it starts, as BOX_BLEND's jumps; m2-diagnose, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "still", on: "box", bug: FINGER_AT_REST },
  { law: "still", on: "hands", bug: HANDS_JUMP },
  { law: "follow", on: "flaps", bug: PRESS_OFF_FLAP },
  { law: "blend", on: "flaps", bug: OFF_FLAP_WALK },
  { law: "order", on: "flaps", bug: OFF_FLAP_WALK },
  { law: "follow", on: "box", bug: BOX_FOLLOW },
  { law: "follow", on: "face", bug: EYE_FLIP },
  { law: "blend", on: "box", bug: BOX_BLEND },
  { law: "blend", on: "face", bug: `${PACED_LEVERAGE}: ${FACE_PACED}; and ${FACE_BLEND}` },
  { law: "order", on: "box", bug: BOX_ORDER }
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

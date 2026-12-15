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
// `../../../packages/effect-diagram/test/drag/diagnosed-rigs.test.ts`; a glint Parcel shows over a narrow band; and a
// side's fade before it goes edge-on that blend's rate, read at the press, did not count: read where the state is too
// (feel/rate.ts), it holds, and the kernel's fade shows behind it. m2-feel-laws' `order`, which holds a drag's renders
// to its stop against their landing as asked, found the box's vary settling on two shapes 41.42 px apart by its
// renders' timing, which m2-diagnose cut down to the slider as the engine's (`UNASKED`, beside `GROUP_SHIFT`). On the
// box it was the law's: from the start placed off the middle and leaning, it pressed each of the box's parts beside it,
// the part's placed copy (`Drag.mainMarks`) read with its map applied twice (feel/space.ts boxOf, m2-drag's find for
// the flaps). Pressed on them, order holds on the box. Read once, the marks' boxes are tight round their outlines. Once
// a fade the listed renders show no longer explains a mark's move (feel/rate.ts), blend found the right lid's vary
// jumping far past its anchors, which that fade had let through (`LID_JUMPS`, beside the lid's plants in
// `../../../packages/effect-diagram/test/laws/drag-feel-parcel.test.ts`).
const JOIN_FADES = "a between's render by its join fades in as a landed state's does (the kernel's `fadeIn`), so the " +
  "blend trails the pointer: its grab lags past the nearest listed state's distance (m2-drag, M2)"
const PUPIL_AT_REST = "at rest over the face's between, a quarter px of tremor moves 13% of the blend onto " +
  "eyes-wink, whose target is 1.66 px off the line through the others, and the right pupil, which the wink does " +
  "not draw, fades 0.13, 72.79 px: the weights are read at the trembling pointer (match.ts weighed, via glide.ts " +
  "step; drag/diagnosed-rigs.test.ts THIN_BLEND; m2-drag, M2)"
const BOX_FOLLOW = "the box's vary leaves its grabbed point 0.80 px from the pointer while its renders fade in " +
  "(JOIN_FADES, m2-drag's item 21); with the kernel's `fadeIn` off, the box in its placed group (scaled 0.85, turned " +
  "8°) lands 6.91 px off where a listed state's is 5.93 px off: the held part is shifted by a delta measured where " +
  "it is drawn but added to its own points, inside the group (view.ts placedOf; drag/diagnosed-rigs.test.ts " +
  "GROUP_SHIFT; m2-drag, M2)"
const BOX_BLEND = "dragging the box by its right side from noticing, the side Parcel fades out before it goes " +
  "edge-on fades back in by the kernel's `fadeIn` as the box turns back (JOIN_FADES): 0.03 of it between settled " +
  "frames at -9.41° and -7.47° as the pointer moves 1.5 px, 17.64 px as blend counts a fade, against the 6.41 px " +
  "read where the state is, whose renders draw the side whole (m2-drag, M2); with `fadeIn` off, from the start " +
  "placed off the middle and leaning, the box's vary pressed by its top shows it turned 30.17° and then 57.3° as " +
  "the pointer moves 1.49 px, body.right drawn 35.68 px away, against 10.47 px (for m2-diagnose, M2)"
const FACE_BLEND = "dragging an eye, the glint fades 0.6 in one 1.39 px step, 331 px as blend counts a fade: Parcel " +
  "shows it over an openness of 0.2 to 0.4 alone (face.ts eye), and the blend toward a wink moves the openness 0.12 " +
  "a step; a wider band changes what Parcel shows, so it is reported, not fixed (Parcel's, for the lead, M2)"

const LID_JUMPS = "pressed by the right lid from standing, the lid's vary shows it opened 87.85° and then 150.59° " +
  "as blend's walk past its anchors moves the pointer 1.49 px, flap.right drawn 62.01 px away, against the 12.26 px " +
  "that the listed renders' moves allow where the state is, 3.94 px a px (2.10 at the press); the fade they show at " +
  "the press, 42.97 px a px, let it through while a fade explained a move (for m2-diagnose, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "still", on: "face", bug: PUPIL_AT_REST },
  { law: "follow", on: "box", bug: BOX_FOLLOW },
  { law: "follow", on: "face", bug: JOIN_FADES },
  { law: "blend", on: "box", bug: BOX_BLEND },
  { law: "blend", on: "flaps", bug: LID_JUMPS },
  { law: "blend", on: "face", bug: FACE_BLEND }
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

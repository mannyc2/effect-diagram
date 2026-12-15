/**
 * Parcel and its mitten are diagram types like any other: each passes every law the library holds its own types to
 * (`Testing.laws`: the line form's round trip, drawing that never fails, a fit at every width, patches undone, the
 * look's contrast, honest layout, a still redraw, groups that compose, paint that moves nothing, the camera and the
 * reduced form), over its guide example and the random states its Schema draws. Parcel's own drags keep the feel laws
 * v1's fuzzer held them to (`Testing.dragFeel`: a drag reaches its states, holds still, moves a little for a little,
 * follows the pointer, blends, lands alike whatever order its renders land in, and lets go) on states it starts from:
 * placed, posed, turned, with mittens and without. Law by law and group by group (the box, its flaps, the hands, the
 * face), at zoom 1 as v1's fuzzer ran: a law that finds a bug is `it.fails` on the group that shows it, naming the bug
 * and the lane to fix it.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Mitten from "../src/Mitten.ts"
import { Moving } from "../src/Motion.ts"
import * as Parcel from "../src/Parcel.ts"
import * as Poses from "../src/Poses.ts"
import { offstage, posedAs, type State } from "../src/State.ts"

/** The laws that failed, each with why. */
const failed = (results: ReadonlyArray<Testing.LawResult>): ReadonlyArray<string> =>
  Array.map(Array.filter(results, (result) => !result.ok), (result) => `${result.law}: ${result.message ?? ""}`)

describe("the library's laws", () => {
  it.effect("hold for Parcel", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Parcel.Parcel)
      expect(results).toHaveLength(11)
      expect(failed(results)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("hold for its mitten", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Mitten.Mitten)
      expect(results).toHaveLength(11)
      expect(failed(results)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))
})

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
type Group = "box" | "flaps" | "hands" | "face"

const ORDER: ReadonlyArray<Group> = ["box", "flaps", "hands", "face"]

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
// the same; the laws' own, for m2-feel, as `../../../packages/effect-diagram/test/laws/drag-feel.test.ts` and
// `../../../apps/docs/test/posing.test.ts` name them; the rest found moving this test off v1, named by no lane.
// m2-drag's second round (36847ac6) fixed the face's and the box's first-sample bugs, and with them small on the
// face; behind them, still on the box meets the still law's rest across the tremor radius, and still on the face a
// pupil's jump. Its item 20 (the engine reads the grabbed point where the press holds it) fixed small on the box, and
// shows the feel pressing a placed flap off it.
const JOIN_FADES = "a between's render by its join fades in as a landed state's does (the kernel's `fadeIn`), so the " +
  "blend trails the pointer: its grab lags past the nearest listed state's distance (m2-drag, M2)"
const RACED_REACH = "a drop racing a move lands on the lid's vary the move matched, and the reach law reads whether " +
  "the drag showed a continuous state before the drop's own preview comes in, so it reads the lid's open as " +
  "unreached (feel/laws/stamps.ts dropChecked; m2-feel, M2)"
const REST_IN_TREMOR = "the still law counts a walk in steps under half a px as a rest, and one that leaves the " +
  "press's tremor radius makes the first match there (drag-semantics 1), which the law reads as the match changing " +
  "at rest (feel/laws/rests.ts still; m2-feel, M2); with that let be, a finger jumps 40.80 px at rest, past a " +
  "whole fade's pace (undiagnosed, as on small and blend; m2-drag, M2)"
const PUPIL_AT_REST = "at rest over the face's between, a pupil jumps 72.79 px as the pointer moves under half a px, " +
  "past a whole fade's pace, with every landing faded in too (undiagnosed: Parcel's join or drawing, or the " +
  "engine's; m2-drag, M2)"
const HANDS_JUMP = "at rest, a pose the hands fall into shows a finger 104 px from where it was a frame before, with " +
  "the kernel's `fadeIn` on or off (undiagnosed: not a landing's fade; m2-drag, M2)"
const BOX_FOLLOW = "the box's vary leaves its grabbed point 0.8 px from the pointer where a listed state's is on it, " +
  "and 6.9 px where one's is 5.9 px off with the kernel's `fadeIn` off (undiagnosed: the solve, or its render's fade; " +
  "m2-drag, M2)"
const BOX_BLEND = "dragging the box by its vary, a finger jumps 21 px as the pointer moves 1.5 px; with the kernel's " +
  "`fadeIn` off the box's side jumps 242 px (undiagnosed: the solve jumps between solutions; m2-drag, M2)"
const FACE_BLEND = "dragging an eye, the blend moves a palm 6.9 px as the pointer moves 1.5 px; with the kernel's " +
  "`fadeIn` off the glint flips 331 px (undiagnosed: Parcel's join, its drawing's fades, or the engine's; m2-drag, M2)"
const PRESS_OFF_FLAP = "the feel presses a flap 172 to 189 px off it: `boxOf` maps a placed mark a second time " +
  "(feel/space.ts: `Drag.mainMarks` gives it placed, and `Scene.bounds` already applies its map), so the grab is " +
  "clamped to the flap's edge and held that far from the pointer (drag-semantics 7), while follow reads the grabbed " +
  "point under the pointer (feel/laws/continuous.ts; m2-feel-laws, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "reach", on: "flaps", bug: RACED_REACH },
  { law: "follow", on: "flaps", bug: PRESS_OFF_FLAP },
  { law: "still", on: "box", bug: REST_IN_TREMOR },
  { law: "still", on: "hands", bug: HANDS_JUMP },
  { law: "still", on: "face", bug: PUPIL_AT_REST },
  { law: "follow", on: "box", bug: BOX_FOLLOW },
  { law: "follow", on: "face", bug: JOIN_FADES },
  { law: "blend", on: "box", bug: BOX_BLEND },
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

describe("the feel laws on Parcel's own drags, from its starts", () => {
  for (const law of LAWS) {
    for (const group of ORDER) {
      const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on === group)
      if (Option.isSome(known)) {
        it.effect.fails(`${law} on the ${group} fails: ${known.value.bug}`, () => holdsOn(law, group))
      } else {
        it.effect(`${law} on the ${group}`, () => holdsOn(law, group))
      }
    }
  }
})

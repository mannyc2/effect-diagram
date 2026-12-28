/**
 * What the board is told of the pointers its box hears (spec 04 §3.3), as one machine with no DOM: a phase for each
 * pointer, the mouse's last point, and what each thing heard makes of them. The listener (`gestures.ts`) reads the
 * browser's events into what is heard.
 *
 * | phase    | Move                            | Up                   | Cancel | Leave                        |
 * | -------- | ------------------------------- | -------------------- | ------ | ---------------------------- |
 * | Free     | told: a hover                   | told                 | told   | a cancel, where none is down |
 * | Waiting  | its press and the move: Pressed | its press and the up | Spent  | -                            |
 * | Pressed  | told                            | told                 | told   | -                            |
 * | Pinching | a pinch, with the other finger  | Spent                | Spent  | -                            |
 * | Spent    | -                               | -                    | -      | Free                         |
 *
 * A mouse's or a pen's press is told at once. A finger's waits till it is known; a second finger's makes a pinch of the
 * two, the first's press unsent, or cancelled where the board has it; a third's is spent, and so is one that lands while
 * a mouse or a pen holds a press. A finger that comes onto the box from elsewhere hovers there, but is spent while two
 * others pinch. A finger whose touch the page may take for its scroll waits through its moves. A capture lost while its
 * pointer is down is its cancel. A plugin's own part takes what a pointer does on it, but for the end of a press begun
 * off it.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type * as Board from "../../Board.ts"

type Point = Scene.Point

/** Where a pointer is, as the board has it, and a finger's point on the screen while it is down. */
type Phase = Data.TaggedEnum<{
  Free: { readonly finger: undefined }
  /** A finger's press not told yet, as it was heard, and whether the page may take the touch. */
  Waiting: { readonly finger: Point; readonly press: Board.Input; readonly pageMay: boolean }
  Pressed: { readonly finger: Point | undefined }
  Pinching: { readonly finger: Point }
  /** The board is told nothing more of it till it leaves the box, as a finger does as it lifts, or presses again. */
  Spent: { readonly finger: undefined }
}>
const { $is: isPhase, $match: matchPhase, Pinching, Pressed, Waiting } = /*#__PURE__*/ Data.taggedEnum<Phase>()
const FREE: Phase = { _tag: "Free", finger: undefined }
const SPENT: Phase = { _tag: "Spent", finger: undefined }
const isSpent = /*#__PURE__*/ isPhase("Spent")

/** What the box heard of a pointer; its sample and the page's say are read only where they are needed. */
export interface Pointed {
  readonly pointer: number
  /** Its point on the screen, and again as `finger` where it is a finger. */
  readonly at: Point
  readonly finger: Point | undefined
  readonly sample: () => Drag.PointerSample
  /** Whether it is on a plugin's own part. */
  readonly owned: boolean
  /** Whether the page may take a touch that lands here for its own scroll or zoom. */
  readonly pageMay: () => boolean
}
export type Heard = Data.TaggedEnum<Record<"Down" | "Move" | "Up" | "Cancel" | "Lost" | "Leave" | "Over", Pointed>>
const { $is: isHeard, $match: matchHeard } = /*#__PURE__*/ Data.taggedEnum<Heard>()
const isLeave = /*#__PURE__*/ isHeard("Leave")
const isLost = /*#__PURE__*/ isHeard("Lost")
const isStopped = /*#__PURE__*/ Predicate.or(isLost, /*#__PURE__*/ isHeard("Cancel"))
const isEnd = /*#__PURE__*/ Predicate.or(isStopped, /*#__PURE__*/ isHeard("Up"))

/** The box's pointers: the phase of each that is down or spent, and the mouse's or the pen's last point on the screen. */
export interface Presses {
  readonly phases: HashMap.HashMap<number, Phase>
  /** None over a plugin's own part, or once it leaves the box. */
  readonly mouse: { readonly pointer: number; readonly at: Point } | undefined
}
export const none: Presses = { phases: /*#__PURE__*/ HashMap.empty(), mouse: undefined }

/** The pointers after a step, and what the board is told, in order. */
type Step = readonly [Presses, ReadonlyArray<Board.Input>]

/** Whether a pointer is down. */
export const isDown = ({ phases }: Presses, pointer: number): boolean =>
  Option.exists(HashMap.get(phases, pointer), (phase) => !isSpent(phase))

/** A pointer let go of. */
export const free = (now: Presses, pointer: number): Presses => ({
  ...now,
  phases: HashMap.remove(now.phases, pointer)
})

const as = (now: Presses, pointer: number, phase: Phase): Presses => ({
  ...now,
  phases: HashMap.set(now.phases, pointer, phase)
})

const told = ({ pointer, sample }: Pointed, _tag: "Down" | "Move" | "Up" | "Cancel"): Board.Input => ({
  _tag,
  pointer,
  sample: sample()
})

/** A pointer's end where it is on no point of the box, at the time of what was heard. */
const cancelled = (pointer: number, heard: Pointed): Board.Input => ({
  _tag: "Cancel",
  pointer,
  sample: Drag.sample({ x: 0, y: 0 }, 0, heard.sample().t)
})

/** The fingers of a pinch: two while it goes on, and one once the other has lifted. */
const pinching = (now: Presses) => Array.filter(HashMap.toValues(now.phases), isPhase("Pinching"))

/** Where a pointer is: free where the box heard no press of it, but a finger is spent then while two others pinch. */
const phaseOf = (now: Presses, { finger, pointer }: Pointed): Phase =>
  Option.getOrElse(
    HashMap.get(now.phases, pointer),
    () => finger !== undefined && pinching(now).length === 2 ? SPENT : FREE
  )

const landed = (now: Presses, heard: Pointed): Step => {
  const { finger, pointer } = heard
  if (finger === undefined) return [as(now, pointer, Pressed({ finger })), [told(heard, "Down")]]
  const [first, ...rest] = Array.filter(HashMap.toEntries(free(now, pointer).phases), ([, phase]) => !isSpent(phase))
  if (first === undefined) {
    return [as(now, pointer, Waiting({ finger, press: told(heard, "Down"), pageMay: heard.pageMay() })), []]
  }
  const [other, phase] = first
  if (rest.length > 0 || phase.finger === undefined) return [as(now, pointer, SPENT), []]
  const two = as(as(now, pointer, Pinching({ finger })), other, Pinching({ finger: phase.finger }))
  return [two, isPhase("Pressed")(phase) ? [cancelled(other, heard)] : []]
}

/** How far apart a pinch's two fingers are on the screen, and the middle between them: NaN once one has lifted. */
const spread = (now: Presses) => {
  const fingers = pinching(now)
  const [a = NaN, b = NaN] = Array.map(fingers, (phase) => phase.finger.x)
  const [c = NaN, d = NaN] = Array.map(fingers, (phase) => phase.finger.y)
  return { apart: Math.hypot(a - b, c - d), x: (a + b) / 2, y: (c + d) / 2 }
}

const moved = (now: Presses, heard: Pointed, view: (screen: Point) => Point): Step => {
  const { at, finger, pointer } = heard
  return matchPhase(phaseOf(now, heard), {
    Free: (): Step => [now, [told(heard, "Move")]],
    Waiting: (waiting): Step =>
      waiting.pageMay
        ? [as(now, pointer, { ...waiting, finger: at }), []]
        : [as(now, pointer, Pressed({ finger })), [waiting.press, told(heard, "Move")]],
    Pressed: (): Step => [as(now, pointer, Pressed({ finger })), [told(heard, "Move")]],
    Pinching: (): Step => {
      const next = as(now, pointer, Pinching({ finger: at }))
      const two = spread(next)
      const scale = two.apart / spread(now).apart
      return [next, Number.isFinite(scale) && scale > 0 ? [{ _tag: "Pinch", at: view(two), scale }] : []]
    },
    Spent: (): Step => [now, []]
  })
}

const ended = (now: Presses, heard: Pointed, end: "Up" | "Cancel"): Step => {
  const over = (...press: ReadonlyArray<Board.Input>): Step => [free(now, heard.pointer), [...press, told(heard, end)]]
  const spent = (): Step => [as(now, heard.pointer, SPENT), []]
  return matchPhase(phaseOf(now, heard), {
    Free: () => over(),
    Waiting: ({ press }) => (end === "Up" ? over(press) : spent()),
    Pressed: () => over(),
    Pinching: spent,
    Spent: spent
  })
}

const left = (now: Presses, heard: Pointed): Step =>
  Option.exists(HashMap.get(now.phases, heard.pointer), isSpent)
    ? [free(now, heard.pointer), []]
    : [now, HashMap.every(now.phases, isSpent) ? [cancelled(heard.pointer, heard)] : []]

const mouseAfter = (mouse: Presses["mouse"], heard: Heard): Presses["mouse"] => {
  const { at, finger, owned, pointer } = heard
  if (isLeave(heard)) return mouse?.pointer === pointer ? undefined : mouse
  if (finger !== undefined || isStopped(heard)) return mouse
  return owned ? undefined : { pointer, at }
}

/** The next thing heard: `view` gives a point of the screen in the view's px. */
export const step = (was: Presses, heard: Heard, view: (screen: Point) => Point): Step => {
  const now = { ...was, mouse: mouseAfter(was.mouse, heard) }
  const ends = isEnd(heard) && isDown(was, heard.pointer)
  if (!ends && (heard.owned || isLost(heard))) return [now, []]
  return matchHeard(heard, {
    Down: () => landed(now, heard),
    Move: () => moved(now, heard, view),
    Up: () => ended(now, heard, "Up"),
    Cancel: () => ended(now, heard, "Cancel"),
    Lost: () => ended(now, heard, "Cancel"),
    Leave: () => left(now, heard),
    Over: (): Step => [now, []]
  })
}

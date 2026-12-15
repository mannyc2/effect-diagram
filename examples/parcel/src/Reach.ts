/**
 * The reach, solved (DESIGN-3 §8): for a mitten's poke, the numbers that put the mitten's tip where it must be, as
 * a drag's `vary` puts a point under the pointer. Parcel leans out over the edge it stands on at its poke's tip, turns
 * to the part, and the hand's place beside the box is solved so the tip lands on the point: the drag engine's own
 * solve, `Drag.solve`, on a `vary` of the hand's two numbers whose point is the drawing's own tip, so whatever the
 * drawing does, the tip is where the solve says. With no mittens on,
 * the box itself reaches: how far it tips over the edge of its foot until a top corner is on the part, solved on the
 * drawing's corners. A point it can't reach fails with `Unreachable`.
 *
 * @since 0.1.0
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Body from "./Body.ts"
import * as Constants from "./Constants.ts"
import { facing } from "./Look.ts"
import * as Parcel from "./Parcel.ts"
import * as Poses from "./Poses.ts"
import { drawn, type State } from "./State.ts"

type Point = Page.Point
type Side = "left" | "right"

/** A named point of Parcel as drawn: its feet, eyes, or a mitten's tip (`hands.right/tip`). */
export const pointOf = (state: State, name: string): Option.Option<Point> =>
  Record.get(Parcel.draw(drawn(state)).points, name)

/** The tip of the mitten on a side. */
const tipOf = (state: State, side: Side): Point =>
  Option.getOrElse(pointOf(state, `hands.${side}/tip`), () => ({ x: state.place.x, y: state.place.y }))

/** A state with the hand on a side at `x`, `y` beside the box. */
const handAt = (state: State, side: Side, x: number, y: number): State => ({
  ...state,
  numbers: { ...state.numbers, hands: { ...state.numbers.hands, [side]: { ...state.numbers.hands[side], x, y } } }
})

/** How far a hand goes beside the box, across and down, in its own numbers: the kit's rows. */
const HAND = { x: { minimum: -1.6, maximum: 1 }, y: { minimum: -0.8, maximum: 2 } } as const

/**
 * The hand's place as a drag's `vary`: its two numbers, held to the hand's reach, and the drawing's own tip for them.
 * Nothing on a diagram changes, so its one state is a custom choice that names the reach.
 */
const handVary = (state: State, side: Side): Drag.Spec<never, Diagram.Choice> => {
  const { x, y } = state.numbers.hands[side]
  return Drag.vary<never, Diagram.Choice>({
    params: [Number.clamp(x, HAND.x), Number.clamp(y, HAND.y)],
    action: () => ({
      key: `reach:${side}`,
      gesture: "custom",
      label: `Reach with the ${side} mitten`,
      patch: [],
      layout: []
    }),
    constraints: [
      ([hx = 0]) => HAND.x.minimum - hx,
      ([hx = 0]) => hx - HAND.x.maximum,
      ([, hy = 0]) => HAND.y.minimum - hy,
      ([, hy = 0]) => hy - HAND.y.maximum
    ],
    guess: ([hx = 0, hy = 0]) => tipOf(handAt(state, side, hx, hy), side)
  })
}

/**
 * The hand on `side` placed so its tip is on `target`, or within `within` px of it: the drag engine's own solve
 * (`Drag.solve`) on the hand's `vary`, as a drag puts a point under the pointer. A point it can't reach fails with
 * `Unreachable`.
 */
const placeHand = (state: State, side: Side, target: Point, within: number): Effect.Effect<State, Script.Unreachable> =>
  Effect.map(
    Drag.solve(handVary(state, side), target, { tolerance: within }),
    ([x = state.numbers.hands[side].x, y = state.numbers.hands[side].y]) => handAt(state, side, x, y)
  )

/**
 * The mitten on `side` turned so its fingers point along the arm, from the box's middle toward `target`, as the
 * kit's reach turned it: a right mitten turns against the body's tip, a left one, drawn mirrored, with it.
 */
const pointing = (state: State, side: Side, target: Point): State => {
  const middle = Option.getOrElse(pointOf(state, "middle"), () => ({ x: state.place.x, y: state.place.y }))
  const toward = Body.degrees(Math.atan2(target.x - middle.x, middle.y - target.y))
  const turn = side === "right" ? state.place.rotate - toward : toward - state.place.rotate
  const hand = { ...state.numbers.hands[side], turn: Number.remainder(turn + 540, 360) - 180 }
  return { ...state, numbers: { ...state.numbers, hands: { ...state.numbers.hands, [side]: hand } } }
}

/**
 * The hand on `side` reaching so the mitten's tip is on `target`, or within `within` px of it: pointed along the arm,
 * and placed. A point it can't reach fails with `Unreachable`.
 */
export const solveHand = (
  state: State,
  side: Side,
  target: Point,
  within: number
): Effect.Effect<State, Script.Unreachable> =>
  Effect.suspend(() => placeHand(pointing(state, side, target), side, target, within))

/** Which side of Parcel a point is on. */
export const sideOf = (state: State, point: Point): Side => (point.x >= state.place.x ? "right" : "left")

/**
 * Leant out over a part with a mitten, pointing: tipped `tip` degrees toward it, turned to it, its face intent, and
 * the hand solved so the mitten's tip is on `target`.
 */
export const leaning = (
  state: State,
  target: Point,
  tip: number,
  point: number,
  within: number
): Effect.Effect<State, Script.Unreachable> => {
  const side = sideOf(state, target)
  const way = side === "right" ? 1 : -1
  const intent = Poses.wearing(state.numbers, { body: "lean-in", eyes: "eyes-rest", mouth: "hmm" })
  const hand = { ...intent.hands[side], curl: 1, point, thumb: 0.2 }
  const numbers = {
    ...intent,
    body: { ...intent.body, turn: facing(way * Constants.PARCEL.poke.facing) },
    hands: { ...intent.hands, [side]: hand }
  }
  const at = (t: number) =>
    solveHand({ ...state, place: { ...state.place, rotate: way * t }, numbers }, side, target, within)
  // It leans as far as its reach needs: from the tip asked, two degrees at a time, up to the most it leans.
  const tips = Array.map(
    Array.range(0, Math.max(0, Math.floor((Constants.PARCEL.poke.most - tip) / 2))),
    (i) => tip + 2 * i
  )
  return Array.reduce(
    Array.tailNonEmpty(tips),
    at(Array.headNonEmpty(tips)),
    (tried, t) => Effect.catch(tried, () => at(t))
  )
}

/** Leant out over a part, its mitten's tip just short of the middle of its box: the hover's state. */
export const over = (state: State, box: Page.Box): Effect.Effect<State, Script.Unreachable> => {
  const part = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const side = sideOf(state, part)
  const short = { x: part.x - (side === "right" ? 1 : -1) * 14 * state.place.scale, y: part.y - 12 * state.place.scale }
  return leaning(state, short, Constants.PARCEL.poke.lean.tip, 1, Math.min(box.width, box.height) / 2)
}

/** Its box's top corners: what comes down on a part as it tips over an edge. */
const CORNERS = ["corners.top.frontLeft", "corners.top.frontRight", "corners.top.backLeft", "corners.top.backRight"]

/** Parcel tipped `degrees` over the edge of its foot on `side`; under 0, rocked back over the other edge. */
export const tipped = (state: State, side: Side, degrees: number): State => ({
  ...state,
  numbers: { ...state.numbers, body: { ...state.numbers.body, tip: side === "right" ? -degrees : degrees } }
})

/** How far it is tipped over its edge on `side`, in degrees. */
export const tippedToward = (state: State, side: Side): number =>
  side === "right" ? -state.numbers.body.tip : state.numbers.body.tip

const inside = (box: Page.Box, p: Point): boolean =>
  Number.between(p.x, { minimum: box.x, maximum: box.x + box.width }) &&
  Number.between(p.y, { minimum: box.y, maximum: box.y + box.height })

/** The first of its top corners on a box, if any is. */
const cornerIn = (state: State, box: Page.Box): Option.Option<string> =>
  Array.findFirst(CORNERS, (name) => Option.exists(pointOf(state, name), (p) => inside(box, p)))

/** Where a nudge's corner lands: the side it tips to, how far, and the corner that is then on the part. */
export interface Corner {
  readonly side: Side
  readonly tip: number
  readonly corner: string
}

/**
 * How far it tips over its edge toward a part until a top corner is on the part's box, and which corner: a number
 * solved on the drawing's own named points, as a drag's `vary` is, two degrees at a time up to the most it tips over,
 * then halved to where the corner first touches. A part no corner reaches is `Unreachable`.
 */
export const cornerOn = (state: State, box: Page.Box): Effect.Effect<Corner, Script.Unreachable> => {
  const side = sideOf(state, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
  const at = (degrees: number) => cornerIn(tipped(state, side, degrees), box)
  const steps = Array.map(Array.range(0, Math.floor(Constants.PARCEL.nudge.most / 2)), (i) => 2 * i)
  return Option.match(Array.findFirst(steps, (degrees) => Option.isSome(at(degrees))), {
    onNone: () => Effect.fail(new Script.Unreachable({ reason: "no corner of its box reaches the part" })),
    onSome: (found) => {
      // Off the part two degrees back and on it here: halved down to where the corner first touches it.
      const { hi } = Array.reduce(Array.range(1, 8), { lo: Math.max(0, found - 2), hi: found }, ({ hi, lo }) => {
        const mid = (lo + hi) / 2
        return Option.isSome(at(mid)) ? { lo, hi: mid } : { lo: mid, hi }
      })
      return Effect.fromOption(at(hi)).pipe(
        Effect.map((corner): Corner => ({ side, tip: hi, corner })),
        Effect.mapError(() => new Script.Unreachable({ reason: "no corner of its box reaches the part" }))
      )
    }
  })
}

/** Its face intent on a part, its eyes on it and its mouth set: what it wears leaning out or tipping to it. */
export const intent = (state: State): State => ({
  ...state,
  numbers: Poses.wearing(state.numbers, { eyes: "eyes-rest", mouth: "hmm" })
})

/**
 * Tipped toward a part until a top corner is over it, a little short of on it, its face intent: a hover with no
 * mittens on.
 */
export const cornerOver = (state: State, box: Page.Box): Effect.Effect<State, Script.Unreachable> =>
  Effect.map(
    cornerOn(state, box),
    (on) => tipped(intent(state), on.side, Math.max(0, on.tip - Constants.PARCEL.nudge.over.short))
  )

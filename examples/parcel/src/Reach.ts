/**
 * The reach, solved (DESIGN-3 §8): for a mitten's poke, the numbers that put the mitten's tip where it must be, as
 * a drag's `vary` puts a point under the pointer. Parcel leans out over the edge it stands on at its poke's tip, turns
 * to the part, and the hand's place beside the box is solved so the tip lands on the point: a few Gauss-Newton steps
 * on the drawing's own named point, so whatever the drawing does, the tip is where the solve says. A point it can't
 * reach fails with `Unreachable`.
 *
 * @since 0.1.0
 */
import * as Script from "effect-diagram/Script"
import type * as Stage from "effect-diagram/Stage"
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

type Point = Stage.Point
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

/**
 * The hand on `side` placed so its tip is on `target`, from where it is: Gauss-Newton on the drawing's tip over the
 * hand's two numbers, each step's slope read by nudging them, held to the hand's own reach (the kit's rows). Where it
 * ends, and how far its tip is from `target`.
 */
const placeHand = (state: State, side: Side, target: Point): { readonly state: State; readonly miss: number } => {
  const clampX = (v: number) => Number.clamp(v, { minimum: -1.6, maximum: 1 })
  const clampY = (v: number) => Number.clamp(v, { minimum: -0.8, maximum: 2 })
  let [x, y] = [state.numbers.hands[side].x, state.numbers.hands[side].y]
  const h = 1e-3
  for (let step = 0; step < 12; step++) {
    const at = tipOf(handAt(state, side, x, y), side)
    const [ex, ey] = [target.x - at.x, target.y - at.y]
    if (Math.hypot(ex, ey) < 0.05) break
    const ax = tipOf(handAt(state, side, x + h, y), side)
    const ay = tipOf(handAt(state, side, x, y + h), side)
    const [j11, j21, j12, j22] = [(ax.x - at.x) / h, (ax.y - at.y) / h, (ay.x - at.x) / h, (ay.y - at.y) / h]
    const det = j11 * j22 - j12 * j21
    if (Math.abs(det) < 1e-9) break
    x = clampX(x + (j22 * ex - j12 * ey) / det)
    y = clampY(y + (-j21 * ex + j11 * ey) / det)
  }
  const placed = handAt(state, side, x, y)
  const tip = tipOf(placed, side)
  return { state: placed, miss: Math.hypot(tip.x - target.x, tip.y - target.y) }
}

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
  Effect.suspend(() => {
    const solved = placeHand(pointing(state, side, target), side, target)
    return solved.miss > within
      ? Effect.fail(new Script.Unreachable({ reason: `a mitten's tip falls ${Math.round(solved.miss)} px short` }))
      : Effect.succeed(solved.state)
  })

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
export const over = (state: State, box: Stage.Box): Effect.Effect<State, Script.Unreachable> => {
  const part = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const side = sideOf(state, part)
  const short = { x: part.x - (side === "right" ? 1 : -1) * 14 * state.place.scale, y: part.y - 12 * state.place.scale }
  return leaning(state, short, Constants.PARCEL.poke.lean.tip, 1, Math.min(box.width, box.height) / 2)
}

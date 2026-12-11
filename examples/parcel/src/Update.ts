/**
 * What each fact makes true of Parcel (DESIGN-3 §5): read off the stage, never timed. An arrival stands its feet on
 * the part's surface (over a word, or at arm's length beside a part it means to touch), at ease and facing the way it
 * went. A pose holds an attitude, or one layer's pose, aimed at a part or the camera. A hover leans it over a part
 * beside it, its mitten or, with no mittens on, a corner of its box over the part. A press is made with whatever is
 * nearest: the feet on a part under them (facing the camera), a mitten or a corner on a part beside them, or a hop
 * onto a part farther off. Each says the part it touched and what touched it, so the manner can tell from two states
 * what happened between them.
 *
 * @since 0.1.0
 */
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Constants from "./Constants.ts"
import * as Look from "./Look.ts"
import * as Poses from "./Poses.ts"
import * as Reach from "./Reach.ts"
import { type State, STILL } from "./State.ts"

type Snapshot = Stage.Snapshot
type Box = Stage.Box
type Point = Stage.Point

const middle = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** A part's shape on the stage, or `UnknownPart`. */
export const shapeOf = (snapshot: Snapshot, part: string): Effect.Effect<Stage.Shape, Script.UnknownPart> =>
  Effect.fromOption(HashMap.get(snapshot.parts, part)).pipe(
    Effect.mapError(() => new Script.UnknownPart({ part }))
  )

/** A word of a part, by its own name or as the part's word (`line:42`, or `42` where that is unique). */
const wordOf = (snapshot: Snapshot, part: string, word: string): Effect.Effect<Stage.Shape, Script.UnknownPart> =>
  Effect.fromOption(
    Option.orElse(HashMap.get(snapshot.parts, `${part}:${word}`), () => HashMap.get(snapshot.parts, word))
  ).pipe(Effect.mapError(() => new Script.UnknownPart({ part: `${part}:${word}` })))

/** Where a segment is at `x`. */
const yOn = (s: Stage.Surface, x: number): number => {
  const span = s.to.x - s.from.x
  return Math.abs(span) < 1e-9 ? Math.min(s.from.y, s.to.y) : s.from.y + ((x - s.from.x) / span) * (s.to.y - s.from.y)
}

/**
 * Where its feet stand on a part at `x`: on the part's lowest surface there inside its box, which for a part of
 * words is the line of the words themselves, not the box's top above them; `x` is moved onto the part's surface
 * where none is under it.
 */
export const standOn = (snapshot: Snapshot, part: string, shape: Stage.Shape, x: number): Point => {
  const own = Array.filter(snapshot.surfaces, (s) => s.part === part)
  const inside = Array.filter(own, (s) => Math.min(s.from.y, s.to.y) <= shape.box.y + shape.box.height)
  const surfaces = inside.length > 0 ? inside : own
  const covering = Array.filter(
    surfaces,
    (s) => Number.between(x, { minimum: Math.min(s.from.x, s.to.x) - 0.5, maximum: Math.max(s.from.x, s.to.x) + 0.5 })
  )
  const ys = Array.map(covering, (s) => yOn(s, x))
  if (Array.isArrayNonEmpty(ys)) return { x, y: Array.max(ys, Number.Order) }
  const candidates = Array.map(surfaces, (s): { readonly x: number; readonly y: number; readonly d: number } => {
    const nx = Number.clamp(x, { minimum: Math.min(s.from.x, s.to.x), maximum: Math.max(s.from.x, s.to.x) })
    return { x: nx, y: yOn(s, nx), d: Math.abs(nx - x) }
  })
  if (!Array.isArrayNonEmpty(candidates)) return { x, y: shape.box.y }
  const nearest = Array.min(candidates, Order.mapInput(Order.Number, (p: { readonly d: number }) => p.d))
  return { x: nearest.x, y: nearest.y }
}

/**
 * Standing on a part at a point, its act and turn let go. Somewhere else on the part it stands on, it keeps its pose
 * (it walks there as it is); on another part, it lets the pose go and stands at ease, facing the way it went.
 */
const standing = (state: State, on: string, at: Point): State => {
  const place = { ...state.place, x: at.x, y: at.y, rotate: 0 }
  if (on === state.on) return { ...state, place, act: STILL }
  const dx = at.x - state.place.x
  const way = state.on === "" || Math.abs(dx) < 1 ? 0 : Math.sign(dx) * Constants.PARCEL.travelFacing
  return {
    ...state,
    place,
    act: STILL,
    on,
    held: Poses.AT_EASE,
    numbers: Look.faced(Poses.numbersOf(Poses.AT_EASE), way)
  }
}

const arrived = (state: State, fact: typeof Script.Arrived.Type) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    const shape = yield* shapeOf(snapshot, fact.on)
    let x = middle(shape.box).x
    if (fact.over !== undefined) x = middle((yield* wordOf(snapshot, fact.on, fact.over)).box).x
    if (fact.near !== undefined) {
      const near = middle((yield* shapeOf(snapshot, fact.near)).box).x
      const reach = Constants.PARCEL.reach * state.place.scale
      const margin = Constants.PARCEL.halfWidth * state.place.scale
      const [from, to] = [Math.min(shape.box.x, shape.box.x + shape.box.width), shape.box.x + shape.box.width]
      const fits = (side: number) => near + side * reach - margin >= from && near + side * reach + margin <= to
      const first = state.on === "" ? -1 : Math.sign(state.place.x - near) || -1
      x = near + (fits(first) ? first : fits(-first) ? -first : first) * reach
    }
    return standing(state, fact.on, standOn(snapshot, fact.on, shape, x))
  })

const posed = (state: State, fact: typeof Script.Posed.Type) =>
  Effect.gen(function*() {
    const held = yield* Effect.fromOption(Poses.heldBy(state.held, fact.name)).pipe(
      Effect.mapError(() => new Script.UnknownPose({ pose: fact.name }))
    )
    const numbers = Poses.numbersOf(held)
    if (fact.toward === undefined || fact.toward === "camera") return { ...state, held, numbers }
    const snapshot = yield* (yield* Stage.Stage).now
    const at = middle((yield* shapeOf(snapshot, fact.toward)).box)
    return { ...state, held, numbers: Look.toward(state, numbers, at) }
  })

/** Whether a part is under its feet: the feet over the part's width, at its top or inside it. */
const under = (state: State, box: Box): boolean => {
  const slop = Constants.PARCEL.underSlop * state.place.scale
  return Number.between(state.place.x, { minimum: box.x - slop, maximum: box.x + box.width + slop }) &&
    Number.between(state.place.y, { minimum: box.y - slop, maximum: box.y + box.height + slop })
}

/** Whether a part is within a mitten's or a corner's reach of where it stands. */
const beside = (state: State, box: Box): boolean => {
  const at = middle(box)
  return Math.abs(at.x - state.place.x) <= Constants.PARCEL.reachFar * state.place.scale &&
    Math.abs(at.y - state.place.y) <= Constants.PARCEL.reachFar * state.place.scale
}

const touched = (
  state: State,
  part: string,
  kind: "hover" | "press",
  clicks: number,
  by: State["touch"]["by"]
): State["touch"] => ({
  count: state.touch.count + 1,
  part,
  kind,
  clicks,
  by
})

const hovered = (state: State, fact: typeof Script.Hovered.Type) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    const box = (yield* shapeOf(snapshot, fact.part)).box
    if (!beside(state, box)) return yield* new Script.Unreachable({ reason: `${fact.part} is out of reach` })
    if (!state.mittens) {
      return { ...yield* Reach.cornerOver(state, box), touch: touched(state, fact.part, "hover", 0, "corner") }
    }
    const over = yield* Reach.over(state, box)
    return { ...over, touch: touched(state, fact.part, "hover", 0, "hand") }
  })

const pressed = (state: State, fact: typeof Script.Pressed.Type) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    const shape = yield* shapeOf(snapshot, fact.part)
    const clicks = fact.clicks ?? 1
    // Pressed with the feet where it stands, it turns to face the camera: a stomp is played to the audience.
    if (under(state, shape.box)) {
      return {
        ...state,
        numbers: Look.faced(state.numbers, 0),
        touch: touched(state, fact.part, "press", clicks, "feet")
      }
    }
    if (fact.by === undefined && beside(state, shape.box)) {
      // Pressed with a mitten, it stands upright again where it was, the mitten home and its face as it leant; with
      // none on, nudged with a corner, it stands upright again on its foot.
      const side = Reach.sideOf(state, middle(shape.box))
      const home = Poses.numbersOf(state.held)
      const numbers = state.mittens
        ? { ...state.numbers, hands: { ...state.numbers.hands, [side]: home.hands[side] } }
        : { ...state.numbers, body: { ...state.numbers.body, tip: home.body.tip } }
      return {
        ...state,
        place: { ...state.place, rotate: 0 },
        numbers,
        touch: touched(state, fact.part, "press", clicks, state.mittens ? "hand" : "corner")
      }
    }
    const landed = standing(state, fact.part, standOn(snapshot, fact.part, shape, middle(shape.box).x))
    return { ...landed, touch: touched(state, fact.part, "press", clicks, "feet") }
  })

/** What a fact makes true of Parcel; a fact it doesn't take is `UnknownFact`. */
export const update = (state: State, fact: Script.Fact): Effect.Effect<State, Script.ScriptError, Stage.Stage> =>
  Script.Fact.match(fact, {
    Arrived: (f) => arrived(state, f),
    Posed: (f) => posed(state, f),
    Hovered: (f) => hovered(state, f),
    Pressed: (f) => pressed(state, f),
    Patched: (f) => Effect.fail(new Script.UnknownFact({ fact: f._tag })),
    Restyled: (f) => Effect.fail(new Script.UnknownFact({ fact: f._tag })),
    Held: (f) => Effect.fail(new Script.UnknownFact({ fact: f._tag })),
    Dropped: (f) => Effect.fail(new Script.UnknownFact({ fact: f._tag })),
    Typed: (f) => Effect.fail(new Script.UnknownFact({ fact: f._tag })),
    Scrolled: (f) => Effect.fail(new Script.UnknownFact({ fact: f._tag }))
  })

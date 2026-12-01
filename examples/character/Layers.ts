/**
 * The drawing taken apart, as a studio shows it: in the layers poses work on, body, eyes, mouth and flaps, each its
 * own picture, to fan out like sheets of glass and label, and the mittens a page grows, apart; and one hand lifted off
 * the rest, to fly free and poke, drag or stamp in the pointer's place. Each mark is in one piece, by the part of the
 * model it draws, so the pieces put back together are the drawing.
 *
 * @since 0.1.0
 */
import { type Mark, Picture } from "../../src/index.ts"
import { draw, type State } from "./Draw.ts"
import * as Layout from "./Layout.ts"
import type * as Rig from "./Rig.ts"

/**
 * The layers poses work on, in the order the Poses tab shows them, as `layersOf` gives them apart from the ground
 * and the hands.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const LAYERS: ReadonlyArray<Rig.Layer> = ["body", "eyes", "mouth", "flaps"]

/**
 * The layer a mark is in, by the part it draws: the box with its postage, tape and beam is the body, the eyes and
 * brows are the eyes, the top flaps are the flaps, the mittens a page grows are the hands, and the ground and the
 * shadow, which draw no part, are the ground.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const layerOf = (mark: Mark.Mark): Rig.Layer | "hands" | "ground" => {
  switch (mark.of[0]) {
    case "body":
    case "dents":
    case "postage":
    case "tape":
    case "beam":
      return "body"
    case "flaps":
      return "flaps"
    case "eyes":
    case "brows":
      return "eyes"
    case "mouth":
      return "mouth"
    case "hands":
      return "hands"
    default:
      return "ground"
  }
}

/**
 * A drawing in its layers: the ground and shadow, the body with its postage, the eyes with their brows, the mouth, the
 * flaps, and the hands, each a picture the drawing's size with its marks in their order. Every mark is in exactly one.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const layersOf = (picture: Mark.Picture): Readonly<Record<Rig.Layer | "hands" | "ground", Mark.Picture>> => ({
  ground: Picture.filter(picture, (mark) => layerOf(mark) === "ground"),
  body: Picture.filter(picture, (mark) => layerOf(mark) === "body"),
  eyes: Picture.filter(picture, (mark) => layerOf(mark) === "eyes"),
  mouth: Picture.filter(picture, (mark) => layerOf(mark) === "mouth"),
  flaps: Picture.filter(picture, (mark) => layerOf(mark) === "flaps"),
  hands: Picture.filter(picture, (mark) => layerOf(mark) === "hands")
})

const isHand = (mark: Mark.Mark, side: "left" | "right"): boolean => mark.of[0] === "hands" && mark.of[1] === side

/**
 * One hand of a drawing alone.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const handOf = (picture: Mark.Picture, side: "left" | "right"): Mark.Picture => Picture.filter(picture, (mark) => isHand(mark, side))

/**
 * A drawing with one hand lifted off: every mark but that hand's.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const withoutHand = (picture: Mark.Picture, side: "left" | "right"): Mark.Picture => Picture.filter(picture, (mark) => !isHand(mark, side))

/**
 * What a free hand does, and the shape of its fingers for it: `open`, flat and spread; `poke`, the first finger out
 * and the rest curled; `grip`, curled round a thumb of a slider; `stamp`, a fist.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Act = "open" | "poke" | "grip" | "stamp"

/**
 * Each act's fingers, and the way they point when none is given, 0 up and π down.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const ACTS: Readonly<Record<Act, Readonly<{ curl: number; point: number; thumb: number; turn: number }>>> = {
  open: { curl: 0, point: 0, thumb: 0.45, turn: -0.25 },
  poke: { curl: 1, point: 1, thumb: 0.2, turn: Math.PI },
  grip: { curl: 0.85, point: 0, thumb: 0.9, turn: 0 },
  stamp: { curl: 1, point: 0, thumb: 1, turn: Math.PI }
}

/**
 * What `freeHand` takes beside the state and the point: what the hand does, the way its fingers point, and whether the
 * point is under its palm's middle or its fingertip, the fingertip for a poke and the palm for the rest when left out.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Free = Readonly<{ act?: Act | undefined; turn?: number | undefined; anchor?: "palm" | "tip" | undefined }>

/**
 * A hand lifted off the character and flown to a point of its picture, alone: shaped for what it does, turned the way
 * it points, grown to its full size if the character hides it, as Parcel does, and moved so its palm's middle, or for a
 * poke its fingertip, is on the point. Draw it beside `withoutHand` of the same state, and fly it by moving the point.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const freeHand = (state: State, side: "left" | "right", at: Mark.Point, options: Free = {}): Mark.Picture => {
  const act = ACTS[options.act ?? "open"]
  const own = state.model.hands[side]
  const hand = { ...own, curl: act.curl, point: act.point, thumb: act.thumb, turn: options.turn ?? act.turn, scale: own.scale > 0 ? own.scale : 1 }
  const model: Rig.Model = { ...state.model, hands: side === "left" ? { ...state.model.hands, left: hand } : { ...state.model.hands, right: hand } }
  const tip = (options.anchor ?? (options.act === "poke" ? "tip" : "palm")) === "tip"
  const from = tip ? Layout.fingertipAt(model, side) : Layout.handAt(model, side)
  return Picture.move(handOf(draw({ ...state, model }), side), at.x - from.x, at.y - from.y)
}

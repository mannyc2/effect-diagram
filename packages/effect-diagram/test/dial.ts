/**
 * A dial's hand, the drag tests' own small type: its one number its turn, as a plain type and as a character. Its own
 * drag is on the new drag (`drag`) and, until the v1 board and the v1 feel suite go at M2's close, on v1 (`dragV1`),
 * the same two states.
 */
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragV1 from "effect-diagram/DragV1"
import * as Kernel from "effect-diagram/Kernel"
import * as Manner from "effect-diagram/Manner"
import * as Mix from "effect-diagram/Mix"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Schema from "effect/Schema"

/** A dial's hand, its one number its turn in degrees, drawn as its tip 100 px out from the middle. */
export const Hand = Schema.Struct({ turn: Schema.Finite.annotate(Mix.angle) })
export type Hand = typeof Hand.Type
/** The middle of the dial, which every tip is 100 px from. */
export const MIDDLE: Scene.Point = { x: 200, y: 200 }
export const tipAt = (turn: number): Scene.Point => ({
  x: MIDDLE.x + 100 * Math.cos((turn * Math.PI) / 180),
  y: MIDDLE.y + 100 * Math.sin((turn * Math.PI) / 180)
})
export const turned = (turn: number): Draw.Choice => ({
  key: `turn:${turn}`,
  gesture: "custom",
  label: `${turn}°`,
  patch: [{ op: "replace", path: "/turn", value: turn }],
  layout: []
})
/**
 * The hand as a plain type, whose own drag goes between a quarter turn and none: joined by the type's join where it
 * moves by a manner (the character below), its marks mixed where it has none.
 */
export const PlainHand = Hand.pipe(Draw.make({
  name: "hand",
  drawing: (hand: Hand) =>
    Kernel.done({
      ...Scene.empty(400, 400),
      marks: [{ _tag: "Ellipse", id: "hands/tip", part: "hands/tip", role: "node", ...tipOf(hand), rx: 4, ry: 4 }]
    }),
  guide: { use: "A dial's hand.", avoid: "Anything else.", example: { turn: 0 } },
  drag: (generated) => Drag.between([Drag.fixed(turned(0)), Drag.fixed(turned(90))], { join: generated.join }),
  dragV1: () => DragV1.between([DragV1.fixed(turned(0)), DragV1.fixed(turned(90))])
}))
/** The same hand as a character: it moves by a manner, so its states blend by its join. */
export const MovingHand = PlainHand.pipe(Draw.moving({ facts: Script.Fact, manner: Manner.blend<Hand>() }))
function tipOf(hand: Hand): { readonly cx: number; readonly cy: number } {
  const at = tipAt(hand.turn)
  return { cx: at.x, cy: at.y }
}

/**
 * The page the tests of a closest and of a between drag on: a dot drawn where its state says and held by its
 * middle, so the point a state puts the grab at is the state's own x and y. Places are whole tens of pixels: how
 * far one is from another is the root of a whole number, and which of two is nearer is exact.
 */
import { Schema } from "effect"
import { Mark, Picture as PictureOps } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

export type Dot = Readonly<{ x: number; y: number; isHidden?: boolean }>

export const draw = (state: Dot): Mark.Picture => ({
  title: "",
  width: 400,
  height: 300,
  marks: [
    { id: "bin", role: "bin", of: [], shape: { type: "box", x: 100, y: 200, width: 60, height: 60 } },
    { id: "other bin", role: "bin", of: [], shape: { type: "box", x: 300, y: 200, width: 60, height: 60 } },
    ...(state.isHidden === true ? [] : [{ id: "dot", role: "dot", of: [], shape: { type: "box" as const, x: state.x - 12, y: state.y - 12, width: 24, height: 24 }, press: true }])
  ]
})

export const at = (x: number, y: number): Dot => ({ x, y })

/** Where the drag begins. Its x and y differ, so a test can tell one from the other. */
export const START = at(40, 90)

export const contextOf = (extra: Partial<Drag.Context<Dot>> = {}): Drag.Context<Dot> => ({ draw, part: "dot", anchor: { x: 0.5, y: 0.5 }, start: START, ...extra })

/** A press and a step to each pointer in turn, each from what the last remembered. */
export const dragged = (spec: Drag.Spec<Dot>, pointers: ReadonlyArray<Mark.Point>, context = contextOf()): ReadonlyArray<Drag.Step<Dot>> => {
  let memory = Drag.start(spec, context)
  return pointers.map((pointer) => {
    const step = Drag.step(spec, context, memory, pointer)
    memory = step.memory
    return step
  })
}

/** The one step of a press with the pointer here. */
export const stepAt = (spec: Drag.Spec<Dot>, pointer: Mark.Point, context = contextOf()): Drag.Step<Dot> => Drag.step(spec, context, Drag.start(spec, context), pointer)

/** Where a picture draws the dot's middle, or undefined where it draws none. */
export const dotIn = (picture: Mark.Picture): Mark.Point | undefined => {
  const mark = PictureOps.find(picture, "dot")
  return mark === undefined ? undefined : Mark.middle(mark)
}

/** The square of how far two places are apart: a whole number for places in whole pixels. */
export const far2 = (a: Mark.Point, b: Mark.Point): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

export const far = (a: Mark.Point, b: Mark.Point): number => Math.sqrt(far2(a, b))

export const whole = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** One to seven places in a square of 120 pixels, in tens, so that many share a place or a distance. */
export const Places = Schema.Array(Schema.Struct({ x: whole(0, 12), y: whole(0, 12) })).check(Schema.isMinLength(1)).check(Schema.isMaxLength(7))

/** A pointer in tens of pixels, in and around the square the places are in. */
export const Pointer = Schema.Struct({ x: whole(-4, 16), y: whole(-4, 16) })

export const tens = (place: Mark.Point): Dot => at(place.x * 10, place.y * 10)

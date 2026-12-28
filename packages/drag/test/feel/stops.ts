/**
 * m2-drag's slider (`../drag/slider.ts`) dragged ways its own drags are not, where admission shows (drag-semantics
 * §10: where a blend fades a member in, and where a target has no guess): a `between` of its three stops, each guessed
 * where its knob is drawn; its stops with the middle one unguessed, known only from its render; and a `between` of two
 * near stops whose needle swings far. Pressed at a stop.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { knobAt, sceneAt, type Slider, slider, STOPS } from "../slider.ts"

const guessed = (value: number): Drag.Spec<Slider> => Drag.state<Slider>({ value }, { guess: knobAt(value) })

/** The stops blended: the knob drawn between the two either side of the pointer. */
export const blended = slider({ spec: () => Drag.between(Array.map(STOPS, guessed)) })

/** The nearest of the stops, the middle one (150) with no guess: it is found only once drawn. */
export const unguessed = slider({
  spec: () =>
    Drag.closest(Array.map(STOPS, (value) => (value === 150 ? Drag.state<Slider>({ value }) : guessed(value))))
})

/** The slider at the first two stops. */
export const cases = Array.map([50, 150], (value) => ({ state: { value }, scene: sceneAt(value) }))

/**
 * The slider at `value` with a needle: a 2 × 2 box at the track's top, 20 px along it a unit of value past 145, in no
 * part, so no press drags it.
 */
const needledAt = (value: number): Scene.Scene => {
  const scene = sceneAt(value)
  const x = 20 * (value - 145)
  return {
    ...scene,
    marks: [...scene.marks, { _tag: "Rect", id: "needle", role: "node", x: x - 1, y: 4, width: 2, height: 2 }]
  }
}

/**
 * Two stops 10 apart blended, 145 and 155, each guessed where its knob is drawn, with the needle: a blend without a
 * join whose members are drawn 200 px apart for the pointer's 10 px between them, so it moves the needle 20 times as
 * far as the knob, as its weights move.
 */
export const swinging = slider({
  spec: () => Drag.between([guessed(145), guessed(155)]),
  render: (state) => Effect.succeed(needledAt(state.value))
})

/** The swinging slider at its first stop. */
export const swingCases = [{ state: { value: 145 }, scene: needledAt(145) }]

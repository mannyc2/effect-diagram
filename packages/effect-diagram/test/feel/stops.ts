/**
 * m2-drag's slider (`../drag/slider.ts`) dragged two ways its own drags are not, where admission shows (drag-semantics
 * §10: where a blend fades a member in, and where a target has no guess): a `between` of its three stops, each guessed
 * where its knob is drawn; and its stops with the middle one unguessed, known only from its render. Pressed at a stop.
 */
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import { knobAt, sceneAt, type Slider, slider, STOPS } from "../drag/slider.ts"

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

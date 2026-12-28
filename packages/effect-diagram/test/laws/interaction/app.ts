/**
 * An app's own drag target, with no diagram: a knob whose state says which drag it has, its mode, and where it is, its
 * value. Drawn by m2-drag's slider (`../../drag/slider.ts`), a 10 × 10 knob centred at (value, 50) on a 300 × 100 track,
 * so where each state's knob sits is known without the engine. Each mode is a drag the feel laws reach: `stops`, the
 * nearest of three presets, each guessed where its knob is drawn; `continuous`, any value along the track, a `vary`
 * guessed exactly; and `blended`, the knob blended between the presets either side of the pointer (a `between`). Its
 * requirements are none: no text measure, no patch, no layout rule.
 */
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { knobAt, sceneAt, STOPS } from "../../drag/slider.ts"

/** Which drag the knob has. */
export type Mode = "stops" | "continuous" | "blended"

/** The app's state: the knob's drag and its value. */
export interface AppState {
  readonly mode: Mode
  readonly value: number
}

/** Every mode, in the order the suite reports them. */
export const MODES: ReadonlyArray<Mode> = ["stops", "continuous", "blended"]

const preset = (mode: Mode) => (value: number): Drag.Spec<AppState> =>
  Drag.state<AppState>({ mode, value }, { guess: knobAt(value) })

/** The drag a state's mode gives its knob. */
const specOf = (state: AppState): Drag.Spec<AppState> => {
  switch (state.mode) {
    case "stops":
      return Drag.closest(Array.map(STOPS, preset("stops")))
    case "continuous":
      return Drag.vary<AppState>({
        params: [state.value],
        action: ([value = 0]) => ({ mode: "continuous", value }),
        guess: ([value = 0]) => knobAt(value),
        constraints: [([value = 0]) => -value, ([value = 0]) => value - 300]
      })
    case "blended":
      return Drag.between(Array.map(STOPS, preset("blended")))
  }
}

/** The app's knob as a drag target: each state drawn as the slider at its value, and keyed by its mode and value. */
export const app: Drag.Target<AppState, AppState> = Drag.target<AppState>({
  render: (state) => Effect.succeed(sceneAt(state.value)),
  specAt: specOf,
  keyOf: (state) => `${state.mode}=${state.value}`
})

/** The knob in `modes`, each at the first two presets. */
export const casesOf = (modes: ReadonlyArray<Mode>): ReadonlyArray<DragTesting.Case<AppState>> =>
  Array.flatMap(modes, (mode) => Array.map([50, 150], (value) => ({ state: { mode, value }, scene: sceneAt(value) })))

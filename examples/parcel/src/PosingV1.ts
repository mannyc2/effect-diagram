/**
 * Parcel's v1 drags (`Posing.ts`'s plans, on `DragV1`), for the v1 callers left: the type's `dragV1`, which the v1
 * target (`Diagram.dragTargetV1`) runs, and the tests that read it. The same states, guesses and saves as `Posing`'s
 * drags, the v1 target blending the faces by Parcel's join. Deleted with the v1 drag before M2 closes
 * (specs/FINISH.md).
 *
 * @since 0.1.0
 */
import * as Drag from "effect-diagram/DragV1"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type * as Box from "./internal/box.ts"
import * as Posing from "./Posing.ts"
import type { State } from "./State.ts"

/** A vary of `varied`'s numbers, its drop saved: v1's constraint is every gap at once, those that are numbers. */
const varying = <E>(type: Posing.Type<E>, v: Posing.Varied): Drag.Spec<State> =>
  Drag.onDrop(
    Drag.vary<State>({
      params: v.params,
      state: v.choiceAt,
      constraint: (params) =>
        Array.filter(Array.map(v.constraints, (gap) => gap(params)), (gap) => globalThis.Number.isFinite(gap)),
      guess: v.guess,
      step: v.step
    }),
    Posing.save(type)
  )

/** States to drop on, each a `fixed` guessed where it draws the part pressed. */
const fixed = (states: ReadonlyArray<Posing.Onto>): ReadonlyArray<Drag.Spec<State>> =>
  Array.map(states, ({ choice, guess }) => Drag.fixed<State>(choice, { guess }))

/** A plan as a v1 drag. */
const specOf = <E>(type: Posing.Type<E>, plan: Posing.Plan): Drag.Spec<State> => {
  switch (plan._tag) {
    case "Vary":
      return varying(type, plan.varied)
    case "Closest": {
      const near = Drag.closest(fixed(plan.onto), { stickiness: 8 })
      return plan.far === undefined ? near : near.pipe(Drag.whenFar(varying(type, plan.far), { gap: Posing.FREE }))
    }
    case "Between":
      return Drag.onDrop(Drag.between(fixed(plan.onto)), Posing.save(type))
  }
}

/** A side of the box, dragged (`Posing.side`), on the v1 drag. */
export const side = <E>(type: Posing.Type<E>, model: State, pressed: Posing.Pressed): Drag.Spec<State> =>
  specOf(type, Posing.side(model, pressed))

/** A corner of a face of the box, dragged (`Posing.corner`), on the v1 drag. */
export const corner = <E>(
  type: Posing.Type<E>,
  model: State,
  pressed: Posing.Pressed,
  face: Box.Side
): Drag.Spec<State> => specOf(type, Posing.corner(model, pressed, face))

/** A top flap, dragged (`Posing.flap`), on the v1 drag. */
export const flap = <E>(
  type: Posing.Type<E>,
  model: State,
  pressed: Posing.Pressed,
  which: "left" | "right"
): Drag.Spec<State> => specOf(type, Posing.flap(type, model, pressed, which))

/** A mitten, dragged while the mittens are worn (`Posing.mitten`), on the v1 drag. */
export const mitten = <E>(
  type: Posing.Type<E>,
  model: State,
  pressed: Posing.Pressed,
  which: "left" | "right"
): Option.Option<Drag.Spec<State>> =>
  Option.map(Posing.mitten(type, model, pressed, which), (plan) => specOf(type, plan))

/** Parcel's own drags (`Posing.drags`), on the v1 drag: the v1 target blends the faces by Parcel's join. */
export const drags = <E>(type: Posing.Type<E>): Drag.Override<State> => (generated, model, part, press) =>
  Option.match(Posing.planOf(type, model, part, press), {
    onNone: () => generated.all,
    onSome: (plan) => specOf(type, plan)
  })

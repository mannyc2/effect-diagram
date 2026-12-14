/**
 * The docs character's v1 drags (`Posing.ts`'s, on `DragV1`), for the v1 callers left: the type's `dragV1`, which the
 * drag laws (`dragFeel`) run. The same poses and faces as `Posing.drag`, the v1 target blending the faces by the
 * character's join. Deleted with the v1 drag before M2 closes (specs/FINISH.md).
 */
import * as Drag from "effect-diagram/DragV1"
import * as Array from "effect/Array"
import { type Apply, bodyAt, faceAt, otherBodies, otherFaces, parts, pressedIn, savedChoice } from "./Posing.ts"
import { bodyOf, faceOf } from "./Rig.ts"
import type { State } from "./State.ts"

const bodies = (model: State, grab: Drag.Grab): Array<Drag.Spec<State>> =>
  Array.map(otherBodies(model), (name) =>
    Drag.fixed<State>(bodyAt(name), {
      guess: pressedIn({ ...model, body: { ...model.body, ...bodyOf(name) } }, parts.body, grab)
    }))

const facesFor = (model: State, grab: Drag.Grab): Array<Drag.Spec<State>> =>
  Array.map(
    otherFaces(model),
    (mood) => Drag.fixed<State>(faceAt(mood), { guess: pressedIn({ ...model, face: faceOf(mood) }, parts.face, grab) })
  )

/** The character's own v1 drags: `Posing.drag`'s, on `DragV1`. */
export const drag = (apply: Apply): Drag.Override<State> => (generated, model, part, press) =>
  part.collection !== "layers"
    ? generated.all
    : part.id === "body"
    ? Drag.onDrop(Drag.closest([generated.stay, ...bodies(model, press.grab)]), savedChoice(apply))
    : part.id === "face"
    ? Drag.onDrop(Drag.between([generated.stay, ...facesFor(model, press.grab)]), savedChoice(apply))
    : generated.all

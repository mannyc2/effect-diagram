/**
 * Posing by drag (DESIGN-3 §10). On a board the character draws with its parts named: its body, and its face by a
 * grip on its mouth. Its Schema has no collections, so the drags generated for it reach nothing, and its own drags
 * (the type's `drag` option) pose it instead:
 *
 * - the body falls into the nearest of its body's poses (`Rig.bodyPoses`: at rest, tall, squat, leaning left or
 *   right), sticky by 8 px (`Drag.closest`);
 * - the face, grabbed by the mouth, blends toward a frown and a smile (`Drag.between`). The board's diagram moves by
 *   a manner, so the drag blends their states by the Schema's own join and draws the state that makes: a face half
 *   way between two faces is a face, and a drop lands on it.
 *
 * Each state is expected where the pressed point sits in it as the board draws it, till the drag has drawn it. Where a
 * drop lands is saved as the pose `yours` too (`Drag.onDrop`), one more op on its patch: data in the state, which a
 * tour takes by name, as it takes a mood.
 *
 * `drag` is on the new drag; `dragV1` is the same drags on v1, for the v1 board till it moves (M2).
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragV1 from "effect-diagram/DragV1"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { type BodyName, bodyNames, bodyOf, BodyPose, Face, faceOf, type Mood } from "./Rig.ts"
import * as Shapes from "./Shapes.ts"
import { type Saved, type State, YOURS } from "./State.ts"

/** The parts a board grabs, a layer each: the body, and the face by its mouth. */
export const parts = { body: "layers/body", face: "layers/face" } as const

const SAID: Readonly<Record<BodyName, string>> = {
  rest: "Let it rest",
  tall: "Stretch it tall",
  squat: "Squash it squat",
  leanLeft: "Lean it left",
  leanRight: "Lean it right"
}

/** The two moods the face blends toward from where it is: a frown and a smile. */
export const faces: readonly [Mood, Mood] = ["unsure", "happy"]

/** How wide the mouth's grip is: a press needs 24 px. */
const GRIP = 28

const FACE_MARKS = new Set(["ch-eye-l", "ch-eye-r", "ch-brow-l", "ch-brow-r", "ch-mouth"])

/** Where a mouth is grabbed: the middle of its lower lip as drawn, its 4th point, or its 11th once it opens. */
const chinOf = (mouth: Scene.Mark): Option.Option<Scene.Point> => {
  const p = Shapes.drawnPoints(mouth)
  const i = mouth._tag === "Path" && mouth.outline.contours[0]?.closed === true ? 10 : 3
  return Option.map(Option.all([Array.get(p, 2 * i), Array.get(p, 2 * i + 1)]), ([x, y]) => ({ x, y }))
}

const chinIn = (marks: ReadonlyArray<Scene.Mark>): Option.Option<Scene.Point> =>
  Option.flatMap(Array.findFirst(marks, (m) => m.id === "ch-mouth"), chinOf)

/** The character as a board draws it: in ink, its body and its face named as parts, the mouth's grip unpainted. */
export const drawn = (s: State): Scene.Scene => {
  const marks = Shapes.paint(Shapes.marksOf(s), "ink")
  const named = Array.map(marks, (m): Scene.Mark =>
    m.id === "ch-body"
      ? { ...m, part: parts.body, role: "node" }
      : FACE_MARKS.has(m.id)
      ? { ...m, part: parts.face }
      : m)
  const grip = Option.match(chinIn(marks), {
    onNone: (): Array<Scene.Mark> => [],
    onSome: (c): Array<Scene.Mark> => [{
      _tag: "Rect",
      id: "ch-grip",
      role: "node",
      part: parts.face,
      x: c.x - GRIP / 2,
      y: c.y - GRIP / 2,
      width: GRIP,
      height: GRIP,
      paint: { fill: "none", stroke: "none" }
    }]
  })
  // Framed about where it stands, so a pose that grows it (tall, squat, leaning) keeps the frame, and the board.
  const ms = [...named, ...grip]
  const b = Scene.bounds(ms)
  const [w, h] = [Math.max(b.x + b.width + 40, 2 * s.at.x), Math.max(b.y + b.height + 40, 2 * s.at.y)]
  return { ...Scene.empty(Math.ceil(w), Math.ceil(h)), marks: ms }
}

/** Where the pressed point sits in a state as the board draws it: on the part's main mark, as the drag reads it. */
const pressedIn = (state: State, part: string, grab: Drag.Grab): Scene.Point | undefined => {
  const main = Drag.mainMarks(drawn(state)).get(part)
  if (main === undefined) return undefined
  const b = Scene.bounds([main])
  const [u, v] = grab._tag === "Body" ? [grab.u, grab.v] : [0.5, 0.5]
  return { x: b.x + u * b.width, y: b.y + v * b.height }
}

const replace = (path: string, value: unknown): Patch.Operation => ({ op: "replace", path, value: Patch.toJson(value) })

/** The body's shape in a state: what a body pose sets. */
const shapeOf = (s: State): BodyPose => ({ squash: s.body.squash, axis: s.body.axis, lean: s.body.lean })
const sameShape = /*#__PURE__*/ Schema.toEquivalence(BodyPose)

/** A body pose as a state to drop on: its squash, axis and lean written. */
const bodyAt = (name: BodyName): Diagram.Choice => {
  const b = bodyOf(name)
  return {
    key: `pose:${name}`,
    gesture: "custom",
    label: SAID[name],
    patch: [replace("/body/squash", b.squash), replace("/body/axis", b.axis), replace("/body/lean", b.lean)],
    layout: []
  }
}

/** A state to drop on, and where the pressed point is expected in it till the drag has drawn it. */
type Expected = readonly [Diagram.Choice, Scene.Point | undefined]

/** The body's poses it isn't in, each a state to drop on. */
const bodies = (model: State, grab: Drag.Grab): Array<Expected> =>
  Array.map(
    Array.filter(bodyNames, (name) => !sameShape(bodyOf(name), shapeOf(model))),
    (name) => [bodyAt(name), pressedIn({ ...model, body: { ...model.body, ...bodyOf(name) } }, parts.body, grab)]
  )

const sameFace = /*#__PURE__*/ Schema.toEquivalence(Face)

/** A mood's face as a state to blend toward: the whole face written. */
const faceAt = (mood: Mood): Diagram.Choice => ({
  key: `face:${mood}`,
  gesture: "custom",
  label: `The ${mood} face`,
  patch: [replace("/face", faceOf(mood))],
  layout: []
})

/** The two faces, each a state to blend toward, but the one it has. */
const facesFor = (model: State, grab: Drag.Grab): Array<Expected> =>
  Array.map(
    Array.filter(faces, (mood) => !sameFace(faceOf(mood), model.face)),
    (mood) => [faceAt(mood), pressedIn({ ...model, face: faceOf(mood) }, parts.face, grab)]
  )

/** The pose a state is in: its face and its body's shape. */
export const poseOf = (s: State): Saved => ({ face: s.face, body: shapeOf(s) })

/** A drop's state: its patch on the state it was dragged from, checked by the character's Schema. */
export type Apply = (model: State, patch: Patch.Patch) => Option.Option<State>

/** A drop saved as the pose `yours` too: one more op on its patch, still checked when it lands. */
const saved = (apply: Apply) => (choice: Diagram.Choice, model: State): Diagram.Choice =>
  Option.match(apply(model, choice.patch), {
    onNone: () => choice,
    onSome: (after) => ({
      ...choice,
      label: `${choice.label}, saved as the pose "${YOURS}"`,
      patch: [...choice.patch, { op: "add", path: `/poses/${YOURS}`, value: Patch.toJson(poseOf(after)) }]
    })
  })

const fixed = ([choice, guess]: Expected) => Drag.fixed<State, Diagram.Choice>(choice, { guess })

/**
 * The character's own drags, given how a drop's state is found: its body into the nearest of its poses, or back
 * where it was; its face between where it is, a frown and a smile, joined by the character's join; each drop saved as
 * the pose `yours`.
 */
export const drag = (apply: Apply): Diagram.Override<State> => (generated, model, part, press) =>
  part.collection !== "layers"
    ? generated.all
    : part.id === "body"
    ? Drag.onDrop(Drag.closest([generated.stay, ...Array.map(bodies(model, press.grab), fixed)]), saved(apply))
    : part.id === "face"
    ? Drag.onDrop(
      Drag.between([generated.stay, ...Array.map(facesFor(model, press.grab), fixed)], { join: generated.join }),
      saved(apply)
    )
    : generated.all

const fixedV1 = ([choice, guess]: Expected) => DragV1.fixed<State>(choice, { guess })

/** `drag` on v1, for the v1 board till it moves (M2): v1's `between` blends by the target's join itself. */
export const dragV1 = (apply: Apply): DragV1.Override<State> => (generated, model, part, press) =>
  part.collection !== "layers"
    ? generated.all
    : part.id === "body"
    ? DragV1.onDrop<State>(saved(apply))(
      DragV1.closest([generated.stay, ...Array.map(bodies(model, press.grab), fixedV1)])
    )
    : part.id === "face"
    ? DragV1.onDrop<State>(saved(apply))(
      DragV1.between([generated.stay, ...Array.map(facesFor(model, press.grab), fixedV1)])
    )
    : generated.all

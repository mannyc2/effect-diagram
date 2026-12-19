// Bounds and overlaps, checked on the picture rather than the model. `Scene.lint` checks any scene, whatever drew
// it: duplicate ids, marks outside the room, text over text or over lines, text under the floor, press targets
// under 24 px, and contrast. `Testing.geometry` asks where one part is drawn: inside a box, near a part, apart.
import type * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as String from "effect/String"
import { at, prepareExample } from "../../src/draw.ts"
import tls from "../sequence-tls13-handshake.ts"

/** Whether a mark is text: a label, a message, a note. */
const isText = Data.taggedEnum<Scene.Mark>().$is("Text")

const p = prepareExample(tls)
export const scenes = Array.map([390, 1440], (width) => at(p, width).scene)

/** Each message's label: inside the room and apart from every other message's label. */
export const placed = (scene: Diagram.Drawn["scene"]) => {
  const labels = Array.map(
    Array.filter(scene.marks, (m) => isText(m) && String.startsWith(m.id, "steps/")),
    (m) => m.id
  )
  const room = { x: 0, y: 0, width: scene.width, height: scene.height }
  return Array.flatMap(labels, (id) => [
    Testing.geometry(scene, id, { inside: room }),
    Testing.geometry(scene, id, { apart: Array.filter(labels, (other) => other !== id) })
  ])
}

/** The scene with the client's label pushed past the right edge, onto the server's: what lint says then. */
export const pushed = (scene: Diagram.Drawn["scene"]) =>
  Scene.lint({
    ...scene,
    marks: Array.map(
      scene.marks,
      (m) => (m.id === "participants/c.label" && isText(m) ? { ...m, x: scene.width - 20 } : m)
    )
  })

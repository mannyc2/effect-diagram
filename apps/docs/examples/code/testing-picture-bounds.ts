// Bounds and overlaps, checked on the picture rather than the model. `Scene.lint` checks any scene, whatever drew
// it: duplicate ids, marks outside the room, text over text or over lines, text under the floor, press targets
// under 24 px, and contrast. `Testing.geometry` asks where one part is drawn: inside a box, near a part, apart.
import type * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { at, prepareExample } from "../../src/draw.ts"
import tls from "../sequence-tls13-handshake.ts"

const p = prepareExample(tls)
export const scenes = [390, 1440].map((width) => at(p, width).scene)

/** Each message's label: inside the room and apart from every other message's label. */
export const placed = (scene: Diagram.Drawn["scene"]) => {
  const labels = scene.marks.filter((m) => m._tag === "Text" && m.id.startsWith("steps/")).map((m) => m.id)
  const room = { x: 0, y: 0, width: scene.width, height: scene.height }
  return labels.flatMap((id) => [
    Testing.geometry(scene, id, { inside: room }),
    Testing.geometry(scene, id, { apart: labels.filter((other) => other !== id) })
  ])
}

/** The scene with the client's label pushed past the right edge, onto the server's: what lint says then. */
export const pushed = (scene: Diagram.Drawn["scene"]) =>
  Scene.lint({
    ...scene,
    marks: scene.marks.map((
      m
    ) => (m.id === "participants/c.label" && m._tag === "Text" ? { ...m, x: scene.width - 20 } : m))
  })

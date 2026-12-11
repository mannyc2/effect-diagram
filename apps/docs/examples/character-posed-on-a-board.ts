import { Character } from "../src/character/Character.ts"
import { BODY, start, type State } from "../src/character/State.ts"
import * as Example from "../src/Example.ts"

// The docs character on a board of its own (DESIGN-3 §10): a diagram type like any other, its body and its face
// parts that the type's own drags pose (src/character/Posing.ts). A drop is saved as the pose "yours", which its tour
// takes by name (tours/e-character-posed-on-a-board.json).

/** The character as the board starts it: at rest in the middle of its frame, big enough to pose by its mouth. */
export const model: State = {
  ...start({ x: 0, y: 0, width: 400, height: 320 }),
  at: { x: 200, y: 160 },
  body: { ...BODY, radius: 80 }
}

export default Example.make({
  id: "character-posed-on-a-board",
  title: "Pose it on a board",
  types: ["custom"],
  features: ["character", "drag", "custom-type"],
  level: 2,
  source: { from: "own", cite: "apps/docs/src/character/Posing.ts: the character's parts and its own drags" },
  story:
    `The docs character as a diagram type, on a live board. Drag its body and it falls into the nearest of its poses: tall, at rest, crouched. Drag its mouth and its face blends a frown into a smile, by the state's own mix. Let go and the pose is saved as "yours", which its tour takes by name.`,
  format: "json",
  text: Example.json(model),
  diagram: Character,
  island: "Pose"
})

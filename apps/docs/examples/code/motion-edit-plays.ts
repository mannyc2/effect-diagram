// An edit, played. Both texts are drawn at the same width; `Transition.between` pairs their marks by id (then by part,
// key and data row), so what stayed moves to its new place, what came fades in and what went fades out. The
// transition is plain data: `at(t)` is the scene at any time, so a test can stop it halfway and look.
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import { at, prepare } from "../../src/draw.ts"
import reuse from "../flowchart-http-cache-reuse.ts"
import { before } from "../motion-edit-plays.ts"

const draw = (text: string) => at(prepare("mermaid", text, "flowchart"), 1440).scene
export const from = draw(before)
export const to = draw(reuse.text)

export const transition = Transition.between(from, to, { duration: 600 })

/** What the edit did to each part: came, went, moved, or nothing. */
export const changes = (a: Scene.Scene, b: Scene.Scene) => {
  const boxes = (s: Scene.Scene) => new Map(Array.map(Scene.parts(s), (p) => [p.part, p.box] as const))
  const was = boxes(a)
  const now = boxes(b)
  const moved = Array.filter([...now], ([part, box]) => {
    const old = was.get(part)
    return old !== undefined && (Math.abs(old.x - box.x) > 0.5 || Math.abs(old.y - box.y) > 0.5)
  })
  return {
    came: Array.filter([...now.keys()], (part) => !was.has(part)),
    went: Array.filter([...was.keys()], (part) => !now.has(part)),
    moved: Array.map(moved, ([part]) => part)
  }
}

// An edit, played. Both texts are drawn at the same width; `Motion.between` pairs their marks by id (then by part,
// key and data row), so what stayed moves to its new place, what came fades in and what went fades out. The
// transition is plain data: `at(t)` is the scene at any time, so a test can stop it halfway and look.
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import { at, prepare } from "../../src/draw.ts"
import reuse from "../flowchart-http-cache-reuse.ts"
import { before } from "../motion-edit-plays.ts"

const draw = (text: string) => at(prepare("mermaid", text, "flowchart"), 1440).scene
export const from = draw(before)
export const to = draw(reuse.text)

export const transition = Motion.between(from, to, { duration: 600 })

/** What the edit did to each part: came, went, moved, or nothing. */
export const changes = (a: Scene.Scene, b: Scene.Scene) => {
  const boxes = (s: Scene.Scene) => new Map(Scene.parts(s).map((p) => [p.part, p.box]))
  const [was, now] = [boxes(a), boxes(b)]
  const moved = [...now].filter(([part, box]) => {
    const old = was.get(part)
    return old !== undefined && (Math.abs(old.x - box.x) > 0.5 || Math.abs(old.y - box.y) > 0.5)
  })
  return {
    came: [...now.keys()].filter((part) => !was.has(part)),
    went: [...was.keys()].filter((part) => !now.has(part)),
    moved: moved.map(([part]) => part)
  }
}

// A flow gains lanes. The flowchart and the swimlane read the same lines, so a step is `nodes/<id>` and an arrow
// `edges/<from>-><to>` in both drawings: `Transition.between` pairs them by part, and only the lanes are new.
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import { at, prepare } from "../../src/draw.ts"
import { flow } from "../morph-flowchart-to-swimlane.ts"
import lanes from "../swimlane-release.ts"

const draw = (text: string) => at(prepare("mermaid", text), 960).scene
export const from = draw(flow)
export const to = draw(lanes.text)

export const transition = Transition.between(from, to, { match: ["part"], duration: 700 })

/** The parts both drawings have, which the morph moves, and those only one has, which fade. */
export const pairs = (a: Scene.Scene, b: Scene.Scene) => {
  const was = Array.map(Scene.parts(a), (p) => p.part)
  const now = Array.map(Scene.parts(b), (p) => p.part)
  return { kept: Array.intersection(now, was), came: Array.difference(now, was), went: Array.difference(was, now) }
}

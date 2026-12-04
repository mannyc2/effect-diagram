// A flow gains lanes. The flowchart and the swimlane read the same lines, so a step is `nodes/<id>` and an arrow
// `edges/<from>-><to>` in both drawings: `Motion.between` pairs them by part, and only the lanes are new.
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import { at, prepare } from "../../src/draw.ts"
import { flow } from "../morph-flowchart-to-swimlane.ts"
import lanes from "../swimlane-release.ts"

const draw = (text: string) => at(prepare("mermaid", text), 960).scene
export const from = draw(flow)
export const to = draw(lanes.text)

export const transition = Motion.between(from, to, { match: ["part"], duration: 700 })

/** The parts both drawings have, which the morph moves, and those only one has, which fade. */
export const pairs = (a: Scene.Scene, b: Scene.Scene) => {
  const was = Scene.parts(a).map((p) => p.part)
  const now = Scene.parts(b).map((p) => p.part)
  return {
    kept: now.filter((p) => was.includes(p)),
    came: now.filter((p) => !was.includes(p)),
    went: was.filter((p) => !now.includes(p))
  }
}

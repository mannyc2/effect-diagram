// A long sequence. mcp-agent-fix's recorded session, its eight messages played again and again until there are
// 300: the size a long agent transcript reaches. One layout places every message; the narrow form and the wide one
// both keep every word at its size, and the drawing grows down the page rather than shrinking.
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { at, prepare } from "../../src/draw.ts"
import fix from "../mcp-agent-fix.ts"

const lines = String.split(fix.text, "\n")
const participants = Array.filter(lines, (l) => String.startsWith(String.trim(l), "participant"))
const messages = Array.filter(lines, (l) => String.includes(l, "->>"))

export const count = 300
export const text = Array.join([
  "sequenceDiagram",
  ...participants,
  ...Array.makeBy(count, (i) => messages[i % messages.length] ?? "")
], "\n")

/** The drawing at a width: how many messages it drew, how tall it is, and its smallest text. */
export const drawnAt = (width: number) => {
  const { problems, scene } = at(prepare("mermaid", text, "sequence"), width)
  const steps = new Set(
    Array.map(Array.filter(Scene.parts(scene), (p) => String.startsWith(p.part, "steps/")), (p) => p.part)
  )
  return { steps: steps.size, height: scene.height, smallestText: scene.fit.smallestText, problems }
}

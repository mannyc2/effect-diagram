// A long sequence. mcp-agent-fix's recorded session, its eight messages played again and again until there are
// 300: the size a long agent transcript reaches. One layout places every message; the narrow form and the wide one
// both keep every word at its size, and the drawing grows down the page rather than shrinking.
import * as Scene from "effect-diagram/Scene"
import { at, prepare } from "../../src/draw.ts"
import fix from "../mcp-agent-fix.ts"

const lines = fix.text.split("\n")
const participants = lines.filter((l) => l.trim().startsWith("participant"))
const messages = lines.filter((l) => l.includes("->>"))

export const count = 300
export const text = [
  "sequenceDiagram",
  ...participants,
  ...Array.from({ length: count }, (_, i) => messages[i % messages.length] ?? "")
].join("\n")

/** The drawing at a width: how many messages it drew, how tall it is, and its smallest text. */
export const drawnAt = (width: number) => {
  const { problems, scene } = at(prepare("mermaid", text, "sequence"), width)
  const steps = new Set(Scene.parts(scene).filter((p) => p.part.startsWith("steps/")).map((p) => p.part))
  return { steps: steps.size, height: scene.height, smallestText: scene.fit.smallestText, problems }
}

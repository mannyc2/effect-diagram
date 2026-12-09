// One ceremony becomes the next. A sequence's parties are `participants/<id>` and a message `steps/<from>-><to>`,
// so `Motion.between` holds the parties, pairs the messages between the same two parties (their words cross-fade)
// and fades the notes only one ceremony has.
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import { at, prepare } from "../../src/draw.ts"
import { authentication, registration } from "../morph-sequence-ceremonies.ts"

const draw = (text: string) => at(prepare("mermaid", text, "sequence"), 960).scene
export const from = draw(registration)
export const to = draw(authentication)

export const transition = Motion.between(from, to, { duration: 800 })

/** The parts both ceremonies have, which hold or cross-fade, and those only one has, which fade. */
export const pairs = (a: Scene.Scene, b: Scene.Scene) => {
  const was = Array.map(Scene.parts(a), (p) => p.part)
  const now = Array.map(Scene.parts(b), (p) => p.part)
  return { kept: Array.intersection(now, was), came: Array.difference(now, was), went: Array.difference(was, now) }
}

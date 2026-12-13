// A diagram drawn as its model streams in. `Diagram.prefixes` reads the JSON answer as it arrives and draws each
// complete part (`replay` takes the drawing after each chunk of the recording genui-recorded-tour replays, so no
// model is called). Each new drawing joins a timeline as a `Show` whose transition starts from the scene before it:
// a part already drawn moves to its new place when the layout changes, instead of jumping there. A live answer
// appends each drawing to a `Motion.player` as a `Motion.show` clip as it lands.
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { recordings, replay } from "./genui-answers.ts"

export const { chunks } = recordings.tour

/** The drawing after each chunk that completed a part, in the order the reader saw them land. */
export const drawings = Effect.map(replay(Flowchart, chunks, 640), (after) =>
  Array.flatMap(after, (d, i) => {
    const before = after[i - 1]
    const grew = d !== undefined &&
      (before === undefined || Scene.parts(d.scene).length > Scene.parts(before.scene).length)
    return grew ? [d.scene] : []
  }))

/** The drawings one after another, each moving in from the one before over 400 ms. */
export const played = Effect.map(
  drawings,
  (scenes) =>
    Motion.timeline(Array.map(scenes, (scene): Motion.Step => ({ _tag: "Show", scene, transition: { duration: 400 } })))
)

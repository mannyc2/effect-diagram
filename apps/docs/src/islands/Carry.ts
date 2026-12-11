/**
 * A live board's answer to the docs character's ask (`dropAsk.ts`, DESIGN-3 §11): where a part held at a point goes
 * when it drops into another part, in the board's scene. The state is the one a press there reaches that puts the
 * part into the other (an `into` gesture), and the point is read off that state drawn (`Drag.targetOf`). The board
 * island answers with it; the tests stage it as the island does.
 */
import * as Drag from "effect-diagram/Drag"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"

export const dropPlace = <M>(
  target: Drag.Target<M>,
  model: M,
  scene: Scene.Scene,
  drop: { readonly part: string; readonly into: string; readonly at: Scene.Point },
  drag?: Drag.Override<M>
): Effect.Effect<Scene.Point, Script.ScriptError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const ref = yield* Effect.fromOption(Part.fromKey(drop.part), () => new Script.UnknownPart({ part: drop.part }))
    const states = Drag.reach(Drag.specAt(target)(model, scene, ref, drop.at, { drag }))
    const state = yield* Effect.fromOption(
      Array.findFirst(states, (c) => c.gesture === "into" && String.endsWith(c.key, `:${drop.into}`)),
      () => new Script.Unreachable({ reason: `${drop.part} can't be dropped into ${drop.into}.` })
    )
    return yield* Drag.targetOf(target)(model, scene, ref, drop.at, state)
  })

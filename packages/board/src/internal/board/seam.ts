/**
 * Where the board starts a drag: the one call into `@effect-diagram/drag`'s session API (`Drag.start`), for the board
 * and for `Surface` alike, through drag's public module only. A change to how a session starts (a polymorphic
 * `Drag.Target`, a pointer sample in place of a point) is made here and nowhere else.
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import type * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"

/** A drag of `part` from the pointer at `at`, on `model` as `scene` shows it; it lives as long as the scope. */
export const startSession = <M>(
  target: Drag.Target<M>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  at: Scene.Point,
  options?: Drag.StartOptions<M>
): Effect.Effect<Drag.Session<M>, never, Scope.Scope | Text.TextMetrics> =>
  Drag.start(target)(model, scene, part, at, options)

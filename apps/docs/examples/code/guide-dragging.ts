// The shelves' entry point: one drag on a stage, driven as a hand drives it, with no window.
import * as Drag from "effect-diagram/Drag"
import * as Layers from "effect-diagram/Layers"
import type * as Scene from "effect-diagram/Scene"
import type * as Stage from "effect-diagram/Stage"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { type Shelves, stage } from "../../guides/dragging/shelves.ts"

/** Whether the stage's pointer is dragging a part over the shelves. */
const isDragging = Data.taggedEnum<Stage.Interaction<Shelves>>().$is("Dragging")

// Pressed at `from`, moved to `to` and released there: the state the stage is left in.
export const dropped = (initial: Shelves, from: Scene.Point, to: Scene.Point) =>
  Effect.gen(function*() {
    const made = yield* stage(initial)
    // A pointer event carries a sample: where (view px), its place in the sequence, and when (ms).
    yield* made.input({ _tag: "Down", pointer: 1, sample: Drag.sample(from, 0, 0) })
    yield* made.input({ _tag: "Move", pointer: 1, sample: Drag.sample(to, 1, 16) })
    // A move is answered by a preview once its render lands, so a program waits for the preview that answers its
    // move (`pointerSeq`) and has settled before it lets go. A hand is never that fast.
    yield* SubscriptionRef.changes(made.interaction).pipe(
      Stream.filter((now) => isDragging(now) && now.preview.pointerSeq >= 1 && now.preview.settled),
      Stream.runHead
    )
    yield* made.input({ _tag: "Up", pointer: 1, sample: Drag.sample(to, 2, 32) })
    return yield* SubscriptionRef.get(made.state)
  }).pipe(
    // The stage lives as long as this scope. `Layers.test` is a page's services with no window; a page provides
    // `Layers.browser` in its own scope, and the rest is the same.
    Effect.scoped,
    Effect.provide(Layers.test)
  )

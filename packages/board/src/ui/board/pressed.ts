/**
 * The pointers a board's view has pressed on its board and not let go, so that the view's end lets go of them. A page
 * that unmounts the view mid-press leaves its pointer unheard: the gesture mount is gone, and the browser's events go
 * to the page. So the view's end cancels each press it left on the board, through the adapter that took it, as the
 * pointer's own cancel would: a drag ends and puts its part back (UNMOUNT_HELD, m2's `ui-events.md`). One per instance
 * of the view (`component.ts`), kept by its pointer Command (`update.ts`).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type { Viewed } from "./seen.ts"

/** A sample's phase, as the view sends it to the board. */
type Phase = "Down" | "Move" | "Up" | "Cancel"

/**
 * What the view's pointer Command tells of each sample it sends: a press holds its pointer, through the adapter that
 * took it, and a release or a cancel lets it go. Told of a press before the board takes it, and of a release once it
 * has, so the view's end cancels any press the board may hold, at worst one it never took (a cancel that ends nothing).
 * @stability unstable
 */
export class Pressed extends /*#__PURE__*/ Context.Service<Pressed, {
  readonly sent: (phase: Phase, pointer: number, seq: number, adapter: Viewed) => void
}>()("~effect-diagram/board/BoardView/Pressed") {}

/** The pointers held, each with the adapter its press went to, and the newest sample's place in the view's order. */
interface Held {
  readonly pointers: Map<number, Viewed>
  seq: number
}

/** The view's end: each pointer still held cancelled at (0, 0), at the time then, after every sample the view sent. */
const letGo = (held: Held) =>
  Effect.gen(function*() {
    const t = yield* Clock.currentTimeMillis
    const left = Array.fromIterable(held.pointers)
    held.pointers.clear()
    yield* Effect.forEach(
      left,
      ([pointer, adapter]) =>
        adapter.dispatch({ _tag: "Cancel", sample: Drag.sample({ x: 0, y: 0 }, ++held.seq, t), pointer }),
      { concurrency: 1, discard: true }
    )
  })

/**
 * A view's pressed pointers, for the life of the view's instance: provided on it with `local`, so each view lets go of
 * its own presses alone.
 * @stability unstable
 */
export const layer: Layer.Layer<Pressed> = /*#__PURE__*/ Layer.effect(
  Pressed,
  /*#__PURE__*/ Effect.map(
    /*#__PURE__*/ Effect.acquireRelease(
      /*#__PURE__*/ Effect.sync((): Held => ({ pointers: new Map(), seq: 0 })),
      letGo
    ),
    (held) =>
      Pressed.of({
        sent: (phase, pointer, seq, adapter) => {
          held.seq = Math.max(held.seq, seq)
          if (phase === "Down") held.pointers.set(pointer, adapter)
          else if (phase !== "Move") held.pointers.delete(pointer)
        }
      })
  )
)

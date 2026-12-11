/**
 * Fake hosts for tests: layers over the host services that record what they were asked, and in what order, with no
 * browser. A film's order (show, perform, step, capture) is the library's, so checking it here checks it for every
 * host.
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { Capture, Input, PageClock, Screen } from "./hostTypes.ts"
import type { Contact } from "./scriptTypes.ts"
import type { Point } from "./stageTypes.ts"

/** One thing a fake host was asked. */
export type Call =
  | { readonly _tag: "Hold" }
  | { readonly _tag: "Step"; readonly time: number }
  | { readonly _tag: "Show"; readonly frame: number; readonly time: number; readonly scroll: number }
  | { readonly _tag: "Perform"; readonly contact: Contact }
  | { readonly _tag: "Move"; readonly point: Point }
  | { readonly _tag: "Capture"; readonly frame: number }
  | { readonly _tag: "Release" }

/** Which services a fake host offers besides its screen. */
export interface FakeOptions {
  readonly input?: boolean | undefined
  readonly pageClock?: boolean | undefined
  readonly capture?: boolean | undefined
}

/** A fake host: its layer, and what it was asked, in order. */
export interface Recorder {
  readonly layer: Layer.Layer<Screen | Input | PageClock | Capture>
  readonly calls: Effect.Effect<ReadonlyArray<Call>>
}

/** A host that records every call: a screen always, and input, a page clock and capture unless told not to. */
export const recorder = (options?: FakeOptions): Effect.Effect<Recorder> =>
  Effect.map(Ref.make<ReadonlyArray<Call>>([]), (log) => {
    const note = (call: Call) => Ref.update(log, Array.append(call))
    const screen = Layer.succeed(
      Screen,
      Screen.of({
        show: (frame) =>
          note({ _tag: "Show", frame: frame.index, time: Duration.toMillis(frame.time), scroll: frame.scroll })
      })
    )
    const input = Layer.succeed(
      Input,
      Input.of({
        perform: (contact) => note({ _tag: "Perform", contact }),
        move: (point) => note({ _tag: "Move", point })
      })
    )
    const clock = Layer.succeed(
      PageClock,
      PageClock.of({
        hold: note({ _tag: "Hold" }),
        step: (to) => note({ _tag: "Step", time: Duration.toMillis(to) }),
        release: note({ _tag: "Release" })
      })
    )
    const capture = Layer.succeed(
      Capture,
      Capture.of({ capture: (frame) => Effect.as(note({ _tag: "Capture", frame: frame.index }), new Uint8Array()) })
    )
    const layers = [
      screen,
      ...(options?.input === false ? [] : [input]),
      ...(options?.pageClock === false ? [] : [clock]),
      ...(options?.capture === false ? [] : [capture])
    ]
    return {
      // A host lacking one of the optional services is still typed as offering all; a film finds them optionally.
      layer: Layer.mergeAll(screen, ...layers),
      calls: Ref.get(log)
    }
  })

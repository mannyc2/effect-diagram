/**
 * What a film needs a page to do, as services: `Screen` shows a frame, `Input` performs a contact as the page's own
 * input, `PageClock` holds and steps the page's time, `Capture` gives the page as shown, and `Changes` says when a
 * change shows. effect-diagram does nothing in a browser: a host is a set of layers over these, written where the
 * host is used (a recorded page, a board, the docs site, a browser driven from outside, a test), and the library
 * depends on none of them. A film finds the optional ones with `Effect.serviceOption`.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { Capture, Changes, Input, type Offers, PageClock } from "./internal/motion/hostTypes.ts"

export { Capture, Changes, HostError, Input, PageClock, Screen } from "./internal/motion/hostTypes.ts"
export type { Offers } from "./internal/motion/hostTypes.ts"

/**
 * What the host in context offers besides its screen: input, a page clock, capture, and changes.
 * @stability unstable
 */
export const offers: Effect.Effect<Offers> = /*#__PURE__*/ Effect.gen(function*() {
  const [input, pageClock, capture, changes] = [
    yield* Effect.serviceOption(Input),
    yield* Effect.serviceOption(PageClock),
    yield* Effect.serviceOption(Capture),
    yield* Effect.serviceOption(Changes)
  ]
  return {
    input: Option.isSome(input),
    pageClock: Option.isSome(pageClock),
    capture: Option.isSome(capture),
    changes: Option.isSome(changes)
  }
})

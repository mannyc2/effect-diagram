/**
 * The real drag with one fault planted in it from outside, to show that a law or a test rejects a drag with just that
 * fault: what goes into it changed (its samples, its feel), or what comes out (its previews' stamps), or a rule of its
 * own broken (`rules.ts`, in a test file that mocks its module).
 */
import * as Drag from "effect-diagram/Drag"
import * as Units from "effect-diagram/Units"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { breakRules, type Rules } from "./rules.ts"

export interface Faults extends Rules {
  /** Nothing holds what the match shows: no stickiness and no tremor, each pick the nearest. */
  readonly holdless?: boolean | undefined
  /** A move is matched at its own point alone: what a host coalesced into it is dropped. */
  readonly uncoalesced?: boolean | undefined
  /** Each preview answers the press's sample, whatever sample it answers. */
  readonly stale?: boolean | undefined
  /** A continuous state's match id has its numbers in it. */
  readonly numbered?: boolean | undefined
}

/** `Drag.start` with `faults` planted: with none, the real drag. */
export const start = (faults: Faults): Driver["start"] => (target, options) =>
  Effect.gen(function*() {
    yield* Effect.acquireRelease(breakRules(faults), () => breakRules({}))
    const feel = yield* Drag.Feel
    const still = { ...feel, stickinessPx: Units.ScreenPx.set(0), jitterPx: Units.ScreenPx.set(0) }
    const session = yield* Drag.start(target, options).pipe(
      Effect.provideService(Drag.Feel, faults.holdless === true ? still : feel)
    )
    type Shown = Effect.Success<typeof session.latest>
    const told = (preview: Shown): Shown => ({
      ...preview,
      pointerSeq: faults.stale === true ? options.pointer.seq : preview.pointerSeq,
      matchId: faults.numbered === true && preview.continuous
        ? `${preview.matchId}:${JSON.stringify(Option.getOrUndefined(preview.shown))}`
        : preview.matchId
    })
    return {
      ...session,
      previews: Stream.map(session.previews, told),
      latest: Effect.map(session.latest, told),
      move: (sample) => session.move(faults.uncoalesced === true ? { ...sample, coalesced: undefined } : sample)
    }
  })

/** The real drag with `faults` planted, as the feel laws drive it. */
export const planted = (faults: Faults): Driver => ({
  start: start(faults),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
})

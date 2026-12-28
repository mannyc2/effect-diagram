/**
 * What a film needs a page to do, as services a host provides as layers. No browser code: a recorded page, a board, the
 * docs site, a browser driven from outside and a test are each a set of layers over these. The public `Host` re-exports
 * them.
 */
import * as Context from "effect/Context"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type { Frame } from "./filmTypes.ts"
import type { Part, Point } from "./pageTypes.ts"
import type { Contact } from "./scriptTypes.ts"

/** A host could not show, perform or capture: which, and why. */
export class HostError
  extends /*#__PURE__*/ Schema.TaggedError<HostError, { readonly "~effect-diagram/motion/HostError": unique symbol }>()(
    "HostError",
    {
      operation: /*#__PURE__*/ Schema.Literals([
        "show",
        "perform",
        "move",
        "hold",
        "step",
        "release",
        "capture",
        "changes"
      ]),
      reason: Schema.String
    }
  )
{
  override get message(): string {
    return `the host's ${this.operation} failed: ${this.reason}`
  }
}

/** Shows a frame: the picture over the page, the page's scroll, and the poses of its elements. */
export class Screen extends /*#__PURE__*/ Context.Service<Screen, {
  readonly show: (frame: Frame) => Effect.Effect<void, HostError>
}>()("effect-diagram/Host/Screen") {}

/**
 * Performs a contact as the page's own input: a hover, a press with its clicks, a grip, a release, typing, a scroll.
 * While something is held, `move` takes the held point once a frame, so the page answers a drag as it would a person.
 */
export class Input extends /*#__PURE__*/ Context.Service<Input, {
  readonly perform: (contact: Contact) => Effect.Effect<void, HostError>
  readonly move: (point: Point) => Effect.Effect<void, HostError>
}>()("effect-diagram/Host/Input") {}

/**
 * Where the part a contact holds is carried at a time: the holder's point the contact names, else where it was gripped;
 * none when there is neither. A film and a live line send it to `Input`'s `move` on each frame of the hold.
 */
export const carriedTo = <R>(
  holder: { readonly point: (ms: number, name: string) => Effect.Effect<Option.Option<Point>, never, R> } | undefined,
  { point, with: name }: Contact,
  ms: number
): Effect.Effect<Option.Option<Point>, never, R> =>
  Effect.map(
    holder === undefined || name === undefined ? Effect.succeedNone : holder.point(ms, name),
    Option.orElse(() => Option.fromUndefinedOr(point))
  )

/** Holds the page's own time (its timers, animations and clock), steps it to a time, and lets it go. */
export class PageClock extends /*#__PURE__*/ Context.Service<PageClock, {
  readonly hold: Effect.Effect<void, HostError>
  readonly step: (to: Duration.Duration) => Effect.Effect<void, HostError>
  readonly release: Effect.Effect<void, HostError>
}>()("effect-diagram/Host/PageClock") {}

/** Gives the page as shown, as an image's bytes. */
export class Capture extends /*#__PURE__*/ Context.Service<Capture, {
  readonly capture: (frame: Frame) => Effect.Effect<Uint8Array, HostError>
}>()("effect-diagram/Host/Capture") {}

/** Says when a change to a part next shows on screen: the page's time then. */
export class Changes extends /*#__PURE__*/ Context.Service<Changes, {
  readonly next: (part: Part) => Effect.Effect<Duration.Duration, HostError>
}>()("effect-diagram/Host/Changes") {}

/** What a host offers besides its screen, as `Agent.capabilities` lists a server's. */
export interface Offers {
  readonly input: boolean
  readonly pageClock: boolean
  readonly capture: boolean
  readonly changes: boolean
}

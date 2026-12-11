/**
 * The take for draft 5 (BENCHMARK criterion 6): hero-v3's scene cut to the take's beats, timed by its three contacts.
 * Parcel falls in beside the copy icon (the spike's take did, to make the room), notices it and pokes it; flips onto
 * Constructors, whose demo holds the ▶; leaps onto the ▶ as the page scrolls to it, pounds it, and is delighted. The
 * contacts are the only times Parcel's facts are given: each move between leaves as late as the next pinned moment
 * allows, and a contact the room before it can't reach is a Problem, landed as soon as it can be.
 *
 * @since 0.1.0
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Film from "effect-diagram/Film"
import * as Script from "effect-diagram/Script"
import * as View from "effect-diagram/View"
import * as Effect from "effect/Effect"
import * as Rational from "effect/Rational"
import { Moving } from "../Motion.ts"
import { first } from "./Film.ts"
import * as HeroV3 from "./HeroV3.ts"

/** A take's three contacts, in ms from its first frame. */
export interface Contacts {
  readonly poke: number
  readonly stomp: number
  readonly thump: number
}

/**
 * Draft 5's, on the narration's "poke", "stomp" and "click": frames 77, 96 and 131 of `out/video-take/take.json`, each
 * the first frame at or after its time.
 */
export const draft5: Contacts = { poke: 2566, stomp: 3200, thump: 4366 }

/** Parcel's facts for a take with these contacts: hero-v3's, cut to the take's beats. */
export const lead = (contacts: Contacts) =>
  Script.make([
    Script.at(800, Script.Arrived.make({ on: "command", near: "copy" })), //          falls in beside the copy icon
    Script.after(Script.Posed.make({ name: "notice", toward: "copy" })), //            eyes on it: "!"
    Script.after(Script.Hovered.make({ part: "copy" })), //                            leans out over it
    Script.at(contacts.poke, Script.Pressed.make({ part: "copy" })), //                and pokes it
    Script.at(contacts.stomp, Script.Pressed.make({ part: "tab:Constructors", by: "flip" })), // flips onto the tab
    Script.after(Script.Arrived.make({ on: "play" })), //                              leaps onto the ▶
    Script.at(contacts.thump, Script.Pressed.make({ part: "play", by: "pound" })), //   pounds it: THUMP, the 42
    Script.after(Script.Posed.make({ name: "delight", toward: "result" }))
  ])

const scrolling = () => Script.make([Script.at(4050, Script.Scrolled.make({ to: "demo" }))])

/** The page scrolls to the demo under the leap, done as the spike's take had it, at 4.05 s. */
export const scrolls = /*#__PURE__*/ scrolling()

const shooting = () => Script.make([Script.at(1000, View.LookedAt.make({ at: "action" }))])

/** The camera on the action from the landing on. */
export const shots = /*#__PURE__*/ shooting()

/** A take's three lines, at hero-v3's frame rate: the page's scroll, Parcel riding it, the camera on Parcel. */
export const lines = (contacts: Contacts) =>
  Effect.gen(function*() {
    const scroll = yield* Script.plan(scrolls, View.scroller(HeroV3.scroller), View.top)
    const parcel = yield* Script.plan(lead(contacts), Script.riding(Diagram.actor(Moving), scroll), first)
    const camera = yield* View.plan(shots, { ...HeroV3.camera, watching: [Film.cast(parcel, "parcel")], scroll })
    return { scroll, parcel, camera }
  }).pipe(Effect.provideService(Script.FrameRate, Rational.makeUnsafe(BigInt(HeroV3.frame.rate), 1n)))

/** A take as a film. */
export const film = (contacts: Contacts) =>
  Effect.map(lines(contacts), ({ camera, parcel, scroll }) =>
    Film.make({
      cast: [Film.cast(parcel, "parcel")],
      width: HeroV3.frame.width,
      height: HeroV3.frame.height,
      scroll,
      camera
    }))

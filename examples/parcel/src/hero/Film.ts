/**
 * hero-v3 as a film (DESIGN-3 §5): the page's scroll planned first, Parcel on the page riding it, and the camera on
 * both, each line reading only the ones before it; then drawn together, Parcel's accents under and over it, under the
 * camera. An Effect on the page and text metrics: offline, the page as its host read it; filmed, a browser host's
 * layers (§15).
 *
 * @since 0.1.0
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Film from "effect-diagram/Film"
import * as Script from "effect-diagram/Script"
import * as View from "effect-diagram/View"
import * as Effect from "effect/Effect"
import * as Rational from "effect/Rational"
import * as Accents from "../Accents.ts"
import { Moving } from "../Motion.ts"
import { offstage, type State } from "../State.ts"
import * as HeroV3 from "./HeroV3.ts"

const starting = (): State => offstage(0.85, { mittens: true })

/** Parcel as the reference film has it: at 0.85, its mittens on, above the frame. */
export const first = /*#__PURE__*/ starting()

const planning = () =>
  Effect.gen(function*() {
    const scroll = yield* Script.plan(HeroV3.scrolls, View.scroller(HeroV3.scroller), View.top)
    const parcel = yield* Script.plan(HeroV3.lead, Script.riding(Diagram.actor(Moving), scroll), first)
    const camera = yield* View.plan(HeroV3.shots, { ...HeroV3.camera, watching: [Film.cast(parcel, "parcel")], scroll })
    return { scroll, parcel, camera }
  }).pipe(Effect.provideService(Script.FrameRate, Rational.makeUnsafe(BigInt(HeroV3.frame.rate), 1n)))

/**
 * The film's three lines, at its frame rate: the page's scroll, Parcel riding it, and the camera watching Parcel on
 * the page.
 */
export const lines = /*#__PURE__*/ planning()

const filming = () =>
  Effect.gen(function*() {
    const { scroll, parcel, camera } = yield* lines
    // Parcel's accents, read off its line: those drawn under it, Parcel, then those over it.
    const under = yield* Accents.under(parcel)
    const over = yield* Accents.over(parcel)
    return Film.make({
      cast: [under, Film.cast(parcel, "parcel"), over],
      width: HeroV3.frame.width,
      height: HeroV3.frame.height,
      scroll,
      camera
    })
  })

/**
 * hero-v3: Parcel on effect.website, riding its scroll, its accents under and over it, under the camera, at the film's
 * rate.
 */
export const film = /*#__PURE__*/ filming()

/**
 * hero-v3 as facts: the page's scroll, Parcel on the page, and the camera on both, one line a row of BENCHMARK.md's
 * shot list. Plain data: nothing here moves anything and nothing names a body. Places are the page's parts and the
 * words inside them, as its host reads them; times are the cue sheet's contacts and the shot list's landings, pose
 * starts and the end of the scroll. Which moment of a move a time names is Parcel's to say: a press its contact, an
 * arrival its touchdown, a pose its start.
 *
 * @since 1.0.0
 */
import * as Script from "effect-diagram/Script"
import * as View from "effect-diagram/View"

// Each line is built by a function called once, marked pure, so a page that doesn't use it drops it.
const scrolling = () => Script.make([Script.at(10640, Script.Scrolled.make({ to: "demo" }))])

/** 10. The page scrolls until the demo's panel shows, with room under it. */
export const scrolls = /*#__PURE__*/ scrolling()

const leading = () =>
  Script.make([
    Script.at(700, Script.Arrived.make({ on: "headline", near: "era" })), //  1–2. falls in, lands just before "era"
    Script.at(1150, Script.Posed.make({ name: "hello", toward: "camera" })), // 3. waves at the camera
    Script.at(2450, Script.Posed.make({ name: "notice", toward: "copy" })), //  4. eyes on the copy icon: "!"
    Script.at(3640, Script.Arrived.make({ on: "command", near: "copy" })), //  5. hops down beside it
    Script.at(4300, Script.Hovered.make({ part: "copy" })), //                 6. leans out over it: the hover
    Script.at(4510, Script.Pressed.make({ part: "copy" })), //                    and pokes it: the click
    Script.at(5240, Script.Posed.make({ name: "approved", toward: "camera" })), // 7. thumbs up
    Script.at(7200, Script.Pressed.make({ part: "tab:Schedule", by: "flip" })), // 8. flips down onto Schedule
    Script.at(8060, Script.Pressed.make({ part: "tab:Error Handling" })), //   9. two hops, a stomp each
    Script.at(8860, Script.Pressed.make({ part: "tab:Constructors" })),
    Script.at(9140, Script.Posed.make({ name: "alarmed" })), //               10. the floor moves: it rides it
    Script.at(10990, Script.Posed.make({ name: "thinking", toward: "play" })), // 11. spots the ▶: "?"
    Script.at(12700, Script.Arrived.make({ on: "play" })), //                 12. leaps onto it
    Script.at(13590, Script.Pressed.make({ part: "play", by: "pound" })), //  13. ground pound: THUMP, and the 42
    Script.at(14050, Script.Posed.make({ name: "delight", toward: "result" })), // 14. delight
    Script.at(15620, Script.Arrived.make({ on: "line", over: "=" })), //      15. drops onto the code line
    Script.at(15920, Script.Posed.make({ name: "hmm", toward: "line:start" })), // 16. reads it from the start,
    Script.after(Script.Posed.make({ name: "reading", toward: "line" })), //      a marker growing under it,
    Script.at(18070, Script.Arrived.make({ on: "line", over: "42" })), //        as it walks to the 42
    Script.at(18330, Script.Posed.make({ name: "delighted" })), //            17. delighted, arms up,
    Script.at(18680, Script.Pressed.make({ part: "42", clicks: 2 })), //          it stomps the 42 to select it
    Script.at(19180, Script.Posed.make({ name: "thumbs-up", toward: "camera" })),
    Script.at(20220, Script.Posed.make({ name: "proud" }))
  ])

/** Parcel, from above the frame to its bow. */
export const lead = /*#__PURE__*/ leading()

const shooting = () =>
  Script.make([
    Script.at(3940, View.LookedAt.make({ at: "action" })), //  Parcel and what it acts on next
    Script.at(6640, View.LookedAt.make({ at: "page" })), //    the whole page: stomps and ride
    Script.at(13000, View.LookedAt.make({ at: "action" })),
    Script.at(21020, View.LookedAt.make({ at: ["parcel", "line"] }))
  ])

/** The camera: the headline first, the action, the whole page for the stomps and the ride, the action, the end. */
export const shots = /*#__PURE__*/ shooting()

/** The film's frame and its rate: the design space, 1920 × 1080, at 30 a second. */
export const frame = { width: 1920, height: 1080, rate: 30 } as const

/** How the page scrolls: the demo's panel brought up from the bottom of the frame, a margin under it. */
export const scroller = { align: "end", margin: 126, pace: { base: 900 } } as const

/**
 * How the camera frames: within 1.333 of the whole page, the headline in the opening shot. It shakes on a press that
 * lands at 1200 px/s or more, by 0.0045 px for every px/s up to 13 px, dying away over 0.4 s at 14.3 a second: the
 * reference's `sin(age·90)`.
 */
export const camera = {
  zoom: { min: 1, max: 1.333 },
  opening: ["headline"],
  shake: { threshold: 1200, amount: 0.0045, most: 13, length: 400, frequency: 14.3 }
} as const

/**
 * A page's own services for `Layers.browser`: the frame clock on the window's animation frames, the motion preferences
 * from its `prefers-reduced-motion` query, and the announcer's live regions in its document. The window's frames and
 * queries are given to the frame clock and the preferences in the shapes of effect/ui's `HtmlSubscription` sources, so
 * a test hands them `TestAnimationFrames` and `TestMediaQueries`. The window is read as the layer is built, and a build
 * with none dies saying so.
 */
import type * as Preferences from "@effect-diagram/motion/Preferences"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as A11y from "../internal/board/a11y.ts"
import * as Announcer from "./announcer.ts"
import * as FrameClock from "./frameClock.ts"
import * as Motion from "./preferences.ts"

/** The window's animation frames: `requestAnimationFrame` again on each, until stopped. */
const framesOf = (window: Window): FrameClock.Frames => ({
  listen: (listener) => {
    let id = 0
    const tick = (time: number) => {
      id = window.requestAnimationFrame(tick)
      listener(time)
    }
    id = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(id)
  }
})

/** The window's media queries: `matchMedia`, and its `change` events. */
const queriesOf = (window: Window): Motion.Queries => ({
  matches: (query) => window.matchMedia(query).matches,
  listen: (query, listener) => {
    const list = window.matchMedia(query)
    const changed = (event: MediaQueryListEvent) => listener(event.matches)
    list.addEventListener("change", changed)
    return () => list.removeEventListener("change", changed)
  }
})

/** The page's frame clock, motion preferences and announcer, on the window the layer is built in. */
export const layer: Layer.Layer<Preferences.Preferences | A11y.Announcer> = /*#__PURE__*/ Layer.unwrap(
  /*#__PURE__*/ Effect.suspend(() => {
    const window = globalThis.window
    if (window === undefined) return Effect.die("Layers.browser is a page's preset: it needs a window")
    return Effect.succeed(
      Layer.mergeAll(
        FrameClock.layerUi(framesOf(window)),
        Motion.layerUi(queriesOf(window)),
        Announcer.layerOn(window.document)
      )
    )
  })
)

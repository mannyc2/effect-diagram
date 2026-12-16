/**
 * The room's morph. It loads when the room first moves (islands/Room.ts), with the page's forms, and not before:
 * until then the box cuts from form to form as its container queries switch them. From then on, when the box's width
 * crosses a form's edge, it plays 200 ms of `Transition.between` from the drawing on screen to the form due, each frame
 * written by `Svg.write` in the box while the forms are hidden, and then shows the forms again. The forms are the
 * build's (a file the room's props name), so the browser lays nothing out: each frame is a scene between two built
 * scenes. A change of form while one plays starts from the frame on screen. A reader who asks for less motion keeps
 * the cut.
 *
 * It is plain DOM and bundled on its own (src/build/islands.ts), so it shares no chunk with the room's island: shared, their
 * common code would split into a chunk of its own, and the room's loader, which every type page loads up front,
 * would carry a preload map for it.
 */
import type * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"

/** One form of a type's one-liner: the width its range starts at, and its scene. */
export interface Form {
  readonly from: number
  readonly scene: Scene.Scene
}

/** How long a change of form plays, in ms. */
export const duration = 200

/**
 * The form the box's container queries show at a width (`Responsive`): the last whose range starts at or under it.
 * The forms are in the order of `from`, as the build writes them.
 */
export const formAt = (forms: ReadonlyArray<Form>, width: number): number =>
  Option.getOrElse(Array.findLastIndex(forms, (f, i) => i === 0 || f.from <= width), () => -1)

/** What the morph shows: the form due, and the change playing toward it, `t` ms in. */
export interface State {
  readonly form: number
  readonly moving: Transition.Transition | undefined
  readonly t: number
}

/** Before the first measure: no form yet, so the first is shown as it is, not played. */
export const unmeasured: State = { form: -1, moving: undefined, t: 0 }

/** The box measured at `width`: a new form plays from what is on screen, or is cut to for a reader who asks. */
export const resized = (s: State, forms: ReadonlyArray<Form>, width: number, reduced: boolean): State => {
  const form = formAt(forms, width)
  if (form === s.form) return s
  const from = s.moving?.at(s.t) ?? forms[s.form]?.scene
  const to = forms[form]?.scene
  return from === undefined || to === undefined || reduced
    ? { form, moving: undefined, t: 0 }
    : { form, moving: Transition.between(from, to, { duration }), t: 0 }
}

/** `delta` ms later: the change ends at its duration, and a frame the page missed counts at most 100 ms. */
export const ticked = (s: State, delta: number): State => {
  if (s.moving === undefined) return s
  const t = s.t + Math.min(delta, 100)
  return t >= duration ? { ...s, moving: undefined, t: 0 } : { ...s, t }
}

const isForms = (u: unknown): u is ReadonlyArray<Form> => Array.isArray(u)

/**
 * A frame's box, as `Responsive` sizes a form: the room's width up to the scene's own. A frame never scrolls: a scene
 * between two forms carries the second's fit, which says nothing of its own width, so the one form that keeps its
 * width past the box's (requirement's narrowest, under 357 px) is drawn to the box's width while a change plays.
 */
const sized = (s: Scene.Scene): string => `max-width:${Number.round(s.width * s.fit.scale, 2)}px`

/**
 * Starts the morph in the room's box: a layer after the forms, hidden from assistive technology (the forms and their
 * description are the drawing, and a frame is gone in 200 ms). It reads the width the forms' container queries read,
 * from their container, and draws in animation frames, never in the observer's callback, so a frame's height never
 * resizes what the observer watches while it reports. Room.ts calls it once this file and the forms have loaded.
 */
export const start = (box: HTMLElement, forms: unknown): () => void => {
  if (!isForms(forms) || !forms.length || !globalThis.ResizeObserver || box.querySelector(".room-morph")) {
    return () => {}
  }
  const layer = box.appendChild(document.createElement("div"))
  const rule = layer.appendChild(document.createElement("style"))
  const frame = layer.appendChild(document.createElement("div"))
  layer.className = "room-morph"
  layer.setAttribute("aria-hidden", "true")
  // While a change plays, the forms are hidden (not their description) and the frame stands in their place.
  const playing = `#${globalThis.CSS?.escape?.(box.id) ?? box.id} .ed-responsive>div:not(.ed-said){display:none}` +
    ".room-morph svg{display:block;width:100%;height:auto}"
  let state = unmeasured
  let pending = 0
  let last = 0
  const stop = (): void => {
    observer.disconnect()
    cancelAnimationFrame(pending)
    layer.remove()
  }
  const draw = (): void => {
    const scene = state.moving?.at(state.t)
    const css = scene === undefined ? "" : playing
    if (rule.textContent !== css) rule.textContent = css
    frame.style.cssText = scene === undefined ? "" : sized(scene)
    frame.innerHTML = scene === undefined ? "" : Svg.write(scene, { scheme: "auto", font: "none", idPrefix: "morph-" })
  }
  const tick = (now: number): void => {
    if (!box.isConnected) return stop()
    state = ticked(state, last === 0 ? 0 : now - last)
    draw()
    ;[pending, last] = state.moving === undefined ? [0, 0] : [requestAnimationFrame(tick), now]
  }
  const reduced = (): boolean => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  const observer = new ResizeObserver((entries) => {
    if (!box.isConnected) return stop()
    const width = entries[0]?.contentRect.width ?? 0
    const next = width > 0 ? resized(state, forms, width, reduced()) : state
    if (next === state) return
    state = next
    if (pending === 0) pending = requestAnimationFrame(tick)
  })
  observer.observe(box.querySelector(".ed-responsive") ?? layer)
  return stop
}

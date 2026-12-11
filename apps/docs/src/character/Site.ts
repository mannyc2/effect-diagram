/**
 * The docs site as a host (DESIGN-3 §15, §19): the library's host services as layers, written here where the host
 * is used; it takes nothing from any other host. Its stage is the page as `Dom.ts` reads it, staged when a run starts
 * and when an edit's move is done. Its screen is the overlay: each frame's marks set on the overlay's paths by id and
 * the bubble put beside the body, the only writes in a frame, all inside the character's own root. Its input is a
 * press on the page: one class on the part (the CSS animates it) and a control's own action. Its clock is the page's
 * frames: a run's time moves on as frames come, at most 100 ms a frame, so a run waits while its page is hidden and
 * draws no frame the page would not show.
 */
import * as Host from "effect-diagram/Host"
import * as Stage from "effect-diagram/Stage"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import type * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Dom from "./Dom.ts"
import type { Names, Runtime } from "./Model.ts"
import * as Shapes from "./Shapes.ts"
import { pressed, type Touch } from "./Tour.ts"

/** The reading a line plays on, from the reference the overlay stages the page in. */
const stage = (ref: SubscriptionRef.SubscriptionRef<Stage.Snapshot>): Layer.Layer<Stage.Stage> =>
  Layer.succeed(Stage.Stage, Stage.Stage.of({ now: SubscriptionRef.get(ref), changes: SubscriptionRef.changes(ref) }))

const keyOf = (t: Touch): string => `${t.anchor}\u0000${t.cls}`

/** The page as touches leave it: each one's class on its anchor's elements, and no other class a run put there. */
export const reconcile = (rt: Runtime, names: Names, due: ReadonlyArray<Touch>): void => {
  const want = new Map(Array.map(due, (t) => [keyOf(t), t] as const))
  for (const [key, t] of want) {
    if (rt.applied.has(key)) continue
    for (const el of Dom.elementsOf(rt.doc, t.anchor, names.marks)) {
      if (!el.classList.contains(t.cls)) el.classList.add(t.cls)
    }
  }
  for (const [key, t] of rt.applied) {
    if (want.has(key)) continue
    for (const el of Dom.elementsOf(rt.doc, t.anchor, names.marks)) el.classList.remove(t.cls)
  }
  rt.applied = want
}

/** A touch put on the page at its moment, and its control's action fired once a run: focused, and undo pressed. */
export const touch = (rt: Runtime, names: Names, t: Touch): void => {
  rt.touched = [...rt.touched, t]
  reconcile(rt, names, rt.touched)
  if (t.action === undefined || rt.fired.has(t.anchor)) return
  rt.fired.add(t.anchor)
  const el = Dom.elementsOf(rt.doc, t.anchor, names.marks)[0]
  if (el instanceof HTMLElement) el.focus({ preventScroll: true })
  if (t.action === "undo") el?.dispatchEvent(new Event("click", { bubbles: true }))
}

/** A press on the page: its part pressed (pulsed in reduced motion). */
const input = (rt: Runtime, names: Names): Layer.Layer<Host.Input> =>
  Layer.succeed(
    Host.Input,
    Host.Input.of({
      perform: (contact) =>
        Effect.sync(() => {
          if (contact.fact._tag === "Pressed") touch(rt, names, pressed(contact.fact.part, rt.reduced))
        }),
      move: () => Effect.void
    })
  )

const setAttribute = (el: Element, name: string, value: string): void => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}

/** The overlay: each mark of a frame's picture on the path of its id, every other path hidden, the bubble beside it. */
const screen = (svg: Element, doc: Document): Layer.Layer<Host.Screen> => {
  const found = new Map<string, Element>()
  const elementOf = (id: string): Element | null => {
    const known = found.get(id)
    const el = known?.isConnected === true ? known : svg.querySelector(`#${id}`)
    if (el !== null) found.set(id, el)
    return el
  }
  const paint = (marks: ReadonlyArray<Shapes.Mark>): void => {
    const byId = new Map(Array.map(marks, (m) => [m.id, m] as const))
    for (const id of Shapes.ids) {
      const el = elementOf(id)
      const m = byId.get(id)
      if (el === null) continue
      setAttribute(el, "visibility", m === undefined ? "hidden" : "visible")
      if (m === undefined) continue
      setAttribute(el, "d", Shapes.drawnD(m))
      setAttribute(el, "opacity", globalThis.String(Number.round(m.paint?.opacity ?? 1, 2)))
    }
    const body = byId.get("ch-body")
    const bubble = doc.getElementById("ch-bubble")
    if (body === undefined || bubble === null) return
    const c = Shapes.centreOf(body)
    const tr = `translate(${Math.round(c.x + 24)}px,${Math.round(c.y - 64)}px)`
    if (bubble.style.transform !== tr) bubble.style.transform = tr
  }
  return Layer.succeed(Host.Screen, Host.Screen.of({ show: (frame) => Effect.sync(() => paint(frame.scene.marks)) }))
}

/**
 * The docs site as the overlay's host: its screen, its stage, its input, and text measured on a canvas (a line never
 * draws text: the character's drawing is its own).
 */
export const layer = (
  rt: Runtime,
  names: Names,
  svg: Element
): Layer.Layer<Host.Screen | Host.Input | Stage.Stage | Text.TextMetrics> =>
  Layer.mergeAll(screen(svg, rt.doc), stage(rt.stage), input(rt, names), Text.layerCanvas)

/** A run's clock: the page's frames, each moving its time on by the time since the frame before, at most 100 ms. */
export const frames = (win: Window): Clock.Clock => {
  const waiting = new Set<{ readonly until: number; readonly wake: () => void }>()
  let [time, last, asked] = [0, -1, false]
  const ask = (): void => {
    if (asked) return
    asked = true
    win.requestAnimationFrame(frame)
  }
  const frame = (stamp: number): void => {
    asked = false
    time += last < 0 ? 0 : Number.clamp(stamp - last, { minimum: 0, maximum: 100 })
    last = stamp
    for (const w of [...waiting]) {
      if (w.until > time + 0.5) continue
      waiting.delete(w)
      w.wake()
    }
    if (waiting.size > 0) ask()
    else last = -1
  }
  const nanos = (): bigint => BigInt(Math.round(time * 1e6))
  return {
    currentTimeMillisUnsafe: () => time,
    currentTimeMillis: Effect.sync(() => time),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep: (duration) =>
      Effect.callback<void>((resume) => {
        const w = { until: time + Duration.toMillis(duration), wake: () => resume(Effect.void) }
        waiting.add(w)
        ask()
        return Effect.sync(() => waiting.delete(w))
      })
  }
}

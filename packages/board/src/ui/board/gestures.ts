/**
 * The board's gestures, in one mount on its box, reported as they come: the pointer in the view's px (the drawing's
 * viewBox), captured for a press, each at its event's time, and a move with the points the browser merged into it
 * (`getCoalescedEvents`), each at its own; the box's width and the measured copies of the page's cards; the wheels the
 * board takes, and two fingers. An event's time is on the Effect `Clock`: the Clock's now as the mount hears it, less
 * the event's age on the page's clock (`performance.now() - timeStamp`), so a sample the view sends late keeps it.
 * Which wheels are the board's follows the page's `wheelBehavior` (`ViewAdapter.wheelBehavior`,
 * the mount's args): every wheel where it is "zoom" or "pan", none where it is "none", and where it is not given only
 * Control or Command with the wheel (a trackpad's pinch comes so), so an embedded board never takes the page's scroll.
 * A wheel the board takes has its default prevented; any other is the page's, and scrolls. A pointer on a plugin's
 * own part (`data-ed-own`, a minimap) is the plugin's. A touch's press waits till it is known (spec 04 §3.3): sent at
 * the touch's release, or at a move the page can't take (the touch landed under `touch-action: none`, as the view draws
 * a part that moves), as it was heard, at its own point and time; where the page takes the touch (its
 * `pointercancel`) or a second finger lands first, nothing of the touch is sent. A mouse's or a pen's press goes at
 * once. A pinch is two fingers: a mouse or a pen is never a pinch's, and a finger that lands while a mouse or a pen
 * holds a press is ignored, nothing of it sent, so the press or its drag carries on (spec 04 §3.3). The page's scroll
 * under a still mouse, which fires no move, sends the mouse's last point on the screen again as its move, read against
 * where the box is now, so the board's hover follows the mouse (spec 04 §3.3). The view maps each to its message
 * (`Mount.map`).
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Mount } from "effect/ui"
import type * as Board from "../../Board.ts"

interface Point {
  readonly x: number
  readonly y: number
  readonly pointer: number
  /** When its event happened, on the Effect `Clock`, where the mount heard one: else the view stamps it as it sends. */
  readonly t?: number | undefined
}

/** A point the browser merged into a move, at its own time on the Effect `Clock`. */
interface Coalesced {
  readonly x: number
  readonly y: number
  readonly t: number
}

/** A move's point, and the points the browser merged into it before its own, in order, where it merged any. */
interface Moved extends Point {
  readonly coalesced?: ReadonlyArray<Coalesced> | undefined
}

/**
 * What the gesture mount reports: a pointer's press, move, release or cancel at a point of the view (the drawing's
 * viewBox), at its event's time, a move with the points the browser merged into it; a wheel the board takes, its deltas at a point, with Control held (`ctrl`, as a trackpad's pinch comes) or
 * not, and Command (`meta`) apart from it; two fingers spread by a scale about a point; and the box's width with the
 * sizes its cards' hidden copies measured at.
 * @stability unstable
 */
export type Gesture = Data.TaggedEnum<{
  Down: Point
  Move: Moved
  Up: Point
  Cancel: Point
  Wheel: {
    readonly x: number
    readonly y: number
    readonly deltaX: number
    readonly deltaY: number
    readonly ctrl: boolean
    readonly meta: boolean
  }
  Pinch: { readonly x: number; readonly y: number; readonly scale: number }
  Measured: { readonly width: number; readonly sizes: Readonly<Record<string, Board.Size>> }
}>
/**
 * The gestures' constructors, and `$match` over them.
 * @stability unstable
 */
export const Gesture = /*#__PURE__*/ Data.taggedEnum<Gesture>()

/** What a wheel does on the board as the page gave it (`ViewAdapter.wheelBehavior`), `undefined` where it gave none. */
type WheelBehavior = Board.ViewAdapter<unknown>["wheelBehavior"]

/** What a board's `wheelBehavior` may be, given: the mount's args carry it, or `undefined`. */
const Behavior = /*#__PURE__*/ Schema.Literals(["zoom", "pan", "none"])

/** The gesture mount's args: the board's `wheelBehavior`, which says which wheels are the board's. */
const GESTURE_ARGS = { wheelBehavior: /*#__PURE__*/ Schema.UndefinedOr(Behavior) }

/**
 * The board's gestures: the pointer, the box's size and its cards' measured copies, the wheels the board takes by its
 * `wheelBehavior` (the args, followed as they change), and two fingers.
 * @stability experimental
 */
export const TrackGestures = /*#__PURE__*/ Mount.makeStream(
  "TrackGestures",
  { args: GESTURE_ARGS },
  (node: unknown, args, changes) =>
    Stream.callback<Gesture>((queue) => {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      let behavior = args.wheelBehavior
      return Effect.andThen(
        Effect.forkScoped(Stream.runForEach(changes, (now) => Effect.sync(() => (behavior = now.wheelBehavior)))),
        Clock.clockWith((clock) =>
          Effect.acquireRelease(
            Effect.sync(() => listen(node, () => behavior, (g) => Queue.offerUnsafe(queue, g), clock)),
            (stop) => Effect.sync(stop)
          )
        )
      )
    })
)

/**
 * Whether a wheel over the board is the board's, by its `wheelBehavior`: every wheel where it is "zoom" or "pan", none
 * where it is "none", and only Control or Command with the wheel (`held`) where it is not given.
 */
const takes = (behavior: WheelBehavior, held: boolean): boolean => behavior === undefined ? held : behavior !== "none"

/** Whether a pointer's event is on a plugin's own part, which takes its pointer itself. */
const owned = (e: Event): boolean => e.target instanceof Element && e.target.closest("[data-ed-own]") !== null

/**
 * Whether the page may take a touch that lands on `target` for its own pan or zoom: nothing from it up is under
 * `touch-action: none`, as the view draws a part that moves (`drawing/marks.ts`), so the browser may yet cancel the
 * touch for its scroll.
 */
const pageMayTake = (target: EventTarget | null): boolean => {
  for (let at = target instanceof Element ? target : null; at !== null; at = at.parentElement) {
    if (getComputedStyle(at).getPropertyValue("touch-action") === "none") return false
  }
  return true
}

/** A touch's press the mount holds till it is known: as it was heard, and whether the page may take the touch. */
interface Held {
  readonly down: Gesture
  readonly pageMay: boolean
}

/** A wheel's deltas in px: a line is 16 px, a page the box's height. */
const pxOf = (e: WheelEvent, node: HTMLElement) => {
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientHeight : 1
  return { deltaX: e.deltaX * k, deltaY: e.deltaY * k }
}

const sameSizes = (a: Readonly<Record<string, Board.Size>>, b: Readonly<Record<string, Board.Size>>): boolean => {
  const ka = Record.keys(a)
  if (ka.length !== Record.keys(b).length) return false
  return Array.every(ka, (k) => a[k]?.width === b[k]?.width && a[k]?.height === b[k]?.height)
}

/**
 * A point of the page (`clientX`, `clientY`) in an `svg`'s viewBox, drawn into its box with `xMidYMid meet`: one
 * scale, centred. An `svg` with no box or no viewBox reads every point as its origin.
 */
export const inViewBox = (svg: SVGSVGElement, cx: number, cy: number): Scene.Point => {
  const r = svg.getBoundingClientRect()
  const v = svg.viewBox.baseVal
  if (r.width <= 0 || r.height <= 0 || v.width <= 0 || v.height <= 0) return { x: 0, y: 0 }
  const k = Math.max(v.width / r.width, v.height / r.height)
  if (!Number.isFinite(k) || k <= 0) return { x: 0, y: 0 }
  return {
    x: v.x + (cx - r.left - (r.width - v.width / k) / 2) * k,
    y: v.y + (cy - r.top - (r.height - v.height / k) / 2) * k
  }
}

/**
 * When events happened, on the Effect `Clock`, read as the mount hears one: the Clock's now, less each event's age on
 * the page's clock (`performance.now() - timeStamp`); an event of no age, or of none a number reads, at now. Both
 * clocks are read once, so a move's merged events keep their order.
 */
const timesOf = (clock: Clock.Clock): (e: Event) => number => {
  const now = clock.currentTimeMillisUnsafe()
  const page = performance.now()
  return (e) => {
    const age = page - e.timeStamp
    return Number.isFinite(age) && age > 0 ? now - age : now
  }
}

const listen = (node: HTMLElement, behavior: () => WheelBehavior, send: (g: Gesture) => void, clock: Clock.Clock) => {
  // The shown form's viewBox (a hidden form is 0 wide); the drawing's is the first. A box with no form shown reads a
  // point from its own top left, where it is now.
  const at = (cx: number, cy: number) =>
    Option.match(Array.findFirst(node.querySelectorAll<SVGSVGElement>("svg.ed-root"), (s) => s.clientWidth > 0), {
      onNone: () => {
        const box = node.getBoundingClientRect()
        return { x: cx - box.left, y: cy - box.top }
      },
      onSome: (svg) => inViewBox(svg, cx, cy)
    })
  // The mouse's or the pen's last point on the screen, as the box heard it: its move's, press's or release's, its
  // `pointerover`'s, which Chrome fires as the page's scroll brings the box under it, or a wheel's, which is the
  // mouse's (Chrome numbers the mouse 1); none over a plugin's own part, or once it leaves the box, as Chrome tells the
  // box before the scroll that took it from under the mouse.
  let mouse: { readonly pointer: number; readonly cx: number; readonly cy: number } | undefined
  const track = (e: PointerEvent) => {
    if (e.pointerType !== "touch") mouse = owned(e) ? undefined : { pointer: e.pointerId, cx: e.clientX, cy: e.clientY }
  }
  const wheeled = (e: WheelEvent) => {
    mouse = owned(e) ? undefined : { pointer: mouse?.pointer ?? 1, cx: e.clientX, cy: e.clientY }
  }
  // A move's merged points: the events its `getCoalescedEvents` lists before its own, which the browser lists last.
  const coalesced = (e: PointerEvent, timeOf: (e: Event) => number) => {
    const listed = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : []
    const before = Array.filter(listed, (c) => c.timeStamp < e.timeStamp)
    return Array.map(before, (c) => ({ ...at(c.clientX, c.clientY), t: timeOf(c) }))
  }
  const gestureOf = (e: PointerEvent, phase: "Down" | "Move" | "Up" | "Cancel"): Gesture => {
    const timeOf = timesOf(clock)
    const p = { ...at(e.clientX, e.clientY), pointer: e.pointerId, t: timeOf(e) }
    const merged = phase === "Move" ? coalesced(e, timeOf) : []
    return merged.length > 0 ? Gesture.Move({ ...p, coalesced: merged }) : Gesture[phase](p)
  }
  const point = (e: PointerEvent, phase: "Down" | "Move" | "Up" | "Cancel") => send(gestureOf(e, phase))
  // A touch's press, held till it is known. The pointers the board gets nothing more of (`spent`) till they leave the
  // box, as a finger does as it lifts, or press again: a touch whose press went unsent, and the pinch's fingers.
  const holds = new Map<number, Held>()
  const spent = new Set<number>()
  // A second finger lands: the first's press goes, unsent where it is held, else cancelled at the second's time.
  const joined = (first: number, e: PointerEvent) => {
    if (!holds.delete(first)) send(Gesture.Cancel({ x: 0, y: 0, pointer: first, t: timesOf(clock)(e) }))
    spent.add(first)
  }
  const two = pinchOf(at, send, node, behavior, joined)
  const active = new Set<number>()
  // The presses a mouse or a pen holds: a finger that lands meanwhile is spent, no pinch's.
  const steady = new Set<number>()
  const down = (e: PointerEvent) => {
    track(e)
    if (e.button !== 0 || owned(e)) return
    if (e.pointerType === "touch" && steady.size > 0) return void spent.add(e.pointerId)
    if (e.pointerType !== "touch") steady.add(e.pointerId)
    try {
      node.setPointerCapture?.(e.pointerId)
    } catch {
      // Synthetic or unattached pointer events may reject capture.
    }
    active.add(e.pointerId)
    spent.delete(e.pointerId)
    if (two.take(e)) return void spent.add(e.pointerId)
    if (e.pointerType !== "touch") return point(e, "Down")
    holds.set(e.pointerId, { down: gestureOf(e, "Down"), pageMay: pageMayTake(e.target) })
  }
  // A touch held where the page may take it moves for the page; where it can't, its first move sends its press.
  const move = (e: PointerEvent) => {
    track(e)
    if (owned(e) || two.take(e) || spent.has(e.pointerId)) return
    const held = holds.get(e.pointerId)
    if (held?.pageMay === true) return
    if (held !== undefined) send(held.down)
    holds.delete(e.pointerId)
    point(e, "Move")
  }
  // A pointer's end, once: the lostpointercapture a browser fires after a captured pointer's pointerup or
  // pointercancel ends a press that has ended already; one lost while it is pressed cancels it. A touch held till its
  // release is a tap, its press sent then; one the page takes, or loses, goes unsent.
  const end = (e: PointerEvent) => {
    if (e.type === "pointerup") track(e)
    steady.delete(e.pointerId)
    const ended = !active.delete(e.pointerId)
    if (ended && (owned(e) || e.type === "lostpointercapture")) return
    if (two.take(e) || spent.has(e.pointerId)) return
    const held = holds.get(e.pointerId)
    const up = e.type === "pointerup"
    holds.delete(e.pointerId)
    if (held !== undefined && !up) return void spent.add(e.pointerId)
    if (held !== undefined) send(held.down)
    point(e, up ? "Up" : "Cancel")
  }
  // A pointer off the box: the mouse's point forgotten, and the hover let go where nothing is pressed.
  const gone = (pointer: number, e: Event) => {
    if (mouse?.pointer === pointer) mouse = undefined
    if (spent.delete(pointer)) return
    if (active.size === 0) send(Gesture.Cancel({ x: 0, y: 0, pointer, t: timesOf(clock)(e) }))
  }
  const leave = (e: PointerEvent) => gone(e.pointerId, e)
  // An end the box never heard, the press's capture refused and the pointer let go off the box: the press ended as the
  // box's end would, and the pointer neither steady nor spent, as no leave may follow.
  const away = (e: PointerEvent) => {
    if (e.target instanceof Node && node.contains(e.target)) return
    if (active.has(e.pointerId)) end(e)
    steady.delete(e.pointerId)
    spent.delete(e.pointerId)
  }
  let width = -1
  let lastSizes: Readonly<Record<string, Board.Size>> = {}
  const observer = typeof ResizeObserver === "undefined"
    ? undefined
    : new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0)
      const sizes: Record<string, Board.Size> = {}
      for (const copy of node.querySelectorAll<HTMLElement>("[data-measure]")) {
        const r = copy.getBoundingClientRect()
        const key = copy.dataset["measure"] ?? ""
        if (key !== "") sizes[key] = { width: r.width, height: r.height }
      }
      if (w > 0 && (w !== width || !sameSizes(sizes, lastSizes))) {
        width = w
        lastSizes = sizes
        send(Gesture.Measured({ width: w, sizes }))
      }
    })
  observer?.observe(node)
  const listening = new AbortController()
  const { signal } = listening
  signal.addEventListener("abort", () => observer?.disconnect())
  const on = [
    ["pointerdown", down],
    ["pointermove", move],
    ["pointerup", end],
    ["pointercancel", end],
    ["lostpointercapture", end],
    ["pointerleave", leave],
    ["pointerover", track]
  ] as const
  for (const [name, f] of on) node.addEventListener(name, f, { signal })
  // A press whose box the page takes out of the document loses its capture there: the browser fires the
  // lostpointercapture at the document, which the box no longer reaches (Chrome 151, REMOVED_HELD). One that comes up
  // from the box is ended already by then.
  node.ownerDocument.addEventListener("lostpointercapture", end, { signal })
  node.ownerDocument.addEventListener("pointerup", away, { signal })
  node.ownerDocument.addEventListener("pointercancel", away, { signal })
  node.addEventListener("wheel", (e) => (wheeled(e), two.wheel(e)), { passive: false, signal })
  // The page scrolled under a still mouse, which fires no move: the mouse's last point again, read against where the
  // box is now. Heard as it comes down to whatever scrolled, the page or a box the board is in, and no other. Chrome
  // fires the box's `pointerleave` or `pointerover` before it (m2's `ui-events.md`); where no leave came and the box
  // has left the mouse, the scroll is its leave, but under a press, whose capture keeps it on the box.
  const scrolled = (e: Event) => {
    if (mouse === undefined || !(e.target instanceof Node && e.target.contains(node))) return
    const { cx, cy, pointer } = mouse
    const r = node.getBoundingClientRect()
    const on = cx >= r.left && cx < r.right && cy >= r.top && cy < r.bottom
    if (on || active.has(pointer)) send(Gesture.Move({ ...at(cx, cy), pointer, t: timesOf(clock)(e) }))
    else gone(pointer, e)
  }
  node.ownerDocument.addEventListener("scroll", scrolled, { capture: true, passive: true, signal })
  return () => listening.abort()
}

/**
 * The camera's gestures: the wheels the board takes (`takes`, by `behavior` now); two fingers' pinch, a second finger
 * ending the first's press (`joined`, given the first's pointer and the second's press), a third and on ignored. A
 * mouse or a pen is never a pinch's: their events are not its.
 */
const pinchOf = (
  at: (cx: number, cy: number) => Scene.Point,
  send: (g: Gesture) => void,
  node: HTMLElement,
  behavior: () => WheelBehavior,
  joined: (first: number, e: PointerEvent) => void
) => {
  const points = new Map<number, { x: number; y: number }>()
  let pinch: number | undefined
  const spread = () => {
    const [a, b] = [...points.values()]
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined
  }
  const isEnd = (t: string) => t === "pointerup" || t === "pointercancel" || t === "lostpointercapture"
  const onDown = (e: PointerEvent): boolean => {
    if (points.size >= 2) return true
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (points.size !== 2) return false
    for (const id of points.keys()) {
      if (id !== e.pointerId) joined(id, e)
    }
    pinch = spread()?.d ?? 0
    return true
  }
  /** Whether a pinch takes the pointer's event: a finger's only. */
  const take = (e: PointerEvent): boolean => {
    if (e.pointerType !== "touch") return false
    const was = pinch !== undefined
    if (isEnd(e.type)) {
      if (points.delete(e.pointerId) && points.size < 2) pinch = undefined
      return was
    }
    if (e.type === "pointerdown") return onDown(e)
    if (!points.has(e.pointerId)) return was
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const s = e.type === "pointermove" && pinch !== undefined ? spread() : undefined
    if (s === undefined || pinch === undefined) return was
    const scale = pinch > 0 && s.d > 0 ? s.d / pinch : 0
    if (Number.isFinite(scale) && scale > 0) send(Gesture.Pinch({ scale, ...at(s.x, s.y) }))
    pinch = s.d
    return true
  }
  const wheel = (e: WheelEvent) => {
    if (!takes(behavior(), e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    const { deltaX, deltaY } = pxOf(e, node)
    if (Number.isFinite(deltaX) && Number.isFinite(deltaY)) {
      send(Gesture.Wheel({ deltaX, deltaY, ctrl: e.ctrlKey, meta: e.metaKey, ...at(e.clientX, e.clientY) }))
    }
  }
  return { take, wheel }
}

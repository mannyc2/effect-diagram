/**
 * The live board's gestures, in one mount on its box: the pointer in drawing units, captured for a press; the box's
 * width and the measured copies of the page's cards; with a zoom, Control or Command with the wheel, and two fingers.
 */
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { Mount } from "effect/ui"
import type * as Board from "../../Board.ts"
import type * as Scene from "../../Scene.ts"
import { LiveMessage } from "./messages.ts"

/**
 * The pointer on the board's box in drawing units, captured for a press; the box's width and the measured copies of
 * the page's cards; with a zoom, Control or Command with the wheel, and two fingers. Distinct mount names avoid
 * Effect UI `Mount.makeStream` collisions when toggling `zoom`.
 */
const gestures = (name: string, pinch?: typeof pinchOf) =>
  Mount.makeStream(name, {}, (node: unknown) =>
    Stream.callback<LiveMessage>((queue) => {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      return Effect.acquireRelease(
        Effect.sync(() => listen(node, (m) => Queue.offerUnsafe(queue, m), pinch)),
        (stop) => Effect.sync(stop)
      )
    }))
/**
 * The board's gestures: the pointer, and the box's size and its cards' measured copies.
 * @stability experimental
 */
export const Gestures = /*#__PURE__*/ gestures("BoardGestures")

const sameSizes = (a: Readonly<Record<string, Board.Size>>, b: Readonly<Record<string, Board.Size>>): boolean => {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => a[k]?.width === b[k]?.width && a[k]?.height === b[k]?.height)
}

const listen = (node: HTMLElement, send: (m: LiveMessage) => void, pinch: typeof pinchOf | undefined) => {
  // The viewBox drawn into the shown form's box with `xMidYMid meet`: one scale, centred. A hidden form is 0 wide.
  const at = (cx: number, cy: number) => {
    const svg = [...node.querySelectorAll<SVGSVGElement>("svg.ed-root")].find((s) => s.clientWidth > 0)
    if (svg === undefined) return { x: cx, y: cy }
    const [r, v] = [svg.getBoundingClientRect(), svg.viewBox.baseVal]
    if (r.width <= 0 || r.height <= 0 || v.width <= 0 || v.height <= 0) return { x: 0, y: 0 }
    const k = Math.max(v.width / r.width, v.height / r.height)
    if (!Number.isFinite(k) || k <= 0) return { x: 0, y: 0 }
    return { x: (cx - r.left - (r.width - v.width / k) / 2) * k, y: (cy - r.top - (r.height - v.height / k) / 2) * k }
  }
  const point = (e: PointerEvent, phase: "Down" | "Move" | "Up" | "Cancel") =>
    send(LiveMessage.Pointed({ phase, ...at(e.clientX, e.clientY), pointer: e.pointerId }))
  const two = pinch?.(at, send)
  const active = new Set<number>()
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    try {
      node.setPointerCapture?.(e.pointerId)
    } catch {
      // Synthetic or unattached pointer events may reject capture.
    }
    active.add(e.pointerId)
    if (two?.take(e) === true) return
    point(e, "Down")
  }
  const move = (e: PointerEvent) => two?.take(e) === true || point(e, "Move")
  const end = (e: PointerEvent) => {
    active.delete(e.pointerId)
    if (two?.take(e) === true) return
    point(e, e.type === "pointerup" ? "Up" : "Cancel")
  }
  const leave = (e: PointerEvent) => {
    if (active.size === 0) send(LiveMessage.Pointed({ phase: "Cancel", x: 0, y: 0, pointer: e.pointerId }))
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
        send(LiveMessage.Resized({ width: w, sizes }))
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
    ["pointerleave", leave]
  ] as const
  for (const [name, f] of on) node.addEventListener(name, f, { signal })
  if (two !== undefined) node.addEventListener("wheel", two.wheel, { passive: false, signal })
  return () => listening.abort()
}

/** A zoom's gestures: Control or Command with the wheel; a second finger cancels the first's press; 3rd+ ignored. */
const pinchOf = (at: (cx: number, cy: number) => Scene.Point, send: (m: LiveMessage) => void) => {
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
      if (id !== e.pointerId) send(LiveMessage.Pointed({ phase: "Cancel", x: 0, y: 0, pointer: id }))
    }
    pinch = spread()?.d ?? 0
    return true
  }
  /** Whether a pinch takes the pointer's event. */
  const take = (e: PointerEvent): boolean => {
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
    const by = pinch > 0 && s.d > 0 ? s.d / pinch : 0
    if (Number.isFinite(by) && by > 0) send(LiveMessage.Zoomed({ by, ...at(s.x, s.y) }))
    pinch = s.d
    return true
  }
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const by = Math.exp(-e.deltaY / 200)
    if (Number.isFinite(by) && by > 0) send(LiveMessage.Zoomed({ by, ...at(e.clientX, e.clientY) }))
  }
  return { take, wheel }
}

/**
 * The board's gestures with a zoom's: Control or Command with the wheel, and a pinch.
 * @stability experimental
 */
export const Zooming = /*#__PURE__*/ gestures("BoardZoomGestures", pinchOf)

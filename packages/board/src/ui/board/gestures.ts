/**
 * The board's input, in one mount on its box, given to the board as it comes: the keys, and Control or Command with a
 * key for the plugin that takes it; the pointer in the view's px (the drawing's viewBox), captured for a press, each at
 * its event's time, and a move with the points the browser merged into it (`getCoalescedEvents`), each at its own; the
 * box's width and the measured copies of the page's cards; the wheels the board takes, and two fingers. An event's time
 * is on the Effect `Clock`: the Clock's now as the mount hears it, less the event's age on the page's clock
 * (`performance.now() - timeStamp`), so a sample the board is given late keeps it.
 * Which wheels are the board's follows the page's `wheelBehavior` (`ViewAdapter.wheelBehavior`): every wheel where it
 * is "zoom" or "pan", none where it is "none", and where it is not given only Control or Command with the wheel (a
 * trackpad's pinch comes so), so an embedded board never takes the page's scroll.
 * A wheel the board takes has its default prevented; any other is the page's, and scrolls. A pointer on a plugin's
 * own part (`data-ed-own`, a minimap) is the plugin's. A touch's press waits till it is known (spec 04 §3.3): sent at
 * the touch's release, or at a move the page can't take (the touch landed under `touch-action: none`, as the view draws
 * a part that moves), as it was heard, at its own point and time; where the page takes the touch (its
 * `pointercancel`) or a second finger lands first, nothing of the touch is sent. A mouse's or a pen's press goes at
 * once. A pinch is two fingers: a mouse or a pen is never a pinch's, and a finger that lands while a mouse or a pen
 * holds a press is ignored, nothing of it sent, so the press or its drag carries on (spec 04 §3.3). The page's scroll
 * under a still mouse, which fires no move, sends the mouse's last point on the screen again as its move, read against
 * where the box is now, so the board's hover follows the mouse (spec 04 §3.3).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { Mount } from "effect/ui"
import type * as Board from "../../Board.ts"
import { isInput } from "../../internal/stage/stageTypes.ts"
import { BoardViewMessage, BoardViewProps } from "./definition.ts"
import type { Viewed } from "./seen.ts"

/** The keys the board takes on its box: the walk, the pick and the drop, and the camera's. Tab stays the page's. */
const KEYS = [
  "Space",
  "Enter",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "+",
  "=",
  "-",
  "0"
] as const

/** The phase of a pointer's sample. */
type Phase = "Down" | "Move" | "Up" | "Cancel"

/**
 * What a board's view tells its board: an input (a pointer's sample numbered in the view's order as it is told), its
 * box's size with the sizes its cards' hidden copies measured at, and Control or Command with a key, which says whether
 * a plugin takes it and so runs.
 * @stability unstable
 */
export interface Told {
  readonly input: (input: Board.Input) => void
  readonly measured: (width: number, sizes: Readonly<Record<string, Board.Size>>) => void
  readonly chord: (key: string) => boolean
}

/** An input or a chord that dies fails alone: the view goes on with the next. */
const alone = /*#__PURE__*/ Effect.catchDefect((defect) =>
  Effect.logError("What a board's view told its board died: the view goes on with the next", defect)
)

/**
 * A view's telling, for the scope's life, by the view's props as they are now: each input and size goes to the board's
 * adapter in the order told. A size is begun in its place and not waited for: its layout may take long, and the board
 * drops a stale one for the newest itself. A chord runs the first plugin's that takes it, in place of the last one's
 * run, and gives its words to `say`. As the scope ends, each pointer left pressed is cancelled through the adapter that
 * took it, as the pointer's own cancel would, so a page that drops the view mid-drag leaves its board holding nothing
 * (UNMOUNT_HELD).
 * @stability experimental
 */
export const telling = (
  props: () => typeof BoardViewProps.Type,
  say: (words: string) => void
): Effect.Effect<Told, never, Scope.Scope> =>
  Effect.gen(function*() {
    let seq = 0
    // Each pointer pressed, by the adapter its press went to: held from before the board takes the press till it has
    // taken the release, so none the board may hold is missed.
    const pressed = new Map<number, Viewed>()
    yield* Effect.addFinalizer(() =>
      Effect.flatMap(Clock.currentTimeMillis, (t) =>
        Effect.forEach(
          pressed,
          ([pointer, adapter]) =>
            adapter.dispatch({ _tag: "Cancel", sample: Drag.sample({ x: 0, y: 0 }, ++seq, t), pointer }),
          { concurrency: 1, discard: true }
        ))
    )
    const scope = yield* Effect.scope
    const work = yield* Queue.unbounded<Effect.Effect<void>>()
    yield* Effect.forkScoped(Effect.forever(alone(Effect.flatten(Queue.take(work)))))
    const runChord = yield* FiberHandle.makeRuntime<never>()
    return {
      input: (input) => {
        const { adapter } = props()
        const told = "sample" in input ? { ...input, sample: { ...input.sample, seq: ++seq } } : input
        Queue.offerUnsafe(
          work,
          Effect.gen(function*() {
            if (isInput("Down")(told)) pressed.set(told.pointer, adapter)
            yield* adapter.dispatch(told)
            if (isInput("Up")(told) || isInput("Cancel")(told)) pressed.delete(told.pointer)
          })
        )
      },
      measured: (width, sizes) => {
        const sized = props().adapter.resize(width, Record.isEmptyRecord(sizes) ? undefined : sizes)
        Queue.offerUnsafe(work, Effect.asVoid(Effect.forkIn(alone(sized), scope, { startImmediately: true })))
      },
      chord: (key) => {
        const { plugins, scheme } = props()
        const taken = Array.findFirst(plugins, (p) => Option.fromUndefinedOr(p.chord?.(key, scheme)))
        if (Option.isSome(taken)) runChord(alone(Effect.map(taken.value, say)))
        return Option.isSome(taken)
      }
    }
  })

/**
 * Whether the board takes a key pressed on its box, which is then told: one of its own, or Control or Command with one a
 * plugin takes, as the key's letter (Shift and Alt left to the browser).
 * @stability unstable
 */
export const takesKey = (
  told: Told,
  e: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey">
): boolean => {
  if (e.ctrlKey || e.metaKey) return !e.shiftKey && !e.altKey && told.chord(String.toLowerCase(e.key))
  const key = Array.findFirst(KEYS, (k) => k === (e.key === " " ? "Space" : e.key))
  if (Option.isSome(key)) told.input({ _tag: "Key", key: key.value, shift: e.shiftKey })
  return Option.isSome(key)
}

/**
 * The board's input, on its box: what the box hears goes to the board's adapter (`telling`), by the view's props as they
 * change, and it reports a chord's words, which the live region says.
 * @stability experimental
 */
export const TakeInput = /*#__PURE__*/ Mount.makeStream(
  "TakeInput",
  { args: BoardViewProps },
  (node: unknown, args, changes) =>
    Stream.callback<BoardViewMessage>(Effect.fnUntraced(function*(queue) {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) return
      let props = args
      const told = yield* telling(() => props, (words) => Queue.offerUnsafe(queue, BoardViewMessage.Said({ words })))
      yield* Effect.forkScoped(Stream.runForEach(changes, (now) => Effect.sync(() => (props = now))))
      const clock = yield* Clock.Clock
      yield* Effect.acquireRelease(
        Effect.sync(() => listen(node, () => props.adapter.wheelBehavior, told, clock)),
        (stop) => Effect.sync(stop)
      )
    }))
)

/** What a wheel does on the board as the page gave it (`ViewAdapter.wheelBehavior`), `undefined` where it gave none. */
type WheelBehavior = Viewed["wheelBehavior"]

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
  readonly down: Board.Input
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

const listen = (node: HTMLElement, behavior: () => WheelBehavior, told: Told, clock: Clock.Clock) => {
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
    return Array.map(before, (c) => ({ at: at(c.clientX, c.clientY), t: timeOf(c) }))
  }
  // A pointer's input at a point of the view, its sample's place in the order given as it is told.
  const sampled = (_tag: Phase, pointer: number, at: Scene.Point, t: number): Board.Input => (
    { _tag, pointer, sample: Drag.sample(at, 0, t) }
  )
  const inputOf = (e: PointerEvent, _tag: Phase): Board.Input => {
    const timeOf = timesOf(clock)
    const own = Drag.sample(at(e.clientX, e.clientY), 0, timeOf(e))
    const merged = _tag === "Move" ? coalesced(e, timeOf) : []
    return { _tag, pointer: e.pointerId, sample: merged.length > 0 ? { ...own, coalesced: merged } : own }
  }
  const point = (e: PointerEvent, phase: Phase) => told.input(inputOf(e, phase))
  // A pointer's end where it is on no point of the box, at the event's time.
  const cancel = (pointer: number, e: Event) =>
    told.input(sampled("Cancel", pointer, { x: 0, y: 0 }, timesOf(clock)(e)))
  // A touch's press, held till it is known. The pointers the board gets nothing more of (`spent`) till they leave the
  // box, as a finger does as it lifts, or press again: a touch whose press went unsent, and the pinch's fingers.
  const holds = new Map<number, Held>()
  const spent = new Set<number>()
  // A second finger lands: the first's press goes, unsent where it is held, else cancelled at the second's time.
  const joined = (first: number, e: PointerEvent) => {
    if (!holds.delete(first)) cancel(first, e)
    spent.add(first)
  }
  const two = pinchOf(at, told.input, node, behavior, joined)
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
    holds.set(e.pointerId, { down: inputOf(e, "Down"), pageMay: pageMayTake(e.target) })
  }
  // A touch held where the page may take it moves for the page; where it can't, its first move sends its press.
  const move = (e: PointerEvent) => {
    track(e)
    if (owned(e) || two.take(e) || spent.has(e.pointerId)) return
    const held = holds.get(e.pointerId)
    if (held?.pageMay === true) return
    if (held !== undefined) told.input(held.down)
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
    if (held !== undefined) told.input(held.down)
    point(e, up ? "Up" : "Cancel")
  }
  // A pointer off the box: the mouse's point forgotten, and the hover let go where nothing is pressed.
  const gone = (pointer: number, e: Event) => {
    if (mouse?.pointer === pointer) mouse = undefined
    if (spent.delete(pointer)) return
    if (active.size === 0) cancel(pointer, e)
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
        told.measured(w, sizes)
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
  // Enter on a link in the drawing is the link's.
  node.addEventListener("keydown", (e) => {
    const linked = e.key === "Enter" && !e.ctrlKey && !e.metaKey && document.activeElement?.closest("a[href]") != null
    if (!linked && takesKey(told, e)) e.preventDefault()
  }, { signal })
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
    if (on || active.has(pointer)) told.input(sampled("Move", pointer, at(cx, cy), timesOf(clock)(e)))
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
  send: (input: Board.Input) => void,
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
    if (Number.isFinite(scale) && scale > 0) send({ _tag: "Pinch", at: at(s.x, s.y), scale })
    pinch = s.d
    return true
  }
  const wheel = (e: WheelEvent) => {
    if (!takes(behavior(), e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    const { deltaX, deltaY } = pxOf(e, node)
    if (Number.isFinite(deltaX) && Number.isFinite(deltaY)) {
      // Command apart from Control, as `meta`, given only where it is held.
      const meta = e.metaKey ? { meta: true } : {}
      send({ _tag: "Wheel", at: at(e.clientX, e.clientY), deltaX, deltaY, ctrl: e.ctrlKey, ...meta })
    }
  }
  return { take, wheel }
}

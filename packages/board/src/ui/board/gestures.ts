/**
 * The board's input, in one mount on its box, given to the board as it comes: the keys, and Control or Command with a
 * key for the plugin that takes it; the pointer in the view's px (the drawing's viewBox), captured for a press, each at
 * its event's time, and a move with the points the browser merged into it (`getCoalescedEvents`), each at its own; the
 * box's width and the measured copies of the page's cards; the wheels the board takes, and two fingers. An event's time
 * is on the Effect `Clock`: the Clock's now as the mount hears it, less the event's age on the page's clock
 * (`performance.now() - timeStamp`), so a sample the board is given late keeps it.
 * A key is the board's where nothing in the box has a handler for it (`claimKey`), and never where it goes into a field.
 * Which wheels are the board's follows the page's `wheelBehavior` (`ViewAdapter.wheelBehavior`): every wheel where it
 * is "zoom" or "pan", none where it is "none", and where it is not given only Control or Command with the wheel (a
 * trackpad's pinch comes so), so an embedded board never takes the page's scroll.
 * A wheel the board takes has its default prevented; any other is the page's, and scrolls. A pointer on a plugin's
 * own part (`data-ed-own`, a minimap) is the plugin's. What a press, a finger's wait and a pinch tell the board is
 * `presses.ts`. The page's scroll under a still mouse, which fires no move, sends the mouse's last point on the screen
 * again as its move, read against where the box is now, so the board's hover follows the mouse (spec 04 §3.3).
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
import * as Presses from "./presses.ts"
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

/** The board the key on its way through the page is for, until its box has heard it. */
const claimed = /*#__PURE__*/ new WeakSet<Viewed>()

/**
 * The handler of a key on the box of `adapter`'s board, which sends nothing and says that the key is that board's.
 * Effect UI gives a key to the innermost element with a handler for it, before the box's listeners hear it: so a
 * plugin's part with a handler keeps its keys, and a page's handler around the board hears none.
 * @stability unstable
 */
export const claimKey = (adapter: Viewed): undefined => {
  claimed.add(adapter)
  return undefined
}

/** Whether a key pressed on `target` goes into it: a field, or a text that can be edited. */
const isField = (target: EventTarget | undefined): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))

/** Whether a key presses what has the focus: Enter a link or a button, Space a button. */
const pressesFocused = (e: KeyboardEvent): boolean => {
  if (e.ctrlKey || e.metaKey || (e.key !== "Enter" && e.key !== " ")) return false
  return document.activeElement?.closest(e.key === " " ? "button, summary" : "a[href], button, summary") != null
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
        Effect.sync(() => listen(node, () => props.adapter, told, clock)),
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

/** Tells the box's width and its cards' hidden copies' sizes, now and as any of them changes, till `signal` aborts. */
const measure = (node: HTMLElement, told: Told["measured"], signal: AbortSignal): void => {
  if (typeof ResizeObserver === "undefined") return
  let last: { readonly width: number; readonly sizes: Readonly<Record<string, Board.Size>> } = { width: -1, sizes: {} }
  const observer = new ResizeObserver((entries) => {
    const width = Math.round(entries[0]?.contentRect.width ?? 0)
    const copies = Array.filter(node.querySelectorAll<HTMLElement>("[data-measure]"), (c) => !!c.dataset["measure"])
    const sizes = Record.fromIterableWith(copies, (copy) => {
      const { height, width } = copy.getBoundingClientRect()
      return [copy.dataset["measure"] ?? "", { width, height }]
    })
    if (width <= 0 || (width === last.width && sameSizes(sizes, last.sizes))) return
    last = { width, sizes }
    told(width, sizes)
  })
  observer.observe(node)
  signal.addEventListener("abort", () => observer.disconnect())
}

/** Where a pointer's or a wheel's event is on the screen. */
const screenOf = (e: MouseEvent): Scene.Point => ({ x: e.clientX, y: e.clientY })

/**
 * A point of the screen in the shown form's viewBox (a hidden form is 0 wide); the drawing's is the first. A box with
 * no form shown reads it from its own top left, where it is now.
 */
const viewOf = (node: HTMLElement) => ({ x, y }: Scene.Point): Scene.Point =>
  Option.match(Array.findFirst(node.querySelectorAll<SVGSVGElement>("svg.ed-root"), (s) => s.clientWidth > 0), {
    onNone: () => {
      const box = node.getBoundingClientRect()
      return { x: x - box.left, y: y - box.top }
    },
    onSome: (svg) => inViewBox(svg, x, y)
  })

/**
 * A pointer's event as `presses.ts` hears it: its sample at its own point and time, a move's with the points the
 * browser merged into it, those `getCoalescedEvents` lists before the event's own, which it lists last.
 */
const pointed = (e: PointerEvent, view: (screen: Scene.Point) => Scene.Point, clock: Clock.Clock): Presses.Pointed => ({
  pointer: e.pointerId,
  at: screenOf(e),
  finger: e.pointerType === "touch" ? screenOf(e) : undefined,
  owned: owned(e),
  pageMay: () => pageMayTake(e.target),
  sample: () => {
    const timeOf = timesOf(clock)
    const read = (c: PointerEvent) => ({ at: view(screenOf(c)), t: timeOf(c) })
    const { at, t } = read(e)
    const listed = e.type === "pointermove" ? e.getCoalescedEvents?.() ?? [] : []
    const coalesced = Array.map(Array.filter(listed, (c) => c.timeStamp < e.timeStamp), read)
    return { ...Drag.sample(at, 0, t), ...(coalesced.length > 0 && { coalesced }) }
  }
})

/**
 * The box's events, till the stop it answers: each pointer's read into what `presses.ts` hears, whose answer is told;
 * the wheels the board takes (`takes`, by `behavior` now); the keys; and the box's sizes.
 */
const listen = (node: HTMLElement, adapter: () => Viewed, told: Told, clock: Clock.Clock) => {
  const page = node.ownerDocument
  const listening = new AbortController()
  const { signal } = listening
  measure(node, told.measured, signal)
  const view = viewOf(node)
  let presses = Presses.none
  const hear = (heard: Presses.Heard) => {
    const [next, inputs] = Presses.step(presses, heard, view)
    presses = next
    Array.forEach(inputs, (input) => told.input(input))
  }
  const hears = (_tag: Presses.Heard["_tag"]) => (e: PointerEvent) => hear({ _tag, ...pointed(e, view, clock) })
  // A press of another button than the first is none of the board's.
  const down = (e: PointerEvent) => {
    hears(e.button === 0 ? "Down" : "Over")(e)
    try {
      if (Presses.isDown(presses, e.pointerId)) node.setPointerCapture?.(e.pointerId)
    } catch {
      // Synthetic or unattached pointer events may reject capture.
    }
  }
  const on = [
    ["pointerdown", down],
    ["pointermove", hears("Move")],
    ["pointerup", hears("Up")],
    ["pointercancel", hears("Cancel")],
    ["lostpointercapture", hears("Lost")],
    ["pointerleave", hears("Leave")],
    ["pointerover", hears("Over")]
  ] as const
  for (const [name, f] of on) node.addEventListener(name, f, { signal })
  // An end the box never heard, the press's capture refused and the pointer let go off the box: the press ended as the
  // box's end would, and the pointer forgotten, as no leave may follow.
  const away = (_tag: "Up" | "Cancel") => (e: PointerEvent) => {
    if (e.target instanceof Node && node.contains(e.target)) return
    if (Presses.isDown(presses, e.pointerId)) hears(_tag)(e)
    presses = Presses.free(presses, e.pointerId)
  }
  page.addEventListener("pointerup", away("Up"), { signal })
  page.addEventListener("pointercancel", away("Cancel"), { signal })
  // A press whose box the page takes out of the document loses its capture there: the browser fires the
  // lostpointercapture at the document, which the box no longer reaches (Chrome 151, REMOVED_HELD). One that comes up
  // from the box is ended already by then.
  page.addEventListener("lostpointercapture", hears("Lost"), { signal })
  // The page scrolled under a still mouse, which fires no move: the mouse's last point again, read against where the
  // box is now. Heard as it comes down to whatever scrolled, the page or a box the board is in, and no other. Chrome
  // fires the box's `pointerleave` or `pointerover` before it; where no leave came and the box has left the mouse, the
  // scroll is its leave, but under a press, whose capture keeps it on the box.
  const scrolled = (e: Event) => {
    const { mouse } = presses
    if (mouse === undefined || !(e.target instanceof Node && e.target.contains(node))) return
    const { at, pointer } = mouse
    const box = node.getBoundingClientRect()
    const on = at.x >= box.left && at.x < box.right && at.y >= box.top && at.y < box.bottom
    hear({
      _tag: on || Presses.isDown(presses, pointer) ? "Move" : "Leave",
      ...mouse,
      finger: undefined,
      owned: false,
      pageMay: () => false,
      sample: () => Drag.sample(view(at), 0, timesOf(clock)(e))
    })
  }
  page.addEventListener("scroll", scrolled, { capture: true, passive: true, signal })
  const wheel = (e: WheelEvent) => {
    // A wheel is the mouse's, which Chrome numbers 1.
    const at = screenOf(e)
    presses = { ...presses, mouse: owned(e) ? undefined : { pointer: presses.mouse?.pointer ?? 1, at } }
    if (!takes(adapter().wheelBehavior, e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    const { deltaX, deltaY } = pxOf(e, node)
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return
    // Command apart from Control, as `meta`, given only where it is held.
    const meta = e.metaKey ? { meta: true } : {}
    told.input({ _tag: "Wheel", at: view(at), deltaX, deltaY, ctrl: e.ctrlKey, ...meta })
  }
  node.addEventListener("wheel", wheel, { passive: false, signal })
  // A key enters the page as no board's, then is claimed or not, and its box hears it on its way up.
  page.addEventListener("keydown", () => claimed.delete(adapter()), { capture: true, signal })
  node.addEventListener("keydown", (e) => {
    const own = claimed.delete(adapter()) && !isField(e.composedPath()[0])
    if (own && !pressesFocused(e) && takesKey(told, e)) e.preventDefault()
  }, { signal })
  return () => listening.abort()
}

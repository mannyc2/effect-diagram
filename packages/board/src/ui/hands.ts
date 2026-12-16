/**
 * A browser's hands for `TestBoard`, where the test has a DOM (happy-dom's, a browser's): the view's gesture mount
 * (`TrackGestures`, with the args the view gave it) runs on a box of the hands' own, and each hand fires there the
 * pointer and wheel events Chrome fires for it, in Chrome's order, so the board gets what the mount makes of them and
 * nothing else. Recorded in headless Chrome 151 (m2's `ui-events.md`): a mouse goes to a point, to hover there or
 * before it presses there, in a move with no button held (`buttons` 0, `button` -1), a `pointerover` before it where it
 * comes onto the box; a press captures its pointer,
 * which shows at the next pointer event (`gotpointercapture`); each move while pressed holds the main button (`buttons`
 * 1, `button` -1), and lists the points the browser merged into it and then its own (`getCoalescedEvents`), each
 * stamped when it happened (`timeStamp`, on the page's clock); the release is a `pointerup` and at once a
 * `lostpointercapture`, and a `click` where nothing moved between. Control with a wheel is a `wheel` with `ctrlKey`,
 * Command with it one with `metaKey`, and a wheel with no key held, a mouse's or a trackpad's two fingers, one with
 * neither, its deltas across and down as given (`deltaX`, `deltaY`). A finger is a touch with its own pointer (the
 * first primary), its press fired at what the view drew under it (`drawnAt`), which says whether the page may take the
 * touch for its scroll (nothing there drawn with `touch-action:none`, as a part that moves is): its capture shows at
 * its first move, or at its lift; where the page may take it, the page's scroll does at its first move, and Chrome
 * fires a `pointercancel` at the page's (0, 0), the capture lost, and the finger off the screen, and nothing more of
 * it. Two fingers both press, then each move is one finger's at a time, and each lift is a `pointerup`, a
 * `lostpointercapture`, and the `pointerout` and `pointerleave` a finger fires as it leaves the screen. The box is
 * the view's size on the screen (its `getBoundingClientRect`), at the screen's (0, 0) till the page scrolls. The
 * page's scroll under a still mouse moves the box on the screen as far up and left as the page scrolled, and every
 * event after shows its point of the view so moved (`clientX`, `clientY`): Chrome fires `scroll` at the document, and
 * no move. Before the `scroll`, where the box has left the mouse, Chrome fires the box's `pointerout` and
 * `pointerleave`, and where the box has come under it, a `pointerover`; none while the mouse holds a press, which its
 * capture keeps on the box. Chrome fires more around these that the mount does not hear (a finger's `pointerover`, the
 * mouse's as it crosses what the view drew, the compatibility mouse and touch events, the box's focus on a press, with
 * no focus ring), and the hands leave them out.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Mount } from "effect/ui"
import { type Gesture, TrackGestures } from "./board/gestures.ts"

/**
 * The gesture mount's args as the view issues them on its box: the board's `wheelBehavior`.
 * @stability unstable
 */
export interface GestureArgs {
  readonly wheelBehavior: "zoom" | "pan" | "none" | undefined
}

/**
 * An issued gesture mount's args, read as the mount reads them: a `wheelBehavior` it does not know is none given.
 * @stability unstable
 */
export const argsOf = (args: unknown): GestureArgs => {
  const given = typeof args === "object" && args !== null && "wheelBehavior" in args ? args.wheelBehavior : undefined
  return { wheelBehavior: given === "zoom" || given === "pan" || given === "none" ? given : undefined }
}

/**
 * Whether the test has a DOM whose events a gesture mount hears: happy-dom's, or a browser's.
 * @stability unstable
 */
export const hasDom = (): boolean =>
  typeof document !== "undefined" && typeof PointerEvent === "function" && typeof WheelEvent === "function"

/** A pointer as Chrome numbers and types it. */
interface Pointer {
  readonly id: number
  readonly type: "mouse" | "touch"
  readonly primary: boolean
}

/**
 * A pointer's event as Chrome fires it, `button` and `buttons` as given, and the events merged into it where given
 * (`getCoalescedEvents`): a leave does not bubble.
 */
const pointerEvent = (
  type: string,
  pointer: Pointer,
  at: Scene.Point,
  button: number,
  buttons: number,
  coalesced?: ReadonlyArray<PointerEvent>
): PointerEvent =>
  new PointerEvent(type, {
    clientX: at.x,
    clientY: at.y,
    pointerId: pointer.id,
    pointerType: pointer.type,
    isPrimary: pointer.primary,
    button,
    buttons,
    bubbles: type !== "pointerleave",
    cancelable: true,
    composed: true,
    ...(coalesced === undefined ? {} : { coalescedEvents: [...coalesced] })
  })

/** The mouse: the first pointer, and primary, but in a `click`, which Chrome fires as no primary pointer's. */
const mouse = (
  type: string,
  at: Scene.Point,
  button: number,
  buttons: number,
  coalesced?: ReadonlyArray<PointerEvent>
): PointerEvent =>
  pointerEvent(type, { id: 1, type: "mouse", primary: type !== "click" }, at, button, buttons, coalesced)

/**
 * A point the browser merged into a move, `before` ms before the move's own event: one its `getCoalescedEvents` lists.
 * @stability unstable
 */
export interface Merged {
  readonly at: Scene.Point
  readonly before: number
}

/** An event stamped as happening at `t` on the page's clock (`performance.now()`), as a browser stamps it. */
const stamped = <E extends Event>(e: E, t: number): E => Object.defineProperty(e, "timeStamp", { value: t })

/**
 * A move with the main button held as Chrome fires it: stamped now, it lists each point merged into it, stamped
 * `before` ms earlier, and then its own, stamped as it is (`getCoalescedEvents`).
 */
const pressedMove = (at: Scene.Point, merged: ReadonlyArray<Merged>): Event => {
  const now = performance.now()
  const moved = (to: Scene.Point, t: number) => stamped(mouse("pointermove", to, -1, 1), t)
  const coalesced = [...Array.map(merged, (m) => moved(m.at, now - m.before)), moved(at, now)]
  return stamped(mouse("pointermove", at, -1, 1, coalesced), now)
}

/** Two fingers, as Chrome numbers them after the mouse: the first primary. */
const FINGERS: readonly [Pointer, Pointer] = [
  { id: 2, type: "touch", primary: true },
  { id: 3, type: "touch", primary: false }
]

/** A pinch's fingers start this far apart, one above its point and one below, and spread in this many moves each. */
const PINCH_GAP = 100
const PINCH_STEPS = 4

/**
 * The key a wheel is turned with: Control, as a trackpad's pinch comes, or Command, as a Mac's mouse or two-finger
 * scroll does with it held.
 * @stability unstable
 */
export type WheelKey = "Control" | "Command"

/**
 * The wheel as Chrome fires it, `by` px across and down, with Control or Command held (`key`) or neither, a
 * `MouseEvent` carrying its point and keys: happy-dom's `WheelEvent` is a `UIEvent` that keeps only the deltas, so
 * where the point or a key is missing it is set on it.
 */
const wheelEvent = (at: Scene.Point, by: Scene.Point, key: WheelKey | undefined): Event => {
  const ctrlKey = key === "Control"
  const metaKey = key === "Command"
  const init = { clientX: at.x, clientY: at.y, deltaX: by.x, deltaY: by.y, deltaMode: 0, ctrlKey, metaKey }
  const e = new WheelEvent("wheel", { ...init, bubbles: true, cancelable: true, composed: true })
  const kept = e.ctrlKey === ctrlKey && e.metaKey === metaKey && e.clientX === at.x && e.clientY === at.y
  return kept ? e : Object.defineProperties(e, {
    clientX: { value: at.x, configurable: true },
    clientY: { value: at.y, configurable: true },
    ctrlKey: { value: ctrlKey },
    metaKey: { value: metaKey },
    shiftKey: { value: false },
    altKey: { value: false }
  })
}

/**
 * A mouse's hands: each fires its gesture's events, as Chrome fires them, at a point of the view.
 * @stability unstable
 */
export interface Hands {
  /** A press and a release where it pressed. */
  readonly press: (at: Scene.Point) => Effect.Effect<void>
  /** A press, the main button held. */
  readonly down: (at: Scene.Point) => Effect.Effect<void>
  /** A move with the main button held, the points the browser merged into it (`merged`) listed before its own. */
  readonly move: (at: Scene.Point, merged?: ReadonlyArray<Merged>) => Effect.Effect<void>
  /** The main button let go. */
  readonly up: (at: Scene.Point) => Effect.Effect<void>
  /** The mouse moves to a point with no button held, a hover: nothing where it is there already. */
  readonly hover: (at: Scene.Point) => Effect.Effect<void>
  /** Control with the wheel, or Command (`key`), `deltaY` px. */
  readonly wheel: (at: Scene.Point, deltaY: number, key?: WheelKey) => Effect.Effect<void>
  /** The wheel with no key held, `by` px across (`x`) and down (`y`): a mouse's wheel, or a trackpad's two fingers. */
  readonly scroll: (at: Scene.Point, by: Scene.Point) => Effect.Effect<void>
  /**
   * Two fingers spread `by` times about a point: pressed 100 px apart, the first above the point, then moved apart in
   * four moves each, the first finger and then the second, and lifted, the second first.
   */
  readonly pinch: (at: Scene.Point, by: number) => Effect.Effect<void>
  /** A finger lands at a point, its press fired at what the view drew there. */
  readonly touchDown: (at: Scene.Point) => Effect.Effect<void>
  /**
   * The finger moves, its capture shown first at its first move; where the page may take the touch, its scroll takes
   * it then, and Chrome cancels the pointer. Nothing once the page has taken it.
   */
  readonly touchMove: (at: Scene.Point) => Effect.Effect<void>
  /** The finger lifts, its capture shown first where it never moved; nothing once the page has taken it. */
  readonly touchUp: (at: Scene.Point) => Effect.Effect<void>
  /**
   * The page scrolls `by` px across (`x`) and down (`y`) under the still mouse: the box moves as far up and left on the
   * screen, and Chrome fires `scroll` at the document, after the box's `pointerout` and `pointerleave` where the box
   * has left the mouse, or a `pointerover` where it has come under it, the mouse holding no press. The mouse, where it
   * was on the screen, is over the view's point `by` further on.
   */
  readonly scrollPage: (by: Scene.Point) => Effect.Effect<void>
}

/** The finger on the screen, as Chrome follows it. */
interface Finger {
  /** Whether the page may take the touch for its scroll: it landed where nothing is drawn with `touch-action:none`. */
  readonly pageMay: boolean
  /** Whether its capture has shown (`gotpointercapture`), which it does at its first move or its lift. */
  captured: boolean
  /** Whether the page's scroll has taken it, which Chrome ends with a `pointercancel`. */
  taken: boolean
}

/**
 * An event as the hands fire it: at the box, or a finger's press at what the view drew where it lands (`landing`).
 */
type Fired = Event | { readonly landing: Scene.Point; readonly press: Event }

/**
 * The hands' box, for the scope's life: the view's gesture mount runs on it with the args `args` reads, followed as
 * they change, and what it reports goes to `forward`, on the test's scheduler, which `TestHost.settle` drains.
 * `drawnAt` is the style the view drew its topmost mark at a point with, as a browser hits the drawing there, or
 * `undefined` over nothing: a finger's press is fired at an element in the box so drawn. `viewport` is the view's size
 * now, in view px: the box's on the screen.
 * @stability unstable
 */
export const make = (
  forward: (gesture: Gesture) => void,
  args: () => GestureArgs,
  drawnAt: (at: Scene.Point) => string | undefined,
  viewport: () => Scene.Size
): Effect.Effect<Hands, never, Scope.Scope> =>
  Effect.gen(function*() {
    // In the document, as the view's box is, so what is drawn in it has a computed style (`touch-action`).
    const node = yield* Effect.acquireRelease(
      Effect.sync(() => document.body.appendChild(document.createElement("div"))),
      (box) => Effect.sync(() => box.remove())
    )
    const given = yield* SubscriptionRef.make(args())
    yield* Effect.forkScoped(
      Mount.run(TrackGestures, {
        node,
        args: args(),
        changes: SubscriptionRef.changes(given),
        send: (gesture) => Effect.sync(() => forward(gesture))
      }),
      { startImmediately: true }
    )
    let mouseAt: Scene.Point | undefined
    // How far the page has scrolled: the box as far up and left on the screen, so each event's point shows there.
    let scrolled: Scene.Point = { x: 0, y: 0 }
    // The box on the screen: the view's size now, as far up and left as the page has scrolled.
    Object.defineProperty(node, "getBoundingClientRect", {
      value: () => {
        const size = viewport()
        return new DOMRect(-scrolled.x, -scrolled.y, size.width, size.height)
      },
      configurable: true
    })
    // A view point's event at the screen's point: as far up and left as the page scrolled. Chrome cancels a touch the
    // page takes at the page's (0, 0), wherever it has scrolled.
    const onScreen = (e: Event): void => {
      if ((scrolled.x === 0 && scrolled.y === 0) || !(e instanceof MouseEvent) || e.type === "pointercancel") return
      Object.defineProperties(e, {
        clientX: { value: e.clientX - scrolled.x, configurable: true },
        clientY: { value: e.clientY - scrolled.y, configurable: true }
      })
      if (e instanceof PointerEvent) { for (const c of e.getCoalescedEvents()) onScreen(c) }
    }
    // The capture a press takes shows at the next pointer event; a release with no move between is a click. The mouse
    // holds its press (`holding`) from its press to its release.
    let capturing = false
    let still = false
    let holding = false
    // Whether a view point is on the box, as it is now.
    const onBox = (at: Scene.Point | undefined) => {
      const size = viewport()
      return at !== undefined && at.x >= 0 && at.x < size.width && at.y >= 0 && at.y < size.height
    }
    let finger: Finger | undefined
    // What a finger lands on: an element in the box, drawn as the view drew what is under it, there for its press.
    const landing = (at: Scene.Point) => {
      const under = document.createElement("span")
      const style = drawnAt(at)
      if (style !== undefined) under.setAttribute("style", style)
      node.append(under)
      return under
    }
    const fire = (events: ReadonlyArray<Fired>) =>
      Effect.andThen(
        SubscriptionRef.set(given, args()),
        Effect.sync(() => {
          for (const e of events) {
            onScreen(e instanceof Event ? e : e.press)
            if (e instanceof Event) node.dispatchEvent(e)
            else {
              const under = landing(e.landing)
              under.dispatchEvent(e.press)
              under.remove()
            }
          }
        })
      )
    // Whether the page may take a touch landing at a point for its scroll, as Chrome reads it: nothing drawn there with
    // `touch-action:none`.
    const pageMay = (at: Scene.Point) => {
      const under = landing(at)
      const may = getComputedStyle(under).getPropertyValue("touch-action") !== "none"
      under.remove()
      return may
    }
    // A finger's capture, shown with its first move or its lift.
    const fingerShown = (f: Finger, at: Scene.Point): ReadonlyArray<Event> => {
      const was = f.captured
      f.captured = true
      return was ? [] : [pointerEvent("gotpointercapture", FINGERS[0], at, -1, 1)]
    }
    const to = (at: Scene.Point): ReadonlyArray<Event> => {
      const moved = mouseAt === undefined || mouseAt.x !== at.x || mouseAt.y !== at.y
      const over = !onBox(mouseAt) && onBox(at) ? [mouse("pointerover", at, -1, 0)] : []
      mouseAt = at
      return moved ? [...over, mouse("pointermove", at, -1, 0)] : []
    }
    // What the box hears as the page's scroll moves it under the still mouse, from `was` to `now` of the view: its
    // `pointerout` and `pointerleave` where it has left the mouse, a `pointerover` where it has come under it; nothing
    // while the mouse holds a press, which its capture keeps on the box.
    const crossing = (was: Scene.Point, now: Scene.Point): ReadonlyArray<Event> => {
      if (holding || onBox(was) === onBox(now)) return []
      if (onBox(now)) return [mouse("pointerover", now, -1, 0)]
      return [mouse("pointerout", now, -1, 0), mouse("pointerleave", now, -1, 0)]
    }
    const shown = (at: Scene.Point): ReadonlyArray<Event> => {
      const was = capturing
      capturing = false
      return was ? [mouse("gotpointercapture", at, -1, 1)] : []
    }
    const pressed = (at: Scene.Point): ReadonlyArray<Event> => {
      const moved = to(at)
      capturing = true
      still = true
      holding = true
      return [...moved, mouse("pointerdown", at, 0, 1)]
    }
    const released = (at: Scene.Point): ReadonlyArray<Event> => {
      mouseAt = at
      holding = false
      const click = still ? [mouse("click", at, 0, 0)] : []
      still = false
      return [...shown(at), mouse("pointerup", at, 0, 0), mouse("lostpointercapture", at, 0, 0), ...click]
    }
    return {
      press: (at) => fire([...pressed(at), ...released(at)]),
      down: (at) => fire(pressed(at)),
      move: (at, merged = []) => {
        mouseAt = at
        still = false
        return fire([...shown(at), pressedMove(at, merged)])
      },
      up: (at) => fire(released(at)),
      hover: (at) => fire(to(at)),
      wheel: (at, deltaY, key = "Control") => fire([...to(at), wheelEvent(at, { x: 0, y: deltaY }, key)]),
      scroll: (at, by) => fire([...to(at), wheelEvent(at, by, undefined)]),
      pinch: (at, by) => fire(pinched(at, by)),
      touchDown: (at) =>
        Effect.suspend(() => {
          finger = { pageMay: pageMay(at), captured: false, taken: false }
          return fire([{ landing: at, press: pointerEvent("pointerdown", FINGERS[0], at, 0, 1) }])
        }),
      touchMove: (at) =>
        Effect.suspend(() => {
          const f = finger
          if (f === undefined || f.taken) return Effect.void
          // The page's scroll takes a touch it may take at its first move: Chrome cancels it at the page's (0, 0).
          f.taken = f.pageMay
          const taken = f.taken ? lifted(FINGERS[0], { x: 0, y: 0 }, "pointercancel") : []
          return fire([...fingerShown(f, at), pointerEvent("pointermove", FINGERS[0], at, -1, 1), ...taken])
        }),
      touchUp: (at) =>
        Effect.suspend(() => {
          const f = finger
          finger = undefined
          if (f === undefined || f.taken) return Effect.void
          return fire([...fingerShown(f, at), ...lifted(FINGERS[0], at, "pointerup")])
        }),
      scrollPage: (by) =>
        Effect.suspend(() => {
          const was = mouseAt
          const now = was === undefined ? undefined : { x: was.x + by.x, y: was.y + by.y }
          scrolled = { x: scrolled.x + by.x, y: scrolled.y + by.y }
          mouseAt = now
          return Effect.andThen(
            fire(was === undefined || now === undefined ? [] : crossing(was, now)),
            Effect.sync(() => void document.dispatchEvent(new Event("scroll", { bubbles: true })))
          )
        })
    }
  })

/**
 * A finger's end as Chrome fires it: its release (or the page's cancel), the capture lost, and the finger off the
 * screen.
 */
const lifted = (finger: Pointer, at: Scene.Point, end: "pointerup" | "pointercancel"): ReadonlyArray<Event> =>
  Array.map(
    [end, "lostpointercapture", "pointerout", "pointerleave"],
    (type) => pointerEvent(type, finger, at, 0, 0)
  )

/**
 * Two fingers' events as Chrome fires them for a pinch about a point (`Input.synthesizePinchGesture`): both press, the
 * first above the point and the second below, each at what the view drew where it lands; each move is one finger's,
 * its capture shown at its first; each lift a release that loses the capture and leaves the screen, the second
 * finger's first.
 */
const pinched = (at: Scene.Point, by: number): ReadonlyArray<Fired> => {
  const [first, second] = FINGERS
  const half = (i: number) => (PINCH_GAP / 2) * (1 + ((by - 1) * i) / PINCH_STEPS)
  const above = (i: number) => ({ x: at.x, y: at.y - half(i) })
  const below = (i: number) => ({ x: at.x, y: at.y + half(i) })
  const moved = (finger: Pointer, to: Scene.Point, i: number) => [
    ...(i === 1 ? [pointerEvent("gotpointercapture", finger, to, -1, 1)] : []),
    pointerEvent("pointermove", finger, to, -1, 1)
  ]
  const steps = Array.flatMap(Array.range(1, PINCH_STEPS), (i) => [
    ...moved(first, above(i), i),
    ...moved(second, below(i), i)
  ])
  return [
    { landing: above(0), press: pointerEvent("pointerdown", first, above(0), 0, 1) },
    { landing: below(0), press: pointerEvent("pointerdown", second, below(0), 0, 1) },
    ...steps,
    ...lifted(second, below(PINCH_STEPS), "pointerup"),
    ...lifted(first, above(PINCH_STEPS), "pointerup")
  ]
}

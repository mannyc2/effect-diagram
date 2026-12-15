/**
 * A browser's hands for `TestBoard`, where the test has a DOM (happy-dom's, a browser's): the view's gesture mount
 * (`TrackGestures`, with the args the view gave it) runs on a box of the hands' own, and each hand fires there the
 * pointer and wheel events Chrome fires for it, in Chrome's order, so the board gets what the mount makes of them and
 * nothing else. Recorded in headless Chrome 151 (m2's `ui-events.md`): a mouse goes to a point before it presses there,
 * a move with no button held; a press captures its pointer, which shows at the next pointer event
 * (`gotpointercapture`); each move while pressed holds the main button (`buttons` 1, `button` -1), and lists the
 * points the browser merged into it and then its own (`getCoalescedEvents`), each stamped when it happened
 * (`timeStamp`, on the page's clock); the release is a `pointerup` and at once a `lostpointercapture`, and a `click`
 * where nothing moved between. Control with a wheel is a
 * `wheel` with `ctrlKey`, Command with it one with `metaKey`. Two fingers are touches, each with its own pointer (the
 * first primary): both press, then each move is one finger's at a time, and each lift is a `pointerup`, a
 * `lostpointercapture`, and the `pointerout` and `pointerleave` a finger fires as it leaves the screen. Chrome fires
 * more around these that the mount does not hear (`pointerover`, the compatibility mouse and touch events, the box's
 * focus on a press, with no focus ring), and the hands leave them out.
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
 * Control or Command with the wheel as Chrome fires it, a `MouseEvent` carrying its point and keys: happy-dom's
 * `WheelEvent` is a `UIEvent` that keeps only the deltas, so where the point or the key is missing it is set on it.
 */
const heldWheel = (at: Scene.Point, deltaY: number, key: WheelKey): Event => {
  const [ctrlKey, metaKey] = [key === "Control", key === "Command"]
  const init = { clientX: at.x, clientY: at.y, deltaX: 0, deltaY, deltaMode: 0, ctrlKey, metaKey }
  const e = new WheelEvent("wheel", { ...init, bubbles: true, cancelable: true, composed: true })
  const kept = e.ctrlKey === ctrlKey && e.metaKey === metaKey && e.clientX === at.x && e.clientY === at.y
  return kept ? e : Object.defineProperties(e, {
    clientX: { value: at.x },
    clientY: { value: at.y },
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
  /** Control with the wheel, or Command (`key`), `deltaY` px. */
  readonly wheel: (at: Scene.Point, deltaY: number, key?: WheelKey) => Effect.Effect<void>
  /**
   * Two fingers spread `by` times about a point: pressed 100 px apart, the first above the point, then moved apart in
   * four moves each, the first finger and then the second, and lifted, the second first.
   */
  readonly pinch: (at: Scene.Point, by: number) => Effect.Effect<void>
}

/**
 * The hands' box, for the scope's life: the view's gesture mount runs on it with the args `args` reads, followed as
 * they change, and what it reports goes to `forward`, on the test's scheduler, which `TestHost.settle` drains.
 * @stability unstable
 */
export const make = (
  forward: (gesture: Gesture) => void,
  args: () => GestureArgs
): Effect.Effect<Hands, never, Scope.Scope> =>
  Effect.gen(function*() {
    const node = document.createElement("div")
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
    // The capture a press takes shows at the next pointer event; a release with no move between is a click.
    let capturing = false
    let still = false
    const fire = (events: ReadonlyArray<Event>) =>
      Effect.andThen(
        SubscriptionRef.set(given, args()),
        Effect.sync(() => {
          for (const e of events) node.dispatchEvent(e)
        })
      )
    const to = (at: Scene.Point): ReadonlyArray<Event> => {
      const moved = mouseAt === undefined || mouseAt.x !== at.x || mouseAt.y !== at.y
      mouseAt = at
      return moved ? [mouse("pointermove", at, -1, 0)] : []
    }
    const shown = (at: Scene.Point): ReadonlyArray<Event> => {
      const was = capturing
      capturing = false
      return was ? [mouse("gotpointercapture", at, -1, 1)] : []
    }
    const pressed = (at: Scene.Point): ReadonlyArray<Event> => {
      capturing = true
      still = true
      return [...to(at), mouse("pointerdown", at, 0, 1)]
    }
    const released = (at: Scene.Point): ReadonlyArray<Event> => {
      mouseAt = at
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
      wheel: (at, deltaY, key = "Control") => fire([...to(at), heldWheel(at, deltaY, key)]),
      pinch: (at, by) => fire(pinched(at, by))
    }
  })

/**
 * Two fingers' events as Chrome fires them for a pinch about a point (`Input.synthesizePinchGesture`): both press, the
 * first above the point and the second below; each move is one finger's, its capture shown at its first; each lift a
 * release that loses the capture and leaves the screen, the second finger's first.
 */
const pinched = (at: Scene.Point, by: number): ReadonlyArray<Event> => {
  const [first, second] = FINGERS
  const half = (i: number) => (PINCH_GAP / 2) * (1 + ((by - 1) * i) / PINCH_STEPS)
  const above = (i: number) => ({ x: at.x, y: at.y - half(i) })
  const below = (i: number) => ({ x: at.x, y: at.y + half(i) })
  const moved = (finger: Pointer, to: Scene.Point, i: number) => [
    ...(i === 1 ? [pointerEvent("gotpointercapture", finger, to, -1, 1)] : []),
    pointerEvent("pointermove", finger, to, -1, 1)
  ]
  const lifted = (finger: Pointer, from: Scene.Point) =>
    Array.map(
      ["pointerup", "lostpointercapture", "pointerout", "pointerleave"],
      (type) => pointerEvent(type, finger, from, 0, 0)
    )
  const steps = Array.flatMap(Array.range(1, PINCH_STEPS), (i) => [
    ...moved(first, above(i), i),
    ...moved(second, below(i), i)
  ])
  return [
    pointerEvent("pointerdown", first, above(0), 0, 1),
    pointerEvent("pointerdown", second, below(0), 0, 1),
    ...steps,
    ...lifted(second, below(PINCH_STEPS)),
    ...lifted(first, above(PINCH_STEPS))
  ]
}

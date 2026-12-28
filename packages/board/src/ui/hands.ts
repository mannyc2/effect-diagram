/**
 * A browser's hands for `TestBoard`. Where the test has a DOM (happy-dom's, a browser's), the view's input mount
 * (`TakeInput`, with the props the view gave it) runs on a box of the hands' own, and each hand fires there the key,
 * pointer and wheel events Chrome fires for it, in Chrome's order, so the board gets what the mount makes of them and
 * nothing else (`make`). With no DOM the mount cannot run, and each hand tells the board what the mount would
 * (`heard`), its pointers through the mount's own `presses.ts`.
 *
 * Recorded in headless Chrome 151 (m2's `ui-events.md`): a mouse goes to a point, to hover there or before it presses
 * there, in a move with no button held (`buttons` 0, `button` -1), a `pointerover` before it where it comes onto the
 * box. A press, a mouse's or a finger's, captures its pointer, which shows at its next event (`gotpointercapture`); each
 * move while pressed holds the main button (`buttons` 1, `button` -1), and lists the points the browser merged into it
 * and then its own (`getCoalescedEvents`), each stamped when it happened (`timeStamp`, on the page's clock); the release
 * is a `pointerup` and at once a `lostpointercapture`, and for a mouse a `click` where nothing moved between. Control
 * with a wheel is a `wheel` with `ctrlKey`, Command with it one with `metaKey`, and a wheel with no key held, a mouse's
 * or a trackpad's two fingers, one with neither, its deltas across and down as given (`deltaX`, `deltaY`). A finger is a
 * touch with its own pointer (the first primary), its press fired at what the view drew under it (`drawnAt`), which says
 * whether the page may take the touch for its scroll (nothing there drawn with `touch-action:none`, as a part that moves
 * is): where it may, the page's scroll does at the finger's first move, and Chrome fires a `pointercancel` at the page's
 * (0, 0) and nothing more of it. A finger's end is followed by the `pointerout` and `pointerleave` it fires as it leaves
 * the screen. The box is the view's size on the screen (its `getBoundingClientRect`), at the screen's (0, 0) till the
 * page scrolls. The page's scroll under a still mouse moves the box on the screen as far up and left as the page
 * scrolled, and every event after shows its point of the view so moved (`clientX`, `clientY`): Chrome fires `scroll` at
 * the document, and no move. Before the `scroll`, where the box has left the mouse, Chrome fires the box's `pointerout`
 * and `pointerleave`, and where the box has come under it, a `pointerover`; none while the mouse holds a press, which
 * its capture keeps on the box. Chrome fires more around these that the mount does not hear (a finger's `pointerover`,
 * the mouse's as it crosses what the view drew, the compatibility mouse and touch events, the box's focus on a press,
 * with no focus ring), and the hands leave them out.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { identity } from "effect/Function"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Mount } from "effect/ui"
import type { BoardViewMessage, BoardViewProps } from "./board/definition.ts"
import { claimKey, TakeInput, takesKey, type Told } from "./board/gestures.ts"
import * as Presses from "./board/presses.ts"

/**
 * Whether the test has a DOM whose events an input mount hears: happy-dom's, or a browser's.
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

const MOUSE: Pointer = { id: 1, type: "mouse", primary: true }
/** Two fingers, as Chrome numbers them after the mouse: the first primary. */
const FINGER: Pointer = { id: 2, type: "touch", primary: true }
const SECOND: Pointer = { id: 3, type: "touch", primary: false }

/** An event's `button` and `buttons`: none held, the main one pressing, held, or let go. */
type Buttons = readonly [button: number, buttons: number]
const NONE: Buttons = [-1, 0]
const PRESSING: Buttons = [0, 1]
const HELD: Buttons = [-1, 1]
const LET_GO: Buttons = [0, 0]

/**
 * A point the browser merged into a move, `before` ms before the move's own event: one its `getCoalescedEvents` lists.
 * @stability unstable
 */
export interface Merged {
  readonly at: Scene.Point
  readonly before: number
}

/**
 * The key a wheel is turned with: Control, as a trackpad's pinch comes, or Command, as a Mac's mouse or two-finger
 * scroll does with it held.
 * @stability unstable
 */
export type WheelKey = "Control" | "Command"

/**
 * The wheel as Chrome fires it at a point of the view, `by` px across and down, with Control or Command held (`key`) or
 * neither, `corner` the view's point at the page's (0, 0), a
 * `MouseEvent` carrying its point and keys: happy-dom's `WheelEvent` is a `UIEvent` that keeps only the deltas, so
 * where the point or a key is missing it is set on it.
 */
const wheelEvent = (at: Scene.Point, by: Scene.Point, key: WheelKey | undefined, corner: Scene.Point): Event => {
  const init = {
    clientX: at.x - corner.x,
    clientY: at.y - corner.y,
    ctrlKey: key === "Control",
    metaKey: key === "Command",
    shiftKey: false,
    altKey: false
  }
  const deltas = { deltaX: by.x, deltaY: by.y, deltaMode: 0 }
  const e = new WheelEvent("wheel", { ...init, ...deltas, bubbles: true, cancelable: true, composed: true })
  const kept = e.clientX === init.clientX && e.clientY === init.clientY && e.ctrlKey === init.ctrlKey
  return kept ? e : Object.defineProperties(e, Record.map(init, (value) => ({ value })))
}

/** A key pressed, with the keys held. */
type Pressed = Parameters<typeof takesKey>[1]

/**
 * A mouse's hands, and a finger's: each does its gesture at a point of the view.
 * @stability unstable
 */
export interface Hands {
  /** A key pressed on the box, with the keys held. */
  readonly key: (pressed: Pressed) => Effect.Effect<void>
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
  /** The wheel, `by` px across (`x`) and down (`y`): with Control or Command (`key`), or with no key held. */
  readonly wheel: (at: Scene.Point, by: Scene.Point, key?: WheelKey) => Effect.Effect<void>
  /**
   * Two fingers spread `by` times about a point: pressed 100 px apart, the first above the point, then moved apart in
   * four moves each, the first finger and then the second, and lifted, the second first.
   */
  readonly pinch: (at: Scene.Point, by: number) => Effect.Effect<void>
  /** A finger lands at a point, its press fired at what the view drew there. */
  readonly touchDown: (at: Scene.Point) => Effect.Effect<void>
  /** The finger moves: the page's scroll takes a touch it may take, and Chrome cancels it. Nothing once it has. */
  readonly touchMove: (at: Scene.Point) => Effect.Effect<void>
  /** The finger lifts; nothing once the page has taken it. */
  readonly touchUp: (at: Scene.Point) => Effect.Effect<void>
  /**
   * The page scrolls `by` px across (`x`) and down (`y`) under the still mouse: the box moves as far up and left on the
   * screen, and the mouse, where it was on the screen, is over the view's point `by` further on.
   */
  readonly scrollPage: (by: Scene.Point) => Effect.Effect<void>
}

/** The style the view drew its topmost mark at a point with, as a browser hits the drawing there; none over nothing. */
type DrawnAt = (at: Scene.Point) => string | undefined

// ── Chrome's pointers ─────────────────────────────────────────────────────────

/** A pointer's event as Chrome fires it at the box, at a point of the view; a move with the points merged into it. */
interface Fired {
  readonly type: string
  readonly pointer: Pointer
  readonly at: Scene.Point
  readonly buttons: Buttons
  readonly merged?: ReadonlyArray<Merged> | undefined
}

const fires = (pointer: Pointer, at: Scene.Point, buttons: Buttons, ...types: ReadonlyArray<string>) =>
  Array.map(types, (type): Fired => ({ type, pointer, at, buttons }))

/** A press as Chrome follows it till it ends. */
interface Press {
  /** Whether its pointer has moved: its capture shows at its first move or at its end, and a mouse that never clicks. */
  readonly moved: boolean
  /** Whether the page may take it for its scroll: a touch that landed where nothing is drawn with `touch-action:none`. */
  readonly pageMay: boolean
}

/** The pointers as Chrome follows them, over a box of a size: what it fires there as each does something. */
const pointersOver = (size: () => Scene.Size) => {
  const presses = new Map<number, Press>()
  let mouseAt: Scene.Point | undefined
  // The view's point at the page's (0, 0): as far across and down as the page has scrolled.
  let corner: Scene.Point = { x: 0, y: 0 }
  const onBox = (at: Scene.Point | undefined): boolean => {
    const { height, width } = size()
    return at !== undefined && at.x >= 0 && at.x < width && at.y >= 0 && at.y < height
  }
  // A press's capture, shown with the first event after it.
  const captured = (pointer: Pointer, at: Scene.Point) =>
    presses.get(pointer.id)?.moved === false ? fires(pointer, at, HELD, "gotpointercapture") : []
  const follow = (pointer: Pointer, at: Scene.Point) => {
    if (pointer === MOUSE) mouseAt = at
  }
  const lifted = (pointer: Pointer, at: Scene.Point, end = "pointerup"): ReadonlyArray<Fired> => {
    const shown = captured(pointer, at)
    const clicks = shown.length > 0 ? ["click"] : []
    presses.delete(pointer.id)
    follow(pointer, at)
    const leaves = pointer === MOUSE ? clicks : ["pointerout", "pointerleave"]
    return [...shown, ...fires(pointer, at, LET_GO, end, "lostpointercapture", ...leaves)]
  }
  return {
    corner: () => corner,
    isDown: (pointer: Pointer) => presses.has(pointer.id),
    pressed: (pointer: Pointer, at: Scene.Point, pageMay = false): ReadonlyArray<Fired> => {
      presses.set(pointer.id, { moved: false, pageMay })
      return fires(pointer, at, PRESSING, "pointerdown")
    },
    moved: (pointer: Pointer, at: Scene.Point, merged?: ReadonlyArray<Merged>): ReadonlyArray<Fired> => {
      const shown = [...captured(pointer, at), {
        type: "pointermove",
        pointer,
        at,
        buttons: HELD,
        merged: merged ?? []
      }]
      const press = presses.get(pointer.id)
      if (press !== undefined) presses.set(pointer.id, { ...press, moved: true })
      follow(pointer, at)
      // The page's scroll takes a touch it may take at its first move: Chrome cancels it at the page's (0, 0).
      return press?.pageMay === true ? [...shown, ...lifted(pointer, corner, "pointercancel")] : shown
    },
    lifted,
    /** The mouse goes to a point with no button held: nothing where it is there already. */
    to: (at: Scene.Point): ReadonlyArray<Fired> => {
      const was = mouseAt
      mouseAt = at
      if (was?.x === at.x && was.y === at.y) return []
      return fires(MOUSE, at, NONE, ...(!onBox(was) && onBox(at) ? ["pointerover"] : []), "pointermove")
    },
    /** The box moves from under the still mouse, or comes under it: nothing while a press holds the mouse on it. */
    scrolled: (by: Scene.Point): ReadonlyArray<Fired> => {
      const was = mouseAt
      corner = { x: corner.x + by.x, y: corner.y + by.y }
      if (was === undefined) return []
      mouseAt = { x: was.x + by.x, y: was.y + by.y }
      if (presses.has(MOUSE.id) || onBox(was) === onBox(mouseAt)) return []
      return fires(MOUSE, mouseAt, NONE, ...(onBox(mouseAt) ? ["pointerover"] : ["pointerout", "pointerleave"]))
    }
  }
}

/** A pinch's fingers start this far apart, one above its point and one below, and spread in this many moves each. */
const PINCH_GAP = 100
const PINCH_STEPS = 4

/** Two fingers' events for a pinch, as Chrome synthesizes one (`Input.synthesizePinchGesture`). */
const pinched = (pointers: ReturnType<typeof pointersOver>, at: Scene.Point, by: number): ReadonlyArray<Fired> => {
  const spread = (i: number) => (PINCH_GAP / 2) * (1 + ((by - 1) * i) / PINCH_STEPS)
  const above = (i: number) => ({ x: at.x, y: at.y - spread(i) })
  const below = (i: number) => ({ x: at.x, y: at.y + spread(i) })
  return [
    ...pointers.pressed(FINGER, above(0)),
    ...pointers.pressed(SECOND, below(0)),
    ...Array.flatMap(
      Array.range(1, PINCH_STEPS),
      (i) => [...pointers.moved(FINGER, above(i)), ...pointers.moved(SECOND, below(i))]
    ),
    ...pointers.lifted(SECOND, below(PINCH_STEPS)),
    ...pointers.lifted(FINGER, above(PINCH_STEPS))
  ]
}

// ── With a DOM ────────────────────────────────────────────────────────────────

/** An event stamped as happening at `t` on the page's clock (`performance.now()`), as a browser stamps it. */
const stamped = <E extends Event>(e: E, t: number): E => Object.defineProperty(e, "timeStamp", { value: t })

/**
 * A pointer's event at the box as the page has scrolled it, `corner` the view's point at the page's (0, 0): a leave does
 * not bubble, a `click` is no primary pointer's, and a move held is stamped now and lists each point merged into it,
 * stamped `before` ms earlier, and then its own (`getCoalescedEvents`).
 */
const pointerEvent = ({ at, buttons: [button, buttons], merged, pointer, type }: Fired, corner: Scene.Point) => {
  const event = (to: Scene.Point, coalescedEvents: Array<PointerEvent> = []) =>
    new PointerEvent(type, {
      clientX: to.x - corner.x,
      clientY: to.y - corner.y,
      pointerId: pointer.id,
      pointerType: pointer.type,
      isPrimary: pointer.primary && type !== "click",
      button,
      buttons,
      bubbles: type !== "pointerleave",
      cancelable: true,
      composed: true,
      coalescedEvents
    })
  if (merged === undefined) return event(at)
  const now = performance.now()
  const listed = Array.map(merged, (m) => stamped(event(m.at), now - m.before))
  return stamped(event(at, [...listed, stamped(event(at), now)]), now)
}

/**
 * The hands' box, for the scope's life: the view's input mount runs on it with the view's props (`props`), followed
 * as they change, and the words it reports go to `say`, on the test's scheduler, which `TestHost.settle` drains.
 * A finger's press is fired at an element in the box drawn as `drawnAt` says. `viewport` is the view's size now, in view
 * px: the box's on the screen.
 * @stability experimental
 */
export const make = (
  say: (said: BoardViewMessage) => void,
  props: () => typeof BoardViewProps.Type,
  drawnAt: DrawnAt,
  viewport: () => Scene.Size
): Effect.Effect<Hands, never, Scope.Scope> =>
  Effect.gen(function*() {
    // In the document, as the view's box is, so what is drawn in it has a computed style (`touch-action`).
    const node = yield* Effect.acquireRelease(
      Effect.sync(() => document.body.appendChild(document.createElement("div"))),
      (box) => Effect.sync(() => box.remove())
    )
    // A key is given to the box's own handler before its listeners hear it, as Effect UI gives it to the view's box.
    node.addEventListener("keydown", () => claimKey(props().adapter), { capture: true })
    const given = yield* SubscriptionRef.make(props())
    yield* Effect.forkScoped(
      Mount.run(TakeInput, {
        node,
        args: props(),
        changes: SubscriptionRef.changes(given),
        send: (said) => Effect.sync(() => say(said))
      }),
      { startImmediately: true }
    )
    const pointers = pointersOver(viewport)
    // The box on the screen: the view's size now, as far up and left as the page has scrolled.
    Object.defineProperty(node, "getBoundingClientRect", {
      value: () => new DOMRect(-pointers.corner().x, -pointers.corner().y, viewport().width, viewport().height),
      configurable: true
    })
    // What a finger lands on: an element in the box, drawn as the view drew what is under it, there while `use` runs.
    const landing = <A>(at: Scene.Point, use: (under: HTMLElement) => A): A => {
      const under = node.appendChild(document.createElement("span"))
      under.setAttribute("style", drawnAt(at) ?? "")
      const used = use(under)
      under.remove()
      return used
    }
    const pageMay = (at: Scene.Point) =>
      landing(at, (under) => getComputedStyle(under).getPropertyValue("touch-action") !== "none")
    const dispatch = (fired: Fired) => {
      const event = pointerEvent(fired, pointers.corner())
      if (fired.type !== "pointerdown") node.dispatchEvent(event)
      else landing(fired.at, (under) => under.dispatchEvent(event))
    }
    const does = (act: () => void) => Effect.andThen(SubscriptionRef.set(given, props()), Effect.sync(act))
    const fire = (fired: () => ReadonlyArray<Fired>) => does(() => Array.forEach(fired(), dispatch))
    const held = (fired: () => ReadonlyArray<Fired>) => fire(() => (pointers.isDown(FINGER) ? fired() : []))
    return {
      key: (pressed) =>
        does(() =>
          void node.dispatchEvent(new KeyboardEvent("keydown", { ...pressed, bubbles: true, cancelable: true }))
        ),
      press: (at) => fire(() => [...pointers.to(at), ...pointers.pressed(MOUSE, at), ...pointers.lifted(MOUSE, at)]),
      down: (at) => fire(() => [...pointers.to(at), ...pointers.pressed(MOUSE, at)]),
      move: (at, merged) => fire(() => pointers.moved(MOUSE, at, merged)),
      up: (at) => fire(() => pointers.lifted(MOUSE, at)),
      hover: (at) => fire(() => pointers.to(at)),
      wheel: (at, by, key) =>
        Effect.andThen(
          fire(() => pointers.to(at)),
          Effect.sync(() => void node.dispatchEvent(wheelEvent(at, by, key, pointers.corner())))
        ),
      pinch: (at, by) => fire(() => pinched(pointers, at, by)),
      touchDown: (at) => fire(() => pointers.pressed(FINGER, at, pageMay(at))),
      touchMove: (at) => held(() => pointers.moved(FINGER, at)),
      touchUp: (at) => held(() => pointers.lifted(FINGER, at)),
      scrollPage: (by) =>
        Effect.andThen(
          fire(() => pointers.scrolled(by)),
          Effect.sync(() => void document.dispatchEvent(new Event("scroll", { bubbles: true })))
        )
    }
  })

// ── With none ─────────────────────────────────────────────────────────────────

/**
 * The hands with no DOM: what the view's input mount would tell the board (`told`) of a mouse inside its box, a finger
 * and a key, at the TestClock's now. The mouse's hover before a press or a wheel is left out, every wheel is the
 * board's, and a pinch is one of `by` about its point. The page's scroll, whose reading is the mount's alone, dies.
 * @stability experimental
 */
export const heard = (told: Told, drawnAt: DrawnAt): Hands => {
  let presses = Presses.none
  let taken = false
  const pageMay = (at: Scene.Point) => !String.includes(drawnAt(at) ?? "", "touch-action:none")
  const hears =
    (pointer: Pointer, ...tags: ReadonlyArray<Presses.Heard["_tag"]>) =>
    (at: Scene.Point, merged: ReadonlyArray<Merged> = []) =>
      Effect.map(Clock.currentTimeMillis, (now) => {
        const coalesced = Array.map(merged, (m) => ({ at: m.at, t: now - m.before }))
        const pointed: Presses.Pointed = {
          pointer: pointer.id,
          at,
          finger: pointer === MOUSE ? undefined : at,
          owned: false,
          pageMay: () => pageMay(at),
          sample: () => ({ ...Drag.sample(at, 0, now), ...(coalesced.length > 0 && { coalesced }) })
        }
        for (const _tag of tags) {
          const [next, inputs] = Presses.step(presses, { _tag, ...pointed }, identity)
          presses = next
          Array.forEach(inputs, (input) => told.input(input))
        }
      })
  const down = hears(MOUSE, "Down")
  const up = hears(MOUSE, "Up")
  const whileDown = (does: () => Effect.Effect<void>) =>
    Effect.suspend(() => Presses.isDown(presses, FINGER.id) ? does() : Effect.void)
  return {
    key: (pressed) => Effect.sync(() => void takesKey(told, pressed)),
    press: (at) => Effect.andThen(down(at), up(at)),
    down,
    move: hears(MOUSE, "Move"),
    up,
    hover: hears(MOUSE, "Move"),
    wheel: (at, by, key) =>
      Effect.sync(() => {
        const meta = key === "Command" ? { meta: true } : {}
        told.input({ _tag: "Wheel", at, deltaX: by.x, deltaY: by.y, ctrl: key === "Control", ...meta })
      }),
    pinch: (at, by) => Effect.sync(() => told.input({ _tag: "Pinch", at, scale: by })),
    touchDown: (at) =>
      Effect.suspend(() => {
        taken = pageMay(at)
        return hears(FINGER, "Down")(at)
      }),
    // The page's scroll takes a touch it may take at its first move, and the finger is off the board.
    touchMove: (at) => whileDown(() => hears(FINGER, "Move", ...(taken ? ["Cancel", "Leave"] as const : []))(at)),
    touchUp: (at) => whileDown(() => hears(FINGER, "Up", "Leave")(at)),
    scrollPage: () => Effect.die(new Error("TestBoard's page scroll needs a DOM: the input mount reads it"))
  }
}

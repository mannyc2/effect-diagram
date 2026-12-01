/**
 * A board in the browser, whichever framework draws it (REDESIGN.md at f57f40e5a, "Browser code that isn't a framework's is
 * shared"). `observe` hears the board's element while it's on the page: its room and its cards' heights, the keys
 * and the touch beyond the view's own handlers, a drag's pointer, and zoom and pan by the pointer, each as one of
 * the core's events. `focus`, `frame` and `prepare` carry out what the core asks of the browser. A framework's
 * subpath attaches `observe` to the board's element and runs the three for its requests, and what an event does is
 * the core's `Board.update`, so nothing here knows a framework or holds a rule. A still, which a reader does
 * nothing to, attaches `measure` alone: its room and its cards' heights.
 *
 * @since 0.1.0
 */
import { Effect, Option, Queue, Stream } from "effect"
import type { Event, Zoom } from "../../draw/BoardSchema.ts"
import * as Mark from "../../model/Mark.ts"
import type { Point } from "../../model/Mark.ts"

/**
 * The board's room across, and the height of each copy of a card the view draws out of sight (`data-measure`, by
 * its mark's id), sent together whenever either changes, as the core's `Measured`, and what lets it go. A copy comes
 * and goes with the view, so the copies are found again whenever the board's elements change. It's all a still
 * hears of its board, which a reader does nothing to, and `observe` hears it with the rest.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const measure = (element: HTMLElement, emit: (event: Event) => void): (() => void) => {
  let width = Math.floor(element.getBoundingClientRect().width)
  const copies = new Map<Element, Readonly<{ id: string; height: number }>>()
  let last = ""
  const send = (): void => {
    const sizes: Record<string, { height: number }> = {}
    for (const { id, height } of copies.values()) if (height > 0) sizes[id] = { height: Math.max(sizes[id]?.height ?? 0, height) }
    const said = JSON.stringify([width, sizes])
    if (said === last) return
    last = said
    emit({ _tag: "Measured", width, sizes })
  }
  const resizes = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const copy = copies.get(entry.target)
      if (entry.target === element) width = Math.floor(entry.contentRect.width)
      else if (copy !== undefined) copies.set(entry.target, { id: copy.id, height: Math.ceil(entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height) })
    }
    send()
  })
  resizes.observe(element)
  const found = (): void => {
    const present = new Set(element.querySelectorAll("[data-measure]"))
    for (const copy of copies.keys()) {
      if (present.has(copy)) continue
      resizes.unobserve(copy)
      copies.delete(copy)
    }
    for (const copy of present) {
      const id = copy.getAttribute("data-measure") ?? ""
      const known = copies.get(copy)
      if (known === undefined) {
        copies.set(copy, { id, height: Math.ceil(copy.getBoundingClientRect().height) })
        resizes.observe(copy)
      } else if (known.id !== id) copies.set(copy, { id, height: known.height })
    }
    send()
  }
  const changes = new MutationObserver(found)
  changes.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-measure"] })
  found()
  return () => {
    resizes.disconnect()
    changes.disconnect()
  }
}

/** The mark a control is for, read from the element an event came to: its `data-mark`, where it has the keys' stop. */
const controlOf = (target: EventTarget | null): string | undefined =>
  target instanceof Element && target.matches("[data-mark][tabindex]") ? (target.getAttribute("data-mark") ?? undefined) : undefined

/**
 * The keyboard and the touch, beyond the view's own handlers: Escape anywhere on the page that nothing took, such
 * as a dialog that closes on it, since a browser that doesn't focus what's clicked, as Safari doesn't, leaves the
 * focus outside the board after a press; a control that takes the focus from the keyboard, which is :focus-visible
 * where one a click or a tap focused isn't; and a touch, which ends any hover, since WebKit sends a mouse's
 * pointermove at the last tap when the page scrolls.
 */
const following = (element: HTMLElement, emit: (event: Event) => void): (() => void) => {
  const escaped = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && !event.defaultPrevented) emit({ _tag: "Key", key: "Escape", id: Option.none(), shift: event.shiftKey })
  }
  const focused = (event: FocusEvent): void => {
    const id = controlOf(event.target)
    if (id !== undefined && event.target instanceof Element && event.target.matches(":focus-visible")) emit({ _tag: "Focused", id })
  }
  const blurred = (event: FocusEvent): void => {
    const id = controlOf(event.target)
    if (id !== undefined) emit({ _tag: "Blurred", id })
  }
  const touched = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse") emit({ _tag: "Hovered", id: Option.none() })
  }
  document.addEventListener("keydown", escaped)
  element.addEventListener("focusin", focused)
  element.addEventListener("focusout", blurred)
  element.addEventListener("pointerdown", touched)
  return () => {
    document.removeEventListener("keydown", escaped)
    element.removeEventListener("focusin", focused)
    element.removeEventListener("focusout", blurred)
    element.removeEventListener("pointerdown", touched)
  }
}

/** Where a pointer is on the plane, in the picture's own pixels, through the plane's zoom. */
const onPlane = (plane: HTMLElement, event: PointerEvent): Point => {
  const box = plane.getBoundingClientRect()
  const scale = plane.offsetWidth > 0 ? box.width / plane.offsetWidth : 1
  return { x: Mark.r((event.clientX - box.left) / scale), y: Mark.r((event.clientY - box.top) / scale) }
}

/**
 * A pointer on a part a drag takes, `data-drag`: its press where it is on the plane, its moves folded to the last
 * one each frame, and its release. The plane takes the pointer while it's held, so a drag goes on outside it; the
 * browser taking it away, or Escape, puts the part back. An Escape that puts a part back is the drag's, so it takes
 * it, and the board's own Escape, `following`'s, leaves it as it leaves one a dialog took.
 */
const dragging = (element: HTMLElement, emit: (event: Event) => void): (() => void) => {
  let active: number | undefined
  let plane: HTMLElement | undefined
  let latest: Point | undefined
  let frame = 0
  const flush = (): void => {
    frame = 0
    if (latest !== undefined) emit({ _tag: "Moved", at: latest })
    latest = undefined
  }
  const end = (pointer: number): void => {
    active = undefined
    if (frame !== 0) cancelAnimationFrame(frame)
    frame = 0
    latest = undefined
    if (plane?.hasPointerCapture(pointer) === true) plane.releasePointerCapture(pointer)
  }
  const pressed = (event: PointerEvent): void => {
    if (active !== undefined || (event.pointerType === "mouse" && event.button !== 0)) return
    const target = event.target instanceof Element ? event.target.closest("[data-drag][data-mark]") : null
    const own = target?.closest(".ed-plane")
    const id = target?.getAttribute("data-mark")
    if (target === null || target === undefined || !(own instanceof HTMLElement) || !element.contains(own) || id === null || id === undefined) return
    event.preventDefault()
    active = event.pointerId
    plane = own
    own.setPointerCapture(event.pointerId)
    emit({ _tag: "Grabbed", id, at: onPlane(own, event) })
  }
  const moved = (event: PointerEvent): void => {
    if (active === undefined || event.pointerId !== active || plane === undefined) return
    latest = onPlane(plane, event)
    if (frame === 0) frame = requestAnimationFrame(flush)
  }
  const released = (event: PointerEvent): void => {
    if (active === undefined || event.pointerId !== active || plane === undefined) return
    const at = onPlane(plane, event)
    end(event.pointerId)
    emit({ _tag: "Released", at })
  }
  const cancelled = (event: PointerEvent): void => {
    if (active === undefined || event.pointerId !== active) return
    end(event.pointerId)
    emit({ _tag: "Cancelled" })
  }
  const escaped = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || active === undefined) return
    event.preventDefault()
    end(active)
    emit({ _tag: "Cancelled" })
  }
  element.addEventListener("pointerdown", pressed)
  element.addEventListener("pointermove", moved)
  element.addEventListener("pointerup", released)
  element.addEventListener("pointercancel", cancelled)
  element.addEventListener("lostpointercapture", cancelled)
  document.addEventListener("keydown", escaped)
  return () => {
    if (frame !== 0) cancelAnimationFrame(frame)
    element.removeEventListener("pointerdown", pressed)
    element.removeEventListener("pointermove", moved)
    element.removeEventListener("pointerup", released)
    element.removeEventListener("pointercancel", cancelled)
    element.removeEventListener("lostpointercapture", cancelled)
    document.removeEventListener("keydown", escaped)
  }
}

/** The plane's zoom as its `data-zoom` says it: what a wheel or a pan starts from. */
const zoomOf = (plane: Element): Zoom => {
  const [scale = 1, x = 0, y = 0] = (plane.getAttribute("data-zoom") ?? "").split(" ").map(Number)
  return { scale, x, y }
}

/**
 * Zoom and pan by the pointer, on a board whose plane says its zoom (`data-zoom`, where the page allows zooming): a
 * wheel with Control or Command held, about the pointer, and a drag of the empty ground. The press that ends a pan
 * pins nothing.
 */
const zooming = (element: HTMLElement, emit: (event: Event) => void): (() => void) => {
  const planeOf = (): HTMLElement | null => {
    const plane = element.querySelector(".ed-plane[data-zoom]")
    return plane instanceof HTMLElement ? plane : null
  }
  const wheeled = (event: WheelEvent): void => {
    const plane = planeOf()
    if (plane === null || !(event.ctrlKey || event.metaKey) || !(event.target instanceof Node) || !plane.contains(event.target)) return
    event.preventDefault()
    // The plane's box is moved by its zoom's x and y, from the corner its scale is about.
    const zoom = zoomOf(plane)
    const box = plane.getBoundingClientRect()
    emit({ _tag: "Wheeled", by: Math.exp(-event.deltaY / 200), at: { x: event.clientX - box.left + zoom.x, y: event.clientY - box.top + zoom.y } })
  }
  let pan: { id: number; x: number; y: number; isMoved: boolean } | undefined
  let wasPanned = false
  const pressed = (event: PointerEvent): void => {
    if (planeOf() === null || event.button !== 0 || !(event.target instanceof Element) || !event.target.matches(".ed-ground")) return
    pan = { id: event.pointerId, x: event.clientX, y: event.clientY, isMoved: false }
  }
  const moved = (event: PointerEvent): void => {
    if (pan === undefined || event.pointerId !== pan.id) return
    const x = event.clientX - pan.x
    const y = event.clientY - pan.y
    if (!pan.isMoved && Math.hypot(x, y) < 4) return
    pan = { id: pan.id, x: event.clientX, y: event.clientY, isMoved: true }
    emit({ _tag: "Panned", x, y })
  }
  const released = (event: PointerEvent): void => {
    if (pan === undefined || event.pointerId !== pan.id) return
    wasPanned = pan.isMoved
    pan = undefined
  }
  // The click that ends a pan is stopped on the window, as it starts down to the board: a framework that hears a
  // page's events at its root on their way down, as Effect UI does, hears it there, before the board's element would.
  const clicked = (event: MouseEvent): void => {
    if (!wasPanned) return
    wasPanned = false
    if (event.target instanceof Node && element.contains(event.target)) event.stopPropagation()
  }
  element.addEventListener("wheel", wheeled, { passive: false })
  element.addEventListener("pointerdown", pressed)
  window.addEventListener("click", clicked, true)
  window.addEventListener("pointermove", moved)
  window.addEventListener("pointerup", released)
  window.addEventListener("pointercancel", released)
  return () => {
    element.removeEventListener("wheel", wheeled)
    element.removeEventListener("pointerdown", pressed)
    window.removeEventListener("click", clicked, true)
    window.removeEventListener("pointermove", moved)
    window.removeEventListener("pointerup", released)
    window.removeEventListener("pointercancel", released)
  }
}

/**
 * Hears the board's element while it's on the page, each event as the core's, and gives what lets it go. The drag
 * listens first, so an Escape it takes is taken before `following` hears it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const observe = (element: HTMLElement, emit: (event: Event) => void): (() => void) => {
  const releases = [dragging(element, emit), measure(element, emit), following(element, emit), zooming(element, emit)]
  return () => {
    for (const release of releases) release()
  }
}

/**
 * A Stream of the board's browser events while subscribed: room and card measurements, keyboard/touch, pointer drag,
 * and wheel/pan zoom, cleaned up automatically when the Stream's scope closes.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const events = (element: HTMLElement): Stream.Stream<Event> =>
  Stream.callback<Event>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        observe(element, (event) => {
          Queue.offerUnsafe(queue, event)
        })
      ),
      (release) => Effect.sync(release)
    )
  )

/**
 * A Stream of the board's room and card height measurements alone, cleaned up automatically when the Stream's scope
 * closes: what a still board subscribes to.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const measured = (element: HTMLElement): Stream.Stream<Extract<Event, { _tag: "Measured" }>> =>
  Stream.callback<Extract<Event, { _tag: "Measured" }>>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        measure(element, (event) => {
          if (event._tag === "Measured") Queue.offerUnsafe(queue, event)
        })
      ),
      (release) => Effect.sync(release)
    )
  )

/**
 * Moves the keyboard's focus to a mark's control on the board of the id: an SVG mark's too, which a framework's focus can pass over.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const focus = (board: string, mark: string): void => {
  const found = document.getElementById(board)?.querySelector(`[data-mark="${CSS.escape(mark)}"][tabindex]`)
  if (found instanceof HTMLElement || found instanceof SVGElement) found.focus({ preventScroll: true })
}

/**
 * Whether the reader asks for less motion, as a frame reads it: no where the page has no `matchMedia`.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isReduced = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * The screen's next frame as the core's `Frame` for the ticket: its time, and whether the reader asks for less motion.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const frame = (ticket: number): Effect.Effect<Event> =>
  Effect.callback<Event>((resume, signal) => {
    const next = requestAnimationFrame((now) => {
      resume(Effect.succeed({ _tag: "Frame", ticket, now, isReduced: isReduced() }))
    })
    signal.addEventListener("abort", () => cancelAnimationFrame(next))
  })

/** The time after the next frame is painted, not before it, so a slice never holds a frame back. */
const painted = (): Effect.Effect<void> =>
  Effect.callback<void>((resume, signal) => {
    const next = requestAnimationFrame(() => resume(Effect.void))
    signal.addEventListener("abort", () => cancelAnimationFrame(next))
  }).pipe(Effect.andThen(Effect.sleep(0)))

/** One slice of the work, after a frame is painted: its steps for about 4 ms, and whether `work` said it's done. */
const slice = /* @__PURE__ */ Effect.fnUntraced(function*(work: () => boolean) {
  yield* painted()
  const until = performance.now() + 4
  do {
    if (work()) return true
  } while (performance.now() < until)
  return false
})

/**
 * A press's work done before the press, `Board.prepared`'s, a step at a time until `work` says it's done: for a
 * slice of about 4 ms after each frame is painted, so the page stays smooth, a slice repeated until one ends it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const prepare = (work: () => boolean): Effect.Effect<void> => Effect.asVoid(Effect.repeat(slice(work), { until: (done) => done }))

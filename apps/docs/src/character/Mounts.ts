/**
 * The character's two mounts. The overlay: its elements are rendered once, and each frame a tour plays the painter
 * sets a few attributes on them by id, puts each touch's class on the page at its frame and fires each action once
 * (the only writes to the page in a frame). The watcher: the page's signals (a drawing in view, a selection in a code
 * block, an empty search) and changes, as messages.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { Component, Mount } from "effect/ui"
import * as Dom from "./Dom.ts"
import { Msg, type Names, type Runtime } from "./Model.ts"
import type { Touch } from "./Moves.ts"
import * as Performer from "./Performer.ts"
import * as Shapes from "./Shapes.ts"

/** What a frame paints: the run and its time, in which form, whether the character is out, and if scroll drives it. */
interface Frame {
  readonly run: number
  readonly t: number
  readonly reduced: boolean
  readonly shown: boolean
  readonly scroll: boolean
}

const setAttribute = (el: Element, name: string, value: string): void => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}

/** The mounts of one character, over its runtime and what its page names. */
export const mounts = (rt: Runtime, names: Names) => {
  let painted = { run: -1, t: 0 }
  /** The overlay's elements by id, found once. */
  const drawn = new Map<string, Element>()
  const elementOf = (svg: Element, id: string): Element | null => {
    const known = drawn.get(id)
    const el = known?.isConnected === true ? known : svg.querySelector(`#${id}`)
    if (el !== null) drawn.set(id, el)
    return el
  }
  /** A step starting off screen scrolls the page to show it: one scroll per step, from the boxes read at scroll end. */
  const follow = (perf: Performer.Performance, a: Frame, from: number): void => {
    const view = rt.stage?.view
    const focus = a.shown && a.t > from ? Performer.focusesBetween(perf, from, a.t).at(-1) : undefined
    if (focus === undefined || view === undefined || a.scroll) return
    const above = focus.y < view.y + 40
    const below = focus.y + Math.min(focus.height, view.height * 0.6) > view.y + view.height - 40
    if (above || below) {
      rt.win.scrollTo({ top: Math.max(0, focus.y - view.height * 0.3), behavior: a.reduced ? "auto" : "smooth" })
    }
  }
  /** Each element of the overlay as the mark of its id draws it, or hidden. */
  const drawMarks = (svg: Element, byId: ReadonlyMap<string, Shapes.Mark>): void => {
    for (const id of Shapes.ids) {
      const el = elementOf(svg, id)
      if (el === null) continue
      const m = byId.get(id)
      setAttribute(el, "visibility", m === undefined ? "hidden" : "visible")
      if (m === undefined) continue
      setAttribute(el, "d", Shapes.drawnD(m))
      setAttribute(el, "opacity", globalThis.String(Number.round(m.paint?.opacity ?? 1, 2)))
    }
  }
  /** The page: one class per touch due, put on at its touch frame; seeking back takes it off again. */
  const touchPage = (due: ReadonlyArray<Touch>): void => {
    const want = new Set(Array.map(due, (x) => `${x.anchor}\u0000${x.cls}`))
    for (const key of want) {
      if (rt.applied.has(key)) continue
      const [anchor, cls] = String.split(key, "\u0000") as [string, string]
      for (const el of Dom.elementsOf(rt.doc, anchor, names.marks)) {
        if (!el.classList.contains(cls)) el.classList.add(cls)
      }
    }
    for (const key of rt.applied) {
      if (want.has(key)) continue
      const [anchor, cls] = String.split(key, "\u0000") as [string, string]
      for (const el of Dom.elementsOf(rt.doc, anchor, names.marks)) el.classList.remove(cls)
    }
    rt.applied = want
  }
  /** Each action due, once a performance: its control focused, and undo pressed. */
  const act = (due: ReadonlyArray<Touch>): void => {
    for (const x of due) {
      const key = `${x.anchor}@${x.at}`
      if (x.action === undefined || rt.fired.has(key)) continue
      rt.fired.add(key)
      const el = Dom.elementsOf(rt.doc, x.anchor, names.marks)[0]
      if (el instanceof HTMLElement) el.focus({ preventScroll: true })
      if (x.action === "undo") el?.dispatchEvent(new Event("click", { bubbles: true }))
    }
  }
  /** The speech bubble, beside the body. */
  const placeBubble = (body: Shapes.Mark | undefined): void => {
    const bubble = rt.doc.getElementById("ch-bubble")
    if (bubble === null || body === undefined) return
    const c = Shapes.centreOf(body)
    const tr = `translate(${Math.round(c.x + 24)}px,${Math.round(c.y - 64)}px)`
    if (bubble.style.transform !== tr) bubble.style.transform = tr
  }
  const paint = (svg: Element, a: Frame): void => {
    const perf = rt.perfs.get(a.run)
    if (perf === undefined) return
    const from = painted.run === a.run ? painted.t : -1
    painted = { run: a.run, t: a.t }
    follow(perf, a, from)
    const ms = a.shown ? Performer.marksAt(perf, a.t, a.reduced) : []
    const byId = new Map(Array.map(ms, (m) => [m.id, m] as const))
    drawMarks(svg, byId)
    const due = Performer.touchesAt(perf, a.t, a.reduced)
    touchPage(due)
    act(due)
    placeBubble(byId.get("ch-body"))
  }
  const Overlay = Mount.make(
    "Overlay",
    {
      args: {
        run: Schema.Finite,
        t: Schema.Finite,
        reduced: Schema.Boolean,
        shown: Schema.Boolean,
        scroll: Schema.Boolean
      }
    },
    (node: Element, _args, changes) =>
      Stream.runForEach(changes, (a) => Effect.sync(() => paint(node, a))).pipe(Effect.as(Component.noop))
  )
  const Watch = Mount.makeStream(
    "Watch",
    {},
    (_node: Element) =>
      Stream.callback<Msg>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const send = (m: Msg) => Queue.offerUnsafe(queue, m)
            const now = () => rt.win.performance.now()
            const io = typeof IntersectionObserver !== "function" ? undefined : new IntersectionObserver((entries) => {
              for (const e of entries) {
                const block = e.target.id
                send(Msg.Signalled({ signal: { _tag: e.isIntersecting ? "InView" : "OutOfView", block, at: now() } }))
                if (e.isIntersecting) {
                  rt.win.setTimeout(() => send(Msg.Signalled({ signal: { _tag: "Tick", at: now() } })), 3050)
                }
              }
            }, { threshold: 0.6 })
            for (const id of rt.cast.offers.diagrams) {
              const el = rt.doc.getElementById(id)
              if (el !== null) io?.observe(el)
            }
            const onSelect = () => {
              const sel = rt.doc.getSelection()
              const node = sel?.anchorNode ?? null
              const host = node === null
                ? null
                : (node instanceof Element ? node : node.parentElement)?.closest("pre[id]")
              if (sel !== null && !sel.isCollapsed && host != null && rt.cast.offers.codes[host.id] !== undefined) {
                send(Msg.Signalled({ signal: { _tag: "Selected", block: host.id, at: now() } }))
              }
            }
            rt.doc.addEventListener("selectionchange", onSelect)
            const mo = new MutationObserver((records) => {
              if (
                Array.some(records, (r) =>
                  r.type === "childList" &&
                  Array.some([...r.addedNodes], (n) => n instanceof Element && n.matches(".empty")))
              ) {
                send(Msg.Signalled({ signal: { _tag: "EmptySearch", at: now() } }))
              }
              send(Msg.Changed())
            })
            const watched = rt.doc.querySelector("main") ?? rt.doc.querySelector("#gallery")
            if (watched !== null) mo.observe(watched, { childList: true, subtree: true })
            const ro = typeof ResizeObserver !== "function" ? undefined : new ResizeObserver(() => send(Msg.Changed()))
            ro?.observe(rt.doc.body)
            send(Msg.Changed())
            return () => {
              io?.disconnect()
              mo.disconnect()
              ro?.disconnect()
              rt.doc.removeEventListener("selectionchange", onSelect)
            }
          }),
          (stop) => Effect.sync(stop)
        )
      )
  )
  return { Overlay, Watch }
}

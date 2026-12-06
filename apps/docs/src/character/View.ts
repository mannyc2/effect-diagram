/**
 * The character on a page, an Effect UI component (the only presenter): one SVG overlay over the page in document
 * px with `pointer-events: none`, its elements rendered once, and a mount that sets a few attributes on them by id
 * each frame; a dock with the resting character (breathing and blinks are CSS), the page's tours, an ask box that
 * offers the tours answering it (never a model), the motion setting and undo; a polite live region that says in words
 * what the character says and changes. To a screen reader the character is decoration.
 *
 * Frames come from the animation-frame subscription only while a tour plays in real time, the page is visible and the
 * character is on; a tour that follows scroll seeks on scroll events instead. Boxes are read on load, resize, scroll
 * end and page changes, by a command that waits out the frame first: never in a frame. A struck page element gets one
 * class at its touch frame; nothing else on the page is written in a frame.
 */
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Command, Component, Mount, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import type * as PageDoc from "../Page.ts"
import * as Doc from "./Document.ts"
import * as Dom from "./Dom.ts"
import * as Offers from "./Offers.ts"
import type { Cast } from "./pages.ts"
import * as Performer from "./Performer.ts"
import { REST } from "./Rig.ts"
import type { Step, Tour } from "./Script.ts"
import * as Shapes from "./Shapes.ts"
import type { Stage } from "./Stage.ts"
import * as Verbs from "./Verbs.ts"

export type Setting = "auto" | "full" | "reduced" | "off"

/** What the reader asked for, else what the system asks for. */
export const effective = (setting: Setting, os: boolean): "full" | "reduced" | "off" =>
  setting === "auto" ? (os ? "reduced" : "full") : setting

/** What lives beside the Model: the page's cast, its stage, the performances and what has been applied to the page. */
export interface Runtime {
  readonly cast: Cast
  readonly doc: Document
  readonly win: Window
  stage: Stage | undefined
  readonly perfs: Map<number, Performer.Performance>
  /** Classes the page has from the current performance, keyed `anchor␀class`. */
  applied: Set<string>
  /** Actions fired this performance. */
  fired: Set<string>
  /** The reader's copy of the page document, and the blocks as published, for undo. */
  copy: PageDoc.Page | undefined
  original: Map<string, Element> | undefined
  last: { readonly edit: string; readonly before: PageDoc.Page } | undefined
  readonly storage: { readonly local: Storage | undefined; readonly session: Storage | undefined }
}

const Signal = Schema.Struct({
  _tag: Schema.Literals(["InView", "OutOfView", "Selected", "EmptySearch", "Tick"]),
  block: Schema.optionalKey(Schema.String),
  at: Schema.Number
})
type Signal = typeof Signal.Type

const Model = Schema.Struct({
  setting: Schema.Literals(["auto", "full", "reduced", "off"]),
  os: Schema.Boolean,
  visible: Schema.Boolean,
  open: Schema.Boolean,
  measured: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  run: Schema.Number,
  playing: Schema.Boolean,
  scroll: Schema.Boolean,
  t: Schema.Number,
  mode: Schema.Literals(["off", "resting", "offering", "listening", "thinking", "performing", "speaking", "reacting"]),
  saying: Schema.NullOr(Schema.String),
  said: Schema.String,
  offer: Schema.NullOr(
    Schema.Struct({
      label: Schema.String,
      rule: Schema.String,
      tour: Schema.NullOr(Schema.String),
      block: Schema.NullOr(Schema.String)
    })
  ),
  offered: Schema.Boolean,
  dismissed: Schema.Array(Schema.String),
  stopped: Schema.Boolean,
  signals: Schema.Array(Signal),
  ask: Schema.String,
  matches: Schema.Array(Schema.String),
  edited: Schema.Boolean,
  lastScroll: Schema.Number,
  top: Schema.Number,
  waiting: Schema.NullOr(Schema.String)
})
type Model = typeof Model.Type

const Msg = UiSchema.TaggedEnum({
  Measured: { width: Schema.Number, height: Schema.Number, start: Schema.NullOr(Schema.String) },
  Framed: { delta: Schema.Number },
  Pressed: { tour: Schema.String },
  PressedOffer: {},
  Dismissed: {},
  StoppedOffering: {},
  Stopped: {},
  Toggled: {},
  Set: { setting: Schema.Literals(["auto", "full", "reduced", "off"]) },
  OsReduced: { on: Schema.Boolean },
  Visible: { on: Schema.Boolean },
  Signalled: { signal: Signal },
  Changed: {},
  Scrolled: { top: Schema.Number, at: Schema.Number },
  Settled: { at: Schema.Number },
  Asked: { text: Schema.String },
  Sent: { text: Schema.String },
  Landed: { ok: Schema.Boolean, words: Schema.String },
  Undo: {},
  Undone: { words: Schema.String }
})

const tourWords = (t: Tour): string => [t.title, ...(t.words ?? [])].join(" ").toLowerCase()

/** The tours whose words meet the question's: what the ask box offers. */
export const answer = (tours: ReadonlyArray<Tour>, text: string): ReadonlyArray<string> => {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
  return words.length === 0 ? [] : tours.filter((t) => words.some((w) => tourWords(t).includes(w))).map((t) => t.id)
}

const CSS = `#ch-overlay{position:absolute;left:0;top:0;pointer-events:none;overflow:visible;z-index:40}
#ch-overlay.ch-away{display:none}
.ch-building [data-mark]:not(.ch-shown){opacity:0}.ch-shown{animation:ch-pop .32s ease-out}
@keyframes ch-pop{from{opacity:0}}
.ch-pressed{animation:ch-press .34s ease-out;transform-box:fill-box;transform-origin:50% 100%}
@keyframes ch-press{30%{transform:scale(1.04,.86)}}
.ch-pulse{animation:ch-pulse .7s ease-in-out}@keyframes ch-pulse{50%{opacity:.4}}
.ch-reduced-page .ch-pressed{animation:ch-pulse .7s ease-in-out}
.ch-dock{position:fixed;right:12px;bottom:12px;z-index:41;display:flex;flex-direction:column;align-items:flex-end;gap:6px;font:14px/1.4 system-ui,sans-serif}
.ch-dock button{font:inherit;cursor:pointer;border:1px solid currentColor;border-radius:6px;background:Canvas;color:CanvasText;padding:4px 10px}
.ch-panel{background:Canvas;color:CanvasText;border:1px solid GrayText;border-radius:8px;padding:10px;max-width:280px;display:grid;gap:8px}
.ch-panel ul{list-style:none;margin:0;padding:0;display:grid;gap:4px}.ch-panel fieldset{border:0;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.ch-panel input[type=text]{font:inherit;padding:4px 6px;width:100%;box-sizing:border-box}
.ch-dock .ch-me{width:48px;height:48px;display:block;border:0;background:none;padding:0;overflow:visible}
.ch-rest{animation:ch-breathe 2.6s ease-in-out infinite;transform-origin:24px 42px}
@keyframes ch-breathe{50%{transform:scale(1.02,.96)}}
.ch-rest .ch-eye{animation:ch-blink 3.1s infinite;transform-box:fill-box;transform-origin:center}
@keyframes ch-blink{0%,95%,100%{transform:none}97.5%{transform:scaleY(.1)}}
.ch-still .ch-rest,.ch-still .ch-rest .ch-eye{animation:none}.ch-out .ch-me{visibility:hidden}
.ch-offer{background:Canvas;color:CanvasText;border:1px solid GrayText;border-radius:8px;padding:6px 8px;display:flex;gap:6px;align-items:center}
.ch-bubble{position:absolute;left:0;top:0;z-index:42;max-width:240px;background:Canvas;color:CanvasText;border:1px solid GrayText;border-radius:10px;padding:6px 10px;font:14px/1.4 system-ui,sans-serif;pointer-events:none}
.ch-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.ch-rest,.ch-rest .ch-eye{animation:none}}`

/** The resting character for the dock, drawn once from the rig at rest. */
const restingPaths = (): ReadonlyArray<{ readonly id: string; readonly d: string; readonly cls: string }> =>
  Shapes.marks({ x: 24, y: 26, rig: REST }).flatMap((m) =>
    m._tag === "Path"
      ? [{
        id: m.id,
        d: Shapes.pathD(m.outline),
        cls: `ch-${Shapes.role(m.id)}${m.id.startsWith("ch-eye") ? " ch-eye" : ""}`
      }]
      : []
  )

export const make = (rt: Runtime) => {
  // Made once: the view runs every frame a tour plays, and neither changes.
  const style = CSS + Shapes.overlayCss("ink") + Shapes.overlayCss("pencil")
  const resting = restingPaths()
  const tours = rt.cast.tours
  const tourOf = (id: string | null) => tours.find((t) => t.id === id)
  const page: Offers.Page = { diagrams: rt.cast.offers.diagrams, codes: rt.cast.offers.codes, tours }

  // COMMANDS: each waits out the frame it was issued in before it reads the layout.
  const edits = Object.values(rt.cast.edits)
  const allMarks = { ...rt.cast.marks, ...Object.assign({}, ...edits.map((e) => e.marks)) }
  const allOrder = { ...rt.cast.order, ...Object.assign({}, ...edits.map((e) => e.order)) }
  const allAnchors = [...rt.cast.anchors, ...edits.flatMap((e) => e.anchors)]
  /** Reads the page's boxes: a layout read, so only ever from a command that has waited out its frame. */
  const measure = (): Stage => {
    rt.stage = Dom.read(rt.doc, rt.win, allAnchors, allMarks, allOrder)
    return rt.stage
  }
  const Measure = Command.make(
    "Measure",
    { args: { start: Schema.NullOr(Schema.String) } },
    ({ start }) =>
      Effect.sleep(0).pipe(Effect.andThen(Effect.sync(() => {
        const stage = measure()
        return Msg.Measured({ width: stage.width, height: stage.height, start })
      })))
  )
  const Settle = Command.make(
    "Settle",
    { args: { at: Schema.Number } },
    ({ at }) => Effect.sleep(160).pipe(Effect.as(Msg.Settled({ at })))
  )
  const Keep = Command.make(
    "Keep",
    { args: { key: Schema.String, value: Schema.String, local: Schema.Boolean } },
    (a) =>
      Effect.sync(() => {
        const s = a.local ? rt.storage.local : rt.storage.session
        try {
          s?.setItem(a.key, a.value)
        } catch {
          // Storage refused (private mode): the choice holds for this page view only.
        }
        return Component.noop
      })
  )
  // The reader's copy on the page: its blocks, in order, in the element that holds the page's own (a type page's
  // `main.doc`, a guide's article), each added or changed one as the build rendered it, each removed one kept aside.
  const reconcile = (doc: PageDoc.Page, html: Readonly<Record<string, string>>, building: ReadonlyArray<string>) => {
    if (rt.original === undefined) {
      rt.original = new Map((rt.cast.doc?.blocks ?? []).flatMap((b) => {
        const el = rt.doc.getElementById(b.id)
        return el === null ? [] : [[b.id, el] as const]
      }))
    }
    const main = [...rt.original.values()].find((el) => el.isConnected)?.parentElement ?? null
    if (main === null) return
    const keep = new Set(doc.blocks.map((b) => b.id))
    for (const el of [...main.children]) if (el.id !== "" && rt.original.has(el.id) && !keep.has(el.id)) el.remove()
    for (const el of [...main.querySelectorAll(":scope > [data-ch-added]")]) if (!keep.has(el.id)) el.remove()
    let prev: Element | null = main.querySelector(":scope > .story")
    for (const b of doc.blocks) {
      let el: Element | null = rt.doc.getElementById(b.id)
      const fresh = html[b.id]
      if (fresh !== undefined) {
        const tpl = rt.doc.createElement("template")
        tpl.innerHTML = fresh
        const made = tpl.content.firstElementChild
        if (made !== null) {
          made.setAttribute("data-ch-added", "")
          if (building.includes(b.id)) made.classList.add("ch-building")
          if (el !== null) el.replaceWith(made)
          else if (prev === null) main.prepend(made)
          else prev.after(made)
          el = made
        }
      } else if (el === null) {
        const back = rt.original.get(b.id)
        if (back !== undefined) {
          if (prev === null) main.prepend(back)
          else prev.after(back)
          el = back
        }
      }
      if (el !== null) prev = el
    }
  }
  const Land = Command.make(
    "Land",
    { args: { edit: Schema.String, show: Schema.Literals(["draw", "swap"]) } },
    ({ edit, show }) =>
      Effect.sync(() => {
        const e = rt.cast.edits[edit]
        const before = rt.copy ?? rt.cast.doc
        if (e === undefined || before === undefined) return { ok: false, words: "That edit is not on this page." }
        if (rt.last?.edit === edit) return { ok: false, words: "Your copy has this edit already: undo it first." }
        const after = Doc.apply(before, e, new Set(rt.cast.checked))
        if (Result.isFailure(after)) return { ok: false, words: `The edit was refused: ${after.failure}` }
        reconcile(after.success, e.html, show === "draw" ? e.added : [])
        rt.last = { edit, before }
        rt.copy = after.success
        return { ok: true, words: e.words }
      }).pipe(
        Effect.tap(() => Effect.sleep(0)),
        Effect.tap(() => Effect.sync(measure)),
        Effect.map((r) => Msg.Landed(r))
      )
  )
  const UndoEdit = Command.make("UndoEdit", {}, () =>
    Effect.sync(() => {
      const last = rt.last
      if (last === undefined || rt.copy === undefined) return Msg.Undone({ words: "Nothing to undo." })
      const edit = rt.cast.edits[last.edit]
      if (edit === undefined) return Msg.Undone({ words: "Nothing to undo." })
      const back = Doc.apply(rt.copy, Doc.inverse(last.before, edit), new Set(rt.cast.checked))
      if (Result.isFailure(back)) return Msg.Undone({ words: `Undo was refused: ${back.failure}` })
      reconcile(back.success, {}, [])
      rt.copy = back.success
      rt.last = undefined
      return Msg.Undone({ words: `Undone: ${rt.cast.edits[last.edit]?.words ?? "the edit"}` })
    }))

  // MOUNTS ------------------------------------------------------------------------------------------------------
  let painted = { run: -1, t: 0 }
  /** The overlay's elements by id, found once. */
  const drawn = new Map<string, Element>()
  const paint = (
    svg: Element,
    a: {
      readonly run: number
      readonly t: number
      readonly reduced: boolean
      readonly shown: boolean
      readonly scroll: boolean
    }
  ) => {
    const perf = rt.perfs.get(a.run)
    if (perf === undefined) return
    // A step starting off screen scrolls the page to show it: one scroll per step, from the boxes read at scroll end.
    const from = painted.run === a.run ? painted.t : -1
    painted = { run: a.run, t: a.t }
    const view = rt.stage?.view
    const focus = a.shown && a.t > from ? Performer.focusesBetween(perf, from, a.t).at(-1) : undefined
    if (
      focus !== undefined && view !== undefined && !a.scroll &&
      (focus.y < view.y + 40 || focus.y + Math.min(focus.height, view.height * 0.6) > view.y + view.height - 40)
    ) {
      rt.win.scrollTo({ top: Math.max(0, focus.y - view.height * 0.3), behavior: a.reduced ? "auto" : "smooth" })
    }
    const ms = a.shown ? Performer.marksAt(perf, a.t, a.reduced) : []
    const byId = new Map(ms.map((m) => [m.id, m]))
    for (const id of Shapes.ids) {
      const known = drawn.get(id)
      const el = known?.isConnected === true ? known : svg.querySelector(`#${id}`)
      if (el === null) continue
      drawn.set(id, el)
      const m = byId.get(id)
      const vis = m === undefined ? "hidden" : "visible"
      if (el.getAttribute("visibility") !== vis) el.setAttribute("visibility", vis)
      if (m === undefined) continue
      const d = Shapes.drawnD(m)
      if (el.getAttribute("d") !== d) el.setAttribute("d", d)
      const op = String(Math.round((m.paint?.opacity ?? 1) * 100) / 100)
      if (el.getAttribute("opacity") !== op) el.setAttribute("opacity", op)
    }
    // The page: one class per touch due, put on at its touch frame; seeking back takes it off again.
    const due = Performer.touchesAt(perf, a.t, a.reduced)
    const want = new Set(due.map((x) => `${x.anchor}\u0000${x.cls}`))
    const marks = allMarks
    for (const key of want) {
      if (rt.applied.has(key)) continue
      const [anchor, cls] = key.split("\u0000") as [string, string]
      for (const el of Dom.elementsOf(rt.doc, anchor, marks)) if (!el.classList.contains(cls)) el.classList.add(cls)
    }
    for (const key of rt.applied) {
      if (want.has(key)) continue
      const [anchor, cls] = key.split("\u0000") as [string, string]
      for (const el of Dom.elementsOf(rt.doc, anchor, marks)) el.classList.remove(cls)
    }
    rt.applied = want
    for (const x of due) {
      const key = `${x.anchor}@${x.at}`
      if (x.action === undefined || rt.fired.has(key)) continue
      rt.fired.add(key)
      const el = Dom.elementsOf(rt.doc, x.anchor, marks)[0]
      if (el instanceof HTMLElement) el.focus({ preventScroll: true })
      if (x.action === "undo") el?.dispatchEvent(new Event("click", { bubbles: true }))
    }
    const bubble = rt.doc.getElementById("ch-bubble")
    const body = byId.get("ch-body")
    if (bubble !== null && body !== undefined) {
      const c = Shapes.centreOf(body)
      const tr = `translate(${Math.round(c.x + 24)}px,${Math.round(c.y - 64)}px)`
      if (bubble.style.transform !== tr) bubble.style.transform = tr
    }
  }
  const Overlay = Mount.make(
    "Overlay",
    {
      args: {
        run: Schema.Number,
        t: Schema.Number,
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
      Stream.callback<typeof Msg.Type>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const send = (m: typeof Msg.Type) => Queue.offerUnsafe(queue, m)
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
                records.some((r) =>
                  r.type === "childList" && [...r.addedNodes].some((n) => n instanceof Element && n.matches(".empty"))
                )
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

  // UPDATE ------------------------------------------------------------------------------------------------------
  const motion = (m: Model) => effective(m.setting, m.os)
  const fresh = () => {
    rt.applied = new Set()
    rt.fired = new Set()
  }
  /** Starts steps: from home, or cutting into what plays, keeping its velocity. */
  const begin = (m: Model, steps: ReadonlyArray<Step>, scroll: boolean): Model => {
    const stage = rt.stage
    if (stage === undefined) return m
    const reduced = motion(m) !== "full"
    const running = m.playing ? rt.perfs.get(m.run) : undefined
    const perf = running !== undefined && !scroll
      ? Performer.interrupt(running, m.t, steps, stage, reduced)
      : Performer.compile(steps, Verbs.start(stage), stage)
    if (running === undefined || scroll) fresh()
    const run = m.run + 1
    rt.perfs.clear()
    rt.perfs.set(run, perf)
    return {
      ...m,
      run,
      playing: true,
      scroll,
      t: running !== undefined && !scroll ? m.t : 0,
      open: false,
      offer: null,
      mode: "performing"
    }
  }
  const progress = (m: Model, top: number): number => {
    const perf = rt.perfs.get(m.run)
    const stage = rt.stage
    if (perf === undefined || stage === undefined) return m.t
    const ys = perf.steps.map((p) => p.played.end.y)
    const [lo, hi] = [Math.min(...ys) - stage.view.height * 0.6, Math.max(...ys) - stage.view.height * 0.4]
    return Math.max(0, Math.min(1, (top - lo) / Math.max(1, hi - lo))) * perf.duration
  }

  return Html.component({ name: "Character", model: Model, message: Msg }).make({
    init: () => {
      const saved = rt.storage.local?.getItem(Offers.keys.setting)
      const memory = Offers.remembered(rt.storage.session, rt.storage.local)
      return {
        setting: saved === "full" || saved === "reduced" || saved === "off" ? saved : "auto",
        os: false,
        visible: true,
        open: false,
        measured: 0,
        width: 0,
        height: 0,
        run: 0,
        playing: false,
        scroll: false,
        t: 0,
        mode: saved === "off" ? "off" : "resting",
        saying: null,
        said: "",
        offer: null,
        offered: false,
        dismissed: memory.dismissed,
        stopped: memory.stopped,
        signals: [],
        ask: "",
        matches: [],
        edited: false,
        lastScroll: 0,
        top: rt.win.scrollY,
        waiting: null
      } satisfies Model
    },
    update: {
      Measured: ($, { height, start, width }) => {
        const m = { ...$.model, width, height, measured: $.model.measured + 1 }
        if (start?.startsWith("draw:")) return $.set(begin(m, Offers.drawSteps(start.slice(5)), false))
        const tour = tourOf(start)
        if (tour === undefined) return $.set(m)
        const scroll = tour.clock === "scroll" && m.waiting === `scroll:${tour.id}`
        const begun = begin(m, tour.steps, scroll)
        return $.set(scroll ? { ...begun, t: progress(begun, m.top) } : begun)
      },
      Framed: ($, { delta }) => {
        const m = $.model
        const perf = rt.perfs.get(m.run)
        if (perf === undefined || !m.playing) return $.set({ ...m, playing: false })
        const t = m.t + Math.min(delta, 100)
        const said = Performer.events(perf, m.t, t).flatMap((e) =>
          e._tag === "Started" ? (perf.steps.find((p) => p.index === e.step)?.played.says ?? []) : []
        ).at(-1)
        const saying = Performer.sayingAt(perf, t) ?? null
        const mode = Performer.modeAt(perf, t)
        const landing = perf.pending !== undefined && m.t < perf.pending.at && t >= perf.pending.at
          ? perf.pending
          : undefined
        const done = t > perf.duration + 1 && perf.pending === undefined
        const next = {
          ...m,
          t: done ? perf.duration : t,
          saying: done ? null : saying,
          said: said ?? m.said,
          mode: done ? "resting" as const : mode,
          playing: !done
        }
        return landing === undefined
          ? $.set(next)
          : $.set(next).run(Land.make({ edit: landing.edit, show: landing.show }))
      },
      Landed: ($, { ok, words }) => {
        const m = $.model
        const perf = rt.perfs.get(m.run)
        const stage = rt.stage
        if (perf?.pending === undefined || stage === undefined) return $.set({ ...m, said: words })
        const rest = perf.pending.rest
        // Reduced motion plays the same steps (their reduced forms), so both end in the same state.
        const shown = ok && perf.pending.show === "draw"
        const added = ok ? rt.cast.edits[perf.pending.edit]?.added ?? [] : []
        // The page changed and the command read it again out of the frame: play what follows on the new layout.
        const stageNow = stage
        const draws = shown
          ? Verbs.drawAdded(added, perf.end, stageNow).map((p, i) => ({
            step: { _tag: "draw" as const, block: added[i]! },
            played: p
          }))
          : []
        const base = { ...perf, pending: undefined }
        const grown = Performer.append(
          Performer.appendPlayed(base, draws),
          ok ? rest : [{ _tag: "react", kind: "shrug" }],
          stageNow
        )
        rt.perfs.set(m.run, grown)
        return $.set({ ...m, said: words, edited: ok || m.edited, width: stage.width, height: stage.height })
      },
      Pressed: ($, { tour }) => {
        const t = tourOf(tour)
        if (t === undefined) return $.model
        const waiting = t.clock === "scroll" ? `scroll:${t.id}` : null
        return $.set({ ...$.model, waiting, open: false }).run(Measure.make({ start: tour }))
      },
      PressedOffer: ($) => {
        const m = $.model
        const o = m.offer
        if (o === null) return m
        const start = o.tour ?? (o.block === null ? null : `draw:${o.block}`)
        return $.set({ ...m, offer: null }).run(Measure.make({ start }))
      },
      Dismissed: ($) => {
        const m = $.model
        const rule = m.offer?.rule
        if (rule === undefined) return m
        const dismissed = [...m.dismissed, rule]
        return $.set({ ...m, offer: null, dismissed, mode: Performer.next(m.mode, { _tag: "Dismissed" }) })
          .run(Keep.make({ key: Offers.keys.dismissed, value: dismissed.join(" "), local: false }))
      },
      StoppedOffering: ($) =>
        $.set({ ...$.model, offer: null, stopped: true, mode: "resting" }).run(
          Keep.make({ key: Offers.keys.stopped, value: "1", local: true })
        ),
      Stopped: ($) => {
        const perf = rt.perfs.get($.model.run)
        return $.set({
          ...$.model,
          playing: false,
          scroll: false,
          waiting: null,
          t: perf?.duration ?? 0,
          saying: null,
          mode: "resting"
        })
      },
      Toggled: ($) => $.set({ ...$.model, open: !$.model.open }),
      Set: ($, { setting }) => {
        const m = { ...$.model, setting }
        const off = effective(setting, m.os) === "off"
        const perf = rt.perfs.get(m.run)
        const stopped = off && m.playing ? { playing: false, t: perf?.duration ?? 0, saying: null } : {}
        return $.set({ ...m, ...stopped, mode: off ? "off" : Performer.next(m.mode, { _tag: "TurnedOn" }) })
          .run(Keep.make({ key: Offers.keys.setting, value: setting, local: true }))
      },
      OsReduced: ($, { on }) => $.set({ ...$.model, os: on }),
      Visible: ($, { on }) => $.set({ ...$.model, visible: on }),
      Signalled: ($, { signal }) => {
        const m = $.model
        const signals = [...m.signals, signal].slice(-60)
        if (m.offered || m.stopped || m.playing) return $.set({ ...m, signals })
        const o = Offers.decide(signals.map(toSignal), page, { offered: false, dismissed: m.dismissed, stopped: false })
        if (o === undefined) return $.set({ ...m, signals })
        return $.set({
          ...m,
          signals,
          offered: true,
          offer: { label: o.label, rule: o.rule, tour: o.tour ?? null, block: o.block ?? null },
          mode: Performer.next(m.mode, { _tag: "Offered" })
        })
      },
      Changed: ($) => $.set($.model).run(Settle.make({ at: -1 })),
      Scrolled: ($, { at, top }) => {
        const m = { ...$.model, lastScroll: at, top }
        const seek = m.scroll && m.playing ? { t: progress(m, top) } : {}
        return $.set({ ...m, ...seek }).run(Settle.make({ at }))
      },
      Settled: (
        $,
        { at }
      ) => (at === -1 || at === $.model.lastScroll ? $.set($.model).run(Measure.make({ start: null })) : $.model),
      Asked: ($, { text }) =>
        $.set({
          ...$.model,
          ask: text,
          matches: answer(tours, text),
          mode: Performer.next($.model.mode, { _tag: "Typed" })
        }),
      Sent: ($, { text }) => {
        const matches = answer(tours, text)
        const m = { ...$.model, ask: text, matches, mode: Performer.next($.model.mode, { _tag: "Sent" }) }
        const words = matches.length === 0
          ? "No tour answers that yet. The tours on this page are listed above."
          : `${matches.length === 1 ? "One tour answers" : `${matches.length} tours answer`} that: ${
            matches.map((id) => tourOf(id)?.title).join(", ")
          }.`
        return $.set({ ...m, said: words })
      },
      Undo: ($) => $.set($.model).run(UndoEdit.make({})),
      Undone: ($, { words }) =>
        $.set({ ...$.model, said: words, edited: rt.copy !== undefined && rt.last !== undefined })
    },
    subscriptions: ({ model }) => [
      HtmlSubscription.onMediaQuery("(prefers-reduced-motion: reduce)", (on) => Msg.OsReduced({ on })),
      HtmlSubscription.onVisibility((on) => Msg.Visible({ on })),
      HtmlSubscription.onWindow("scroll", (p) => Msg.Scrolled({ top: p.top, at: p.timeStamp })),
      HtmlSubscription.onWindow("resize", () => Msg.Changed()),
      model.playing && !model.scroll && model.visible && effective(model.setting, model.os) !== "off" &&
      HtmlSubscription.onAnimationFrame((delta) => Msg.Framed({ delta }))
    ],
    view: (h, m) => {
      const how = effective(m.setting, m.os)
      const out = m.playing && how !== "off"
      const look = m.edited ? "pencil" : "ink"
      const choice = (value: Setting, label: string) =>
        h.label.key(value).children(
          h.input.attrs({ type: "radio", name: "ch-motion", value, ...(m.setting === value ? { checked: "" } : {}) })
            .on("change", Msg.Set({ setting: value })),
          ` ${label}`
        )
      const tourButton = (t: Tour) =>
        h.li.key(t.id).children(
          h.button.attrs({ type: "button" }).on("click", Msg.Pressed({ tour: t.id })).children(t.title)
        )
      const panel = h.div.attrs({ class: "ch-panel", id: "ch-panel" }).children(
        h.p.children(h.strong("Tours of this page")),
        h.ul(...tours.map(tourButton)),
        h.label.children(
          "Ask about this page ",
          h.input.attrs({ type: "text", value: m.ask, placeholder: "a word, such as draw" })
            .on("input", ({ value }) => Msg.Asked({ text: value }))
            .on("change", ({ value }) => Msg.Sent({ text: value }))
        ),
        m.matches.length === 0 ? null : h.ul(...tours.filter((t) => m.matches.includes(t.id)).map(tourButton)),
        h.fieldset.children(
          h.legend("Motion"),
          choice("auto", "as the system"),
          choice("full", "full"),
          choice("reduced", "reduced"),
          choice("off", "off")
        ),
        m.stopped
          ? null
          : h.button.attrs({ type: "button" }).on("click", Msg.StoppedOffering()).children("Stop offering")
      )
      return h.div.attrs({ class: `ch ${how === "full" ? "" : "ch-still"}` }).children(
        h.el("style").children(style),
        h.svg.attrs({
          id: "ch-overlay",
          class: `ch-${look}${out ? "" : " ch-away"}`,
          width: String(Math.round(m.width)),
          height: String(Math.round(m.height)),
          "aria-hidden": "true"
        }).onMount(Overlay({ run: m.run, t: m.t, reduced: how !== "full", shown: out, scroll: m.scroll })).children(
          ...Shapes.ids.map((id) => h.path.key(id).attrs({ id, class: `ch-${Shapes.role(id)}`, visibility: "hidden" }))
        ),
        h.div.attrs({
          id: "ch-bubble",
          class: "ch-bubble",
          "aria-hidden": "true",
          ...(m.saying === null || !out ? { hidden: "" } : {})
        })
          .children(m.saying ?? ""),
        h.div.attrs({ id: "ch-dock", class: `ch-dock${out ? " ch-out" : ""}` }).onMount(Watch()).children(
          m.offer === null || m.playing ? null : h.div.attrs({ class: "ch-offer" }).children(
            h.button.attrs({ type: "button" }).on("click", Msg.PressedOffer()).children(m.offer.label),
            h.button.attrs({ type: "button", "aria-label": "Dismiss the offer" }).on("click", Msg.Dismissed()).children(
              "×"
            )
          ),
          m.edited
            ? h.button.attrs({ type: "button", id: "ch-undo" }).on("click", Msg.Undo()).children("Undo the edit")
            : null,
          m.playing ? h.button.attrs({ type: "button" }).on("click", Msg.Stopped()).children("Stop the tour") : null,
          m.open ? panel : null,
          how === "off"
            ? h.button.attrs({ type: "button", "aria-expanded": m.open ? "true" : "false" }).on("click", Msg.Toggled())
              .children("Tours")
            : h.button.attrs({
              type: "button",
              class: "ch-me",
              "aria-expanded": m.open ? "true" : "false",
              "aria-label": "Tours of this page"
            })
              .on("click", Msg.Toggled()).children(
                h.svg.attrs({
                  viewBox: "0 0 48 48",
                  width: "48",
                  height: "48",
                  class: `ch-${look}`,
                  "aria-hidden": "true"
                }).children(
                  h.g.attrs({ class: "ch-rest" }).children(
                    ...resting.map((p) => h.path.key(p.id).attrs({ d: p.d, class: p.cls }))
                  )
                )
              )
        ),
        h.div.attrs({ class: "ch-sr", role: "status", "aria-live": "polite" }).children(m.said)
      )
    }
  })
}

const toSignal = (s: Signal): Offers.Signal =>
  s._tag === "InView" || s._tag === "OutOfView" || s._tag === "Selected"
    ? { _tag: s._tag, block: s.block ?? "", at: s.at }
    : { _tag: s._tag, at: s.at }

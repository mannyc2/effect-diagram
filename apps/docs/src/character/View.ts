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
 *
 * The model and messages are in `Model.ts`, the commands in `Commands.ts`, the overlay's painter and the page watcher
 * in `Mounts.ts`; this module is the component: its start, its update, its subscriptions and its view.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Html, HtmlSubscription } from "effect/ui/html"
import { commands } from "./Commands.ts"
import { effective, Model, Msg, namesOf, type Runtime, type Setting, toSignal } from "./Model.ts"
import { mounts } from "./Mounts.ts"
import * as Offers from "./Offers.ts"
import * as Performer from "./Performer.ts"
import { REST } from "./Rig.ts"
import type { Step, Tour } from "./Script.ts"
import * as Shapes from "./Shapes.ts"
import * as Verbs from "./Verbs.ts"

export { effective, type Runtime, type Setting } from "./Model.ts"

const tourWords = (t: Tour): string => String.toLowerCase(Array.join([t.title, ...(t.words ?? [])], " "))

/** The tours whose words meet the question's: what the ask box offers. */
export const answer = (tours: ReadonlyArray<Tour>, text: string): ReadonlyArray<string> => {
  const words = Array.filter(String.split(String.toLowerCase(text), /[^a-z0-9]+/), (w) => w.length >= 3)
  return words.length === 0
    ? []
    : Array.map(Array.filter(tours, (t) => Array.some(words, (w) => String.includes(tourWords(t), w))), (t) => t.id)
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
  Array.flatMap(Shapes.marks({ x: 24, y: 26, rig: REST }), (m) =>
    m._tag === "Path"
      ? [{
        id: m.id,
        d: Shapes.pathD(m.outline),
        cls: `ch-${Shapes.role(m.id)}${String.startsWith(m.id, "ch-eye") ? " ch-eye" : ""}`
      }]
      : [])

/** The line a step that started says, if it says one. */
const saidBy = (perf: Performer.Performance, e: Performer.Event): ReadonlyArray<string> =>
  e._tag === "Started"
    ? Option.toArray(
      Option.flatMapNullishOr(Array.findFirst(perf.steps, (p) => p.index === e.step), (p) => p.played.says)
    )
    : []

export const make = (rt: Runtime) => {
  // Made once: the view runs every frame a tour plays, and neither changes.
  const style = CSS + Shapes.overlayCss("ink") + Shapes.overlayCss("pencil")
  const resting = restingPaths()
  const tours = rt.cast.tours
  const tourOf = (id: string | null) => Option.getOrUndefined(Array.findFirst(tours, (t) => t.id === id))
  const page: Offers.Page = { diagrams: rt.cast.offers.diagrams, codes: rt.cast.offers.codes, tours }
  const names = namesOf(rt.cast)
  const { Keep, Land, Measure, Settle, UndoEdit } = commands(rt, names)
  const { Overlay, Watch } = mounts(rt, names)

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
    const ys = Array.map(perf.steps, (p) => p.played.end.y)
    const [lo, hi] = [
      Number.ReducerMin.combineAll(ys) - stage.view.height * 0.6,
      Number.ReducerMax.combineAll(ys) - stage.view.height * 0.4
    ]
    return Number.clamp((top - lo) / Math.max(1, hi - lo), { minimum: 0, maximum: 1 }) * perf.duration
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
        if (start !== null && String.startsWith(start, "draw:")) {
          return $.set(begin(m, Offers.drawSteps(String.slice(start, 5)), false))
        }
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
        const said = Array.flatMap(Performer.events(perf, m.t, t), (e) => saidBy(perf, e)).at(-1)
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
          ? Array.map(Verbs.drawAdded(added, perf.end, stageNow), (p, i) => ({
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
          .run(Keep.make({ key: Offers.keys.dismissed, value: Array.join(dismissed, " "), local: false }))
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
        const o = Offers.decide(Array.map(signals, toSignal), page, {
          offered: false,
          dismissed: m.dismissed,
          stopped: false
        })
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
            Array.join(Array.map(matches, (id) => tourOf(id)?.title ?? ""), ", ")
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
        h.ul(...Array.map(tours, tourButton)),
        h.label.children(
          "Ask about this page ",
          h.input.attrs({ type: "text", value: m.ask, placeholder: "a word, such as draw" })
            .on("input", ({ value }) => Msg.Asked({ text: value }))
            .on("change", ({ value }) => Msg.Sent({ text: value }))
        ),
        m.matches.length === 0
          ? null
          : h.ul(...Array.map(Array.filter(tours, (t) => m.matches.includes(t.id)), tourButton)),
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
          width: globalThis.String(Math.round(m.width)),
          height: globalThis.String(Math.round(m.height)),
          "aria-hidden": "true"
        }).onMount(Overlay({ run: m.run, t: m.t, reduced: how !== "full", shown: out, scroll: m.scroll })).children(
          ...Array.map(
            Shapes.ids,
            (id) => h.path.key(id).attrs({ id, class: `ch-${Shapes.role(id)}`, visibility: "hidden" })
          )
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
                    ...Array.map(resting, (p) => h.path.key(p.id).attrs({ d: p.d, class: p.cls }))
                  )
                )
              )
        ),
        h.div.attrs({ class: "ch-sr", role: "status", "aria-live": "polite" }).children(m.said)
      )
    }
  })
}

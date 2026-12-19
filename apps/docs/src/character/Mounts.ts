/**
 * The character's two mounts. The overlay plays what the reader starts, with the docs site as its host (`Site.ts`): a
 * tour in real time on a live line (DESIGN-3 §15), its chapters told in turn and each edit landed at its moment, and
 * a tour started while one plays told to the same line, from where the character is, at the speed it has; or a tour
 * that follows scroll, planned once and sought as the page scrolls. Either starts at home knowing the poses the
 * page's boards of it have saved (`Site.posesOn`); a pose saved since a line began starts a new one. The moments of
 * what plays say what it does to the page, which step starts and the words it says; a step starting off screen
 * scrolls the page to it. The watcher: the page's signals (a drawing in view, a selection in a code block, an empty
 * search) and changes, as messages.
 */
import * as Host from "effect-diagram/Host"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberHandle from "effect/FiberHandle"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Mount } from "effect/ui"
import { actors, start } from "./Character.ts"
import type { Lands } from "./Commands.ts"
import type { Reading } from "./Geometry.ts"
import { Msg, type Names, type Runtime } from "./Model.ts"
import * as Offers from "./Offers.ts"
import * as Shapes from "./Shapes.ts"
import * as Site from "./Site.ts"
import { Fact, Saved, type State } from "./State.ts"
import * as Tour from "./Tour.ts"

/** What the overlay plays: the run and what it starts, in which form, whether it shows, and the scroll it follows. */
const Args = Schema.Struct({
  run: Schema.Finite,
  start: Schema.NullOr(Schema.String),
  reduced: Schema.Boolean,
  shown: Schema.Boolean,
  scroll: Schema.Boolean,
  top: Schema.Finite
})
type Args = typeof Args.Type

type Send = (m: Msg) => Effect.Effect<unknown>

/** A live line, for a tour in real time: its scope, and the facts told on it by the id their moments carry. */
interface Live {
  readonly _tag: "Live"
  readonly run: number
  readonly reduced: boolean
  readonly scope: Scope.Closeable
  readonly live: Script.Live<State, Fact>
  readonly facts: Map<string, Fact>
}

/** A planned line, for a tour that follows scroll: its facts, and its touches in order of time. */
interface Scrolled {
  readonly _tag: "Scroll"
  readonly run: number
  readonly line: Script.Line<State, Text.TextMetrics>
  readonly facts: ReadonlyArray<Fact>
  readonly touches: ReadonlyArray<Tour.Timed>
}

type Playing = Live | Scrolled

/** `Playing`'s variants, told apart by tag. */
const { $is: isPlaying } = /*#__PURE__*/ Data.taggedEnum<Playing>()
/** Whether what plays is a live line. */
const isLive = /*#__PURE__*/ isPlaying("Live")
/** Whether what plays is a line that follows scroll. */
const isScrolled = /*#__PURE__*/ isPlaying("Scroll")
/** Whether a fact is a line said. */
const isSaid = /*#__PURE__*/ Fact.isAnyOf(["Said"])

/** The fact that ends a run's chapter: its last move done. */
const REST: Fact = { _tag: "Waited", ms: 0, id: "rest" }

const EMPTY = Scene.empty(1, 1)

const samePoses = Schema.toEquivalence(Schema.Record(Schema.String, Saved))

/** Where a run starts from home: a page's view, knowing the poses the document's boards of the character have saved. */
export const homeOf = (view: Reading["snapshot"]["view"], doc: Document): State => {
  const s = start(view)
  return { ...s, poses: { ...s.poses, ...Site.posesOn(doc) } }
}

/**
 * The page watched for what the character offers on: a drawing it offers coming into view (and a tick once it has
 * stayed), a selection in a code block it offers, a search that finds nothing, and any change to the page. Each sent
 * as a message; what it returns stops the watching.
 */
const watchPage = (rt: Runtime, send: (m: Msg) => void): () => void => {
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
}

/** The mounts of one character, over its runtime, what its page names, and how its edits land. */
export const mounts = (rt: Runtime, names: Names, land: Lands) => {
  const stepsOf = (s: string) =>
    String.startsWith(s, "draw:")
      ? Offers.drawSteps(String.slice(s, 5))
      : Option.match(Array.findFirst(rt.cast.tours, (t) => t.id === s), { onNone: () => [], onSome: (t) => t.steps })
  /** A step starting off screen scrolls the page to show it, from the page as read at scroll end. */
  const follow = (fact: Fact, page: Reading, reduced: boolean): void => {
    const view = page.snapshot.view
    const focus = Tour.focusOf(fact, page.snapshot)
    if (focus === undefined) return
    const above = focus.y < view.y + 40
    const below = focus.y + Math.min(focus.height, view.height * 0.6) > view.y + view.height - 40
    if (above || below) {
      rt.win.scrollTo({ top: Math.max(0, focus.y - view.height * 0.3), behavior: reduced ? "auto" : "smooth" })
    }
  }

  const home = (page: Reading): State => homeOf(page.snapshot.view, rt.doc)

  const player = Effect.fnUntraced(function*(send: Send) {
    const screen = yield* Host.Screen
    const scope = yield* Scope.Scope
    const runner = yield* FiberHandle.make<void, never>()
    const current = yield* Ref.make(Option.none<Playing>())
    let frame = 0
    let words = ""
    let step = -1

    /** A state drawn: on the screen, and its words, when they change, in the bubble. */
    const show = (s: State) =>
      Effect.gen(function*() {
        const scene = { ...EMPTY, marks: Shapes.marksOf(s) }
        yield* Effect.ignore(
          screen.show({ index: frame++, time: Duration.zero, scene, scroll: 0, poses: [], cues: [] })
        )
        if (s.words === words) return
        words = s.words
        yield* send(Msg.Saying({ words: words === "" ? null : words }))
      })

    /** What a moment does: a fact's move beginning says its step, scrolling the page to it; a touch at its moment. */
    const moment = (facts: ReadonlyMap<string, Fact>, reduced: boolean) => (m: Script.Moment) =>
      Effect.gen(function*() {
        const fact = m.id === undefined ? undefined : facts.get(m.id)
        if (fact === undefined) return
        const touch = Tour.touchOf(fact, m.name)
        if (touch !== undefined) Site.touch(rt, names, touch)
        if (m.name !== "leave") return
        if (rt.reading !== undefined) follow(fact, rt.reading, reduced)
        yield* send(Msg.Stepped({ kind: Tour.kindOf(fact), said: isSaid(fact) ? fact.text : null }))
      })

    /** A live line from home, drawn on the screen as it plays, its moments done as they are drawn. */
    const openLive = (run: number, reduced: boolean, first: State) =>
      Effect.gen(function*() {
        const own = yield* Scope.fork(scope, "sequential")
        const facts = new Map<string, Fact>()
        const live = yield* Scope.provide(Script.live(reduced ? actors.reduced : actors.full, first), own)
        yield* Effect.forkIn(Stream.runForEach(live.frames, show), own)
        yield* Effect.forkIn(Stream.runForEach(live.moments, moment(facts, reduced)), own)
        return { _tag: "Live", run, reduced, scope: own, live, facts } as const
      })

    /** A run's chapters told in turn: each edit landed at its moment, what follows told once its move is done. */
    const perform = (p: Live, chapters: ReadonlyArray<Tour.Chapter>) =>
      Effect.gen(function*() {
        const tell = (f: Fact) => {
          const id = `${p.run}/${f.id ?? ""}`
          if (f !== REST && !p.facts.has(id)) p.facts.set(id, f)
          return Effect.forkChild(p.live.tell({ ...f, id }))
        }
        let told = chapters[0]?.facts ?? []
        let i = 0
        for (;;) {
          const edit = chapters[i]?.edit
          yield* Site.placeDrops(rt, told)
          const last = Array.last(yield* Effect.forEach(told, tell, { concurrency: 1 }))
          const rest = yield* tell(REST)
          if (edit === undefined || Option.isNone(last)) {
            yield* Fiber.await(rest)
            break
          }
          yield* Fiber.await(last.value)
          const landed = yield* land(edit.edit, edit.show)
          yield* send(
            Msg.Landed({ ok: landed.ok, words: landed.words, width: landed.page.width, height: landed.page.height })
          )
          yield* Fiber.await(rest)
          yield* SubscriptionRef.set(rt.page, landed.page.snapshot)
          told = Tour.after(landed.ok, edit, landed.added, chapters[i + 1]?.facts ?? [], names.order)
          i = landed.ok ? i + 1 : chapters.length
        }
        yield* send(Msg.Finished())
      })

    /** Where a tour that follows scroll is: its line's time, by how far the page has scrolled past its places. */
    const progress = (p: Scrolled, top: number, page: Reading): number => {
      const ys = Array.map(p.line.states, (s) => s.at.y)
      const view = page.snapshot.view
      const lo = Number.ReducerMin.combineAll(ys) - view.height * 0.6
      const hi = Number.ReducerMax.combineAll(ys) - view.height * 0.4
      const share = Number.clamp((top - lo) / Math.max(1, hi - lo), { minimum: 0, maximum: 1 })
      return share * Duration.toMillis(p.line.duration)
    }

    /** A tour that follows scroll, at the scroll: its state shown, its touches due on the page, its step said. */
    const seek = (p: Scrolled, top: number, page: Reading) =>
      Effect.gen(function*() {
        const t = progress(p, top, page)
        yield* show(yield* p.line.at(t))
        rt.touched = Array.map(Array.filter(p.touches, (x) => x.at <= t), (x) => x.touch)
        Site.reconcile(rt, names, rt.touched)
        const at = Array.findLast(p.line.moments, (m) => m.name === "leave" && Duration.toMillis(m.time) <= t)
        if (Option.isNone(at) || at.value.fact === step) return
        step = at.value.fact
        const fact = p.facts[step]
        if (fact !== undefined) yield* send(Msg.Stepped({ kind: Tour.kindOf(fact), said: null }))
      })

    /** What plays stops: its run cut, its line closed, and a drawing it left half built shown whole. */
    const stop = Effect.gen(function*() {
      const cut = Option.isSome(yield* FiberHandle.get(runner))
      yield* FiberHandle.clear(runner)
      const playing = yield* Ref.getAndSet(current, Option.none())
      if (Option.isSome(playing) && isLive(playing.value)) yield* Scope.close(playing.value.scope, Exit.void)
      if (!cut) return
      for (const el of rt.doc.querySelectorAll(".ch-building")) el.classList.remove("ch-building")
    })

    /** A new run: from home, or told to the live line that plays, from where the character is. */
    const begin = (a: Args, s: string, page: Reading, playing: Option.Option<Playing>) =>
      Effect.gen(function*() {
        const chapters = Tour.chaptersOf(stepsOf(s), names.order)
        const first = home(page)
        const live = Option.filter(playing, (p): p is Live => isLive(p) && p.reduced === a.reduced && !a.scroll)
        const now = yield* Effect.transposeOption(Option.map(live, (p) => SubscriptionRef.get(p.live.current)))
        const same = Option.filter(live, () => Option.exists(now, (c) => samePoses(c.poses, first.poses)))
        if (Option.isNone(same)) {
          yield* stop
          rt.touched = []
          rt.applied = new Map()
          rt.fired = new Set()
          words = ""
          step = -1
        }
        rt.reduced = a.reduced
        yield* SubscriptionRef.set(rt.page, page.snapshot)
        if (a.scroll) {
          const facts = chapters[0]?.facts ?? []
          const line = yield* Script.plan(Script.make(Array.map(facts, Script.after)), actors.full, first)
          const p: Scrolled = { _tag: "Scroll", run: a.run, line, facts, touches: Tour.touches(line, facts, a.reduced) }
          yield* Ref.set(current, Option.some(p))
          return yield* seek(p, a.top, page)
        }
        const p = yield* Option.match(same, {
          onNone: () => openLive(a.run, a.reduced, first),
          onSome: (l) => Effect.succeed({ ...l, run: a.run })
        })
        yield* Ref.set(current, Option.some(p))
        yield* FiberHandle.run(runner, perform(p, chapters))
      })

    return (a: Args) =>
      Effect.gen(function*() {
        const playing = yield* Ref.get(current)
        const page = rt.reading
        if (!a.shown || a.start === null || page === undefined) return yield* stop
        const p = Option.getOrUndefined(playing)
        if (p?.run !== a.run) return yield* begin(a, a.start, page, playing)
        if (isScrolled(p)) yield* seek(p, a.top, page)
      })
  })

  const Overlay = Mount.makeStream(
    "Overlay",
    { args: Args.fields },
    (svg: Element, _args, changes) =>
      Stream.callback<Msg>((queue) =>
        Effect.gen(function*() {
          const play = yield* player((m) => Queue.offer(queue, m))
          return yield* Stream.runForEach(changes, play)
        }).pipe(
          // @effect-diagnostics-next-line strictEffectProvide:off -- the overlay is where the docs site hosts the character
          Effect.provide(Site.layer(rt, names, svg)),
          Effect.provideService(Clock.Clock, Site.frames(rt.win))
        )
      )
  )
  const Watch = Mount.makeStream(
    "Watch",
    {},
    (_node: Element) =>
      Stream.callback<Msg>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => watchPage(rt, (m) => Queue.offerUnsafe(queue, m))),
          (stop) => Effect.sync(stop)
        )
      )
  )
  return { Overlay, Watch }
}

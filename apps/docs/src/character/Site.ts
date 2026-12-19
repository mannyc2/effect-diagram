/**
 * The docs site as a host (DESIGN-3 §15, §19): the library's host services as layers, written here where the host
 * is used; it takes nothing from any other host. Its page is the docs page as `Dom.ts` reads it, set when a run
 * starts and when an edit's move is done. Its screen is the overlay: each frame's marks set on the overlay's paths by id and
 * the bubble put beside the body, the only writes in a frame, all inside the character's own root. Its input is a
 * press on the page: one class on the part (the CSS animates it) and a control's own action; and a live board's
 * part held, carried and let go as a reader's pointer would, the drop read back from the board's model once it has
 * landed (a part that lands elsewhere fails the drop, `script/input` at its fact). Its clock is the page's
 * frames: a run's time moves on as frames come, at most 100 ms a frame, so a run waits while its page is hidden and
 * draws no frame the page would not show.
 */
import * as Host from "effect-diagram/Host"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import type * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { DROP, type DropAsk, LANDED, type Landed, type LandedAsk, MODEL, type ModelAsk } from "../islands/dropAsk.ts"
import * as Dom from "./Dom.ts"
import * as Geo from "./Geometry.ts"
import type { Names, Runtime } from "./Model.ts"
import * as Shapes from "./Shapes.ts"
import { Fact, State } from "./State.ts"
import { pressed, type Touch } from "./Tour.ts"

/** The page a line plays on, from the reference the overlay keeps its reading in. */
const page = (ref: SubscriptionRef.SubscriptionRef<Page.Snapshot>): Layer.Layer<Page.Page> =>
  Layer.succeed(Page.Page, Page.Page.of({ now: SubscriptionRef.get(ref), changes: SubscriptionRef.changes(ref) }))

const keyOf = (t: Touch): string => `${t.anchor}\u0000${t.cls}`

/** The page as touches leave it: each one's class on its anchor's elements, and no other class a run put there. */
export const reconcile = (rt: Runtime, names: Names, due: ReadonlyArray<Touch>): void => {
  const want = new Map(Array.map(due, (t) => [keyOf(t), t] as const))
  for (const [key, t] of want) {
    if (rt.applied.has(key)) continue
    for (const el of Dom.elementsOf(rt.doc, t.anchor, names.marks)) {
      if (!el.classList.contains(t.cls)) el.classList.add(t.cls)
    }
  }
  for (const [key, t] of rt.applied) {
    if (want.has(key)) continue
    for (const el of Dom.elementsOf(rt.doc, t.anchor, names.marks)) el.classList.remove(t.cls)
  }
  rt.applied = want
}

/** A touch put on the page at its moment, and its control's action fired once a run: focused, and undo pressed. */
export const touch = (rt: Runtime, names: Names, t: Touch): void => {
  rt.touched = [...rt.touched, t]
  reconcile(rt, names, rt.touched)
  if (t.action === undefined || rt.fired.has(t.anchor)) return
  rt.fired.add(t.anchor)
  const el = Dom.elementsOf(rt.doc, t.anchor, names.marks)[0]
  if (el instanceof HTMLElement) el.focus({ preventScroll: true })
  if (t.action === "undo") el?.dispatchEvent(new Event("click", { bubbles: true }))
}

/** A drop, by the keys of its part and the part it goes into on their live board. */
interface Drop {
  readonly part: string
  readonly into: string
}

/** A drop's parts on their live board: none for a drop at a value, or off a board. */
const dropOf = (doc: Document, f: { readonly part: string; readonly into?: string | undefined }) =>
  Option.map(
    Option.all([Dom.boardOf(doc, f.part), Dom.boardOf(doc, f.into ?? "")]),
    ([on, into]): Drop => ({ part: on.part, into: into.part })
  )

/**
 * A release read back: where its board's model puts the part once the drop has landed. A part in another part than
 * the one its drop named fails the drop's contact, which the live line takes as `script/input` at the fact; where the
 * board doesn't say, the drop stands.
 */
const landing = (drop: Drop, landed: Option.Option<Landed>): Effect.Effect<void, Host.HostError> =>
  Option.match(Option.filter(landed, (l) => !l.inside), {
    onNone: () => Effect.void,
    onSome: (l) =>
      Effect.fail(
        new Host.HostError({ operation: "perform", reason: `${drop.part} is in ${l.where}, not ${drop.into}` })
      )
  })

/**
 * A press on the page: its part pressed (pulsed in reduced motion). A grip on a live board's part, the held point on
 * each frame after it, and the release: the board's pointer pressed, moved and let go there (`Dom.pointer`). Before
 * the pointer is let go, the board is asked where the part is once the drop lands, and the release waits on it.
 */
const input = (rt: Runtime, names: Names): Layer.Layer<Host.Input> => {
  let held: Element | undefined
  const send = (type: "pointerdown" | "pointermove" | "pointerup", at: Page.Point | undefined) =>
    held === undefined || at === undefined ? undefined : Dom.pointer(rt.win, held, type, at)
  const release = (f: { readonly part: string; readonly into?: string | undefined }, at: Page.Point | undefined) => {
    const island = held
    held = undefined
    if (island === undefined || at === undefined) return Effect.void
    const up = (): void => void Dom.pointer(rt.win, island, "pointerup", at)
    return Option.match(dropOf(rt.doc, f), {
      onNone: () => Effect.sync(up),
      onSome: (drop) =>
        Effect.callback<Option.Option<Landed>>((resume) => {
          const detail: LandedAsk = { ...drop, reply: (l) => resume(Effect.succeed(Option.fromNullishOr(l))) }
          island.dispatchEvent(new CustomEvent(LANDED, { detail }))
          up()
        }).pipe(
          Effect.timeoutOption(1000),
          Effect.flatMap((landed) => landing(drop, Option.flatten(landed)))
        )
    })
  }
  return Layer.succeed(
    Host.Input,
    Host.Input.of({
      perform: ({ fact, point }) =>
        Script.ContactFact.matchOrElse(fact, {
          Dropped: (f) => release(f, point),
          Pressed: (f) => Effect.sync(() => touch(rt, names, pressed(f.part, rt.reduced))),
          Held: (f) =>
            Effect.sync(() => {
              held = Option.getOrUndefined(Dom.boardOf(rt.doc, f.part))?.island
              send("pointerdown", point)
            })
        }, () => Effect.void),
      move: (point) => Effect.sync(() => send("pointermove", point))
    })
  )
}

const decodeState = Schema.decodeUnknownOption(State)

/** The poses the page's live boards of the character have saved (a drop on one saves `yours`), by their models. */
export const posesOn = (doc: Document): State["poses"] =>
  Array.reduce(doc.querySelectorAll("[data-island=\"Board\"]"), {}, (poses: State["poses"], island) => {
    let model: unknown
    const detail: ModelAsk = { reply: (m) => (model = m) }
    island.dispatchEvent(new CustomEvent(MODEL, { detail }))
    return Option.match(decodeState(model), { onNone: () => poses, onSome: (s) => ({ ...poses, ...s.poses }) })
  })

/** Whether a fact is a drop of a part held. */
const isDropped = /*#__PURE__*/ Fact.isAnyOf(["Dropped"])

/** Where a part dropped lands, its box in document px, as the live board it is on answers: none where it can't. */
const dropAt = (rt: Runtime, parts: Page.Snapshot["parts"], f: Extract<Fact, { _tag: "Dropped" }>) => {
  const found = Option.all([HashMap.get(parts, f.part), Dom.boardOf(rt.doc, f.part), Dom.boardOf(rt.doc, f.into ?? "")])
  if (Option.isNone(found)) return Effect.succeedNone
  const [{ box }, on, into] = found.value
  const at = { x: Geo.grip(box).x - rt.win.scrollX, y: Geo.grip(box).y - rt.win.scrollY }
  return Effect.callback<Option.Option<Page.Box>>((resume) => {
    const moved = (q: Page.Point): Page.Box => ({ ...box, x: box.x + q.x - at.x, y: box.y + q.y - at.y })
    const reply = (q?: Page.Point) => resume(Effect.succeed(Option.map(Option.fromNullishOr(q), moved)))
    const detail: DropAsk = { part: on.part, into: into.part, at, reply }
    on.island.dispatchEvent(new CustomEvent(DROP, { detail }))
  }).pipe(Effect.timeoutOption(1000), Effect.map(Option.flatten))
}

/**
 * The places the drops among `facts` land, set on the page before they are told: the live board each part is on
 * asked where the part, gripped where the body grips it, goes in the state its drop names (`Drag.targetOf`,
 * islands/Carry.ts).
 */
export const placeDrops = (rt: Runtime, facts: ReadonlyArray<Fact>) =>
  Effect.gen(function*() {
    const snapshot = yield* SubscriptionRef.get(rt.page)
    let parts = snapshot.parts
    for (const f of Array.filter(facts, isDropped)) {
      const box = yield* dropAt(rt, snapshot.parts, f)
      if (Option.isSome(box)) parts = HashMap.set(parts, Geo.dropKey(f.part, f.into ?? ""), { box: box.value })
    }
    if (parts !== snapshot.parts) yield* SubscriptionRef.set(rt.page, { ...snapshot, parts })
  })

const setAttribute = (el: Element, name: string, value: string): void => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}

/** The overlay: each mark of a frame's picture on the path of its id, every other path hidden, the bubble beside it. */
const screen = (svg: Element, doc: Document): Layer.Layer<Host.Screen> => {
  const found = new Map<string, Element>()
  const elementOf = (id: string): Element | null => {
    const known = found.get(id)
    const el = known?.isConnected === true ? known : svg.querySelector(`#${id}`)
    if (el !== null) found.set(id, el)
    return el
  }
  const paint = (marks: ReadonlyArray<Shapes.Mark>): void => {
    const byId = new Map(Array.map(marks, (m) => [m.id, m] as const))
    for (const id of Shapes.ids) {
      const el = elementOf(id)
      const m = byId.get(id)
      if (el === null) continue
      setAttribute(el, "visibility", m === undefined ? "hidden" : "visible")
      if (m === undefined) continue
      setAttribute(el, "d", Shapes.drawnD(m))
      setAttribute(el, "opacity", globalThis.String(Number.round(m.paint?.opacity ?? 1, 2)))
    }
    const body = byId.get("ch-body")
    const bubble = doc.getElementById("ch-bubble")
    if (body === undefined || bubble === null) return
    const c = Shapes.centreOf(body)
    const tr = `translate(${Math.round(c.x + 24)}px,${Math.round(c.y - 64)}px)`
    if (bubble.style.transform !== tr) bubble.style.transform = tr
  }
  return Layer.succeed(Host.Screen, Host.Screen.of({ show: (frame) => Effect.sync(() => paint(frame.scene.marks)) }))
}

/**
 * The docs site as the overlay's host: its screen, its page, its input, and text measured on a canvas (a line never
 * draws text: the character's drawing is its own).
 */
export const layer = (
  rt: Runtime,
  names: Names,
  svg: Element
): Layer.Layer<Host.Screen | Host.Input | Page.Page | Text.TextMetrics> =>
  Layer.mergeAll(screen(svg, rt.doc), page(rt.page), input(rt, names), Text.layerCanvas)

/** A run's clock: the page's frames, each moving its time on by the time since the frame before, at most 100 ms. */
export const frames = (win: Window): Clock.Clock => {
  const waiting = new Set<{ readonly until: number; readonly wake: () => void }>()
  let time = 0
  let last = -1
  let asked = false
  const ask = (): void => {
    if (asked) return
    asked = true
    win.requestAnimationFrame(frame)
  }
  const frame = (stamp: number): void => {
    asked = false
    time += last < 0 ? 0 : Number.clamp(stamp - last, { minimum: 0, maximum: 100 })
    last = stamp
    for (const w of [...waiting]) {
      if (w.until > time + 0.5) continue
      waiting.delete(w)
      w.wake()
    }
    if (waiting.size > 0) ask()
    else last = -1
  }
  const nanos = (): bigint => BigInt(Math.round(time * 1e6))
  return {
    currentTimeMillisUnsafe: () => time,
    currentTimeMillis: Effect.sync(() => time),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep: (duration) =>
      Effect.callback<void>((resume) => {
        const w = { until: time + Duration.toMillis(duration), wake: () => resume(Effect.void) }
        waiting.add(w)
        ask()
        return Effect.sync(() => waiting.delete(w))
      })
  }
}

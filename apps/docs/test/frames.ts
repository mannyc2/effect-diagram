/**
 * No page element moved frame by frame (step 14's gate, R-CHAR-50): every tour plays in the character as the
 * browser mounts it (`BrowserHost.mount`), on its page's markup in happy-dom, in full and reduced motion, the test
 * stepping the frames (a tour that follows scroll steps on scroll events instead). A tour's clock is the page's
 * frames (src/character/Site.ts), which it asks of the document's window: the test fires them through the window's
 * `requestAnimationFrame` on a clock of its own. Each frame's mutations outside the character's own root are
 * recorded: a struck page element gets at most one class change per touch, a class and nothing else, no other
 * attribute or style changes on the page, and the page's markup changes only when an edit lands. No layout is read
 * inside a frame: the page's boxes come from a stub that answers with the test layout and notes when it is asked.
 *
 * The tours take about a minute in all, so four test files share them (frames-*.test.ts, in happy-dom): each plays one
 * setting on every other page, and vitest runs the four on workers side by side. Each file imports this module afresh
 * and so has its own stubs.
 */
import { afterAll, beforeAll, describe, expect, it } from "@effect/vitest"
import * as Page from "effect-diagram/Page"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { BrowserHost } from "effect/ui/html"
import * as Dom from "../src/character/Dom.ts"
import type { Reading } from "../src/character/Geometry.ts"
import { namesOf } from "../src/character/Model.ts"
import * as Character from "../src/character/pages.ts"
import { Step, type Tour } from "../src/character/Script.ts"
import { make, type Runtime } from "../src/character/View.ts"
import { layout, layoutAfter } from "./layout.ts"
import { load } from "./load.ts"
import { type TourPage, tourPages } from "./tourPages.ts"

const pages = await load(tourPages)
const casts = await load(Effect.forEach(pages, (p) => Character.castOf(p.facts), { concurrency: 1 }))
/** Whether a step edits the page. */
const isEdit = /*#__PURE__*/ Step.isAnyOf(["edit"])

// THE LAYOUT STUB: boxes from the test layout, in client px; every read noted, with whether a frame was running.
// pattern-exception: PAT-14 — the stubs patch the window and the elements' prototypes for the whole file (beforeAll), so what they share, the page mounted, the reads noted and the frame clock, is the file's
/* oxlint-disable effect-diagram/no-module-let */
let inFrame = false
let reads = { inFrame: 0, outside: 0 }
let current: { readonly page: TourPage; readonly cast: Character.Cast; readonly rt: Runtime } | undefined
// What the stubs replace, to put back after the tests. The methods are read as values (`Reflect.get`): they are put
// back, never called.
const proto = {
  rect: Reflect.get(Element.prototype, "getBoundingClientRect") as Element["getBoundingClientRect"],
  ctm: Reflect.get(SVGGraphicsElement.prototype, "getScreenCTM") as SVGGraphicsElement["getScreenCTM"],
  style: window.getComputedStyle,
  raf: window.requestAnimationFrame,
  caf: window.cancelAnimationFrame,
  now: Reflect.get(window.performance, "now") as Performance["now"]
}
// THE FRAMES: the window's requestAnimationFrame on a clock the test moves.
let clock = 0
let ids = 0
/* oxlint-enable effect-diagram/no-module-let */
const due = new Map<number, FrameRequestCallback>()
const fire = (delta: number) => {
  clock += delta
  const now = [...due.values()]
  due.clear()
  for (const cb of now) cb(clock)
}
/**
 * A read is in a frame when it runs inside the frame callback (the update and any command it starts at once), or in
 * the overlay's painter, which runs each frame's paint on Effect UI's scheduler just after it.
 */
const note = () => {
  if (inFrame || /\bat paint\b/.test(new Error().stack ?? "")) reads.inFrame++
  else reads.outside++
}
const pageNow = (): Reading | undefined => {
  if (current === undefined) return undefined
  const { page, rt } = current
  return rt.copy === undefined ? layout(page.facts) : layoutAfter(page.facts, rt.copy)
}
const anchorOf = (el: Element): string | undefined => {
  if (current === undefined) return undefined
  for (const [name, sel] of Record.toEntries(Dom.controls)) if (el.matches(sel)) return `ui:${name}`
  const mark = el.getAttribute("data-mark")
  let block: Element | null = el
  const known = new Set([
    ...Array.map(current.page.facts.blocks, (b) => b.id),
    ...Array.flatMap(Record.values(current.cast.edits), (e) => e.added)
  ])
  while (block !== null && !known.has(block.id)) block = block.parentElement
  if (block === null) return undefined
  if (mark === null) return block === el ? block.id : undefined
  const marks = {
    ...current.cast.marks,
    ...Object.assign({}, ...Array.map(Record.values(current.cast.edits), (e) => e.marks))
  }
  return Option.getOrUndefined(
    Array.findFirst(
      Record.toEntries(marks),
      ([a, ms]) => String.startsWith(a, `${block.id}#`) && (ms as ReadonlyArray<string>).includes(mark)
    )
  )?.[0]
}
beforeAll(() => {
  Element.prototype.getBoundingClientRect = function(this: Element) {
    note()
    const a = anchorOf(this)
    const page = pageNow()
    const b = a === undefined || page === undefined
      ? undefined
      : Option.getOrUndefined(HashMap.get(page.snapshot.parts, a))?.box
    const [x, y, w, h] = b === undefined
      ? [0, 0, 0, 0]
      : [b.x - window.scrollX, b.y - window.scrollY, b.width, b.height]
    return new DOMRect(x, y, w, h)
  }
  SVGGraphicsElement.prototype.getScreenCTM = function() {
    note()
    return null as unknown as DOMMatrix
  }
  window.getComputedStyle = (el: Element, pseudo?: string | null) => {
    note()
    return proto.style.call(window, el, pseudo)
  }
  window.requestAnimationFrame = (cb: FrameRequestCallback) => {
    due.set(++ids, cb)
    return ids
  }
  window.cancelAnimationFrame = (id: number) => {
    due.delete(id)
  }
  window.performance.now = () => clock
})
afterAll(() => {
  Element.prototype.getBoundingClientRect = proto.rect
  SVGGraphicsElement.prototype.getScreenCTM = proto.ctm
  window.getComputedStyle = proto.style
  window.requestAnimationFrame = proto.raf
  window.cancelAnimationFrame = proto.caf
  window.performance.now = proto.now
})

/** A millisecond of the test's real time. */
const tick = Effect.sleep(1)
/** Until the work queued for the event loop's next turn has run. */
const drained = Effect.callback<void>((resume) => {
  const id = setImmediate(() => resume(Effect.void))
  return Effect.sync(() => clearImmediate(id))
})

interface Played {
  readonly frames: number
  /** Per page element, how many class changes it had, and how many touches named it. */
  readonly classes: ReadonlyArray<
    { readonly el: string; readonly changes: number; readonly touches: number; readonly frames: number }
  >
  readonly writes: ReadonlyArray<string>
  readonly markupFrames: number
  readonly edits: number
  readonly reads: { readonly inFrame: number; readonly outside: number }
  /** How many frames set the body's outline. */
  readonly painted: number
  readonly ended: boolean
}

/** Puts the page's markup in the document and mounts the character over it, as the browser does. */
const mount = (page: TourPage, cast: Character.Cast, setting: "full" | "reduced") =>
  Effect.gen(function*() {
    document.body.innerHTML = page.html
    window.scrollTo(0, 0)
    const root = document.createElement("div")
    root.id = "ch-root"
    document.body.append(root)
    const rt: Runtime = {
      cast,
      doc: document as unknown as Document,
      win: window as unknown as Window,
      reading: undefined,
      page: yield* SubscriptionRef.make(Page.snapshotOf({}, { x: 0, y: 0, width: 0, height: 0 })),
      reduced: false,
      touched: [],
      applied: new Map(),
      fired: new Set(),
      copy: undefined,
      original: undefined,
      last: undefined,
      // The visible setting, remembered: reduced motion as the reader chose it.
      storage: {
        local: {
          getItem: (k: string) => (k === "ch-motion" ? setting : null),
          setItem: () => {}
        } as unknown as Storage,
        session: undefined
      }
    }
    current = { page, cast, rt }
    due.clear()
    yield* Layer.build(
      BrowserHost.mount(make(rt), {}, root, { head: false, key: "character" }).pipe(
        Layer.provide(BrowserHost.layer({ document: document as unknown as Document }))
      )
    )
    return { root, rt }
  })

/** Each mutation of the document, with the frame it came in. */
type Records = ReadonlyArray<{ readonly frame: number; readonly r: MutationRecord }>

/** Whether the character's overlay is in view, playing. */
const playing = () => {
  const overlay = document.querySelector("#ch-overlay")?.getAttribute("class")
  return typeof overlay === "string" && !String.includes(overlay, "ch-away")
}

/**
 * Presses the tour in the character's panel and steps its frames to its end, noting the document's mutations from
 * then on; and the frame it stopped at (2000 when it never ended).
 */
const press = (tour: Tour) =>
  Effect.gen(function*() {
    const records: Array<{ readonly frame: number; readonly r: MutationRecord }> = []
    let frame = 0
    const mo = new MutationObserver((rs) => {
      for (const r of rs) records.push({ frame, r })
    })
    for (let i = 0; i < 20; i++) yield* tick
    document.querySelector<HTMLElement>(".ch-me")?.click()
    yield* tick
    const buttons = [...document.querySelectorAll<HTMLElement>("#ch-panel li button")]
    const button = Option.getOrUndefined(Array.findFirst(buttons, (b) => b.textContent === tour.title))
    if (button === undefined) throw new Error(`${tour.id}: no button`)
    button.click()
    for (let i = 0; i < 10; i++) yield* tick
    mo.observe(document.body, { subtree: true, attributes: true, attributeOldValue: true, childList: true })
    reads = { inFrame: 0, outside: 0 }
    for (frame = 1; frame < 2000 && playing(); frame++) {
      inFrame = true
      if (tour.clock === "scroll") {
        window.scrollTo(0, frame * 24)
        window.dispatchEvent(new Event("scroll"))
      } else fire(32)
      inFrame = false
      yield* drained
      yield* tick
      for (const r of mo.takeRecords()) records.push({ frame, r })
      // A tour that follows scroll plays as the reader scrolls the page through, top to bottom.
      if (tour.clock === "scroll" && frame * 24 > (pageNow()?.height ?? 4000)) break
    }
    mo.disconnect()
    return { records: records as Records, frames: frame }
  })

/** How many touches of the run name each page element. */
const touchesOn = (rt: Runtime, cast: Character.Cast): ReadonlyMap<Element, number> => {
  const { marks } = namesOf(cast)
  const touchesOf = new Map<Element, number>()
  for (const t of rt.touched) {
    for (const el of Dom.elementsOf(document as unknown as Document, t.anchor, marks)) {
      touchesOf.set(el, (touchesOf.get(el) ?? 0) + 1)
    }
  }
  return touchesOf
}

/** The attribute changes on the page: each element's class changes and the frames they came in, and any other. */
const changesOf = (outside: Records) => {
  const byEl = new Map<Element, { changes: number; frames: Set<number> }>()
  const writes: Array<string> = []
  for (const { frame: f, r } of outside) {
    if (r.type !== "attributes") {
      continue
    }
    const el = r.target as Element
    if (r.attributeName !== "class") {
      writes.push(`frame ${f}: ${String.toLowerCase(el.tagName)}#${el.id} ${r.attributeName}`)
      continue
    }
    const seen = byEl.get(el) ?? { changes: 0, frames: new Set<number>() }
    seen.changes++
    seen.frames.add(f)
    byEl.set(el, seen)
  }
  return { byEl, writes }
}

/** Mounts the character on a page, presses a tour and plays it to its end, frame by frame. */
const play = (
  page: TourPage,
  cast: Character.Cast,
  tourId: string,
  setting: "full" | "reduced"
): Effect.Effect<Played> =>
  Effect.scoped(Effect.gen(function*() {
    const { root, rt } = yield* mount(page, cast, setting)
    const tour = Option.getOrThrow(Array.findFirst(cast.tours, (t) => t.id === tourId))
    const { records, frames } = yield* press(tour)
    const outside = Array.filter(records, ({ r }) => !root.contains(r.target) && r.target !== root)
    const painted = Array.filter(records, ({ r }) =>
      r.type === "attributes" && r.attributeName === "d" && (r.target as Element).id === "ch-body").length
    const touchesOf = touchesOn(rt, cast)
    const { byEl, writes } = changesOf(outside)
    const markup = new Set(Array.map(
      Array.filter(outside, ({ r }) =>
        r.type === "childList"),
      ({ frame: f }) =>
        f
    ))
    return {
      frames,
      classes: Array.map([...byEl], ([el, s]) => ({
        el: `${String.toLowerCase(el.tagName)}#${el.id || el.getAttribute("data-mark")}`,
        changes: s.changes,
        touches: touchesOf.get(el) ?? 0,
        frames: s.frames.size
      })),
      writes,
      markupFrames: markup.size,
      edits: Array.filter(tour.steps, isEdit).length,
      reads: { ...reads },
      painted,
      ended: frames < 2000
    }
  }))

/** The tours of every `of`-th page from page `share`, each played in one setting. */
export const suite = (setting: "full" | "reduced", share: number, of: number) =>
  describe.each(
    Array.filter(Array.map(pages, (p, i) => [p.facts.key, p, i] as const), ([, , i]) => i % of === share)
  )("the character on %s", (_, page, i) => {
    const cast = Option.getOrThrow(casts[i]!)
    for (const tour of cast.tours) {
      it.live(`plays ${tour.id} (${setting}) without moving the page frame by frame or reading layout in a frame`, () =>
        Effect.gen(function*() {
          const run = yield* play(page, cast, tour.id, setting)
          expect(run.ended, "it ends").toBe(true)
          expect(run.frames).toBeGreaterThan(10)
          expect(run.painted, "the overlay drew the character").toBeGreaterThan(0)
          expect(
            run.writes.length,
            `attributes other than a class on the page: ${Array.join(Array.take(run.writes, 3), "; ")}`
          )
            .toBe(0)
          for (const c of run.classes) {
            expect(c.touches, `${c.el} changed with no touch`).toBeGreaterThan(0)
            expect(c.changes, `${c.el}: one class change per touch`).toBeLessThanOrEqual(c.touches)
            expect(c.frames, `${c.el}: changed in frames other than its touches'`).toBeLessThanOrEqual(c.touches)
          }
          expect(run.markupFrames, "the page's markup changes only when an edit lands").toBeLessThanOrEqual(run.edits)
          expect(run.reads.inFrame, "layout reads inside a frame").toBe(0)
        }))
    }
  })

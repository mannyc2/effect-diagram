// @vitest-environment happy-dom
/**
 * The page's scroll, over a board's view (spec 04 §3: given no `wheelBehavior`, "a plain wheel is the page's, so an
 * embedded board never takes the page's scroll", and a swipe on the drawing's ground scrolls the page, feature 62). A
 * wheel or a swipe the board does not take scrolls the nearest element on its way to the page that a hand can scroll
 * that way: one whose `overflow-y`, as the browser computes it, is `auto` or `scroll`, and whose content overflows it.
 * In Chrome the board's box was one. Its `overflow-x:auto`, which lets a drawing wider than the box scroll across, makes
 * its `overflow-y` compute to `auto` (CSS Overflow 3: `visible` beside an axis that is not `visible` or `clip` computes
 * to `auto`), and the live region and the description, each 1 px and set at the box's foot, overflow it by 1 px: its
 * `scrollHeight` 197 over a `clientHeight` of 196. A wheel down 100 over the board scrolled the box 1 px and the page
 * not at all, and a swipe up on the drawing's ground scrolled the box, not the page.
 *
 * Read from the cascade, the view's markup copied into happy-dom, which lays nothing out: no element between the
 * drawing and the page (the drawing's parent up to the board's box) may scroll up or down by a hand, whatever its
 * content, at rest, mid-drag, and with a drawing wider than its box, which scrolls across in it. Worked by hand from
 * the rule above: an element scrolls up or down where its `overflow-y` is `auto` or `scroll`, or `visible` beside an
 * `overflow-x` that is neither `visible` nor `clip`. The check is also run on three planted changes, which it must
 * reject: the box as it was (`overflow-x:auto` alone), the box `overflow:auto`, and the plane scrolling up and down.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"

/** Whether a test host's node is text. */
const isTextNode = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>().$is("Text")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

const escaped = (s: string) =>
  String.replaceAll(String.replaceAll(String.replaceAll(s, "&", "&amp;"), "<", "&lt;"), "\"", "&quot;")

const htmlOf = (n: TestHost.TestNode): string =>
  isTextNode(n)
    ? escaped(n.text)
    : `<${n.tag}${Array.join(Array.map(Record.toEntries(n.attrs), ([k, v]) => ` ${k}="${escaped(v)}"`), "")}>${
      Array.join(Array.map(n.children, htmlOf), "")
    }</${n.tag}>`

/** The view's markup as a page, in happy-dom, a planted change to it made before the first read. */
const pageOf = <M>(t: TestBoard.TestBoard<M>, plant?: (doc: Document) => void) => {
  const body = Array.join(Array.map(t.page.container.children, htmlOf), "")
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${body}</body></html>`, "text/html")
  plant?.(doc)
  return doc
}

/** An element's overflow on each axis as given: by its longhand, else by the shorthand's one or two values. */
const givenOf = (win: Window, e: Element) => {
  const style = win.getComputedStyle(e)
  const read = (p: string) => String.trim(style.getPropertyValue(p))
  const both = Array.filter(String.split(read("overflow"), " "), (v) => v !== "")
  const axis = (p: string, i: number) => {
    const own = read(p)
    return own !== "" ? own : both[Math.min(i, both.length - 1)] ?? "visible"
  }
  return { x: axis("overflow-x", 0), y: axis("overflow-y", 1) }
}

/** Whether a hand scrolls an element up or down where its content overflows: its computed `overflow-y` is either. */
const scrollsUpAndDown = (win: Window, e: Element) => {
  const { x, y } = givenOf(win, e)
  const plain = (v: string) => v === "visible" || v === "clip"
  const computed = y === "visible" && !plain(x) ? "auto" : y
  return computed === "auto" || computed === "scroll"
}

/** The elements between the drawing and the page that a hand scrolls up or down, by tag and class. */
const scrollers = (doc: Document) => {
  const win = doc.defaultView
  const drawing = doc.querySelector("svg.ed-root")
  if (win === null || drawing === null || doc.querySelector(".ed-board") === null) return ["no board drawn"]
  const out: Array<string> = []
  for (let at = drawing.parentElement; at !== null; at = at.parentElement) {
    if (scrollsUpAndDown(win, at)) out.push(`${at.localName}.${at.getAttribute("class")}`)
    if (at.classList.contains("ed-board")) break
  }
  return out
}

/** The planted changes the check must reject, each for an element between the drawing and the page. */
const plants: ReadonlyArray<readonly [string, (doc: Document) => void]> = [
  ["the box as it was, overflow-x:auto alone", (doc) => {
    for (const e of doc.querySelectorAll<HTMLElement>(".ed-board")) {
      e.style.removeProperty("overflow-y")
      e.style.setProperty("overflow-x", "auto")
    }
  }],
  ["the box overflow:auto", (doc) => {
    for (const e of doc.querySelectorAll<HTMLElement>(".ed-board")) {
      e.style.removeProperty("overflow-x")
      e.style.removeProperty("overflow-y")
      e.style.setProperty("overflow", "auto")
    }
  }],
  ["the plane scrolling up and down", (doc) => {
    for (const e of doc.querySelectorAll<HTMLElement>(".ed-plane")) e.style.setProperty("overflow-y", "auto")
  }]
]

/** Nothing between the drawing and the page scrolls up or down, and each planted change makes something do so. */
const checked = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.sync(() => {
    expect(scrollers(pageOf(t))).toEqual([])
    for (const [name, plant] of plants) {
      expect({ plant: name, rejected: scrollers(pageOf(t, plant)).length > 0 }).toEqual({ plant: name, rejected: true })
    }
  })

describe("BoardView: a wheel or a swipe the board does not take scrolls the page", () => {
  it.effect("a board at rest: nothing between its drawing and the page scrolls up or down", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      yield* checked(t)
    })))

  it.effect("a board mid-drag: nothing between its drawing and the page scrolls up or down", () =>
    run(Effect.gen(function*() {
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 640 })
      // Write the docs, Todo's first card (192 x 56 at (32, 76)), pressed on it and carried 40 px right.
      yield* t.answer(TrackGestures.name, Gesture.Down({ x: 128, y: 94, pointer: 1 }))
      for (let i = 1; i <= 4; i++) {
        yield* t.answer(TrackGestures.name, Gesture.Move({ x: 128 + 10 * i, y: 94, pointer: 1 }))
        yield* t.frame(16)
      }
      expect(t.page.container.children.length > 0 && t.marks().size > 0).toBe(true)
      yield* checked(t)
    })))

  it.effect("a drawing wider than its box, which scrolls across in it: nothing scrolls up or down", () =>
    run(Effect.gen(function*() {
      // A Kanban 120 px wide: its narrowest form needs more. The plane keeps the drawing's width as its least, so the
      // box scrolls it across.
      const t = yield* TestBoard.make(Kanban)(kanban, { width: 120 })
      const doc = pageOf(t)
      expect(String.includes("min-width")(doc.querySelector(".ed-plane")?.getAttribute("style") ?? "")).toBe(true)
      yield* checked(t)
    })))
})

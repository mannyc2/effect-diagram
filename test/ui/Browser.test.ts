// @vitest-environment happy-dom
/**
 * What a board does in a browser, as `effect-diagram/ui` hears it there: the DOM's events on a board's element
 * heard as the core's events by `Board.ObserveBoard`, a still's room by `Still.MeasureStill`, and the focus and
 * preparation Commands (`Board.FocusBoardMark`, `Board.PrepareBoard`). Mounted onto happy-dom through
 * `BrowserHost.mountEffect` so every real DOM listener and cleanup runs end-to-end.
 */
import { Component, Mount } from "@effect/ui"
import { BrowserHost, Html } from "@effect/ui/html"
import { HtmlPlay } from "@effect/ui/html/testing"
import { TestHost } from "@effect/ui/testing"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import type { Board as Core } from "effect-diagram/board"
import { Board, Still } from "effect-diagram/ui"

type Event = Core.Event

const Host = BrowserHost.layer()

const mountObserved = (options: Readonly<{ zoom?: string }> = {}) =>
  Effect.gen(function*() {
    const heard: Array<Event> = []
    const container = document.createElement("div")
    document.body.append(container)
    const Harness = Html.component({ name: "ObserveHarness", model: Schema.Null, message: Schema.Any }).make({
      init: () => null,
      update: ($, message) => {
        heard.push(message as Event)
        return $.model
      },
      view: (h) =>
        h.figure
          .attr("id", "board")
          .onMount(Board.ObserveBoard())
          .children(
            h.div
              .class("ed-plane")
              .attr("data-zoom", options.zoom)
              .children(
                h.div.class("ed-ground"),
                h.button.attrs({ "data-mark": "node:a", tabindex: "0" }).children("A"),
                h.div.attrs({ "data-mark": "card:b", "data-drag": "", tabindex: "-1" }).children("B")
              )
          )
    })
    yield* BrowserHost.mountEffect(Harness, {}, container, { head: false })
    const element = container.querySelector("figure")!
    const at = (selector: string): Element => {
      const found = element.querySelector(selector)
      if (found === null) throw new Error(`no ${selector}`)
      return found
    }
    return { element, heard, at, tags: () => heard.map((event) => event._tag).filter((tag) => tag !== "Measured") }
  })

const pointer = (type: string, init: PointerEventInit = {}): PointerEvent =>
  new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, ...init })

const wheel = (deltaY: number, clientX: number, clientY: number, ctrlKey: boolean): WheelEvent => {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY })
  Object.defineProperties(event, { clientX: { value: clientX }, clientY: { value: clientY }, ctrlKey: { value: ctrlKey }, metaKey: { value: false } })
  return event
}

const key = (name: string): KeyboardEvent => new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })

const tick = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 40)))

afterEach(() => {
  document.body.innerHTML = ""
})

describe("a board's element in a browser", () => {
  it.live("sends its room at once, as the core's Measured", () =>
    Effect.gen(function*() {
      const { heard } = yield* mountObserved()
      yield* tick
      expect(heard[0]).toEqual({ _tag: "Measured", width: 0, sizes: {} })
    }).pipe(Effect.provide(Host)))

  it.live("measures a still's room and its cards' copies, and hears nothing else of it: no key, focus, pointer or wheel", () =>
    Effect.gen(function*() {
      const heard: Array<Still.StillMessage> = []
      const container = document.createElement("div")
      document.body.append(container)
      const Harness = Html.component({ name: "StillHarness", model: Schema.Null, message: Still.StillMessage }).make({
        init: () => null,
        update: ($, message) => {
          heard.push(message)
          return $.model
        },
        view: (h) =>
          h.figure
            .onMount(Still.MeasureStill())
            .children(
              h.div
                .class("ed-plane")
                .attr("data-zoom", "1 0 0")
                .children(
                  h.div.class("ed-ground"),
                  h.button.attrs({ "data-mark": "node:a", tabindex: "0" }).children("A"),
                  h.div.attrs({ "data-mark": "card:b", "data-drag": "", tabindex: "-1" }).children("B")
                ),
              h.div.attr("data-measure", "node:a").children("A")
            )
      })
      yield* BrowserHost.mountEffect(Harness, {}, container, { head: false })
      yield* tick
      const element = container.querySelector("figure")!
      document.body.dispatchEvent(key("Escape"))
      const control = element.querySelector(`[data-mark="node:a"]`)
      if (control instanceof HTMLElement) control.focus()
      element.querySelector(".ed-ground")!.dispatchEvent(wheel(100, 5, 6, true))
      element.querySelector(".ed-ground")!.dispatchEvent(pointer("pointerdown", { pointerType: "touch" }))
      element.querySelector(`[data-mark="card:b"]`)!.dispatchEvent(pointer("pointerdown"))
      window.dispatchEvent(pointer("pointerup"))
      yield* tick
      expect(heard).toEqual([Still.StillMessage.Measured({ width: 0, sizes: {} })])
    }).pipe(Effect.provide(Host)))

  it.live("hears Escape anywhere on the page that nothing took, and nothing once unmounted", () =>
    Effect.gen(function*() {
      let atFn!: (selector: string) => Element
      let tagsFn!: () => ReadonlyArray<string>
      yield* Effect.scoped(
        Effect.gen(function*() {
          const { tags, at } = yield* mountObserved()
          atFn = at
          tagsFn = tags
          yield* tick
          document.body.dispatchEvent(key("Escape"))
          document.body.addEventListener("keydown", (event) => event.preventDefault(), { once: true })
          document.body.dispatchEvent(key("Escape"))
          document.body.dispatchEvent(key("a"))
          yield* tick
          expect(tags()).toEqual(["Key"])
        })
      )
      document.body.dispatchEvent(key("Escape"))
      yield* tick
      expect(tagsFn()).toEqual(["Key"])
      const press = pointer("pointerdown")
      atFn(`[data-mark="card:b"]`).dispatchEvent(press)
      expect(press.defaultPrevented).toBe(false)
    }).pipe(Effect.provide(Host)))

  it.live("hears a control focused from the keyboard and left, and a touch, which ends any hover", () =>
    Effect.gen(function*() {
      const { heard, at } = yield* mountObserved()
      yield* tick
      const control = at(`[data-mark="node:a"]`)
      if (control instanceof HTMLElement) control.focus()
      control.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
      at(".ed-ground").dispatchEvent(pointer("pointerdown", { pointerType: "touch" }))
      yield* tick
      expect(heard.filter((event) => event._tag !== "Measured")).toEqual([
        { _tag: "Focused", id: "node:a" },
        { _tag: "Blurred", id: "node:a" },
        { _tag: "Hovered", id: Option.none() }
      ])
    }).pipe(Effect.provide(Host)))

  it.live("hears a drag's pointer: its press where it is on the plane, its moves folded to one a frame, and its release", () =>
    Effect.gen(function*() {
      const { heard, at } = yield* mountObserved()
      yield* tick
      const part = at(`[data-mark="card:b"]`)
      part.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 20 }))
      part.dispatchEvent(pointer("pointermove", { clientX: 30, clientY: 40 }))
      part.dispatchEvent(pointer("pointermove", { clientX: 50, clientY: 60 }))
      yield* tick
      part.dispatchEvent(pointer("pointerup", { clientX: 70, clientY: 80 }))
      yield* tick
      expect(heard.filter((event) => event._tag !== "Measured")).toEqual([
        { _tag: "Grabbed", id: "card:b", at: { x: 10, y: 20 } },
        { _tag: "Moved", at: { x: 50, y: 60 } },
        { _tag: "Released", at: { x: 70, y: 80 } }
      ])
    }).pipe(Effect.provide(Host)))

  it.live("puts a held part back on Escape, which is the drag's and not the board's, and takes no press but the main button's", () =>
    Effect.gen(function*() {
      const { tags, at } = yield* mountObserved()
      yield* tick
      const part = at(`[data-mark="card:b"]`)
      part.dispatchEvent(pointer("pointerdown", { button: 2 }))
      yield* tick
      expect(tags()).toEqual([])
      part.dispatchEvent(pointer("pointerdown"))
      document.body.dispatchEvent(key("Escape"))
      yield* tick
      expect(tags()).toEqual(["Grabbed", "Cancelled"])
      document.body.dispatchEvent(key("Escape"))
      at(`[data-mark="node:a"]`).dispatchEvent(pointer("pointerdown"))
      yield* tick
      expect(tags()).toEqual(["Grabbed", "Cancelled", "Key"])
    }).pipe(Effect.provide(Host)))

  it.live("zooms by a wheel with Control or Command held, on a plane that says its zoom, and pans by a drag of its ground", () =>
    Effect.gen(function*() {
      const { heard, at } = yield* mountObserved({ zoom: "2 10 20" })
      yield* tick
      const ground = at(".ed-ground")
      ground.dispatchEvent(wheel(100, 5, 6, false))
      ground.dispatchEvent(wheel(100, 5, 6, true))
      ground.dispatchEvent(pointer("pointerdown", { clientX: 0, clientY: 0 }))
      window.dispatchEvent(pointer("pointermove", { clientX: 2, clientY: 1 }))
      window.dispatchEvent(pointer("pointermove", { clientX: 12, clientY: 4 }))
      window.dispatchEvent(pointer("pointerup", { clientX: 12, clientY: 4 }))
      yield* tick
      expect(heard.filter((event) => event._tag !== "Measured")).toEqual([
        { _tag: "Wheeled", by: Math.exp(-100 / 200), at: { x: 15, y: 26 } },
        { _tag: "Panned", x: 12, y: 4 }
      ])
      const heardAt: Array<string> = []
      const root = (): void => { heardAt.push("root") }
      document.body.addEventListener("click", root, true)
      ground.addEventListener("click", () => { heardAt.push("ground") })
      ground.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
      expect(heardAt).toEqual([])
      ground.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
      expect(heardAt).toEqual(["root", "ground"])
      document.body.removeEventListener("click", root, true)
    }).pipe(Effect.provide(Host)))

  it.live("leaves the wheel and the ground alone on a plane that doesn't zoom", () =>
    Effect.gen(function*() {
      const { tags, at } = yield* mountObserved()
      yield* tick
      at(".ed-ground").dispatchEvent(wheel(100, 5, 6, true))
      at(".ed-ground").dispatchEvent(pointer("pointerdown"))
      window.dispatchEvent(pointer("pointermove", { clientX: 40, clientY: 40 }))
      yield* tick
      expect(tags()).toEqual([])
    }).pipe(Effect.provide(Host)))
})

describe("what the core asks of the browser", () => {
  it.live("focuses a mark's control on the board of the id", () =>
    Effect.gen(function*() {
      const { element } = yield* mountObserved()
      yield* tick
      const runFocus = (board: string, mark: string) => {
        const Page = Html.component({ name: "FocusHarness", model: Schema.Null, message: Schema.Never }).make({
          init: ($) => $.set(null).run(Board.FocusBoardMark.make({ board, mark })),
          update: ($) => $.model,
          view: (h) => h.div()
        })
        return Effect.gen(function*() {
          yield* HtmlPlay.make(Page, {})
          yield* TestHost.settle
        }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
      }
      yield* runFocus("board", "node:a")
      expect(document.activeElement).toBe(element.querySelector(`[data-mark="node:a"]`))
      yield* runFocus("board", "node:none")
      yield* runFocus("elsewhere", "node:a")
      expect(document.activeElement).toBe(element.querySelector(`[data-mark="node:a"]`))
    }).pipe(Effect.scoped, Effect.provide(Host)))

  it.live("does a press's work a slice at a time, until the work says it's done", () =>
    Effect.gen(function*() {
      let steps = 0
      const Page = Html.component({ name: "PrepHarness", model: Schema.Null, message: Schema.Never }).make({
        init: ($) => $.set(null).run(Board.PrepareBoard.make({ part: "card:b", work: () => ++steps === 3 })),
        update: ($) => $.model,
        view: (h) => h.div()
      })
      yield* HtmlPlay.make(Page, {})
      yield* TestHost.settle
      expect(steps).toBe(3)
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())))

  it.live("gives each slice of the work about 4 ms after a frame, and the next slice the next frame, until a step ends it", () =>
    Effect.gen(function*() {
      const asked = requestAnimationFrame
      let frames = 0
      globalThis.requestAnimationFrame = (callback) => {
        frames += 1
        return asked(callback)
      }
      let steps = 0
      const work = (): boolean => {
        const until = performance.now() + 1
        while (performance.now() < until);
        return ++steps === 12
      }
      const Page = Html.component({ name: "SliceHarness", model: Schema.Null, message: Schema.Never }).make({
        init: ($) => $.set(null).run(Board.PrepareBoard.make({ part: "card:b", work })),
        update: ($) => $.model,
        view: (h) => h.div()
      })
      yield* Effect.gen(function*() {
        yield* HtmlPlay.make(Page, {})
        yield* TestHost.settle
      }).pipe(
        Effect.scoped,
        Effect.provide(TestHost.layer()),
        Effect.ensuring(Effect.sync(() => { globalThis.requestAnimationFrame = asked }))
      )
      expect(steps).toBe(12)
      expect(frames).toBeGreaterThanOrEqual(3)
      expect(frames).toBeLessThanOrEqual(5)
    }))
})
void Mount
void Component

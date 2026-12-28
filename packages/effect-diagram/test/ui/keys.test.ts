// @vitest-environment happy-dom
/**
 * The keys on the board's box as a browser fires them, on the view hydrated over the server's markup, so its input mount
 * listens on a real box. A key the board takes has its default prevented and goes to the board; Tab, a key the board
 * has no use for, a chord no plugin takes, Enter on a link in the drawing, and Enter and Space on a button are the
 * browser's. A field a plugin lays
 * over the board keeps every key, and the page's handlers around the board hear none.
 */
import { expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Html } from "effect/ui/html"
import { ssr, TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { inputsOf } from "./inputs.ts"

/** A plugin that takes Control or Command with `c`, and lays over the board fields and what is none. */
const pluginOf = (heard: Array<string>): BoardView.BoardPlugin<KanbanModel> => ({
  id: "says",
  chord: (key) => key === "c" ? Effect.succeed("Said.") : undefined,
  overlay: (h) =>
    h.div.children(
      h.input.attrs({ id: "handled" }).on("keydown", ({ key }) => {
        heard.push(`field ${key}`)
        return undefined
      }),
      h.input.attrs({ id: "text" }),
      h.input.attrs({ id: "tick", type: "checkbox" }),
      h.textarea.attrs({ id: "lines" }),
      h.select.attrs({ id: "choice" }),
      h.div.attrs({ id: "rich", contenteditable: "true" }),
      h.span.attrs({ id: "knob", tabindex: "0" })
    )
})

const boardOf = (width: number) =>
  Effect.map(Board.make(Kanban, Kanban.guide.example as KanbanModel, { width }), (board) => inputsOf(board))

/**
 * The kanban's board in a page that listens for keys around it, with `within` over it: `press` gives what became of a
 * key, and who heard it.
 */
const shown = Effect.fnUntraced(function*(within?: BoardView.BoardPlugin<KanbanModel>["overlay"]) {
  const { adapter, given } = yield* boardOf(640)
  const heard: Array<string> = []
  const plugins = [pluginOf(heard), { id: "within", overlay: within }]
  const Page = Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      h.div.on("keydown", ({ key }) => {
        heard.push(`page ${key}`)
        return undefined
      }).children(BoardView.make(adapter, { plugins })(h))
  })
  const { container } = yield* ssr(Page, {})
  const box = container.querySelector<HTMLElement>("[role=application]")
  if (box === null) return yield* Effect.die(new Error("the view drew no board"))
  const press = (key: string, held: KeyboardEventInit = {}, on: HTMLElement = box) =>
    Effect.gen(function*() {
      const event = new KeyboardEvent("keydown", { key, ...held, bubbles: true, cancelable: true })
      on.dispatchEvent(event)
      yield* TestHost.settle
      return { prevented: event.defaultPrevented, given: given.splice(0), heard: heard.splice(0) }
    })
  return { box, container, press }
})

const play = Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin))

it.effect("the board's keys are its own, their default prevented; Tab, other chords and what presses a link or a button the browser's", () =>
  Effect.gen(function*() {
    const { box, container, press } = yield* shown()
    const browser = { prevented: false, given: [], heard: [] }
    expect(yield* press("ArrowRight")).toEqual({
      prevented: true,
      given: [{ _tag: "Key", key: "ArrowRight", shift: false }],
      heard: []
    })
    expect(yield* press(" ", { shiftKey: true })).toEqual({
      prevented: true,
      given: [{ _tag: "Key", key: "Space", shift: true }],
      heard: []
    })
    // The pick-up is said once its drag has begun, which a key's own turn does not wait for.
    const status = () => container.querySelector("[role=status]")?.textContent ?? ""
    while (!String.startsWith(status(), "Holding ")) yield* TestHost.settle
    expect(yield* press("Tab")).toEqual(browser)
    expect(yield* press("x", { ctrlKey: true })).toEqual(browser)
    expect(yield* press("c", { ctrlKey: true, altKey: true })).toEqual(browser)
    expect(yield* press("c", { metaKey: true })).toEqual({ prevented: true, given: [], heard: [] })
    expect(status()).toBe("Said.")
    const link = box.appendChild(document.createElement("a"))
    link.href = "#there"
    document.body.append(container)
    link.focus()
    expect(yield* press("Enter", {}, link)).toEqual(browser)
    const button = box.appendChild(document.createElement("button"))
    button.focus()
    expect(yield* press("Enter", {}, button)).toEqual(browser)
    expect(yield* press(" ", {}, button)).toEqual(browser)
    expect(yield* press("ArrowLeft", {}, button)).toMatchObject({ prevented: true, given: [{ key: "ArrowLeft" }] })
    button.blur()
    expect(yield* press("Enter")).toEqual({
      prevented: true,
      given: [{ _tag: "Key", key: "Enter", shift: false }],
      heard: []
    })
  }).pipe(Effect.scoped, play))

it.effect("a field over the board keeps every key, by its own handler or by none, and any other part leaves them", () =>
  Effect.gen(function*() {
    const { container, press } = yield* shown()
    const pressOn = (id: string, key: string, held?: KeyboardEventInit) =>
      Effect.gen(function*() {
        const on = container.querySelector<HTMLElement>(`#${id}`)
        if (on === null) return yield* Effect.die(new Error(`the plugin drew no ${id}`))
        return { on: id, key, ...yield* press(key, held, on) }
      })
    for (const id of ["handled", "text", "tick", "lines", "choice", "rich"]) {
      for (const key of [" ", "0", "-", "+", "=", "ArrowLeft", "Home", "Enter", "Escape", "c"]) {
        const heard = id === "handled" ? [`field ${key}`] : []
        expect(yield* pressOn(id, key, { ctrlKey: key === "c" })).toEqual({
          on: id,
          key,
          prevented: false,
          given: [],
          heard
        })
      }
    }
    expect(yield* pressOn("knob", "ArrowLeft")).toEqual({
      on: "knob",
      key: "ArrowLeft",
      prevented: true,
      given: [{ _tag: "Key", key: "ArrowLeft", shift: false }],
      heard: []
    })
  }).pipe(Effect.scoped, play))

it.effect("a key on a board inside a board's plugin is the inner one's alone", () =>
  Effect.gen(function*() {
    const inner = yield* boardOf(320)
    const { box, press } = yield* shown((h) => h.div.attrs({ id: "inner" }).children(BoardView.make(inner.adapter)(h)))
    const on = box.querySelector<HTMLElement>("#inner [role=application]")
    if (on === null) return yield* Effect.die(new Error("the plugin drew no board"))
    expect(yield* press("ArrowLeft", {}, on)).toEqual({ prevented: true, given: [], heard: [] })
    expect(inner.given).toEqual([{ _tag: "Key", key: "ArrowLeft", shift: false }])
  }).pipe(Effect.scoped, play))

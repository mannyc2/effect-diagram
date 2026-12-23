// @vitest-environment happy-dom
/**
 * The keys on the board's box as a browser fires them, on the view hydrated over the server's markup, so its input mount
 * listens on a real box. A key the board takes has its default prevented and goes to the board; Tab, a key the board
 * has no use for, a chord no plugin takes, and Enter on a link in the drawing are the browser's.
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

it.effect("the board's keys are its own, their default prevented; Tab, other chords and a link's Enter the page's", () =>
  Effect.gen(function*() {
    const board = yield* Board.make(Kanban, Kanban.guide.example as KanbanModel, { width: 640 })
    const { adapter, given } = inputsOf(board)
    const plugin: BoardView.BoardPlugin<KanbanModel> = {
      id: "says",
      chord: (key) => key === "c" ? Effect.succeed("Said.") : undefined
    }
    const Page = Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => BoardView.make(adapter, { plugins: [plugin] })(h)
    })
    const { container } = yield* ssr(Page, {})
    const box = container.querySelector<HTMLElement>("[role=application]")
    if (box === null) return yield* Effect.die(new Error("the view drew no board"))
    const press = (key: string, held: KeyboardEventInit = {}, on: HTMLElement = box) =>
      Effect.gen(function*() {
        const event = new KeyboardEvent("keydown", { key, ...held, bubbles: true, cancelable: true })
        on.dispatchEvent(event)
        yield* TestHost.settle
        return { prevented: event.defaultPrevented, given: given.splice(0) }
      })
    const page = { prevented: false, given: [] }
    expect(yield* press("ArrowRight")).toEqual({
      prevented: true,
      given: [{ _tag: "Key", key: "ArrowRight", shift: false }]
    })
    expect(yield* press(" ", { shiftKey: true })).toEqual({
      prevented: true,
      given: [{ _tag: "Key", key: "Space", shift: true }]
    })
    // The pick-up is said once its drag has begun, which a key's own turn does not wait for.
    const status = Effect.sync(() => container.querySelector("[role=status]")?.textContent ?? "")
    yield* Effect.repeat(Effect.andThen(TestHost.settle, status), {
      until: (words: string) => String.startsWith(words, "Holding ")
    })
    expect(yield* press("Tab")).toEqual(page)
    expect(yield* press("x", { ctrlKey: true })).toEqual(page)
    expect(yield* press("c", { ctrlKey: true, altKey: true })).toEqual(page)
    expect(yield* press("c", { metaKey: true })).toEqual({ prevented: true, given: [] })
    expect(yield* status).toBe("Said.")
    const link = box.appendChild(document.createElement("a"))
    link.href = "#there"
    document.body.append(container)
    link.focus()
    expect(yield* press("Enter", {}, link)).toEqual(page)
    link.blur()
    expect(yield* press("Enter")).toEqual({ prevented: true, given: [{ _tag: "Key", key: "Enter", shift: false }] })
  }).pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin))
  ))

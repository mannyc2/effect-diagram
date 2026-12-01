/**
 * A board copied as an image needs Chrome 157's HTML-in-Canvas, which no test here has, so this reads what can be
 * read without it: the size a copy is drawn at, and the Command's answer where the browser can't draw.
 */
import { describe, expect, it } from "@effect/vitest"
import { Command } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { HtmlPlay } from "@effect/ui/html/testing"
import { TestHost } from "@effect/ui/testing"
import { Effect, Option, Schema } from "effect"
import { Copy } from "effect-diagram/ui"

describe("a board's copy", () => {
  it("is drawn at the screen's scale, a side held to 8,192 pixels with the scale cut to fit", () => {
    expect(Copy.pixels(600, 400, 2)).toEqual({ width: 1200, height: 800, scale: 2 })
    expect(Copy.pixels(4096, 1000, 4)).toEqual({ width: 8192, height: 2000, scale: 2 })
    expect(Copy.pixels(0, 0, 2)).toEqual({ width: 1, height: 1, scale: 2 })
  })

  it.effect("answers with why where the browser can't draw HTML into a canvas, as none can here", () =>
    Effect.gen(function*() {
      expect(Copy.isSupported()).toBe(false)
      const command = Copy.CopyBoard.make({ board: "links" })
      expect(command.name).toBe("CopyBoard")
      const Page = Html.component({
        name: "CopyPage",
        model: Schema.Option(Copy.CopyMessage),
        message: Copy.CopyMessage
      }).make({
        init: ($) => $.set(Option.none()).run(command),
        update: ($, message) => $.set(Option.some(message)),
        view: (h) => h.div()
      })
      const play = yield* HtmlPlay.make(Page, {})
      yield* TestHost.settle
      expect(play.root.model()).toEqual(Option.some(Copy.CopyMessage.FailedCopyBoard({ board: "links", reason: "This browser can't draw HTML into a canvas: Chrome 157 can" })))
      // Mapping the command onto a page's message preserves its definition.
      expect(command.pipe(Command.map((message) => message._tag)).name).toBe("CopyBoard")
      // The image fails with that why as its message, as an Error says it.
      const failed = yield* Effect.flip(Copy.image("links"))
      expect([failed._tag, failed.message]).toEqual(["CopyFailed", "This browser can't draw HTML into a canvas: Chrome 157 can"])
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())))
})

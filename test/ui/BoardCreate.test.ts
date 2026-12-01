/**
 * A figure's board on an Effect UI page: `Board.create(figure, { allow, context })` made once, its figure drawn by
 * the drawer of the page's Context, so the font a page provides is the one its words are measured in.
 */
import { HtmlScene } from "@effect/ui/html/testing"
import { Locator } from "@effect/ui/testing"
import { describe, expect, it } from "@effect/vitest"
import { Context, Effect, Option } from "effect"
import { Drawer, Figure, Font } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Board } from "effect-diagram/ui"
import { TestFont } from "effect-diagram/testing"
import { Kanban, Pie } from "effect-diagram/types"

const PETS = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2], ["Fish", 1]] })
const DONUT = Figure.make(Pie, { layout: { ring: 0.6 }, guides: { label: { shown: false } } })
const CONTEXT = Context.make(Font.Current, TestFont.fixed(10))
const Pets = Board.create(DONUT, { allow: [Board.pin], context: CONTEXT, name: "PetsBoard" })

describe("a figure's board, made once", () => {
  it.effect("draws the figure by the drawer of the page's Context and pins a slice on click", () =>
    Effect.gen(function*() {
      const expected = Drawer.fromContext(CONTEXT).draw(DONUT, PETS)
      expect(expected.marks.filter((mark) => mark.role === "legend").map((mark) => mark.words?.width)).toEqual([40, 40, 40])

      const s = yield* HtmlScene.make(Pets, { id: "pets", state: PETS })
      s.mounted(Board.ObserveBoard, { _tag: "Measured", width: 480, sizes: {} })
        .expect(Locator.attr("data-mark", "slice:Cats")).toHaveAttribute("aria-pressed", "false")
        .click(Locator.attr("data-mark", "slice:Cats"))
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.some("slice:Cats") }))
        .expect(Locator.attr("data-mark", "slice:Cats")).toHaveAttribute("aria-pressed", "true")
        .expect(Locator.attr("data-mark", "slice:Dogs")).toHaveAttribute("opacity", "0.2")
    }))

  it.effect("lets the page pin a slice through its pin prop, and the reader's press lets it go", () =>
    Effect.gen(function*() {
      const s = yield* HtmlScene.make(Pets, { id: "pets", state: PETS, pin: Option.some("slice:Fish") })
      s.mounted(Board.ObserveBoard, { _tag: "Measured", width: 480, sizes: {} })
        .expect(Locator.attr("data-mark", "slice:Fish")).toHaveAttribute("aria-pressed", "true")
        .click(Locator.attr("data-mark", "slice:Fish"))
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.none() }))
        .expect(Locator.attr("data-mark", "slice:Fish")).toHaveAttribute("aria-pressed", "false")
    }))
})

describe("a board on the page's clock (`Board.tick`)", () => {
  const WORK = Kanban.make({ title: "Work", columns: [{ label: "Todo", cards: [{ label: "Write" }, { label: "Test" }] }, { label: "Done", cards: [{ label: "Ship" }] }] })
  const of: Board.Of<Kanban.Model> = { type: Kanban.type, state: WORK, allow: [Drag.of(Kanban)] }

  it("plays a change at each time the page gives until it finishes", () => {
    let model = Board.update(Board.init({ id: "work" }), { _tag: "Measured", width: 640, sizes: {} }, of)[0]
    model = Board.update(model, { _tag: "Key", key: " ", id: Option.some("card:Write"), shift: false }, of)[0]
    model = Board.update(model, { _tag: "Key", key: "ArrowDown", id: Option.some("card:Write"), shift: false }, of)[0]
    expect(Option.isSome(model.play.playing)).toBe(true)
    const [mid] = Board.tick(model, 1000)
    expect(Option.isSome(mid.play.playing)).toBe(true)
    const [done] = Board.tick(mid, 5000)
    expect(Option.isNone(done.play.playing)).toBe(true)
  })
})

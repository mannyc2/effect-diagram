/**
 * The Effect UI board and plane over the core's: presses, keyboard navigation, tints, steps, phone rail, keyboard
 * and pointer drags, page cards, zoom, and `Plane.plane`. Core state transitions are covered in `BoardUpdate.test.ts`
 * and `BoardDrag.test.ts`, and core element structure in `BoardElements.test.ts`; these hold the Effect UI view and
 * `Plane.plane` to them through `HtmlScene`.
 */
import { Component, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { HtmlScene } from "@effect/ui/html/testing"
import { Locator } from "@effect/ui/testing"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { Mark, Picture as PictureOps } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Board, Plane } from "effect-diagram/ui"
import { Flowchart, Kanban, Pie } from "effect-diagram/types"
import { ship } from "../guide.ts"

const SOLD = Flowchart.make({
  title: "Sold",
  nodes: { buyer: { label: "Buyer" }, site: { label: "Label site" }, label: { label: "Counterfeit label" }, carrier: { label: "Carrier" } },
  edges: [{ from: "buyer", to: "site", label: "pays" }, { from: "site", to: "label", label: "prints" }, { from: "label", to: "carrier" }],
  steps: [{ nodes: ["buyer", "site"], note: "Pays." }, { nodes: ["site", "label"], note: "Prints." }, { nodes: ["label", "carrier"], note: "Ships." }]
})

const SHAPES = Flowchart.make({
  title: "Shapes",
  nodes: { shipper: { label: "Shipper" }, paid: { label: "Paid?", shape: "diamond" }, db: { label: "Database", note: "Holds the orders", shape: "cyl" } },
  edges: [{ from: "shipper", to: "paid" }, { from: "paid", to: "db" }]
})

const PETS = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2], ["Fish", 1]] })

const WORK = Kanban.make({ title: "Work", columns: [{ label: "Todo", cards: [{ label: "Write" }, { label: "Test" }] }, { label: "Done", cards: [{ label: "Ship" }] }] })

const at = (id: string) => Locator.attr("data-mark", id)
const cls = (name: string): Locator.Locator => ({
  description: `.${name}`,
  all: (root) => Locator.elements(root).filter((node) => (node.attrs?.["class"] ?? "").split(/\s+/).includes(name))
})
const measured = (width: number, sizes: Board.Sizes = {}): Board.Event => ({ _tag: "Measured", width, sizes })

describe("a press on the Effect UI board", () => {
  it.effect("pins a pie's slice, fades unrelated marks, announces it, and unpins on a second press, Escape, or ground click", () =>
    Effect.gen(function*() {
      const s = yield* HtmlScene.make(Board.Board, { id: "pets", type: Pie.type, state: PETS, allow: [Board.pin] })
      s.mounted(Board.ObserveBoard, measured(480))
        .expect(at("slice:Dogs")).toHaveAttribute("aria-pressed", "false")
        .click(at("slice:Dogs"))
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.some("slice:Dogs") }))
        .expect(at("slice:Dogs")).toHaveAttribute("aria-pressed", "true")
        .expect(at("slice:Cats")).toHaveAttribute("opacity", "0.2")
        .expect(cls("ed-said")).toHaveText(/pinned/i)
        .click(at("slice:Dogs"))
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.none() }))
        .expect(at("slice:Dogs")).toHaveAttribute("aria-pressed", "false")
        .click(at("slice:Cats"))
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.some("slice:Cats") }))
        .click(Locator.inside(cls("ed-plane"), cls("ed-ground")))
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.none() }))
        .click(at("slice:Fish"))
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.some("slice:Fish") }))
        .mounted(Board.ObserveBoard, { _tag: "Key", key: "Escape", id: Option.none(), shift: false })
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.none() }))
    }))

  it.effect("moves the Tab stop with arrows, focuses the next control, and pins with Enter", () =>
    Effect.gen(function*() {
      const board: Board.Of<Kanban.Model> = { type: Kanban.type, state: WORK, allow: [Board.pin] }
      const [first, second] = Board.seen(Board.init({ id: "work" }), board).order
      const s = yield* HtmlScene.make(Board.Board, { id: "work", ...board })
      s.mounted(Board.ObserveBoard, measured(640))
        .expect(at(first!)).toHaveAttribute("tabindex", "0")
        .expect(at(second!)).toHaveAttribute("tabindex", "-1")
        .keydown(at(first!), "ArrowRight")
        .resolve(Board.FocusBoardMark, Component.noop)
        .expect(at(second!)).toHaveAttribute("tabindex", "0")
        .keydown(at(second!), "Enter")
        .emitted(Board.BoardEvents.ChangedPin({ pinned: Option.some(second!) }))
        .expect(at(second!)).toHaveAttribute("aria-pressed", "true")
    }))

  it.effect("draws a board allowing nothing as a still picture with screen-reader blocks and no controls", () =>
    Effect.gen(function*() {
      const s = yield* HtmlScene.make(Board.Board, { id: "pets", type: Pie.type, state: PETS, allow: [] })
      s.mounted(Board.ObserveBoard, measured(480))
        .expect(Locator.attr("role", "button")).toBeAbsent()
        .expect(cls("ed-ground")).toBeAbsent()
        .expect(Locator.inside(cls("ed-said"), Locator.tag("h3"))).toHaveText("Pets")
        .expect(Locator.inside(cls("ed-said"), Locator.tag("tbody"))).toExist()
    }))
})

describe("the flowchart's rail and cards on the Effect UI board", () => {
  it.effect("draws the rail in a phone's room and the full flow from 600 up", () =>
    Effect.gen(function*() {
      const s = yield* HtmlScene.make(Board.Board, { id: "ship", type: Flowchart.type, state: ship, allow: [Board.pin, Board.steps] })
      s.mounted(Board.ObserveBoard, measured(390))
        .expect(cls("ed-rail-dot")).toExist()
        .mounted(Board.ObserveBoard, measured(760))
        .expect(cls("ed-rail-dot")).toBeAbsent()
    }))

  it.effect("draws page cards in node boxes, inside shaped outlines, with the press button beside the card", () =>
    Effect.gen(function*() {
      const card: Board.Card<unknown> = (mark, _state, _look, h) =>
        mark.role === "node" ? h.div.class("page-card").children(h.a.attr("href", "#").children(mark.id)) : undefined
      const s = yield* HtmlScene.make(Board.Board, { id: "shapes", type: Flowchart.type, state: SHAPES, allow: [Board.pin], card })
      s.mounted(Board.ObserveBoard, measured(640))
        .expect(Locator.inside(cls("ed-plane"), cls("page-card"))).toHaveCount(3)
        .expect(Locator.inside(cls("ed-plane"), cls("ed-press"))).toHaveCount(3)
    }))
})

describe("a drag on the Effect UI board", () => {
  it.effect("picks a kanban card up with Space, walks with ArrowDown, drops with Enter, and emits Dropped", () =>
    Effect.gen(function*() {
      const s = yield* HtmlScene.make(Board.Board, { id: "work", type: Kanban.type, state: WORK, allow: [Board.pin, Drag.of(Kanban)] })
      s.mounted(Board.ObserveBoard, measured(640))
        .keydown(at("card:Write"), " ")
        .resolve(Board.FocusBoardMark, Component.noop)
        .keydown(at("card:Write"), "ArrowDown")
        .resolve(Board.FocusBoardMark, Component.noop)
        .keydown(at("card:Write"), "Enter")
      const [dropped] = s.current.emitted
      expect(dropped?._tag).toBe("Dropped")
      if (dropped !== undefined) s.emitted(dropped)
      s.resolve(Board.FocusBoardMark, Component.noop)
      // Escape puts a picked-up card back without emitting Dropped.
      s.keydown(at("card:Test"), " ")
        .resolve(Board.FocusBoardMark, Component.noop)
        .mounted(Board.ObserveBoard, { _tag: "Key", key: "Escape", id: Option.none(), shift: false })
        .resolve(Board.FocusBoardMark, Component.noop)
      expect(s.current.emitted).toEqual([])
    }))
})

describe("a plane whose page keeps the pin", () => {
  const PlaneMsg = UiSchema.TaggedEnum({
    ClickedMark: { id: Schema.String },
    HoveredMark: { id: Schema.Option(Schema.String) }
  })

  const PlanePage = Html.component({
    name: "PlanePage",
    props: Schema.Struct({ picture: Schema.Any, hearsMouse: Schema.Boolean }),
    model: Schema.Struct({ pressed: Schema.Option(Schema.String), hover: Schema.Option(Schema.String) }),
    message: PlaneMsg
  }).make({
    init: () => ({ pressed: Option.none(), hover: Option.none() }),
    update: {
      ClickedMark: ($, { id }) => $.evolve({ pressed: (cur) => (Option.getOrUndefined(cur) === id ? Option.none() : Option.some(id)) }),
      HoveredMark: ($, { id }) => $.evolve({ hover: () => id })
    },
    view: (h, model) =>
      h.div.class("ed-board").children(
        Plane.plane(
          {
            picture: h.props.picture as Mark.Picture,
            pressed: Option.getOrUndefined(model.pressed),
            hover: Option.getOrUndefined(model.hover),
            onMark: (id) => PlaneMsg.ClickedMark({ id }),
            ...(h.props.hearsMouse ? { onHover: (id) => PlaneMsg.HoveredMark({ id: Option.fromUndefinedOr(id) }) } : {})
          },
          h
        )
      )
  })

  it.effect("sends the page's message on click, Enter and Space, and tints the pinned part", () =>
    Effect.gen(function*() {
      const picture = Flowchart.type.draw(SOLD, { room: 760 })
      expect(PictureOps.find(picture, "node:buyer")).toBeDefined()
      const s = yield* HtmlScene.make(PlanePage, { picture, hearsMouse: true })
      s.expect(at("node:buyer")).toHaveAttribute("aria-pressed", "false")
        .click(at("node:buyer"))
        .expect(at("node:buyer")).toHaveAttribute("aria-pressed", "true")
        .expect(at("node:carrier")).toHaveAttribute("opacity", "0.2")
        .keydown(at("node:buyer"), " ")
        .expect(at("node:buyer")).toHaveAttribute("aria-pressed", "false")
        .keydown(at("node:site"), "Enter")
        .expect(at("node:site")).toHaveAttribute("aria-pressed", "true")
    }))
})

/**
 * A still board, decision 8's: a picture a screen reader can read, with nothing a reader does to it. The core's
 * `Board.stillElements` are the elements `Board.elements` gives a board allowed nothing, so every presenter's still
 * is the one board's, and a page that only shows diagrams draws them with none of the code a reader's board
 * carries: each presenter's `Still`, this package's among them, draws them, hears the room and the cards' heights alone, and keeps
 * them as the board's own `update` does.
 */
import { HtmlScene } from "@effect/ui/html/testing"
import { Locator, Story } from "@effect/ui/testing"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Result } from "effect"
import { readdirSync } from "node:fs"
import { type Mark } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Still } from "effect-diagram/ui"
import { Flowchart, Pie } from "effect-diagram/types"
import { corpus } from "../harness.ts"
import { renderMermaid } from "../reading.ts"

const MEASURED = (width: number, sizes: Board.Sizes = {}): Board.Event => ({ _tag: "Measured", width, sizes })

/** A board after these events. */
const after = <S>(board: Board.Of<S>, events: ReadonlyArray<Board.Event>, model: Board.Model = Board.init({ id: "still" })): Board.Model =>
  events.reduce((each, event) => Board.update(each, event, board)[0], model)

/** Every documented example a reader of Mermaid's text draws, by its kind and its place, as a still board. */
const examples = (): ReadonlyArray<readonly [string, Board.Of<unknown>]> =>
  readdirSync(new URL("../corpus/", import.meta.url))
    .filter((name) => name.endsWith("-docs.json"))
    .sort()
    .flatMap((file) => {
      const kind = file.slice(0, -"-docs.json".length)
      return corpus(kind).flatMap((text, at) => {
        const read = renderMermaid(text)
        return Result.isFailure(read) ? [] : [[`${kind} ${at}`, { type: read.success.type, state: read.success.model }] as const]
      })
    })

/** The page's own card for a node, a string here, saying what its look says of it. */
const CARDS: Board.ElementOptions<unknown, string> = {
  card: (mark, _, look) => (mark.role === "node" ? [mark.id, look.isPinned && "pinned", look.isNarrow && "narrow", look.isShaped && "shaped", look.focus, look.step].filter(Boolean).join(" ") : undefined),
  className: "page"
}

/** Two boxes with a description, the second a card mark for the page's own card. */
const PICTURE: Mark.Picture = {
  title: "Boxes",
  description: "# Boxes\n\nTwo boxes, **side** by side.",
  width: 300,
  height: 60,
  marks: [
    { id: "a", role: "node", of: ["nodes", "a"], press: true, name: "A", shape: { type: "box", x: 10, y: 10, width: 60, height: 40 } },
    { id: "b", role: "node", of: ["nodes", "b"], press: true, card: true, name: "B", shape: { type: "box", x: 100, y: 10, width: 60, height: 40 } }
  ]
}
const board: Board.Of<Mark.Picture> = { type: { draw: (picture) => picture }, state: PICTURE }

describe("a still board's elements", () => {
  it("are what the board gives a board allowed nothing, for every documented example: before and after it knows its room, at a phone's and across, with and without the page's cards, and lit with a pin and a step a page set it at", () => {
    let compared = 0
    for (const [name, board] of examples()) {
      const pressed = Board.drawn(after(board, [MEASURED(900)]), board).marks.find((mark) => mark.press === true)?.id
      const lit = Board.init({ id: "still", pinned: pressed, step: (board.type.steps?.(board.state).length ?? 0) > 0 ? 0 : undefined })
      const models = [Board.init({ id: "still" }), after(board, [MEASURED(390)]), after(board, [MEASURED(900)]), after(board, [MEASURED(900)], lit)]
      for (const model of models) {
        for (const options of [{}, CARDS]) {
          expect(Board.stillElements(model, board, options), name).toEqual(Board.elements(model, board, options))
          compared++
        }
      }
    }
    expect(compared).toBeGreaterThan(4000)
  })


  it("are what a reader's board draws of each part, with a control's own over the parts a reader presses: its name, keys, press and pointer, a card's button beside it, and a line's outline to press it by", () => {
    // What a control adds to a mark's group or a card's box, taken off: what's left is what the part draws.
    const CONTROL_ATTRS = new Set(["role", "tabindex", "aria-pressed", "aria-label", "aria-roledescription", "data-drag"])
    const CONTROL_STYLE = new Set(["pointer-events", "cursor", "touch-action", "display"])
    const bare = (element: Board.Element<string>): Board.Element<string> => {
      const { on: _on, style, ...rest } = element
      const kept = Object.entries(style ?? {}).filter(([property]) => !CONTROL_STYLE.has(property))
      return {
        ...rest,
        attrs: Object.fromEntries(Object.entries(element.attrs).filter(([name]) => !CONTROL_ATTRS.has(name))),
        ...(kept.length === 0 ? {} : { style: Object.fromEntries(kept) }),
        children: element.children.flatMap((child): ReadonlyArray<Board.Child<string>> =>
          typeof child === "string" || Board.isOwn(child) ? [child] : ["ed-hit", "ed-press"].includes(child.attrs["class"] ?? "") ? [] : [bare(child)]
        )
      }
    }
    /** Each part the plane draws, by its key. */
    const parts = (figure: Board.Element<string>): ReadonlyMap<string, Board.Element<string>> => {
      const found = new Map<string, Board.Element<string>>()
      const walk = (element: Board.Element<string>): void => {
        if (element.key !== undefined) found.set(element.key, element)
        else for (const child of element.children) if (typeof child !== "string" && !Board.isOwn(child)) walk(child)
      }
      walk(figure)
      return found
    }
    let controls = 0
    for (const [name, still] of examples()) {
      const reader: Board.Of<unknown> = { ...still, allow: [Board.pin] }
      const pressed = Board.drawn(after(reader, [MEASURED(900)]), reader).marks.find((mark) => mark.press === true)?.id
      const model = after(reader, [MEASURED(900), ...(pressed === undefined ? [] : [{ _tag: "Pressed", id: pressed } as const])])
      for (const options of [{}, CARDS]) {
        const drawn = parts(Board.stillElements(model, still, options))
        const read = parts(Board.elements(model, reader, options))
        expect([...read.keys()], name).toEqual([...drawn.keys()])
        for (const [key, part] of read) {
          if (part.on !== undefined) controls++
          expect(bare(part), `${name} ${key}`).toEqual(bare(drawn.get(key)!))
        }
      }
    }
    expect(controls).toBeGreaterThan(1000)
  })

  it("hold no control, no ground, no live region and nothing that sends, whatever the board allows: a still allows nothing", () => {
    const model = after(board, [MEASURED(480)])
    // The page's card says what its look says a reader can do to its mark: on a still, nothing.
    const card = (mark: Mark.Mark, _: unknown, look: Board.MarkLook): string => [mark.id, look.isPressable && "pressable", look.isGrabbable && "grabbable", look.isCursor && "cursor"].filter(Boolean).join(" ")
    const figure = Board.stillElements(model, board, { card })
    const every = (element: Board.Element<string>): ReadonlyArray<Board.Element<string>> => [
      element,
      ...element.children.flatMap((child) => (typeof child === "string" || Board.isOwn(child) ? [] : every(child)))
    ]
    expect(every(figure).filter((each) => each.on !== undefined || each.attrs["role"] !== undefined || each.attrs["tabindex"] !== undefined || each.attrs["aria-live"] !== undefined)).toEqual([])
    expect(every(figure).filter((each) => (each.attrs["class"] ?? "").includes("ed-ground"))).toEqual([])
    expect(figure.children.at(-1)).toMatchObject({ attrs: { class: "ed-said" } })
    expect(JSON.stringify(figure)).toContain(`"own":"b"`)
    expect(Board.stillElements(model, { ...board, allow: [Board.pin, Board.zoom] }, { card })).toEqual(figure)
  })
})

describe("a still board's room", () => {
  it("is kept as the board's update keeps a Measured, and a board measured the same is left as it was", () => {
    const sizes = { b: { height: 52 } }
    const model = Board.init({ id: "still" })
    for (const [width, measured] of [[480, {}], [390, sizes], [390, { b: { height: 52 } }], [390, {}]] as const) {
      expect(Board.measured(model, width, measured)).toEqual(Board.update(model, MEASURED(width, measured), board)[0])
    }
    const known = Board.measured(model, 390, sizes)
    expect(Board.measured(known, 390, { b: { height: 52 } })).toBe(known)
    expect(Board.measured(known, 390, sizes).sizes).toBe(sizes)
  })
})

describe("the Effect UI still", () => {
  const SOLD = Flowchart.make({
    title: "Sold",
    nodes: { buyer: { label: "Buyer" }, site: { label: "Label site" }, carrier: { label: "Carrier" } },
    edges: [{ from: "buyer", to: "site", label: "pays" }, { from: "site", to: "carrier" }]
  })

  const cls = (name: string): Locator.Locator => ({
    description: `.${name}`,
    all: (root) => Locator.elements(root).filter((node) => (node.attrs?.["class"] ?? "").split(/\s+/).includes(name))
  })

  it.effect("draws the still the board draws for its room: no control, its type's words for a screen reader, and the rail on a phone", () =>
    Effect.gen(function*() {
      const card: Still.Card<unknown> = (mark, _state, _look, h) =>
        mark.role === "node" || mark.role === "stop" ? h.div.class("tile").children(mark.id) : undefined
      const s = yield* HtmlScene.make(Still.Still, { id: "sold", type: Flowchart.type, state: SOLD, card })
      s.mounted(Still.MeasureStill, Still.StillMessage.Measured({ width: 900, sizes: {} }))
        .expect(Locator.tag("figure")).toHaveAttribute("aria-label", "Sold")
        .expect(Locator.attr("role", "button")).toBeAbsent()
        .expect(cls("ed-ground")).toBeAbsent()
        .expect(Locator.attr("aria-live")).toBeAbsent()
        .expect(cls("ed-said")).toHaveText(/Buyer/)
        .expect(Locator.inside(cls("ed-said"), Locator.tag("ul"))).toHaveCount(2)
        .expect(Locator.inside(cls("ed-said"), Locator.tag("li"))).toHaveCount(5)
        .expect(Locator.inside(cls("ed-plane"), cls("tile"))).toHaveCount(3)
        .expect(cls("ed-rail-dot")).toBeAbsent()
        // In a phone's room the flowchart is a rail, with a dot for each of its three stops.
        .mounted(Still.MeasureStill, Still.StillMessage.Measured({ width: 390, sizes: {} }))
        .expect(cls("ed-rail-dot")).toHaveCount(3)
        .expect(Locator.attr("data-mark", "rail:0:line")).toExist()

      const p = yield* HtmlScene.make(Still.Still, { id: "pets", type: Pie.type, state: Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2]] }) })
      p.mounted(Still.MeasureStill, Still.StillMessage.Measured({ width: 480, sizes: {} }))
        .expect(Locator.inside(cls("ed-said"), Locator.tag("h3"))).toHaveText("Pets")
        .expect(Locator.inside(cls("ed-said"), Locator.tag("tr"))).toHaveCount(3)
    }))

  it.effect("keeps its room as the core board does, leaving an unchanged measure as the same model", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Still.Still, { id: "pets", type: Pie.type, state: Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2]] }) })
      s.send(Still.StillMessage.Measured({ width: 390, sizes: { "slice:Dogs": { height: 20 } } }))
      expect(Option.getOrUndefined(s.model.width)).toBe(390)
      expect(s.model).toEqual(Board.measured(Board.init({ id: "pets" }), 390, { "slice:Dogs": { height: 20 } }))
    }))
})

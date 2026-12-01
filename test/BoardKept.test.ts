/**
 * What the board keeps in its module: a type's drawing of each state at each room and set of sizes, a reader's form
 * at each room, set of sizes, ways, pin and step, the same of its placement without paint, and each picture's cards
 * and names. Each is what a board drawn for
 * a copy of the type draws, or what a copy of the picture gives, for every model in every order, so no caller can
 * tell a kept one from one made fresh.
 */
import { describe, expect, it } from "@effect/vitest"
import { Option } from "effect"
import type { Mark } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Flowchart } from "effect-diagram/types"
import { ship } from "./guide.ts"

// The ship flow, with a step on the way its default doesn't take, so the step's rail shows the other way.
const STEPPED: Flowchart.Model = { ...ship, steps: [{ nodes: ["warning", "error"], note: "No manifest matches." }] }

const BOARD: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: STEPPED, allow: [Board.pin] }

const at = (width: number, more: Partial<Board.Model> = {}): Board.Model => ({ ...Board.init({ id: "b" }), width: Option.some(width), ...more })

// Each model differs from the one after the room it names in one part alone, and each draws the flow otherwise.
const MODELS: ReadonlyArray<readonly [string, Board.Model]> = [
  ["no room yet", Board.init({ id: "b" })],
  ["1400", at(1400)],
  ["900", at(900)],
  ["1400 with a card's size", at(1400, { sizes: { "node:manifest": { width: 420, height: 160 } } })],
  ["360", at(360)],
  ["360 with a way", at(360, { ways: { scanned: "warning" } })],
  ["360 with a pin", at(360, { pinned: Option.some("node:collected") })],
  ["360 at a step", at(360, { step: Option.some(0) })]
]

const DIFFER: ReadonlyArray<readonly [string, string]> = [
  ["1400", "900"],
  ["1400", "1400 with a card's size"],
  ["360", "360 with a way"],
  ["360", "360 with a pin"],
  ["360", "360 at a step"]
]

describe("what the board keeps", () => {
  it("draws each state as a board drawn for a copy of its type does, for each room, size, way, pin and step, in every order", () => {
    const drawn = new Map(MODELS.map(([name, model]) => [name, Board.drawn(model, BOARD)]))
    for (let round = 0; round < 2; round++) {
      for (const [name, model] of [...MODELS].reverse()) {
        expect(Board.drawn(model, BOARD), name).toEqual(Board.drawn(model, { ...BOARD, type: { ...BOARD.type } }))
        expect(Board.drawn(model, BOARD), name).toEqual(drawn.get(name))
      }
    }
    for (const [one, other] of DIFFER) expect(drawn.get(one), `${one} and ${other}`).not.toEqual(drawn.get(other))
  })

  it("places each state as its drawing puts its cards and its rail's stops, for each room, size, way, pin and step, in its form, in every order", () => {
    const cards = (picture: Mark.Picture | undefined) =>
      picture?.marks.filter((mark) => (mark.role === "node" && mark.id.startsWith("node:")) || mark.role === "frame" || mark.role === "stop").map((mark) => [mark.id, mark.shape])
    const placed = new Map(MODELS.map(([name, model]) => [name, Board.placer(model, BOARD)?.(STEPPED)]))
    for (let round = 0; round < 2; round++) {
      for (const [name, model] of [...MODELS].reverse()) {
        const drawn = Board.drawn(model, BOARD)
        const place = Board.placer(model, BOARD)?.(STEPPED)
        expect(place, name).toEqual(Board.placer(model, { ...BOARD, type: { ...BOARD.type } })?.(STEPPED))
        expect(place, name).toEqual(placed.get(name))
        expect([place?.form, cards(place)], name).toEqual([drawn.form, cards(drawn)])
      }
    }
    for (const [one, other] of DIFFER) expect(cards(placed.get(one)), `${one} and ${other}`).not.toEqual(cards(placed.get(other)))
    expect(Board.placer(Board.init({ id: "b" }), { ...BOARD, type: { draw: Flowchart.type.draw } })).toBe(undefined)
  })

  it("finds each picture's cards and names as a copy of the picture's, whichever it found before", () => {
    const pictures = MODELS.map(([name, model]) => [name, Board.drawn(model, BOARD)] as const)
    for (let round = 0; round < 2; round++) {
      for (const [name, picture] of pictures) {
        expect(Board.cardsOf(picture), name).toEqual(Board.cardsOf({ ...picture }))
        expect(Board.names(picture), name).toEqual(Board.names({ ...picture }))
      }
    }
    const [wide, narrow] = [pictures[1]![1], pictures[4]![1]]
    expect(Board.names(wide)).not.toEqual(Board.names(narrow))
    expect(Board.cardsOf(wide)).not.toEqual(Board.cardsOf(narrow))
  })
})

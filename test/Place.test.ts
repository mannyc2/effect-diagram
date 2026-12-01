/**
 * A layout without paint (`Type.place`): the flowchart placed and no more, each node's card and each group's frame
 * where its drawing puts them, by the drawing's ids and shapes, in every form its draw takes, by each layout it
 * names: what a drag's probe reads in place of a drawing.
 */
import { describe, expect, it } from "@effect/vitest"
import type { Mark, Picture } from "effect-diagram"
import { Flowchart } from "effect-diagram/types"
import { hundred } from "../bench/drag.ts"
import { counterfeit, lanes, ship } from "./guide.ts"
import { permitAtBmeu, pcPostageAtCounter } from "./repeats.ts"
import { examples } from "./reading.ts"

/** The cards and frames of a picture, each by its id with its shape, in the order of their ids. */
const cards = (picture: Picture.Picture): ReadonlyArray<Readonly<{ id: string; shape: Mark.Shape }>> =>
  picture.marks
    .filter((mark) => (mark.role === "node" && mark.id.startsWith("node:")) || (mark.role === "frame" && mark.id.startsWith("frame:")))
    .map((mark) => ({ id: mark.id, shape: mark.shape }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

const FLOWS: ReadonlyArray<Readonly<{ name: string; model: Flowchart.Model }>> = [
  ...examples("flowchart").map(({ at, model }) => ({ name: `docs ${at}`, model: model as Flowchart.Model })),
  { name: "ship", model: ship },
  { name: "counterfeit", model: counterfeit },
  { name: "lanes", model: lanes },
  { name: "permit at a BMEU", model: permitAtBmeu },
  { name: "PC Postage at a counter", model: pcPostageAtCounter },
  { name: "the drag bench's hundred, in columns", model: hundred }
]

const place = (model: Flowchart.Model, options?: Parameters<NonNullable<typeof Flowchart.type.place>>[1]): Picture.Picture => {
  const placed = Flowchart.type.place?.(model, options)
  if (placed === undefined) throw new Error("The flowchart places")
  return placed
}

describe("Flowchart.type.place", () => {
  it.each(FLOWS)("puts each card and frame of $name where its drawing does, as wide and tall", ({ model }) => {
    const drawn = Flowchart.type.draw(model)
    const placed = place(model)
    expect(cards(placed)).toEqual(cards(drawn))
    expect(cards(placed).length).toBeGreaterThan(0)
  })

  it.each(["across", "rows", "down", "narrow", "rail"])("puts them where the drawing does in its %s form, at a room of 420", (form) => {
    for (const { model } of FLOWS) expect(cards(place(model, { form, room: 420 }))).toEqual(cards(Flowchart.type.draw(model, { form, room: 420 })))
  })

  it("places in the form its draw takes in the room given, where no form is named", () => {
    for (const room of [320, 600, 1200]) expect(place(ship, { room }).form).toEqual(Flowchart.type.draw(ship, { room }).form)
  })

  it("runs no line and sets no words: a placement holds cards and frames alone", () => {
    for (const { model } of FLOWS) expect(place(model).marks.filter((mark) => mark.role !== "node" && mark.role !== "frame")).toEqual([])
  })
})

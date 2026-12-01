/**
 * A contact sheet: several pictures drawn as one, each under its label, in rows, as `Drag.sheet` draws a part's
 * choices: the diagram as it is, then each choice numbered from 1, three to a row. Each picture here is made by
 * hand, so where each cell goes is worked out from the sizes: 32 pixels between two cells, and a label 8 above
 * its picture, its words 12 pixels and bold.
 */
import { describe, expect, it } from "@effect/vitest"
import { type Mark, Picture } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

const square = (id: string): Mark.Mark => ({ id, role: "node", of: ["nodes", 0], shape: { type: "box", x: 0, y: 0, width: 10, height: 10 } })

const picture = (title: string, width: number, height: number): Mark.Picture => ({ title, width, height, marks: [square("a")] })

/** The sheet of a picture as it is and of its choices, each a label and a picture, as `Drag.choices` gives them. */
const sheetOf = (own: Mark.Picture, ...choices: ReadonlyArray<readonly [string, Mark.Picture]>): Mark.Picture =>
  Drag.sheet(own, choices.map(([label, drawn]) => ({ label, state: null, picture: drawn, changes: "" })))

/** How tall a label's words stand, and how wide. */
const label = (text: string) => Picture.words(text, { size: 12, weight: 600, align: "start" })

/** Each mark's corner, by its id. */
const corners = (sheet: Mark.Picture): Readonly<Record<string, readonly [number, number]>> =>
  Object.fromEntries(Picture.listed(sheet).map((mark) => [mark.id, [mark.box.x, mark.box.y] as const]))

const A = picture("A walk", 100, 50)
const B = picture("A walk", 60, 80)
const C = picture("A walk", 50, 20)

describe("a contact sheet", () => {
  it("puts each picture under its label, its marks numbered by cell, in the order given", () => {
    const sheet = sheetOf(A, ["Narrow", B])
    expect(Picture.listed(sheet).map(({ id, role, words }) => [id, role, words])).toEqual([
      ["cell:1", "sheet-label", "As it is"],
      ["1/a", "node", undefined],
      ["cell:2", "sheet-label", "1. Narrow"],
      ["2/a", "node", undefined]
    ])
    expect(sheet.title).toBe("A walk")
  })

  it("sets the cells in a row, each as far right as the cells before it are wide and 32 more", () => {
    const sheet = sheetOf(A, ["Narrow", B])
    const under = label("As it is").height + 8
    expect(corners(sheet)).toEqual({ "cell:1": [0, 0], "1/a": [0, under], "cell:2": [132, 0], "2/a": [132, under] })
    // The row is as tall as its tallest cell: B's label and its 80.
    expect([sheet.width, sheet.height]).toEqual([100 + 32 + 60, label("1. Narrow").height + 8 + 80])
  })

  it("starts a new row after three cells, 32 below the tallest cell of the row above", () => {
    const sheet = sheetOf(A, ["Narrow", B], ["Small", C], ["Last", C])
    const top = label("1. Narrow").height + 8 + 80 + 32
    expect(corners(sheet)).toMatchObject({ "cell:4": [0, top], "4/a": [0, top + label("3. Last").height + 8] })
    // The first column is A's 100 wide, the widest in it, the second B's 60 and the third C's 50.
    expect([sheet.width, sheet.height]).toEqual([100 + 32 + 60 + 32 + 50, top + label("3. Last").height + 8 + 20])
  })

  it("makes a column as wide as its widest cell, in whichever row", () => {
    // C is 50 wide, but A under it is 100, so the second column starts at 132.
    const sheet = sheetOf(C, ["Narrow", B], ["Small", B], ["Wide", A])
    expect(corners(sheet)["cell:2"]).toEqual([132, 0])
  })

  it("is as wide as its cells where there are fewer of them than columns", () => {
    expect(sheetOf(A).width).toBe(100)
  })

  it("makes a column as wide as a label wider than its picture", () => {
    // The first cell's label, "As it is", is wider than its picture's 10.
    const sheet = sheetOf(picture("Thin", 10, 10), ["Next", C])
    expect(corners(sheet)["cell:2"]).toEqual([Math.round((label("As it is").width + 32) * 10) / 10, 0])
  })

  it("keeps each cell's parts apart by the cell they're in", () => {
    const sheet = sheetOf(A, ["Narrow", B])
    expect(sheet.marks.map((mark) => mark.of)).toEqual([["cells", 0, "label"], ["cells", 0, "nodes", 0], ["cells", 1, "label"], ["cells", 1, "nodes", 0]])
  })
})

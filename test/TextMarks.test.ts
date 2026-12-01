/**
 * Words as the types set and place them, through the one route every type takes: a mark of words is the box of its
 * words, anchored by its start, middle or end and by its top or middle, and words wider than their room wrap, shrink
 * or end in an ellipsis. Each is read off a type that draws its words that way. The measure here makes every
 * character half its size across, so where words fit can be worked out by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { type Mark, Picture, type Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Architecture, Kanban, Packet, Pie, Quadrant, Sankey, Timeline, Treemap } from "effect-diagram/types"

/** A model read from Mermaid's text, which the test means to read. */
const read = <A>(reader: Readonly<{ decode: (text: string) => Result.Result<A, unknown> }>, text: string): A => Result.getOrThrow(reader.decode(text))

/** Each character, a space too, half the size across. */
const HALF: NonNullable<Type.Drawing["measure"]> = (text, font) => text.length * font.size * 0.5

const found = (picture: Picture.Picture, id: string): Mark.Mark => {
  const mark = Picture.find(picture, id)
  if (mark === undefined) throw new Error(`no mark ${id} among ${picture.marks.map((each) => each.id).join(", ")}`)
  return mark
}

const boxOf = (mark: Mark.Mark): Readonly<{ x: number; y: number; width: number; height: number }> => {
  if (mark.shape.type !== "text" && mark.shape.type !== "box") throw new Error(`${mark.id} has no box`)
  return mark.shape
}

const wordsOf = (mark: Mark.Mark): Mark.Words => {
  if (mark.words === undefined) throw new Error(`${mark.id} has no words`)
  return mark.words
}

/** What a mark's words say, a line to a line. */
const said = (mark: Mark.Mark): ReadonlyArray<string> => wordsOf(mark).lines.map((line) => line.runs.map((run) => run.text).join(""))

describe("a mark of words", () => {
  const pie = Pie.type.draw(Pie.make({ title: "Pets", slices: [{ label: "Dogs", value: 1 }, { label: "Cats", value: 2 }] }), { measure: HALF })

  it("is the box of its words, anchored by its start and its middle down", () => {
    const swatch = boxOf(found(pie, "legend:Dogs:swatch"))
    const legend = found(pie, "legend:Dogs")
    const box = boxOf(legend)
    expect(box.x).toBe(swatch.x + swatch.width + 8)
    expect(box.y + box.height / 2).toBeCloseTo(swatch.y + swatch.height / 2, 9)
    expect([box.width, box.height]).toEqual([wordsOf(legend).width, wordsOf(legend).height])
  })

  it("is anchored by its middle across and down", () => {
    const picture = Quadrant.type.draw(read(Mermaid.Quadrant, "quadrantChart\n  quadrant-1 Expand\n"), { measure: HALF })
    const tile = boxOf(found(picture, "quadrant:topRight"))
    const label = boxOf(found(picture, "quadrant:topRight:label"))
    expect(label.x + label.width / 2).toBeCloseTo(tile.x + tile.width / 2, 9)
    expect(label.y + label.height / 2).toBeCloseTo(tile.y + tile.height / 2, 9)
  })

  it("is anchored by its end: a last column's name ends before its node, and its value where its name starts", () => {
    const model = Sankey.make({ links: [{ source: "Coal", target: "Power", value: 10 }, { source: "Power", target: "Homes", value: 10 }] })
    const picture = Sankey.type.draw(model, { measure: HALF })
    const name = boxOf(found(picture, "label:Homes"))
    const value = boxOf(found(picture, "value:Homes"))
    const node = boxOf(found(picture, "node:Homes"))
    expect(name.x + name.width).toBeLessThanOrEqual(node.x)
    expect(value.x + value.width).toBeCloseTo(name.x, 9)
  })

  it("is anchored by its top, its numbers each to a tenth of a pixel", () => {
    const picture = Timeline.type.draw(read(Mermaid.Timeline, "timeline\n  2024 : Launch\n"), { measure: HALF })
    const texts = picture.marks.filter((mark) => mark.shape.type === "text")
    expect(texts.length).toBeGreaterThan(0)
    for (const mark of texts) {
      const box = boxOf(mark)
      for (const value of [box.x, box.y, box.width, box.height]) expect(Math.round(value * 10) / 10, mark.id).toBe(value)
    }
    const card = boxOf(found(picture, "period:2024"))
    const label = boxOf(found(picture, "period:2024:label"))
    expect(label.y + label.height / 2).toBeCloseTo(card.y + card.height / 2, 0)
  })

  it("is a box at least 24 across and down for something a finger presses, its words in its middle down", () => {
    const model = Kanban.make({ ticketBaseUrl: "https://x.test/#TICKET#", columns: [{ label: "A", cards: [{ label: "x", ticket: "T" }] }] })
    const picture = Kanban.type.draw(model, { measure: HALF })
    const ticket = picture.marks.find((mark) => mark.role === "ticket")
    if (ticket === undefined) throw new Error("no ticket")
    const card = boxOf(found(picture, ticket.id.replace(/:ticket$/, "")))
    const box = boxOf(ticket)
    expect(ticket.press).toBe(true)
    expect([box.width, box.height]).toEqual([24, 24])
    expect(box.x).toBeCloseTo(card.x + 10, 9)
  })

  it("turns about its anchor", () => {
    const label = found(Quadrant.type.draw(read(Mermaid.Quadrant, "quadrantChart\n  y-axis Low --> High\n"), { measure: HALF }), "y-axis:high")
    const box = boxOf(label)
    expect(label.turn).toEqual({ angle: -90, x: box.x + box.width / 2, y: box.y + box.height / 2 })
  })
})

describe("words wider than their room", () => {
  const packet = (label: string, end: number) => Packet.type.draw(read(Mermaid.Packet, `packet\n0-${end}: "${label}"\n`), { measure: HALF })

  it("shrink by half a pixel at a time to the largest size they fit on one line at", () => {
    // Four bits are 123 across, 119 inside: twenty characters are 130 at 13, 120 at 12 and 115 at 11.5.
    const field = found(packet("abcdefghijklmnopqrst", 3), "field:abcdefghijklmnopqrst")
    expect(wordsOf(field).size).toBe(11.5)
    expect(said(field)).toEqual(["abcdefghijklmnopqrst"])
  })

  it("on one line are measured whole, as they are drawn, not as the pieces a room would split them into", () => {
    // Here four characters or more are 3 wider whole: "abcd" is 26 at 11.5, though "abc" and "d" are 23 and fit the 23
    // inside a bit; whole it fits at 10.
    const kerned: NonNullable<Type.Drawing["measure"]> = (text, font) => text.length * font.size * 0.5 + (text.length >= 4 ? 3 : 0)
    const field = found(Packet.type.draw(read(Mermaid.Packet, 'packet\n0-0: "abcd"\n'), { measure: kerned }), "field:abcd")
    expect(wordsOf(field).size).toBe(10)
    expect(said(field)).toEqual(["abcd"])
  })

  it("shrink to the least size and wrap there where they don't fit on one line at it", () => {
    // 34 characters are 136 at 8, where 29 of them fit the 119.
    const label = "abcd efgh ijkl mnop qrst uvwx yzab"
    const field = found(packet(label, 3), `field:${label}`)
    expect(wordsOf(field).size).toBe(8)
    expect(said(field)).toEqual(["abcd efgh ijkl mnop qrst uvwx", "yzab"])
  })

  it("shrink by a whole pixel at a time where the type steps so", () => {
    const name = "a".repeat(100)
    const picture = Treemap.type.draw(Treemap.make({ roots: [{ name, value: 1 }] }), { measure: HALF })
    const room = boxOf(found(picture, `node:${name}`)).width - 8
    const size = wordsOf(found(picture, `node:${name}:label`)).size
    expect(Number.isInteger(size)).toBe(true)
    expect(size * 50).toBeLessThanOrEqual(room)
    expect((size + 1) * 50).toBeGreaterThan(room)
  })

  it("end in an ellipsis at the least size, as long a start of them as fits", () => {
    const name = "b".repeat(400)
    const picture = Treemap.type.draw(Treemap.make({ roots: [{ name, value: 1 }] }), { measure: HALF })
    const room = boxOf(found(picture, `node:${name}`)).width - 8
    const label = found(picture, `node:${name}:label`)
    // At the least size, 8, each character is 4 across, the ellipsis too.
    expect(wordsOf(label).size).toBe(8)
    expect(said(label)).toEqual([`${"b".repeat(Math.floor(room / 4) - 1)}…`])
  })

  it("end in an ellipsis on the lines they may take", () => {
    // Inside an icon's 40, at 11, seven characters go to a line, and three lines fit.
    const model = Architecture.make({ services: { a: { text: "c".repeat(30) } } })
    const picture = Architecture.type.draw(model, { measure: HALF })
    expect(said(found(picture, "node:a:text"))).toEqual(["ccccccc", "ccccccc", "cccccc…"])
  })

  it("end in an ellipsis alone where not one character fits with it", () => {
    const model = Architecture.make({ services: { a: { text: "W" } } })
    const words = wordsOf(found(Architecture.type.draw(model, { measure: (text, font) => text === "W" ? 1000 : text.length * font.size * 0.5 }), "node:a:text"))
    expect(words.lines.map((line) => line.runs.map((run) => run.text).join(""))).toEqual(["…"])
  })
})

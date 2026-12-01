import { describe, expect, it } from "@effect/vitest"
import { pipe, Schema } from "effect"
import type { Mark } from "effect-diagram"
import { Contact } from "effect-diagram/score/act"

// Contacts as data, checked against the picture (handoffs/parcel-library/IDEAS.md, item 2: "Contact.check says
// hand:right is 14 px left of button:copy at 2.567 s"), and the plain JSON a browser's glue sends a page
// (boundary.md, section 3).

const mark = (id: string, shape: Mark.Shape, extra: Partial<Mark.Mark> = {}): Mark.Mark => ({ id, role: "part", of: [], shape, ...extra })
const picture = (marks: ReadonlyArray<Mark.Mark>): Mark.Picture => ({ width: 400, height: 300, marks })

// A hand: a palm drawn as a filled path with a curved top, and a finger as a line.
const palm = mark("parcel.hand.right.palm", { type: "path", segments: [["M", 100, 100], ["L", 140, 100], ["C", 140, 80, 100, 80, 100, 100], ["Z"]] }, { fill: "fg" })
const finger = mark("parcel.hand.right.finger.0", { type: "path", segments: [["M", 140, 100], ["L", 160, 100]] })
const button = mark("button.copy", { type: "box", x: 200, y: 90, width: 40, height: 20 }, { fill: "bg" })
const PICTURE = picture([palm, finger, button])

describe("a contact as a page takes it", () => {
  it("reads and writes the browser's contract, in milliseconds, on a point or on a place", () => {
    const sent = [
      { t: 2567, kind: "press", at: { place: "copy" }, label: "poke", by: "hand:right" },
      { t: 3200, kind: "type", at: { x: 412.5, y: 88 }, text: "94107" }
    ]
    const decoded = Schema.decodeUnknownSync(Schema.Array(Contact.Contact))(sent)
    expect(Schema.encodeSync(Schema.Array(Contact.Contact))(decoded)).toEqual(sent)
    expect(() => Schema.decodeUnknownSync(Contact.Contact)({ t: 0, kind: "click", at: { x: 0, y: 0 } })).toThrow()
  })
})

describe("a touch checked against the picture", () => {
  it("finds the part by its name as a word of its marks' ids, and measures to its drawn outline", () => {
    // The finger's tip, 160, 100, is on the line's end.
    const tip = Contact.check(PICTURE, { by: "hand.right", at: { x: 160, y: 100 } })
    expect(tip.near?.distance).toBeCloseTo(0, 9)
    expect(tip.problem).toBeUndefined()
    // The curve's top is at 85, the middle of its cubic: within a pixel of 120, 85.
    expect(Contact.check(PICTURE, { by: "hand.right", at: { x: 120, y: 85 } }).near?.distance).toBeLessThan(0.05)
    // A point inside the filled palm is on it.
    expect(Contact.check(PICTURE, { by: "hand.right", at: { x: 120, y: 95 } }).near?.distance).toBe(0)
    // "hand" alone is a word of the ids too; "and" is not.
    expect(Contact.check(PICTURE, { by: "hand", at: { x: 160, y: 100 } }).near?.distance).toBeCloseTo(0, 9)
    expect(Contact.check(PICTURE, { by: "and", at: { x: 160, y: 100 } }).problem?.code).toBe("contact-not-drawn")
  })

  it("says how far and which way the part is from its target, and when", () => {
    const off = pipe(PICTURE, Contact.check({ by: "hand.right", at: { x: 174, y: 102 }, t: 2.567, target: "button:copy" }))
    expect(off.near?.drawn).toEqual({ x: 160, y: 100 })
    expect(off.near?.distance).toBeCloseTo(Math.hypot(14, 2), 9)
    expect(off.problem?.what).toBe("hand.right is 14.1 px from button:copy at 2.567: 14.0 px left and 2.0 px above.")
    expect(off.problem?.code).toBe("contact-off")
    // Further than allowed only past `within`.
    expect(Contact.check(PICTURE, { by: "hand.right", at: { x: 174, y: 102 } }, { within: 15 }).problem).toBeUndefined()
  })

  it("reads a mark's turn, its scale and its stroke, as the page draws it", () => {
    const turned = mark("arm", { type: "path", segments: [["M", 0, 0], ["L", 10, 0]] }, { turn: { angle: 90, x: 0, y: 0 } })
    expect(Contact.check(picture([turned]), { by: "arm", at: { x: 0, y: 10 } }).near?.distance).toBeCloseTo(0, 9)
    expect(Contact.check(picture([turned]), { by: "arm", at: { x: 10, y: 0 } }).near?.distance).toBeCloseTo(10, 9)
    // A stroke's ink reaches half its width past the outline: 1 by default, as the page draws it.
    expect(Contact.check(picture([{ ...turned, stroke: "fg", strokeWidth: 4 }]), { by: "arm", at: { x: 10, y: 0 } }).near?.distance).toBeCloseTo(8, 9)
    expect(Contact.check(picture([{ ...turned, stroke: "fg" }]), { by: "arm", at: { x: 10, y: 0 } }).near?.distance).toBeCloseTo(9.5, 9)
  })

  it("measures to a box, or to a line where the box has no height, as a floor", () => {
    // The finger's tip is 40 px left of the button's box, level with it.
    const button = { x: 200, y: 90, width: 40, height: 20 }
    expect(Contact.check(PICTURE, { by: "hand.right", at: button }).near?.distance).toBeCloseTo(40, 9)
    expect(Contact.check(PICTURE, { by: "hand.right", at: { ...button, x: 150 } }).near?.distance).toBe(0)
    // The finger wholly inside a box crosses none of its edges, and is on it.
    expect(Contact.check(PICTURE, { by: "hand.right.finger", at: { x: 130, y: 90, width: 40, height: 20 } }).near?.distance).toBe(0)
    // A floor 5 px under the palm's flat bottom, as long as the palm, then one it rests on.
    const floor = { x: 90, y: 105, width: 60, height: 0 }
    const off = Contact.check(PICTURE, { by: "hand.right", at: floor, target: "floor" })
    expect(off.near?.distance).toBeCloseTo(5, 9)
    expect(off.problem?.what).toMatch(/^hand\.right is 5\.0 px from floor: 5\.0 px above\.$/)
    expect(Contact.check(PICTURE, { by: "hand.right", at: { ...floor, y: 100 } }).problem).toBeUndefined()
    // A box clear of a filled shape is a distance off its outline, though it is beside the shape's box.
    expect(Contact.check(PICTURE, { by: "hand.right", at: { x: 101, y: 81, width: 2, height: 2 } }).near?.distance).toBeGreaterThan(5)
  })

  // VERB-ISSUES #3: the studio's knob design:body.w holds "body" as a word, so his body read as on the knob wherever it
  // was, the knob being one of the body's marks.
  it("never reads the target it names as the part touching it, though the target's id holds the part's name as a word", () => {
    const body = mark("parcel.body.front", { type: "box", x: 20, y: 40, width: 40, height: 20 }, { fill: "fg" })
    const knob = (id: string) => mark(id, { type: "box", x: 90, y: 40, width: 16, height: 20 }, { fill: "bg" })
    const at = { x: 90, y: 40, width: 16, height: 20 }
    const read = Contact.check(picture([body, knob("design:body.w")]), { by: "body", at, target: "design:body.w" })
    expect(read.near?.distance).toBeCloseTo(30, 9)
    expect(read).toEqual(Contact.check(picture([body, knob("knob")]), { by: "body", at, target: "design:body.w" }))
  })

  it("takes the marks a part is drawn by from the caller, where its ids don't say", () => {
    const options = { marks: (each: Mark.Mark) => each.id === "button.copy" }
    expect(Contact.check(PICTURE, { by: "the button", at: { x: 220, y: 90 } }, options).near?.distance).toBe(0)
    expect(Contact.check(PICTURE, { by: "the button", at: { x: 220, y: 80 } }, options).near?.distance).toBeCloseTo(10, 9)
  })
})

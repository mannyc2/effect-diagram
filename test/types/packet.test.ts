import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Packet as Types } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const reader = Mermaid.Packet
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

describe("packet", () => {
  it("reads fields by range, by one bit and by width", () => {
    const model = read(`packet\ntitle UDP\n0-15: "a"\n16: "b"\n+15: "c"`)
    expect(model.fields).toEqual([{ label: "a", bits: 16 }, { label: "b", bits: 1 }, { label: "c", bits: 15 }])
    expect(model.title).toBe("UDP")
  })

  it("points at the line where fields leave a gap", () => {
    const failed = reader.decode(`packet\n0-7: "a"\n9-15: "b"`)
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(3)
  })

  it("cuts a field at the end of a row", () => {
    const model = Types.make({ bitsPerRow: 8, fields: [{ label: "a", bits: 4 }, { label: "b", bits: 8 }] })
    expect(Types.rows(model).map((row) => row.map((piece) => [piece.start, piece.end]))).toEqual([[[0, 3], [4, 7]], [[8, 11]]])
  })

  it("names a field by its label, which a reorder keeps, its later pieces by their count in it, and two fields of one label apart", () => {
    const ids = (fields: ReadonlyArray<Types.Field>, room?: number): ReadonlyArray<string> => {
      const model = Types.make({ bitsPerRow: 8, fields })
      return Picture.withRole(Types.type.draw(model, room === undefined ? {} : { room }), "field").map((mark) => mark.id).sort()
    }
    const a = { label: "a", bits: 4 }
    const b = { label: "b", bits: 8 }
    expect(ids([a, b])).toEqual(["field:a", "field:b", "field:b:2"])
    expect(ids([b, a])).toEqual(["field:a", "field:b"])
    expect(ids([a, b, a])).toEqual(["field:a", "field:a#2", "field:b", "field:b:2"])
    // A room too narrow for the labels lists the fields, each over a track, under the same ids.
    const long = [{ label: "a source port", bits: 4 }, { label: "a destination port", bits: 8 }, { label: "a checksum of the rest", bits: 4 }]
    const listed = Types.type.draw(Types.make({ bitsPerRow: 8, fields: long }), { room: 90 })
    expect(Picture.withRole(listed, "field-track").map((mark) => mark.id)).toEqual(
      ["field:a source port:track", "field:a destination port:track", "field:a destination port:2:track", "field:a checksum of the rest:track"]
    )
    expect(ids(long, 90)).toEqual(ids(long))
  })

  it("checks widths", () => {
    const problems = Types.type.check(Types.make({ bitsPerRow: 0, fields: [{ label: "x", bits: 0 }] }))
    expect(problems.map((problem) => problem.code)).toEqual(["packet-row-width", "packet-field-width"])
  })

  it("draws every field and bit number with no problem, in light of a narrow room too", () => {
    const model = Types.make({ title: "T", bitsPerRow: 16, fields: [{ label: "A very long label for a small field", bits: 3 }, { label: "ok", bits: 20 }] })
    for (const room of [undefined, 200]) {
      const picture = Types.type.draw(model, { room })
      expect(Picture.problems(picture)).toEqual([])
      expect(picture.marks.filter((mark) => mark.role === "field").length).toBe(3)
    }
  })

  it("says the packet in words", () => {
    expect(Types.type.describe(read(`packet\n0-15: "Source Port"\n16-31: "Dest"`))).toContain("| 0 to 15 | Source Port | 16 bits |")
  })

  it("says what its widths count when given a unit, and draws the same", () => {
    const fields = [
      { label: "Channel, 94", bits: 2 },
      { label: "Service Type Code", bits: 3 },
      { label: "Check", bits: 1 }
    ]
    const digits = Types.make({ title: "A tracking number", bitsPerRow: 6, unit: { one: "digit", many: "digits" }, fields })
    const said = Types.type.describe(digits)
    expect(said).toContain("A packet of 6 digits in 3 fields, drawn 6 digits to a row.")
    expect(said).toContain("| Digits | Field | Width |")
    expect(said).toContain("| 5 | Check | 1 digit |")
    expect(said).not.toContain("bit")
    const drawn = Types.type.draw(digits)
    expect(drawn.marks.find((mark) => mark.role === "field" && mark.of?.[1] === 1)?.title).toBe("Service Type Code, digits 2 to 4")
    const bits = Types.type.draw(Types.make({ title: "A tracking number", bitsPerRow: 6, fields }))
    expect(drawn.marks.map((mark) => mark.shape)).toEqual(bits.marks.map((mark) => mark.shape))
    expect(Type.problems(Types.type, digits)).toEqual([])
  })

  it("draws a bit as wide as its bitWidth says, from the config too, and narrower in a narrow room", () => {
    const model = read(`---\nconfig:\n  packet:\n    bitsPerRow: 4\n    bitWidth: 60\n---\npacket\n0-2: "a"\n3: "Check"`)
    expect(model.bitWidth).toBe(60)
    const field = (picture: ReturnType<typeof Types.type.draw>, index: number) =>
      picture.marks.find((mark) => mark.role === "field" && mark.of?.[1] === index)?.shape
    const wide = field(Types.type.draw(model), 1)
    expect(wide?.type === "box" ? wide.width : 0).toBe(55)
    // Fields that hold their words at 12 pixels stay in their row, their bits narrower.
    const narrow = field(Types.type.draw({ ...model, fields: [{ label: "a", bits: 3 }, { label: "b", bits: 1 }] }, { room: 131 }), 1)
    expect(narrow?.type === "box" ? narrow.width : 0).toBe(25)
    const plain = field(Types.type.draw(Types.make({ bitsPerRow: 4, fields: model.fields })), 1)
    expect(plain?.type === "box" ? plain.width : 0).toBe(27)
    expect(Type.problems(Types.type, model)).toEqual([])
  })

  it("writes a label under its row when a word of it can't fit its field, and breaks no word", () => {
    const model = Types.make({ bitsPerRow: 11, bitWidth: 20, unit: { one: "digit", many: "digits" }, fields: [{ label: "Serial", bits: 10 }, { label: "Check", bits: 1 }] })
    const narrow = Types.type.draw(model)
    const field = narrow.marks.find((mark) => mark.role === "field" && mark.of?.[1] === 1)
    const under = narrow.marks.find((mark) => mark.role === "field-label")
    expect(field?.words).toBeUndefined()
    expect(field?.title).toBe("Check, digits 10 to 10")
    expect(under?.words?.lines.map((line) => line.runs.map((run) => run.text).join(""))).toEqual(["Check"])
    expect(under?.of).toEqual(["fields", 1])
    const fieldBox = field === undefined ? undefined : Mark.shapeBox(field.shape)
    const underBox = under === undefined ? undefined : Mark.shapeBox(under.shape)
    expect((underBox?.y ?? 0) >= (fieldBox?.y ?? 0) + (fieldBox?.height ?? 0)).toBe(true)
    expect((underBox?.x ?? -1) >= 0 && (underBox?.x ?? 0) + (underBox?.width ?? 0) <= narrow.width).toBe(true)
    // With a digit 48 pixels wide, the label stays in its field.
    expect(Types.type.draw({ ...model, bitWidth: 48 }).marks.some((mark) => mark.role === "field-label")).toBe(false)
  })

  it("lists its fields in a room too narrow to hold their labels at 12 pixels, each over a bar to scale", () => {
    const model = Types.make({
      bitsPerRow: 22,
      bitWidth: 40,
      unit: { one: "digit", many: "digits" },
      fields: [
        { label: "Channel, 94", bits: 2 },
        { label: "Service Type Code", bits: 3 },
        { label: "Source Identifier", bits: 2 },
        { label: "Mailer ID / Source Defined", bits: 9 },
        { label: "Serial", bits: 5 },
        { label: "Check", bits: 1 }
      ]
    })
    const phone = Types.type.draw(model, { room: 326 })
    expect(phone.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(phone)).toEqual([])
    const bars = phone.marks.filter((mark) => mark.role === "field").map((mark) => Mark.shapeBox(mark.shape))
    const labels = phone.marks.filter((mark) => mark.role === "field-label")
    expect(bars).toHaveLength(6)
    expect(labels.map((mark) => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" "))).toEqual(model.fields.map((field) => field.label))
    // Each label at 13 pixels on a line of its own, and its bar under it.
    for (const [index, label] of labels.entries()) {
      expect(label.words?.size).toBe(13)
      const box = Mark.shapeBox(label.shape)
      const bar = bars[index]
      expect(box.y + box.height <= (bar?.y ?? 0) && (bar?.y ?? 0) < (bars[index + 1]?.y ?? Infinity)).toBe(true)
    }
    // The bars to scale along one row of 22 digits: the Check digit at the end, a ninth as wide as the Mailer ID.
    const unit = ((bars[5]?.x ?? 0) + (bars[5]?.width ?? 0) - (bars[0]?.x ?? 0) + 2) / 22
    expect(Math.abs((bars[3]?.x ?? 0) - (bars[0]?.x ?? 0) - 7 * unit)).toBeLessThan(0.5)
    expect(Math.abs((bars[3]?.width ?? 0) + 2 - 9 * ((bars[5]?.width ?? 0) + 2))).toBeLessThan(0.5)
    for (const mark of phone.marks) {
      const box = Mark.shapeBox(mark.shape)
      expect(box.x >= 0 && box.x + box.width <= phone.width + 0.5).toBe(true)
    }
    // A room a little narrower than its bits keeps the row: the Check digit, too narrow for its word at 12
    // pixels, has it under the row, and every other label is 12 pixels or more in its field.
    const desk = Types.type.draw(model, { room: 824 })
    expect(desk.width).toBeLessThanOrEqual(824)
    expect(Picture.problems(desk)).toEqual([])
    expect(desk.marks.some((mark) => mark.role === "field-track")).toBe(false)
    const fields = desk.marks.filter((mark) => mark.role === "field")
    expect(fields).toHaveLength(6)
    expect(fields[5]?.words).toBeUndefined()
    for (const mark of fields.slice(0, 5)) expect(mark.words?.size ?? 0).toBeGreaterThanOrEqual(12)
    const under = desk.marks.filter((mark) => mark.role === "field-label")
    expect(under.map((mark) => mark.of)).toEqual([["fields", 5]])
    expect(under[0]?.words?.size).toBe(13)
    // A room wide enough draws it as it always did.
    expect(Types.type.draw(model, { room: 2000 })).toEqual(Types.type.draw(model))
  })

  it("round trips", () => {
    for (const text of [`packet\ntitle "x"\n0-3: "a\\"q"\n4: "b"`, `---\nconfig:\n  packet:\n    bitsPerRow: 16\n    bitWidth: 48\n    showBits: false\n    bitOrder: descending\n---\npacket\n0-7: "a"`]) {
      const model = read(text)
      expect(read(encoded(reader, model))).toEqual(model)
    }
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(`packet\n0-31: "a"`))).toEqual([])
  })
})

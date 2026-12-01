import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Problem, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { EventModeling as Types } from "effect-diagram/types"
import { encoded, wordsOnWords } from "../harness.ts"

const reader = Mermaid.EventModeling
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

describe("eventmodeling", () => {
  const model = `eventmodeling\n\ntf 01 ui CartUI\ntf 02 cmd AddItem [[Item]]\ntf 03 evt Cart.ItemAdded { id: 7 }\nrf 04 rmo Items ->> 03\n\ndata Item {\n  name: 'tea'\n  price: 3\n}\n\nnote 02 {\n  Adds one item.\n}\n\ngwt 03 given cmd AddItem then evt ItemAdded\n`

  it("reads frames, their lanes, arrows, data, notes and specifications", () => {
    const read1 = read(model)
    const resolved = Types.resolve(read1)
    expect(resolved.lanes.map((lane) => lane.label)).toEqual(["UI/Automation", "Command/Read Model", "Stream: Cart"])
    expect(resolved.boxes[1]?.data).toBe("name: 'tea'\nprice: 3")
    expect(resolved.relations.map((relation) => [relation.source, relation.target])).toEqual([[0, 1], [1, 2], [2, 3]])
    expect(read1.specifications[0]).toEqual({ frame: "03", given: [{ kind: "command", name: "AddItem" }], when: [], then: [{ kind: "event", name: "ItemAdded" }] })
  })

  it("refuses a frame number used twice, at its line", () => {
    const failed = reader.decode("eventmodeling\n\ntf 01 ui A\ntf 01 cmd B\n")
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) {
      expect(failed.failure.problems[0]?.at?.line).toBe(4)
      expect(failed.failure.problems[0]?.code).toBe("eventmodeling-duplicate-frame")
    }
  })

  it("checks for arrows and notes that point at nothing", () => {
    const made = Types.make({ frames: [{ kind: "ui", entity: "A", sources: ["09"] }, { kind: "cmd" as never, entity: "B", ref: "Nope" } as never], notes: [{ frame: "77", text: "x" }] })
    expect(Types.type.check(made).map((problem) => problem.code)).toEqual(["eventmodeling-source", "eventmodeling-data", "eventmodeling-note"])
  })

  it("changes a frame's source that isn't a frame to the nearest frame before it, never one after it", () => {
    const fed = (source: string) =>
      Types.type.check(Types.make({ frames: [{ id: "alpha", kind: "ui", entity: "A" }, { id: "beta", kind: "ui", entity: "B", sources: [source] }, { id: "gamma", kind: "ui", entity: "C" }] }))
        .flatMap((problem) => (problem.code === "eventmodeling-source" ? [problem.change] : []))
    expect(fed("alpa")).toEqual([Problem.set("frames[1].sources[0]", "alpha")])
    // One letter off "gamma", which comes after it, and nowhere near "alpha".
    expect(fed("gama")).toEqual([undefined])
  })

  it("draws with nothing on anything, wide and as a column", () => {
    const long = read(model.replace("{ id: 7 }", "{ id: 7, a_very_long_wordthatcannotbreakanywhereatall_in_it: 1 }"))
    for (const room of [undefined, 300]) {
      const picture = Types.type.draw(long, { room })
      expect(Picture.problems(picture)).toEqual([])
      expect(wordsOnWords(picture)).toEqual([])
    }
    const narrow = Types.type.draw(long, { room: 300 })
    const whole = Types.type.draw(long)
    expect(narrow.width).toBeLessThan(whole.width)
  })

  it.each([["wide", undefined], ["as a column", 300]])("draws a frame's data in its box, under its name, %s", (_, room) => {
    const data = "id: 7, name: 'a long piece of example data that has to wrap somewhere'"
    const picture = Types.type.draw(read(`eventmodeling\n\ntf 01 ui A\ntf 02 evt C { ${data} }\n`), { room })
    const boxOf = (id: string): Mark.Box => {
      const mark = picture.marks.find((item) => item.id === id)
      if (mark === undefined) throw new Error(`no mark ${id} among ${picture.marks.map((item) => item.id).join(", ")}`)
      return Mark.bounds(mark)
    }
    const written = picture.marks.filter((mark) => mark.role === "data")
    expect(written.map((mark) => [mark.id, (mark.words?.lines ?? []).map((line) => line.runs.map((run) => run.text).join("")).join("")])).toEqual([["frame:02:data", data]])
    const [frame, name, block] = [boxOf("frame:02"), boxOf("frame:02:name"), boxOf("frame:02:data")]
    expect(block.y).toBeGreaterThanOrEqual(name.y + name.height)
    expect(block.x).toBeGreaterThanOrEqual(frame.x)
    expect(block.x + block.width).toBeLessThanOrEqual(frame.x + frame.width)
    expect(block.y + block.height).toBeLessThanOrEqual(frame.y + frame.height)
    // The frame with no data is as tall as its name needs, and the one with data taller by its block at least.
    expect(frame.height - boxOf("frame:01").height).toBeGreaterThanOrEqual(block.height)
  })

  it.each([["wide", undefined], ["as a column", 300]])("draws a frame with empty braces as one with no data, %s", (_, room) => {
    const written = "eventmodeling\n\ntf 01 ui A {}\ntf 02 cmd B { }\ntf 03 evt C { x }\n"
    const empty = read(written)
    expect(Types.resolve(empty).boxes.map((box) => box.data)).toEqual(["", "", "x"])
    const picture = Types.type.draw(empty, { room })
    expect(picture.marks.filter((mark) => mark.role === "data").map((mark) => mark.of)).toEqual([["frames", 2, "data"]])
    const none = Types.type.draw(read(written.replace(" {}", "").replace(" { }", "")), { room })
    expect([picture.marks, picture.width, picture.height]).toEqual([none.marks, none.width, none.height])
  })

  it("names a frame by its id, an arrow by its frames, a lane by its group and a card by its frame, wide and as a column, which a reorder keeps", () => {
    const ids = (text: string, room?: number): ReadonlyArray<string> => Types.type.draw(read(text), { room }).marks.map((mark) => mark.id).sort()
    expect(ids(model)).toEqual(expect.arrayContaining(["frame:01", "frame:03:data", "edge:01>02", "edge:03>04:arrow", "lane:trigger", "lane:stream:Cart:label", "note:02", "specification:03:body"]))
    // Arrows that their frames name, from frames written in another order, and notes in another order.
    const fed = "eventmodeling\n\nrf 02 evt CartCreated\nrf 03 evt Cart.ItemAdded\ntf 01 rmo CartUI ->> 02 ->> 03\n\nnote 01 {\n  One\n}\n\nnote 02 {\n  Two\n}\n"
    const turned = "eventmodeling\n\nrf 03 evt Cart.ItemAdded\nrf 02 evt CartCreated\ntf 01 rmo CartUI ->> 02 ->> 03\n\nnote 02 {\n  Two\n}\n\nnote 01 {\n  One\n}\n"
    for (const room of [undefined, 300]) expect(ids(turned, room)).toEqual(ids(fed, room))
    expect(ids(fed)).toEqual(expect.arrayContaining(["edge:02>01", "edge:03>01", "lane:state", "lane:stream", "lane:stream:Cart", "note:01", "note:02"]))
    // An arrow from the frame before in another lane is there for the order, so it is of the frames.
    expect(Types.type.draw(read(model)).marks.find((mark) => mark.id === "edge:01>02")?.of).toEqual(["frames"])
    // Two frames of one id, which the check refuses, and two notes on one frame, are numbered.
    const twice = Types.make({ frames: [{ id: "01", kind: "ui", entity: "A" }, { id: "01", kind: "event", entity: "B" }], notes: [{ frame: "01", text: "x" }, { frame: "01", text: "y" }] })
    expect(Types.type.draw(twice).marks.map((mark) => mark.id)).toEqual(expect.arrayContaining(["frame:01", "frame:01#2", "edge:01>01#2", "note:01", "note:01#2"]))
  })

  it("draws an empty model as nothing but its title", () => {
    expect(Types.type.draw(Types.make({ title: "T", frames: [] })).marks.map((mark) => mark.role)).toEqual(["title"])
  })

  it("says the model in words", () => {
    expect(Types.type.describe(read(model))).toContain("- 04: read model Items, fed by 03")
  })

  it("round trips", () => {
    for (const text of [model, `---\ntitle: Cart\n---\neventmodeling\nentity Cart.Item\ntf 01 pcr P \`json\` { a: 1 }\ntf 02 evt E ->> 01 ->> 01\nnote 01 \`md\` {\n  one\n    two\n}\ngwt 01 given evt E when cmd C evt D then evt F`]) {
      const parsed = read(text)
      expect(read(encoded(reader, parsed))).toEqual(parsed)
    }
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(model))).toEqual([])
  })
})

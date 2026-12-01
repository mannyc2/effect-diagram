import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Picture, Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Cynefin } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"
import { typeOf } from "../reading.ts"

const read = (text: string): Cynefin.Model => Result.getOrThrow(Mermaid.Cynefin.decode(text))

describe("cynefin", () => {

  it("is registered, with its schema", () => {
    expect(typeOf("cynefin").type).toBe(Cynefin.type)
    expect(typeOf("cynefin").Model).toBe(Cynefin.Model)
  })

  it("draws every domain whether the text names it or not, and every item and move", () => {
    const model = read("cynefin-beta\n  title T\n  complex\n    \"a\"\n    \"b\"\n  complex --> clear : \"why\"\n")
    const picture = Cynefin.type.draw(model)
    const ids = picture.marks.map((mark) => mark.id)
    for (const name of Cynefin.DOMAINS) expect(ids).toContain(`region:${name}`)
    expect(ids).toEqual(expect.arrayContaining(["item:complex:a", "item:complex:b", "transition:complex>clear:why", "transition:complex>clear:why:arrow:0", "transition:complex>clear:why:label", "title"]))
    expect(new Set(ids).size).toBe(ids.length)
    expect(Picture.problems(picture)).toEqual([])
    expect(Picture.marksOf(picture, ["domains", 0]).map((mark) => mark.id)).toContain("item:complex:a")
  })

  it("names an item by its domain and its words, and a move by its domains and its words, which a reorder keeps", () => {
    const ids = (text: string): ReadonlyArray<string> => Cynefin.type.draw(read(text)).marks.map((mark) => mark.id).sort()
    const moves = "  complex --> clear : \"why\"\n  complex --> clear\n  chaotic --> complex\n"
    const written = ids(`cynefin-beta\n  complex\n    "a"\n    "b"\n${moves}`)
    expect(written).toEqual(expect.arrayContaining(["transition:complex>clear:why", "transition:complex>clear", "transition:chaotic>complex"]))
    expect(ids(`cynefin-beta\n  complex\n    "b"\n    "a"\n${moves.split("\n").reverse().join("\n")}\n`)).toEqual(written)
    // Two items that say the same, and two moves between one pair of domains with no words, are numbered in order.
    expect(ids("cynefin-beta\n  complex\n    \"a\"\n    \"a\"\n  complex --> clear\n  complex --> clear\n")).toEqual(
      expect.arrayContaining(["item:complex:a", "item:complex:a#2", "transition:complex>clear", "transition:complex>clear#2"])
    )
  })

  it("counts the confusion items past three instead of drawing them", () => {
    const model = Cynefin.make({ domains: { confusion: ["a", "b", "c", "d", "e"] } })
    expect(Cynefin.type.check(model).map((problem) => problem.code)).toEqual(["confusion-overflow"])
    const picture = Cynefin.type.draw(model)
    expect(picture.marks.filter((mark) => mark.role === "item").length).toBe(3)
    expect(picture.marks.find((mark) => mark.role === "more")?.words?.lines[0]?.runs[0]?.text).toBe("+2 more")
  })

  it("checks what is wrong, each with its fix", () => {
    const bad: Cynefin.Model = {
      domains: [{ name: "clear", items: ["x", " "] }, { name: "clear", items: [] }],
      transitions: [{ from: "clear", to: "clear" }]
    }
    const found = Cynefin.type.check(bad)
    expect(found.map((problem) => problem.code).sort()).toEqual(["domain-twice", "empty-item", "move-to-itself"])
    for (const problem of found) expect(problem.fix).not.toBe("")
    expect(Result.isFailure(Type.render(Cynefin.type, bad))).toBe(true)
  })

  it("draws the same picture for the same model, and another for another seed", () => {
    const model = Cynefin.make({ domains: { complex: ["a"] }, seed: 5 })
    expect(Svg.render(Cynefin.type.draw(model))).toBe(Svg.render(Cynefin.type.draw(model)))
    expect(Svg.render(Cynefin.type.draw({ ...model, seed: 6 }))).not.toBe(Svg.render(Cynefin.type.draw(model)))
  })

  it("hides the descriptions when asked", () => {
    const withNotes = Cynefin.type.draw(Cynefin.make({}))
    const without = Cynefin.type.draw(Cynefin.make({ showDescriptions: false }))
    expect(withNotes.marks.some((mark) => mark.role === "domain-note")).toBe(true)
    expect(without.marks.some((mark) => mark.role === "domain-note")).toBe(false)
    expect(read("%%{init: {\"cynefin\": {\"showDomainDescriptions\": false, \"seed\": 3}}}%%\ncynefin-beta\n").showDescriptions).toBe(false)
  })

  it("narrows to the room it's given as far as its words allow", () => {
    expect(Cynefin.type.draw(Cynefin.make({}), { room: 400 }).width).toBeLessThan(Cynefin.type.draw(Cynefin.make({})).width)
  })

  it("keeps to its room beside a tall oval, by growing taller where it would have grown wider", () => {
    const long = "one two three four five six seven eight nine ten eleven twelve"
    const model = Cynefin.make({ domains: { confusion: [long, long, long] } })
    const narrow = Cynefin.type.draw(model, { room: 360 })
    expect(narrow.width).toBe(360)
    expect(narrow.height).toBeGreaterThan(Cynefin.type.draw(model).height)
    expect(Picture.problems(narrow).filter((found) => found.code === "off-picture" || found.code === "words-overlap")).toEqual([])
  })

  it("says itself in words, domain by domain", () => {
    const text = Cynefin.type.describe(Cynefin.make({ title: "Calls", domains: { clear: ["restart"] }, transitions: [{ from: "clear", to: "chaotic", label: "complacency" }] }))
    expect(text).toContain("# Calls")
    expect(text).toContain("- restart")
    expect(text).toContain("Clear moves to Chaotic: complacency.")
  })

  it("points where a text can't be read", () => {
    const failed = Mermaid.Cynefin.decode("cynefin-beta\n  complex -->\n")
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(2)
    expect(Result.isFailure(Mermaid.Cynefin.decode("pie\n"))).toBe(true)
  })

  it("writes the corpus's models back as Mermaid that reads the same", () => {
    for (const text of corpus("cynefin")) {
      const model = read(text)
      expect(read(encoded(Mermaid.Cynefin, model))).toEqual(model)
    }
    const odd = Cynefin.make({ title: "T", accTitle: "A", accDescr: "one\ntwo", seed: 9, showDescriptions: false, domains: { chaotic: ["a \"quoted\" \\ one"] }, transitions: [{ from: "chaotic", to: "complex", label: "back\nagain" }] })
    expect(read(encoded(Mermaid.Cynefin, odd))).toEqual(odd)
  })

  it("rejects what the schema doesn't allow", () => {
    expect(Result.isSuccess(Schema.decodeUnknownResult(Cynefin.Model)({ domains: [{ name: "clear", items: ["x"] }], transitions: [] }))).toBe(true)
    expect(Result.isFailure(Schema.decodeUnknownResult(Cynefin.Model)({ domains: [{ name: "simple", items: [] }], transitions: [] }))).toBe(true)
  })

  it("makes a model only from the five domains", () => {
    // @ts-expect-error a domain that isn't one of the five doesn't compile
    Cynefin.make({ domains: { simple: [] } })
    const name: Cynefin.Domain = "clear"
    expect(Cynefin.make({ transitions: [{ from: name, to: "chaotic" }] }).transitions.length).toBe(1)
  })
})

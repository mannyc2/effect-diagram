/**
 * A Cynefin framework's domains, what belongs in each and the moves between them, and an Ishikawa diagram's effect and
 * causes: what each Mermaid line leaves in the model, how it is written back, and how each is said in words.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Cynefin } from "@effect-diagram/types/types/cynefin"
import { mermaid as cynefin } from "@effect-diagram/types/types/cynefin/mermaid"
import { Ishikawa } from "@effect-diagram/types/types/ishikawa"
import { mermaid as ishikawa } from "@effect-diagram/types/types/ishikawa/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as TestDiagram from "./TestDiagram.ts"

const frameworks = new TestDiagram.Asserts(Cynefin, cynefin)
const fish = new TestDiagram.Asserts(Ishikawa, ishikawa)
const { lines } = TestDiagram.Asserts

describe("a domain in Mermaid's cynefin-beta", () => {
  const read = frameworks.reading().all
  const write = frameworks.writing().succeed

  it("holds the quoted items on its line and under it, in either quotes, and is made once", () => {
    const { model, problems } = read("cynefin-beta\ncomplex \"Probe it\" 'Sense'\n\"Say \\\"hi\\\"\"\nclear\n\"Go\"")
    expect(problems).toEqual([])
    expect(model?.domains).toEqual([{ id: "complex", name: "complex" }, { id: "clear", name: "clear" }])
    expect(Array.map(model?.items ?? [], (i) => [i.domain, i.text])).toEqual([
      ["complex", "Probe it"],
      ["complex", "Sense"],
      ["complex", "Say \"hi\""],
      ["clear", "Go"]
    ])
    expect(model && read(write(model).text)).toEqual({ model, problems: [] })
  })

  // Items go by their domains, in the domains' order: each comes where its name first stood.
  it("written twice keeps the later items, and says so once, at the domain", () => {
    const { model, problems } = read("cynefin-beta\nclear\n\"a\"\ncomplex\n\"b\"\nclear\n\"c\"")
    expect(Array.map(model?.items ?? [], (i) => [i.domain, i.text])).toEqual([["clear", "c"], ["complex", "b"]])
    expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["lossy", "/domains/clear"]])
  })

  it("written twice with nothing in it before loses nothing", () => {
    expect(read("cynefin-beta\nclear --> complex\nclear\n\"a\"").problems).toEqual([])
  })

  const wrong: ReadonlyArray<readonly [name: string, line: string, says: string]> = [
    ["an item before any domain", "\"a\"", "an item comes after its domain's name"],
    ["a move to what is no domain", "clear --> simple", "does not read: clear --> simple"],
    ["a domain there is not", "simple", "does not read: simple"]
  ]
  for (const [name, line, says] of wrong) {
    it(`${name} is an error at its line`, () => {
      const { model, problems } = read(`cynefin-beta\n${line}`)
      expect(model).toBe(undefined)
      expect([problems[0]?.code, problems[0]?.span?.line]).toEqual(["syntax", 2])
      expect(problems[0]?.message).toContain(says)
    })
  }

  it("a move makes the domains it names, and a second one between them has an id of its own", () => {
    const text = ["cynefin-beta", "complex", "clear", "complex --> clear : \"learned\"", "complex --> clear"]
    const { model, problems } = read(`cynefin-beta\n${Array.join(Array.drop(text, 3), "\n")}`)
    expect(problems).toEqual([])
    expect(Array.map(model?.domains ?? [], (d) => d.id)).toEqual(["complex", "clear"])
    expect(Array.map(model?.moves ?? [], (m) => [m.from, m.to, m.label])).toEqual([
      ["complex", "clear", "learned"],
      ["complex", "clear", undefined]
    ])
    expect(new Set(Array.map(model?.moves ?? [], (m) => m.id)).size).toBe(2)
    expect(model && lines(write(model).text)).toEqual(text)
  })

  it("is said with what it holds, or that it holds nothing, and each move by the domains' names", () => {
    const model: Cynefin = {
      title: "Triage",
      domains: [{ id: "complex", name: "complex" }, { id: "x", name: "chaotic" }],
      items: [{ id: "a", domain: "complex", text: "Probe" }, { id: "b", domain: "complex", text: "Sense" }],
      moves: [{ id: "m", from: "x", to: "complex", label: "calm" }, { id: "n", from: "complex", to: "x" }]
    }
    expect(Diagram.describe(Cynefin, model)).toBe(
      "Triage: a Cynefin framework of 2 domains, 2 items and 2 moves.\n" +
        "- Complex: Probe; Sense\n- Chaotic: nothing listed\n" +
        "- Chaotic moves to Complex: calm\n- Complex moves to Chaotic"
    )
  })
})

describe("a cause in Mermaid's ishikawa", () => {
  const read = fish.reading().all
  const write = fish.writing().succeed
  /** The effect, then each cause and the cause it explains, by their words. */
  const causes = (text: string) => {
    const all = read(`ishikawa-beta\n${text}`).model?.causes ?? []
    const nameOf = (id: string | undefined) =>
      Array.map(Array.filter(all, (c) => c.id === id), (c) => c.label ?? c.id)[0]
    return Array.map(all, (c) => [c.label ?? c.id, nameOf(c.parent)])
  }
  const tree = [["People", undefined], ["Tired", "People"], ["Late nights", "Tired"], ["Tools", undefined]]

  it("explains the one above it that is indented less, whether the effect is level with the first or not", () => {
    expect(causes("Bugs\n  People\n    Tired\n      Late nights\n  Tools")).toEqual(tree)
    expect(causes("Bugs\nPeople\n  Tired\n    Late nights\nTools")).toEqual(tree)
  })

  it("indented less than the first cause is a category like it", () => {
    expect(causes("Bugs\n    People\n      Tired\n        Late nights\n  Tools")).toEqual(tree)
  })

  it("comes after the effect, comments aside, and all is written back by its indent", () => {
    const { model, problems } = read("ishikawa-beta\n%% why\nBugs in it\n  %% who\n  People\n    Tired")
    expect(problems).toEqual([])
    expect(model?.effect).toBe("Bugs in it")
    expect(model && lines(write(model).text)).toEqual(["ishikawa-beta", "Bugs in it", "People", "Tired"])
    expect(model && read(write(model).text)).toEqual({ model, problems: [] })
  })

  it("is counted, and its category named, in the alt text", () => {
    const all = [{ id: "p", label: "People" }, { id: "t", parent: "p" }, { id: "l", parent: "t" }, { id: "q" }]
    expect(Diagram.describe(Ishikawa, { effect: "Bugs", causes: all })).toBe(
      "An Ishikawa diagram of 2 causes in 2 categories, for the effect Bugs: People; q."
    )
    expect(Diagram.describe(Ishikawa, { title: "Why", causes: [{ id: "q" }] })).toBe(
      "Why: an Ishikawa diagram of 0 causes in 1 category: q."
    )
  })
})

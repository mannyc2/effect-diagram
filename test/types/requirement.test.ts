import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Problem } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Requirement } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"

const reader = Mermaid.Requirement
const read = (text: string): Requirement.Model => Result.getOrThrow(reader.decode(text))

const said = (ours: Requirement.Model) => ({
  direction: ours.direction,
  requirements: ours.requirements.map((item) => [item.id, item.kind, item.number, item.text, item.risk ?? "", item.verification ?? "", item.classes]),
  elements: ours.elements.map((item) => [item.id, item.kind, item.reference, item.classes]),
  relations: ours.relations.map((item) => [item.from, item.to, item.type])
})

describe("requirement", () => {
  it("refuses a short text that asks for over a million copies of a class's styles", () => {
    // 200 ids given 100 classes, each class's 100 styles copied to the one requirement: 2,000,000 copies.
    const styles = Array.from({ length: 100 }, (_, index) => `s${index}:x`).join(",")
    const text = `requirementDiagram\nrequirement a {\n}\nclassDef c ${styles}\nclass ${Array(200).fill("a").join(",")} ${Array(100).fill("c").join(",")}\n`
    const start = performance.now()
    const parsed = reader.decode(text)
    expect(performance.now() - start).toBeLessThan(2000)
    expect(Result.isFailure(parsed) && parsed.failure.problems[0]?.what).toBe("Requirement diagram applies too many style declarations.")
  })

  it("reads repeated fields or definitions, each direction, classes and where styles reach", () => {
    const texts = [
      "requirementDiagram\nrequirement a {\nid: 1\nid: 2\ntext: t\n}\n",
      "requirementDiagram\nrequirement a {\ntext: first\n}\nrequirement a {\ntext: second\n}\nelement e {\ntype: one\n}\nelement e {\ntype: two\n}\n",
      ...["TB", "BT", "RL", "LR"].map((way) => `requirementDiagram\ndirection ${way}\nrequirement a {\n}\n`),
      "requirementDiagram\nrequirement titled {\n}\nelement e {\n}\ntitled - contains -> e\n",
      "requirementDiagram\nrequirement a {\n}\na:::x,y\n",
      "requirementDiagram\nrequirement a {\nid: \"1#quot;2\"\n}\nelement e {\ndocref: \"d#quot;\"\n}\n",
      "requirementDiagram\nrequirement a {\n}\nclassDef default fill:#f00\n",
      "requirementDiagram\nrequirement a {\n}\nrequirement b {\n}\nstyle a,nope,b fill:#f00\n",
      "requirementDiagram\nrequirement x {\n}\nelement x {\n}\nstyle x fill:#f00\n"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    // Of two fields, and of two definitions, the first counts.
    expect(read("requirementDiagram\nrequirement a {\nid: 1\nid: 2\ntext: t\n}\n").requirements[0]?.number).toBe("1")
    const dup = read("requirementDiagram\nrequirement a {\ntext: first\n}\nrequirement a {\ntext: second\n}\nelement e {\ntype: one\n}\nelement e {\ntype: two\n}\n")
    expect(dup.requirements[0]?.text).toBe("first")
    expect(dup.elements[0]?.kind).toBe("one")
    // `style` stops at an id that names nothing, and an id shared by requirement & element targets the requirement.
    const stopped = read("requirementDiagram\nrequirement a {\n}\nrequirement b {\n}\nstyle a,nope,b fill:#f00\n")
    expect(stopped.requirements.map((item) => item.style)).toEqual([{ fill: "#f00" }, undefined])
    const overlap = read("requirementDiagram\nrequirement x {\n}\nelement x {\n}\nstyle x fill:#f00\n")
    expect(overlap.requirements[0]?.style).toEqual({ fill: "#f00" })
    expect(overlap.elements[0]?.style).toBeUndefined()
  })

  it("gives a requirement a class once where the text gives it twice", () => {
    const parsed = reader.decode("requirementDiagram\nrequirement a {\n}\nclass a c\nclass a c\n")
    expect(Result.isSuccess(parsed) && parsed.success.requirements[0]?.classes).toEqual(["c"])
  })

  it("writes each corpus model back as Mermaid that reads as the same model", () => {
    corpus("requirement").forEach((text, index) => {
      const parsed = reader.decode(text)
      if (Result.isFailure(parsed)) return
      const written = encoded(reader, parsed.success)
      const again = reader.decode(written)
      expect(Result.isSuccess(again), `example ${index} written as\n${written}`).toBe(true)
      if (Result.isSuccess(again)) expect(again.success, `example ${index} written as\n${written}`).toEqual(parsed.success)
    })
  })

  // A name with no quotes around it runs to the first of `:,{<>-=` or the line's end, so it can hold a quote, and
  // one between quotes ends at its next quote. `class` and `style` read a bare name as one word, so a class
  // reaches such an id only after `:::`, where the id is declared.
  it("writes an id with a quote in it with no quotes around it, and its classes where it is declared", () => {
    const text = [
      "requirementDiagram",
      "  requirement the \"big\" one:::important,late {",
      "    id: 1",
      "    text: t",
      "  }",
      "  element an \"e\":::important {",
      "    type: k",
      "  }",
      "  an \"e\" - satisfies -> the \"big\" one",
      "  classDef important fill:#f96",
      ""
    ].join("\n")
    const first = Result.getOrThrow(reader.decode(text))
    expect(said(first)).toMatchObject({
      requirements: [["the \"big\" one", "requirement", "1", "t", "", "", ["important", "late"]]],
      elements: [["an \"e\"", "k", "", ["important"]]],
      relations: [["an \"e\"", "the \"big\" one", "satisfies"]]
    })
    const out = encoded(reader, first)
    expect(Result.getOrThrow(reader.decode(out))).toEqual(first)
  })

  it("keeps a one-word id bare and its class on a class line, as Mermaid's own example has them", () => {
    const example = corpus("requirement").find((text) => text.includes("class test_entity important")) ?? ""
    const out = encoded(reader, Result.getOrThrow(reader.decode(example)))
    expect(example).toContain("\nelement test_entity {\n")
    expect(out).toContain("\n  element test_entity {\n")
    expect(out).toContain("\n  class test_entity important\n")
  })

  it("names the line a text can't be read at", () => {
    const read = reader.decode("requirementDiagram\n  requirement a {\n    id: 1\n    risk: nope\n  }\n")
    expect(Result.isFailure(read)).toBe(true)
    if (Result.isFailure(read)) expect(read.failure.problems[0]?.at?.line).toBeGreaterThan(1)
  })

  const model = Requirement.make({
    title: "Checkout",
    requirements: {
      checkout: { number: "1", text: "Orders must be payable online, by card or by transfer, and the buyer must see the total first.", risk: "high", verification: "test" },
      payment: { kind: "functional", number: "1.1", text: "Card payments must be authorised.", risk: "medium", verification: "inspection" }
    },
    elements: { service: { kind: "service", reference: "docs/checkout" } },
    relations: [
      { from: "checkout", to: "payment", type: "contains" },
      { from: "service", to: "payment", type: "satisfies" }
    ]
  })

  it("has no problems for a sound model", () => {
    expect(Requirement.check(model)).toEqual([])
  })

  // An end names a requirement or an element, and one that names nothing can't say which it was meant to be, so its
  // code is the one C4, block and agentflow diagrams give an end that names nothing.
  it("names a relation to something it doesn't have as an unknown end, with the nearest id as the fix", () => {
    const broken = { ...model, relations: [...model.relations, { from: "servce", to: "payment", type: "traces" as const }] }
    const found = Requirement.check(broken)
    expect(found.map((problem) => problem.code)).toEqual(["unknown-end"])
    expect(found[0]?.change).toEqual(Problem.set("relations[2].from", "service"))
    expect(found.map((problem) => [problem.why, problem.fix])).toEqual([
      ["The diagram doesn't have a requirement or element with that id to attach it to", "Change it to `\"service\"`, or add a requirement or element with the id `\"servce\"`"]
    ])
  })

  it("draws each box with its kind above its name and a table of fields, and a ring where one contains another", () => {
    const picture = Requirement.type.draw(model)
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids).toContain("node:checkout:label")
    expect(ids).toContain("node:checkout:row:0:ID 1:0")
    expect(ids).toContain("node:checkout:row:0:Risk High:1")
    expect(ids.some((id) => id.startsWith("edge:checkout>payment:start"))).toBe(true)
    expect(picture.marks.find((mark) => mark.id === "edge:service>payment")?.of).toEqual(["relations", 1])
    expect(picture.marks.find((mark) => mark.id === "node:payment")?.of).toEqual(["requirements", 1])
    expect(Picture.problems(picture)).toEqual([])
  })

  it("says each relation by what it means", () => {
    const words = Requirement.type.describe(model)
    expect(words).toContain("checkout contains payment.")
    expect(words).toContain("service satisfies payment.")
    expect(words).toContain("payment (functional requirement, id 1.1, medium risk, verified by inspection)")
  })
})

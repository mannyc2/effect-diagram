import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Problem } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Class } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"

const reader = Mermaid.Class
const read = (text: string): Class.Model => Result.getOrThrow(reader.decode(text))

describe("class", () => {
  it("reads a direction, title and description, keywords, clicks, links and styles", () => {
    const texts = [
      "classDiagram\nA : direction LR\n",
      "classDiagram\naccTitle: t\naccDescr: d\nclass A\n",
      "classDiagram\naccDescr {\nline one\n}\nclass A\n",
      "classDiagram-v2\nclass A\n",
      "classDiagram\nnotebook --> A\nclass Ünïcode\nclass B <<i>> {}\n",
      "classDiagram\nclass A\nclick A call fn( ) \"tip\"\nclick A call fn(x) \"tip\"\nclass B\n",
      "classDiagram\nclass A\nclass B\nlink A \"http://a\" \"tip\" _self\nclick B href \"http://b\" _top\n",
      "classDiagram\nnamespace N { class A }\nstyle A bold,fill:red,stroke:blue\n",
      "classDiagram\nclass A:::a\nclass B:::b\nclassDef a,b fill:red\n"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    const linked = read("classDiagram\nclass A\nclass B\nlink A \"http://a\" \"tip\" _self\nclick B href \"http://b\" _top\n")
    expect(linked.classes.map((box) => [box.id, box.link])).toEqual([
      ["A", { href: "http://a/", tooltip: "tip", target: "_self" }],
      ["B", { href: "http://b/", target: "_top" }]
    ])
    const styled = read("classDiagram\nnamespace N { class A }\nstyle A bold,fill:red,stroke:blue\n")
    expect(styled.namespaces.map((space) => space.id)).toEqual(["N"])
    expect(styled.classes[0]?.style).toEqual({ fill: "red", stroke: "blue" })
  })

  it("reads a member as an attribute, or a method where a line of it has one", () => {
    const split = read("classDiagram\nclass A {\n+foo\u2028bar(x) int\u2028more\n}\n")
    expect(split.classes[0]?.methods.map((member) => [member.name, member.parameters, member.type])).toEqual([["bar", "x", "int"]])
    const nested = read("classDiagram\nclass A {\nrun(a(b))\n(x)\n+(x)\n)(x)\n<<i\n}\n")
    expect(nested.classes[0]?.methods.map((member) => [member.visibility ?? "", member.name, member.parameters])).toEqual([
      ["", "run(a", "b)"],
      ["", "+", "x"]
    ])
    expect(nested.classes[0]?.attributes.map((member) => member.name)).toEqual(["(x)", ")(x)", "<<i"])
    const classified = read("classDiagram\nclass A {\nfoo()  int\nfoo() int$\nfoo()$ int\nfoo( a )\nfoo()\n-bar$\n#baz*\n}\n")
    expect(classified.classes[0]?.attributes.map((member) => [member.visibility, member.name, member.classifier])).toEqual([
      ["-", "bar", "static"],
      ["#", "baz", "abstract"]
    ])
    for (const text of [
      "classDiagram\nA : foo bar(x) baz(y) int\n",
      "classDiagram\nclass A {\nfoo()\u2028int\n}\n"
    ]) {
      expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    }
  })

  it("reads classId lookup, backquoted names with tildes, lollipops, notes, links and repeated namespaces", () => {
    const texts = [
      "classDiagram\nclass classId-1A\ncssClass \"1A\" x\nlink 1A \"http://a\" \"tip\"\n",
      "classDiagram\nclass A\ncssClass \"A,B\" x\nclass B\ncssClass \"A,B\" y\nclass C:::z\ncssClass \"C\" z\n",
      "classDiagram\nclass C~~\nA~T~ --> B\nlink A \"http://a\" \"a#amp;b\" _blank\n",
      "classDiagram\nclass `D~T`\nclass `E~T~U`\nclass `F~T`~U~\n",
      "classDiagram\nA \"none\" --> B\nC \" 1 \" --> \" 2 \" D\nA ()--() B\n",
      "classDiagram\nnote \"x\"\nclass A\nnote for A \"y\"\nnamespace N {\nnote \"z\"\n}\n",
      "classDiagram\nclass A\nlink A \"http://a#amp;b\"\nclass B\nlink B \" http://b \"\nclass C\nlink C \" \"\n",
      "classDiagram\nclass A\nlink A \"http://a\"\nclass B\nclick B call fn()\nclass C\nclassDef clickable fill:red\nclassDef default stroke:blue\n",
      "classDiagram\nclass A\nlink A \"http://a\"\nclick A call fn() \"tip\"\n",
      "classDiagram\nclassDef a fill:red\nclassDef a stroke:blue\nclass A:::a\nclass B\nclassDef a color:red\n",
      "classDiagram\nnamespace N[\"a#amp;b\"] {\nclass A\n}\nnamespace M[\"a\"] {\nclass B\n}\nnamespace M[\"c\"] {\nclass C\n}\nnamespace M.O {\nclass D\n}\n"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    const numbered = read("classDiagram\nclass classId-1A\ncssClass \"1A\" x\nlink 1A \"http://a\" \"tip\"\n")
    expect(numbered.classes[0]?.classes).toEqual(["x"])
    expect(numbered.classes[0]?.link).toEqual({ href: "http://a/" })
    const backquoted = read("classDiagram\nclass `D~T`\nclass `E~T~U`\nclass `F~T`~U~\n")
    expect(backquoted.classes.map((box) => [box.id, box.generic])).toEqual([["D", "T"], ["E", "T"], ["F", "T"]])
    const spaces = read("classDiagram\nnamespace N[\"a#amp;b\"] {\nclass A\n}\nnamespace M[\"a\"] {\nclass B\n}\nnamespace M[\"c\"] {\nclass C\n}\nnamespace M.O {\nclass D\n}\n")
    expect(spaces.namespaces.map((space) => [space.id, space.label])).toEqual([["N", "a&b"], ["M", "c"], ["M.O", "O"]])
  })

  it("writes each corpus model back as Mermaid that reads as the same model", () => {
    corpus("class").forEach((text, index) => {
      const read = reader.decode(text)
      if (Result.isFailure(read)) return
      const written = encoded(reader, read.success)
      const again = reader.decode(written)
      expect(Result.isSuccess(again), `example ${index} written as\n${written}`).toBe(true)
      if (Result.isSuccess(again)) expect(again.success, `example ${index} written as\n${written}`).toEqual(read.success)
    })
  })

  it("names the line a text can't be read at", () => {
    const read = reader.decode("classDiagram\n  class A {\n  A <|-- \n")
    expect(Result.isFailure(read)).toBe(true)
    if (Result.isFailure(read)) expect(read.failure.problems[0]?.at?.line).toBeGreaterThan(1)
  })

  const model = Class.make({
    title: "Shop",
    classes: {
      Customer: { attributes: [{ name: "String name", kind: "attribute", visibility: "+" }] },
      Order: { methods: [{ name: "total", kind: "method", visibility: "+", parameters: "", type: "Money" }], attributes: [{ name: "id", kind: "attribute", visibility: "-" }] },
      Payment: { annotations: ["interface"], methods: [{ name: "authorise", kind: "method", classifier: "abstract" }] },
      Special: { generic: "T" }
    },
    relations: [
      { from: "Customer", to: "Order", end: "arrow", startLabel: "1", endLabel: "*", label: "places" },
      { from: "Order", to: "Payment", end: "arrow", line: "dashed" },
      { from: "Special", to: "Order", start: "triangle" },
      { from: "Order", to: "Order", end: "arrow", label: "reorders" }
    ],
    notes: [{ text: "Orders are final", class: "Order" }]
  })

  it("has no problems for a sound model", () => {
    expect(Class.check(model)).toEqual([])
  })

  it("names a relation to a class it doesn't have, with the nearest class as the fix", () => {
    const broken = { ...model, relations: [...model.relations, { ...model.relations[0]!, to: "Ordr" }] }
    const found = Class.check(broken)
    expect(found.map((problem) => problem.code)).toEqual(["missing-class"])
    expect(found[0]?.change).toEqual(Problem.set("relations[4].to", "Order"))
  })

  it("says two classes with one id in the plural the type gives", () => {
    const first = model.classes[0]!
    const found = Class.check({ ...model, classes: [...model.classes, first] }).filter((problem) => problem.code === "duplicate-class")
    expect(found.map((problem) => problem.what)).toEqual([`Two classes have the id "${first.id}"`])
  })

  it("draws compartments of members, relation ends, counts and a loop, each mark naming its place in the model", () => {
    const picture = Class.type.draw(model)
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids).toContain("node:Order:row:0:-id:0")
    expect(ids).toContain("node:Order:row:1:+total() %3A Money:0")
    expect(ids).toContain("edge:Special>Order:start:shape")
    expect(ids).toContain("edge:Customer>Order:start-label")
    expect(ids).toContain("edge:Customer>Order:end-label")
    // The loop is its relation's line, named as any line is, with its head and its words.
    expect(Picture.marksOf(picture, ["relations", 3]).map((mark) => mark.id)).toEqual(["edge:Order>Order", "edge:Order>Order:arrow:0", "edge:Order>Order:label"])
    // A row of the second compartment is of the method it draws.
    expect(picture.marks.find((mark) => mark.id === "node:Order:row:1:+total() %3A Money:0")?.of).toEqual(["classes", 1, "methods", 0])
    expect(picture.marks.find((mark) => mark.id === "edge:Customer>Order")?.of).toEqual(["relations", 0])
    expect(Picture.problems(picture)).toEqual([])
  })

  it("says each relation by what its ends mean", () => {
    const words = Class.type.describe(model)
    expect(words).toContain("Customer is associated with Order, places (Customer: 1, Order: *).")
    expect(words).toContain("Order depends on Payment.")
    expect(words).toContain("Order inherits from Special<T>.")
  })
})

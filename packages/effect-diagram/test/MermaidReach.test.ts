/**
 * What every type's Mermaid reader takes at the end of a line (a `;`, a comment, a character's code), words every object
 * has a field of (`constructor`), small texts that 3.0.0 read right, and the names that a writer says Mermaid refuses.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Mermaid from "effect-diagram/Mermaid"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Result from "effect/Result"

const codecOf = (type: keyof typeof Types.byFolder): Mermaid.Codec<any> => Types.byFolder[type].mermaid
/** The model a text reads as; the text has no problem. */
const read = (type: keyof typeof Types.byFolder, text: string): unknown =>
  Result.match(codecOf(type).parseBody(text), {
    onFailure: ({ reason }) => reason,
    onSuccess: ({ model, problems }) => (problems.length > 0 ? problems : model)
  })

describe("the end of a Mermaid line", () => {
  it.each(
    [
      ["block", "block\n  a b;\n  a --> b;", "block\n  a b\n  a --> b"],
      [
        "quadrant",
        "quadrantChart\n  x-axis Low --> High;\n  quadrant-1 Expand;\n  Campaign A: [0.3, 0.6];",
        "quadrantChart\n  x-axis Low --> High\n  quadrant-1 Expand\n  Campaign A: [0.3, 0.6]"
      ],
      ["xychart", "xychart\n  title \"Sales\";\n  bar [5, 6]", "xychart\n  title \"Sales\"\n  bar [5, 6]"],
      ["timeline", "timeline TD;\n  2002 : A", "timeline TD\n  2002 : A"],
      ["venn", "venn-beta\n  set A\n  style A color:#333;", "venn-beta\n  set A\n  style A color:#333"],
      ["flowchart", "flowchart TD\n  A\n  style A fill:#333;", "flowchart TD\n  A\n  style A fill:#333"],
      ["treemap", "treemap-beta\n\"A\"\n  \"B %% b\": 12 %% note", "treemap-beta\n\"A\"\n  \"B %% b\": 12"],
      ["block", "block\n  a b %% note", "block\n  a b"]
    ] as const
  )("%s: %j is what it is with nothing there", (type, text, plain) => {
    expect(read(type, text)).toEqual(read(type, plain))
    expect(read(type, plain)).not.toHaveProperty("_tag")
  })

  it.each(
    [
      ["class", "classDiagram\n  class Duck {\n    +int age;\n  }\n  Duck : +swim();", {
        members: ["+int age;", "+swim();"]
      }],
      ["state", "stateDiagram-v2\n  a : waits;\n  b : R&amp;", { label: "waits;" }]
    ] as const
  )("%s: a `;` that ends its words is one of them", (type, text, first) => {
    const model = read(type, text)
    expect(model).toMatchObject(type === "class" ? { classes: [first] } : { states: [first, { label: "R&amp;" }] })
  })

  it("a character's code keeps its `;`", () => {
    expect(read("flowchart", "flowchart TD\n  A -- x --> B\n  accTitle: No #35;")).toMatchObject({ title: "No #35;" })
    expect(read("sequence", "sequenceDiagram\n  A->>B: No #35;")).toMatchObject({ steps: [{ text: "No #" }] })
  })
})

describe("a word every object has a field of", () => {
  /** What a text's reading says, with a model or with none. */
  const said = (type: keyof typeof Types.byFolder, text: string): ReadonlyArray<string> => {
    const { problems } = Result.merge(codecOf(type).parseBody(text))
    return Array.map(problems, (p) => p.message)
  }

  it.each(["constructor", "toString", "valueOf"])("%s is one the reader does not know, and says so", (word) => {
    const flowchart = (config: string) => `---\nconfig:\n  flowchart:\n    ${config}\n---\nflowchart TD\n  A`
    expect(said("flowchart", `flowchart ${word}\n  A`)).toEqual([
      `line 1: ${word} is not a direction (TB, TD, BT, LR or RL)`
    ])
    expect(said("flowchart", flowchart(`${word}: 1`))).toEqual(["front matter config is not kept"])
    expect(said("flowchart", flowchart(`curve: ${word}`))).toEqual([`the curve ${word} is drawn curved`])
    expect(said("c4", `C4Context\n  Person(a, "A", $${word}="x")`)).toEqual([`the ${word} "x" is not kept`])
    expect(said("gitgraph", `gitGraph\n  commit type: ${word}`)).toEqual([`line 2: commit takes no type: ${word}`])
  })
})

describe("small texts", () => {
  it("c4: a title's character codes", () => {
    expect(read("c4", "C4Context\n  title System #35; #amp; more\n  Person(a, \"A\")")).toMatchObject({
      title: "System # & more"
    })
  })

  it("journey: an actor ends at a colon, and what follows is said to be lost", () => {
    const text = "journey\n  section Go\n    Make tea: 5: x:y"
    expect(Result.getOrThrow(codecOf("journey").parseBody(text))).toMatchObject({
      model: { tasks: [{ actors: ["x"] }] },
      problems: [{ code: "lossy" }]
    })
  })

  it("wardley: a second evolution line stands in place of the first", () => {
    expect(read("wardley", "wardley-beta\n  evolution A -> B\n  evolution E -> F\n  component X [0.5, 0.5]"))
      .toMatchObject({ stages: [{ name: "E" }, { name: "F" }] })
  })

  it("class: a relation to an interface's circle has a label", () => {
    expect(read("class", "classDiagram\n  bar ()-- x : y")).toMatchObject({ relations: [{ label: "y" }] })
  })
})

describe("a name Mermaid refuses", () => {
  const errors = (type: keyof typeof Types.byFolder, model: unknown): ReadonlyArray<string> => {
    return Array.map(
      Array.filter(codecOf(type).printBody(model).problems, (p) => p.severity === "error"),
      (p) => p.message
    )
  }

  it("is an error where no quotes help", () => {
    expect(errors("flowchart", { nodes: [{ id: "graph" }, { id: "graph1" }], edges: [] })).toEqual([
      "Mermaid reads no id \"graph\" in nodes"
    ])
    expect(errors("block", { blocks: [{ id: "a-b" }, { id: "ab" }], edges: [] })).toEqual([
      "Mermaid reads no id \"a-b\" in blocks"
    ])
    expect(errors("sequence", {
      participants: [{ id: "title" }, { id: "titles" }],
      steps: [{ type: "message", from: "title", to: "titles", text: "hi" }]
    })).toEqual(["Mermaid reads no id \"title\" in participants"])
  })

  it("is quoted where they do", () => {
    const text = Result.getOrThrow(codecOf("er").parseBody("erDiagram\n  A {\n    `a:b` `50%`\n  }"))
    expect(codecOf("er").printBody(text.model)).toMatchObject({ problems: [] })
    expect(errors("class", { classes: [{ id: "style" }], relations: [] })).toEqual([])
  })
})

/**
 * A type draws a narrow room's diagram in a form of its own, such as a stack, with the parts of its wide drawing, and a
 * mark the two draw by one id names one part of the model in both. The board keeps a pin by its mark's id and lights what the
 * mark's `of` ties to, so a pin on a frame's name, made in a wide room, lights the same part in a narrow one.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readdirSync } from "node:fs"
import type { Mark, Type } from "effect-diagram"
import { type Grammar, Mermaid } from "effect-diagram/mermaid"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"

/** The types whose narrow form is a stack. */
const STACKING = ["architecture", "c4", "state", "swimlane"] as const

/** A text of the kind read by its grammar, as a draw of its model at a room, or why it isn't read. */
const drawer = <Model>(grammar: Grammar<Model>) => (text: string) => Result.map(grammar.decode(text), (model) => (options?: Type.Drawing) => grammar.type.draw(model, options))

/** Each stacking type's grammar, by its name. */
const READ = { architecture: drawer(Mermaid.Architecture), c4: drawer(Mermaid.C4), state: drawer(Mermaid.State), swimlane: drawer(Mermaid.Swimlane) }

/** Each documented example's corpus file, by the name of the type it is of, as `corpus` takes it. */
const FILES = readdirSync(new URL("./corpus/", import.meta.url)).filter((each) => each.endsWith("-docs.json")).map((each) => each.slice(0, -"-docs.json".length))

/** Each mark's id, and the part of the model it draws. */
const partsOf = (picture: Mark.Picture): ReadonlyMap<string, string> => new Map(picture.marks.map((mark) => [mark.id, JSON.stringify(mark.of)]))

describe("a mark drawn wide and stacked", () => {
  it.each(FILES)("names one part of the model in %s's wide drawing and in its narrow form, for each documented example", (file) => {
    const astray: Array<string> = []
    let compared = 0
    corpus(file).forEach((text, index) => {
      const rendered = renderMermaid(text)
      if (Result.isFailure(rendered)) return
      const { type, model, picture } = rendered.success
      const wide = partsOf(picture)
      for (const [id, of] of partsOf(type.draw(model, { room: 200 }))) {
        const drawn = wide.get(id)
        if (drawn === undefined) continue
        compared += 1
        if (drawn !== of) astray.push(`example ${index}: ${id} is ${drawn} wide and ${of} stacked`)
      }
    })
    expect(astray.slice(0, 5)).toEqual([])
    expect(compared).toBeGreaterThan(0)
  })

  it.each<readonly [name: (typeof STACKING)[number], text: string, id: string, of: Mark.Of]>([
    ["c4", 'C4Context\n  Person(a, "Ann")\n  System_Boundary(bank, "The bank") {\n    System(s, "Shop")\n    System(t, "Till")\n  }\n  Rel(a, s, "uses")\n  Rel(s, t, "feeds")\n', "frame:bank:label", ["boundaries", 0, "label"]],
    ["state", "stateDiagram-v2\n  direction LR\n  [*] --> Review\n  state Review {\n    Read --> Sign\n  }\n  Review --> [*]\n", "frame:Review:label", ["states", 0, "label"]],
    ["architecture", "architecture-beta\n  group g(cloud)[The cloud]\n  service a(disk)[Disk] in g\n  service b(server)[Server] in g\n  service c(database)[Store] in g\n  a:R -- L:b\n  b:R -- L:c\n", "frame:g:label", ["groups", 0, "title"]],
    ["swimlane", "swimlane-beta LR\n  subgraph Sales\n    x[Take order]\n    subgraph g [Checks]\n      y[Check stock]\n    end\n  end\n  subgraph Ops\n    z[Ship]\n  end\n  x --> y\n  y --> z\n", "frame:g:label", ["groups", 0, "label"]]
  ])("names a frame's name in %s by the field of the model its words are, wide and stacked", (name, text, id, of) => {
    const drawn = Result.getOrThrow(READ[name](text))
    const wide = drawn()
    // A room half as wide as the drawing, which the type stacks its diagram in.
    const room = Math.floor(wide.width / 2)
    const stacked = drawn({ room })
    expect(stacked.width).toBeLessThanOrEqual(room)
    const ofIn = (picture: Mark.Picture) => picture.marks.find((mark) => mark.id === id)?.of
    expect([ofIn(wide), ofIn(stacked)]).toEqual([of, of])
  })

  /** Each line's mark, and its label's, by its role and the part of the model it draws. */
  const linesOf = (picture: Mark.Picture): ReadonlyMap<string, string> =>
    new Map(picture.marks.filter((mark) => mark.role === "line" || mark.role === "label").map((mark) => [`${mark.role} ${JSON.stringify(mark.of)}`, mark.id]))

  /** A C4 diagram with a second relation between the same two parts: Mermaid's text keeps one, and a model made otherwise can hold two. */
  const twice = (options?: Type.Drawing) => {
    const model = Result.getOrThrow(Mermaid.C4.decode('C4Context\n  Person(a, "Ann")\n  System(s, "Shop")\n  System(t, "Till")\n  Rel(a, s, "uses")\n  Rel(s, t, "feeds")\n'))
    return Mermaid.C4.type.draw({ ...model, relations: [...model.relations, { from: "a", to: "s", label: "pays" }] }, options)
  }

  it.each<readonly [name: string, draw: (options?: Type.Drawing) => Mark.Picture]>([
    ["c4", twice],
    ["state", Result.getOrThrow(READ.state("stateDiagram-v2\n  [*] --> A\n  A --> B: go\n  B --> C\n  A --> B: back\n"))],
    ["architecture", Result.getOrThrow(READ.architecture("architecture-beta\n  service a(disk)[Disk]\n  service b(server)[Server]\n  service c(database)[Store]\n  a:R -- L:b\n  b:R -- L:c\n  a:B -- T:b\n"))]
  ])("names the second line between two parts in %s's stack as its wide drawing does, :1 after the first's own", (_, draw) => {
    const wide = linesOf(draw())
    const stacked = linesOf(draw({ room: 120 }))
    const both = [...stacked].filter(([part]) => wide.has(part))
    expect(both.length).toBeGreaterThanOrEqual(3)
    expect(both).toEqual(both.map(([part]) => [part, wide.get(part)]))
    expect([...stacked.values()].filter((id) => id.endsWith(":1") || id.endsWith(":1:label")).length).toBeGreaterThan(0)
  })

  it.each<readonly [name: "architecture" | "state", text: string]>([
    ["state", "stateDiagram-v2\n  state c <<choice>>\n  A --> B\n  A --> c\n  c --> B: yes\n  c --> C: no\n"],
    ["architecture", "architecture-beta\n  service a(disk)[Disk]\n  service b(server)[Server]\n  junction j\n  a:R -- L:b\n  a:B -- T:j\n  j:R -- B:b\n"]
  ])("names a line %s's stack passes through a part it draws no card for by its ends, after the wide drawing's line between them", (name, text) => {
    const drawn = Result.getOrThrow(READ[name](text))
    const wide = partsOf(drawn())
    const stacked = partsOf(drawn({ room: 120 }))
    const both = [...stacked].filter(([id]) => wide.has(id))
    expect(both).toEqual(both.map(([id]) => [id, wide.get(id)]))
    expect([...stacked.keys()]).toContain(name === "state" ? "edge:A>B:1" : "edge:a>b:1")
  })

  it("names a swimlane's lane's name by one id, its header wide and its frame's name stacked, of the lane", () => {
    const drawn = Result.getOrThrow(READ.swimlane("swimlane-beta LR\n  subgraph Sales\n    x[Take order]\n  end\n  subgraph Ops\n    z[Ship]\n  end\n  x --> z\n"))
    const ofIn = (picture: Mark.Picture, id: string) => picture.marks.find((mark) => mark.id === id)?.of
    const stacked = drawn({ room: 200 })
    expect([ofIn(drawn(), "header:Ops"), ofIn(stacked, "header:Ops")]).toEqual([["lanes", 1], ["lanes", 1]])
  })
})

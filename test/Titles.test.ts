/**
 * A picture's title is what a screen reader calls the drawing, as the SVG's `<title>` and the board's figure say it:
 * the type's title for the model, as the type's text version heads its words with it. A picture whose type gives no
 * title has none, and doesn't have an empty one, so no presenter names a drawing with nothing.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readdirSync } from "node:fs"
import { Picture, Svg, type Type } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Drag } from "effect-diagram/drag"
import { Flowchart } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { grammarOf as grammarNamed } from "./reading.ts"

const ENDING = "-docs.json"

/** The corpus's files, each named for the type its examples are of, and the grammar of each. */
const NAMED: Readonly<Record<string, string>> = { git: "gitGraph", quadrant: "quadrantChart", treeview: "treeView" }
const names = readdirSync(new URL("./corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()
const grammarOf = (name: string) => grammarNamed(NAMED[name] ?? name)

/** The title a picture of the model takes: its type's, or none where that says nothing. */
const titleOf = (type: Type.Any, model: unknown): string | undefined => {
  const title = type.title(model)
  return title.trim() === "" ? undefined : title
}

/** What's astray in a picture's title: one that isn't its type's, or a key for one where it has none. */
const astrayIn = (picture: Picture.Picture, type: Type.Any, model: unknown): string | undefined => {
  const title = titleOf(type, model)
  if (picture.title === title && (title !== undefined || !Object.hasOwn(picture, "title"))) return undefined
  return `${JSON.stringify(picture.title)} where its type says ${JSON.stringify(type.title(model))}`
}

const ONE_LINE = "flowchart LR\n  a[Ask] --> b[Answer]\n"

describe("a picture's title", () => {
  it.each(names)("is %s's title for the model, wide, in a narrow room and in each of its forms, or none where that says nothing", (name) => {
    const grammar = grammarOf(name)
    const astray: Array<string> = []
    let drawn = 0
    let blanked = false
    corpus(name).forEach((text, index) => {
      const read = grammar.decode(text)
      if (Result.isFailure(read)) return
      const model: unknown = read.success
      const forms: Array<readonly [string, unknown]> = [[`example ${index}`, model]]
      // The first example that has a title, with it written as nothing, in no words and in spaces.
      if (!blanked && typeof model === "object" && model !== null && "title" in model && typeof model.title === "string") {
        blanked = true
        forms.push([`example ${index} titled ""`, { ...model, title: "" }], [`example ${index} titled "  "`, { ...model, title: "  " }])
      }
      for (const [how, form] of forms) {
        // Its drawing, wide and in a narrow room, and in each of its forms there where its type has them.
        const named = [...new Set((grammar.type.forms?.(form) ?? []).map((each) => each.name))]
        const inForms = named.map((each) => [` as ${each}`, grammar.type.draw(form, { room: 200, form: each })] as const)
        for (const [where, picture] of [["", grammar.type.draw(form)], [" in 200", grammar.type.draw(form, { room: 200 })], ...inForms] as const) {
          drawn += 1
          const wrong = astrayIn(picture, grammar.type, form)
          if (wrong !== undefined) astray.push(`${how}${where}: ${wrong}`)
        }
      }
    })
    expect(astray.slice(0, 5)).toEqual([])
    expect(drawn).toBeGreaterThan(0)
  }, 300_000)

  it.each<readonly [name: string, text: string, title: string]>([
    ["requirement", "requirementDiagram\n  requirement r {\n    id: 1\n    text: the text\n  }\n  element e {\n    type: simulation\n  }\n  e - satisfies -> r\n", "Requirement diagram"],
    ["flowchart", ONE_LINE, "Flowchart"],
    ["block", "block-beta\n  a b\n  a --> b\n", "Block diagram"],
    ["c4", 'C4Container\n  Person(a, "Ann")\n  System(s, "Shop")\n  Rel(a, s, "uses")\n', "C4 container diagram"],
    ["agentflow", corpus("agentflow")[0] ?? "", "Agent flow"],
    ["swimlane", "swimlane-beta LR\n  subgraph Sales\n    x[Take order]\n  end\n  x --> x\n", "Swimlane diagram"]
  ])("names a %s with no title of its own by its type's name, as its text version does, in its SVG and on its board", (name, text, title) => {
    const grammar = grammarOf(name)
    const model = Result.getOrThrow(grammar.decode(text))
    const picture = grammar.type.draw(model)
    expect([grammar.type.title(model), picture.title, grammar.type.describe(model).split("\n")[0]]).toEqual([title, title, `# ${title}`])
    expect(Svg.render(picture)).toContain(`<title id="ed-title">${title}</title>`)
    const board: Board.Of<unknown> = { type: grammar.type, state: model }
    expect(Board.elements(Board.init({ id: "untitled" }), board).attrs["aria-label"]).toBe(title)
  })

  it("is the type's title on the picture of a model it can't draw, as on its drawing", () => {
    /** The model read, with one more line, to a part that isn't there. */
    const broken = (name: string, text: string, list: string): unknown => {
      const model = Result.getOrThrow(grammarOf(name).decode(text)) as Readonly<Record<string, ReadonlyArray<Readonly<Record<string, unknown>>>>>
      const lines = model[list] ?? []
      return { ...model, [list]: [...lines, { ...lines[0], to: "nowhere" }] }
    }
    const drawn = (name: string, model: unknown) => {
      const picture = grammarOf(name).type.draw(model)
      return [picture.marks.length, Object.hasOwn(picture, "title") ? picture.title : "none"]
    }
    expect([
      drawn("swimlane", broken("swimlane", "swimlane-beta LR\n  subgraph Sales\n    x[Take order]\n  end\n  subgraph Ops\n    z[Ship]\n  end\n  x --> z\n", "edges")),
      drawn("class", broken("class", "classDiagram\n  class A\n  class B\n  A --> B\n", "relations")),
      drawn("flowchart", broken("flowchart", ONE_LINE, "edges"))
    ]).toEqual([[0, "Swimlane diagram"], [0, "Class diagram"], [0, "Flowchart"]])
  })

  it("is the type's name once a title's codes are read where they say nothing, as an icon alone does with no drawing for it", () => {
    const titled = (title: string) => Flowchart.type.draw({ title, nodes: [{ id: "a", label: "A" }], edges: [] })
    expect([titled("fa:fa-box").title, titled("A #amp; B").title]).toEqual(["Flowchart", "A & B"])
  })

  it("names an SVG by what it has: its title, its title and description, its description, or nothing", () => {
    const marks: Picture.Picture["marks"] = []
    const labelled = (picture: Picture.Picture): string | undefined => /aria-labelledby="([^"]*)"/.exec(Svg.render(picture))?.[1]
    expect([
      labelled({ title: "Boxes", width: 10, height: 10, marks }),
      labelled({ title: "Boxes", width: 10, height: 10, marks, description: "Two boxes." }),
      labelled({ width: 10, height: 10, marks, description: "Two boxes." }),
      labelled({ width: 10, height: 10, marks })
    ]).toEqual(["ed-title", "ed-title ed-desc", "ed-desc", undefined])
    expect(Svg.render({ width: 10, height: 10, marks })).not.toContain("<title")
  })

  it("is none for a picture of nothing given no title or one that says nothing, and the one given otherwise", () => {
    expect([Picture.empty(), Picture.empty(""), Picture.empty("  "), Picture.empty("Boxes")]).toStrictEqual([
      { width: 0, height: 0, marks: [] },
      { width: 0, height: 0, marks: [] },
      { width: 0, height: 0, marks: [] },
      { title: "Boxes", width: 0, height: 0, marks: [] }
    ])
  })

  it("is a sheet's first cell's, and none where that has none", () => {
    const grammar = grammarOf("flowchart")
    const untitled = grammar.type.draw(Result.getOrThrow(grammar.decode(ONE_LINE)))
    const titled = grammar.type.draw(Result.getOrThrow(grammar.decode(`---\ntitle: Asking\n---\n${ONE_LINE}`)))
    // The sheet of a part's choices, the diagram as it is first, as `Drag.sheet` draws it.
    const sheetOf = (first: Picture.Picture, second: Picture.Picture) => Drag.sheet(first, [{ label: "Two", state: null, picture: second, changes: "" }])
    expect([Object.hasOwn(sheetOf(Picture.empty(), titled), "title"), sheetOf(untitled, titled).title, sheetOf(titled, untitled).title]).toEqual([false, "Flowchart", "Asking"])
  })
})

describe("a text version's title", () => {
  /** A line of the words that heads them with nothing: a `#` alone, or a bold of nothing. */
  const emptyHeading = (words: string): string | undefined => words.split("\n").find((line) => /^#+\s*$/.test(line) || /^\*\*\s*\*\*$/.test(line))

  it.each(names)("heads %s's words with a title only where there is one, for each documented example and the first with its title written as nothing", (name) => {
    const grammar = grammarOf(name)
    const astray: Array<string> = []
    let blanked = false
    corpus(name).forEach((text, index) => {
      const read = grammar.decode(text)
      if (Result.isFailure(read)) return
      const forms: Array<readonly [string, unknown]> = [[`example ${index}`, read.success]]
      // The first example read, with a title of no words and one of spaces, whether or not it had one.
      if (!blanked) {
        blanked = true
        forms.push([`example ${index} titled ""`, { ...read.success, title: "" }], [`example ${index} titled "  "`, { ...read.success, title: "  " }])
      }
      for (const [how, model] of forms) {
        const line = emptyHeading(grammar.type.describe(model))
        if (line !== undefined) astray.push(`${how}: ${JSON.stringify(line)}`)
      }
    })
    expect(astray.slice(0, 5)).toEqual([])
  })

  it.each(names)("heads %s's words with the title its type gives the model as a heading, its own name where the model's says nothing, as its picture is titled", (name) => {
    const grammar = grammarOf(name)
    const read = corpus(name).map((text) => grammar.decode(text)).find(Result.isSuccess)
    const model = read?.success as Readonly<Record<string, unknown>>
    const astray: Array<string> = []
    // The example as it's read, then with a title, and with one of no words, of spaces and of an icon alone.
    for (const title of [undefined, "The shop", "", "  ", "fa:fa-box"]) {
      const form = title === undefined ? model : { ...model, title }
      const titled = grammar.type.title(form)
      const first = grammar.type.describe(form).split("\n")[0]
      if (titled.trim() === "" || first !== `# ${titled}`) astray.push(`${JSON.stringify(title)}: ${JSON.stringify(titled)} and ${JSON.stringify(first)}`)
    }
    expect(astray).toEqual([])
  })
})

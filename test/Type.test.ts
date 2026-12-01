/**
 * What `Type.problems`, `Type.checked` and `Type.render` do with any type's four functions, on a type made up here
 * so each case says what its `check` finds and what its `draw` draws. The command line's `check` and the MCP
 * server's read a diagram's problems through `Type.checked`, so a problem only the picture shows, such as a press
 * target too small for a finger, reaches a reader by it, and the picture shown is the one they were found on.
 */
import { describe, expect, it } from "@effect/vitest"
import { Option, Result } from "effect"
import { readdirSync } from "node:fs"
import { type Form, Mark, Picture, type Problem, Type } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Flowchart } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { renderMermaid, TYPES } from "./reading.ts"

type Model = Readonly<{ said: ReadonlyArray<Problem.Problem>; side: number }>

const problem = (severity: Problem.Problem["severity"], code: string): Problem.Problem => ({ code, severity, path: "side", what: "What", why: "Why", fix: "Fix" })

/** A type that finds what its model says, and draws one box to press, `side` pixels across and down, in the room it is given. */
const made = (drawn: Array<Type.Drawing | undefined> = []): Type.Type<Model> =>
  Type.make({
    name: "made",
    title: () => "Made",
    check: (model) => model.said,
    draw: (model, options) => {
      drawn.push(options)
      const box: Mark.Mark = { id: "box", role: "node", of: ["nodes", 0], shape: { type: "box", x: 10, y: 10, width: model.side, height: model.side }, fill: "bg", press: true }
      return { title: "Made", width: options?.room ?? 100, height: 100, marks: [box] }
    },
    describe: () => "Made"
  })

const said = (problems: ReadonlyArray<Problem.Problem>): ReadonlyArray<string> => problems.map((each) => `${each.severity} ${each.code} ${each.path}`)

describe("a type's problems", () => {
  it("are what its check finds, then what its picture shows: a box to press that is 16 pixels across", () => {
    expect(said(Type.problems(made(), { said: [problem("warning", "odd")], side: 16 }))).toEqual(["warning odd side", "error target-size nodes[0]"])
    expect(said(Type.problems(made(), { said: [], side: 16 }))).toEqual(["error target-size nodes[0]"])
  })

  it("are its check's alone where the picture shows nothing wrong", () => {
    expect(said(Type.problems(made(), { said: [problem("warning", "odd")], side: 24 }))).toEqual(["warning odd side"])
    expect(Type.problems(made(), { said: [], side: 24 })).toEqual([])
  })

  it("end at its check's error, with nothing drawn, since an error keeps a model from being drawn", () => {
    const drawn: Array<Type.Drawing | undefined> = []
    const found = Type.problems(made(drawn), { said: [problem("warning", "odd"), problem("error", "wrong")], side: 16 })
    expect(said(found)).toEqual(["warning odd side", "error wrong side"])
    expect(drawn).toEqual([])
  })

  it("read the picture drawn in the room given: a box that fits 100 pixels sticks out of 30", () => {
    const drawn: Array<Type.Drawing | undefined> = []
    expect(said(Type.problems(made(drawn), { said: [], side: 24 }, { room: 30 }))).toEqual(["warning off-picture nodes[0]"])
    expect(drawn).toEqual([{ room: 30 }])
  })
})

describe("a type checked", () => {
  it("gives its problems and the picture they were found on, drawn once in the room given", () => {
    const drawn: Array<Type.Drawing | undefined> = []
    const found = Type.checked(made(drawn), { said: [problem("warning", "odd")], side: 16 }, { room: 300 })
    expect(said(found.problems)).toEqual(["warning odd side", "error target-size nodes[0]"])
    expect([found.picture?.width, found.picture?.marks.map((mark) => mark.id)]).toEqual([300, ["box"]])
    expect(drawn).toEqual([{ room: 300 }])
  })

  it("gives no picture where its check finds an error, and draws nothing", () => {
    const drawn: Array<Type.Drawing | undefined> = []
    const found = Type.checked(made(drawn), { said: [problem("warning", "odd"), problem("error", "wrong")], side: 16 })
    expect([said(found.problems), found.picture]).toEqual([["warning odd side", "error wrong side"], undefined])
    expect(drawn).toEqual([])
  })
})

describe("a type's render", () => {
  it("draws a model its check finds no error in, warnings or none, in the room given", () => {
    const drawn: Array<Type.Drawing | undefined> = []
    const picture = Result.getOrThrow(Type.render(made(drawn), { said: [problem("warning", "odd")], side: 24 }, { room: 300 }))
    expect([picture.width, picture.marks.map((mark) => mark.id)]).toEqual([300, ["box"]])
    expect(drawn).toEqual([{ room: 300 }])
  })

  it("fails with its check's errors and none of its warnings, and draws nothing", () => {
    const drawn: Array<Type.Drawing | undefined> = []
    const failed = Type.render(made(drawn), { said: [problem("warning", "odd"), problem("error", "wrong"), problem("error", "worse")], side: 24 })
    expect(Result.isFailure(failed) ? said(failed.failure.problems) : "drawn").toEqual(["error wrong side", "error worse side"])
    // One error is enough.
    const once = Type.render(made(drawn), { said: [problem("error", "wrong")], side: 24 })
    expect(Result.isFailure(once) ? said(once.failure.problems) : "drawn").toEqual(["error wrong side"])
    expect(drawn).toEqual([])
  })

  it("draws what only the picture's checks fault, which are `problems` to find and not its own", () => {
    expect(Result.isSuccess(Type.render(made(), { said: [], side: 16 }))).toBe(true)
  })
})

type Row = Readonly<{ wide: number; high?: number }>

/** A form a reader reads, as the flowchart's rail is, which fits any room with no height. */
const reading = (when?: Form.When): Form.Own => ({ name: "down", set: {}, reader: true, fits: (_, room) => room.height === undefined, ...(when === undefined ? {} : { when }) })

/** Forms as the flowchart's are: its reader's form under 600, its drawing, and its reader's form where no drawing fits. */
const FORMS: ReadonlyArray<Form.Own> = [reading({ below: 600 }), { name: "row", set: {} }, reading()]

/** The picture 100 across that reads down, which a reader's form draws, with no words of its own. */
const DOWN: Mark.Picture = { title: "Down", width: 100, height: 400, marks: [] }

/** A type that draws a row `wide` pixels across in any room, and has a reader's form 100 across that reads down, which records what it's asked for. */
const narrowing = (asked: Array<Type.Drawing | undefined> = []): Type.Type<Row> =>
  Type.make({
    name: "narrowing",
    title: () => "Row",
    check: () => [],
    draw: (model, options) => {
      asked.push(options)
      return options?.form === "down" ? DOWN : { title: "Row", width: model.wide, height: model.high ?? 100, marks: [] }
    },
    forms: () => FORMS,
    describe: () => "Row"
  })

/** What a still board of the type draws in a room. */
const onStill = (type: Type.Type<Row>, model: Row, room: number): Mark.Picture =>
  Board.drawn({ ...Board.init({ id: "still" }), width: Option.some(room) }, { type, state: model })

describe("a type with a reader's form, drawn still in a room", () => {
  it("is its drawing in a room it fits of 600 pixels or more, and its reader's form under 600 or where the drawing is wider than the room, as a still board draws it", () => {
    const type = narrowing()
    const cases: ReadonlyArray<readonly [Row, number, string]> = [
      [{ wide: 800 }, 900, "Row"],
      [{ wide: 600 }, 600, "Row"],
      [{ wide: 800 }, 700, "Down"],
      [{ wide: 300 }, 599, "Down"],
      [{ wide: 300 }, 390, "Down"]
    ]
    for (const [model, room, title] of cases) {
      const still = Result.getOrThrow(Type.render(type, model, { room }))
      expect([model.wide, room, still.title]).toEqual([model.wide, room, title])
      expect(still).toEqual(onStill(type, model, room))
      expect(Type.checked(type, model, { room }).picture).toEqual(still)
    }
    // With no room, a type draws in the first form that holds, its drawing.
    expect(Result.getOrThrow(Type.render(type, { wide: 300 })).title).toBe("Row")
  })

  it("draws its reader's form with every way at a fork, as a still has no reader to pick one, and each form it tries once", () => {
    const asked: Array<Type.Drawing | undefined> = []
    Type.render(narrowing(asked), { wide: 300 }, { room: 390 })
    Type.render(narrowing(asked), { wide: 800 }, { room: 700 })
    expect(asked.map((options) => [options?.room, options?.form, options?.ways])).toEqual([[390, "down", undefined], [700, "row", undefined], [700, "down", undefined]])
  })

  it("keeps a drawing that fits a room with a height both ways, as a frame that doesn't scroll, and is as at the width where it doesn't", () => {
    const type = narrowing()
    expect(Result.getOrThrow(Type.render(type, { wide: 300, high: 200 }, { room: 400, height: 250 })).title).toBe("Row")
    expect(Result.getOrThrow(Type.render(type, { wide: 300, high: 300 }, { room: 400, height: 250 })).title).toBe("Down")
    expect(Result.getOrThrow(Type.render(type, { wide: 800, high: 200 }, { room: 700, height: 250 })).title).toBe("Down")
  })
})

describe("a box too small to press, which its check finds and its picture shows", () => {
  it("is said once, in the check's words, where both say it at the same place", () => {
    const small = { ...problem("warning", "target-size"), path: "nodes[0]" }
    expect(said(Type.problems(made(), { said: [small], side: 16 }))).toEqual(["warning target-size nodes[0]"])
    // A problem the check finds elsewhere, or of another code, leaves the picture's own as it was.
    const elsewhere = { ...small, path: "nodes[1]" }
    expect(said(Type.problems(made(), { said: [elsewhere], side: 16 }))).toEqual(["warning target-size nodes[1]", "error target-size nodes[0]"])
    expect(said(Type.problems(made(), { said: [{ ...small, code: "odd" }], side: 16 }))).toEqual(["warning odd nodes[0]", "error target-size nodes[0]"])
  })
})

describe("a flowchart with a box or a line's label under the 24 by 24 pixels a finger presses", () => {
  const pair = (layout: Flowchart.Model["layout"], label?: string): Flowchart.Model => ({
    title: "Small",
    layout,
    nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [{ from: "a", to: "b", ...(label === undefined ? {} : { label }) }]
  })
  // The sizes are the layout's own fields: "b" 20 by 20 in `layout.sizes`, and the line's words in a room of 10 by 12.
  const box = pair({ type: "flow", sizes: { b: { width: 20, height: 20 } } })
  const label = pair({ type: "flow", labels: { "0": { width: 10, height: 12 } } }, "pays")
  const sizeOf = (picture: Mark.Picture, id: string) => {
    const mark = Picture.find(picture, id)
    return mark === undefined ? `no mark ${id}` : { width: Mark.bounds(mark).width, height: Mark.bounds(mark).height }
  }

  it("is drawn by render at the size given, as draw draws it", () => {
    const boxed = Type.render(Flowchart.type, box)
    expect(Result.isSuccess(boxed) ? sizeOf(boxed.success, "node:b") : said(boxed.failure.problems)).toEqual({ width: 20, height: 20 })
    expect(Result.getOrUndefined(boxed)).toEqual(Flowchart.type.draw(box))
    const labelled = Type.render(Flowchart.type, label)
    expect(Result.isSuccess(labelled) ? sizeOf(labelled.success, "edge:a>b:label") : said(labelled.failure.problems)).toEqual({ width: 10, height: 12 })
    expect(Result.getOrUndefined(labelled)).toEqual(Flowchart.type.draw(label))
  })

  it("is reported as a warning at the field that sizes it, by the check and once among the type's problems", () => {
    expect(said(Flowchart.type.check(box))).toEqual(["warning target-size nodes[1]"])
    expect(said(Type.problems(Flowchart.type, box))).toEqual(["warning target-size nodes[1]"])
    expect(said(Flowchart.type.check(label))).toEqual(["warning target-size edges[0].label"])
    expect(said(Type.problems(Flowchart.type, label))).toEqual(["warning target-size edges[0].label"])
  })
})

/** A type that draws a row `wide` pixels across, with the words `own` or none of its own, and a reader's form with none, whose `describe` says "Its words". */
const saying = (own?: string): Type.Type<Row> =>
  Type.make({
    name: "saying",
    title: () => "Row",
    check: () => [],
    draw: (model, options) => (options?.form === "down" ? DOWN : { title: "Row", width: model.wide, height: 100, marks: [], ...(own === undefined ? {} : { description: own }) }),
    forms: () => FORMS,
    describe: () => "Its words"
  })

/** A board's model in a room across, or with none. */
const at = (room: number | undefined): Board.Model => ({ ...Board.init({ id: "said" }), width: room === undefined ? Option.none() : Option.some(room) })

/** The words a still board says to a screen reader: its region's text, or none where it has no region. */
const saidBy = (figure: Board.Element): string | undefined => {
  const textOf = (child: Board.Child): string => (typeof child === "string" ? child : Board.isOwn(child) ? "" : child.children.map(textOf).join(""))
  const region = figure.children.find((child) => typeof child !== "string" && !Board.isOwn(child) && child.attrs["class"] === "ed-said")
  return region === undefined ? undefined : textOf(region)
}

describe("a picture drawn through a type", () => {
  it("says its type's words (`describe`) where it gives none of its own, and keeps a drawing's own, as a still, as `render` and `checked` draw it, and on a board", () => {
    // [the words the drawing gives, the row, the room, the form drawn, the words it says]
    const cases: ReadonlyArray<readonly [string | undefined, Row, number | undefined, string, string]> = [
      [undefined, { wide: 300 }, undefined, "Row", "Its words"],
      [undefined, { wide: 800 }, 900, "Row", "Its words"],
      [undefined, { wide: 300 }, 390, "Down", "Its words"],
      ["Drawn", { wide: 300 }, undefined, "Row", "Drawn"],
      ["Drawn", { wide: 800 }, 900, "Row", "Drawn"],
      // The reader's form is what's shown there, and it gives no words of its own.
      ["Drawn", { wide: 300 }, 390, "Down", "Its words"]
    ]
    for (const [own, model, room, form, words] of cases) {
      const type = saying(own)
      const options = room === undefined ? {} : { room }
      const still = Type.still(type, model, options)
      expect([own, room, still.title, still.description]).toEqual([own, room, form, words])
      expect(Result.getOrThrow(Type.render(type, model, options))).toEqual(still)
      expect(Type.checked(type, model, options).picture).toEqual(still)
      expect(Board.drawn(at(room), { type, state: model })).toEqual(still)
      expect(Board.drawn(at(room), { type, state: model, allow: [Board.pin] }).description).toBe(words)
      expect(saidBy(Board.stillElements(at(room), { type, state: model }))).toBe(words)
    }
  })

  it("is as a page drew it where the page gives no words, and says the page's own where it gives them", () => {
    const drawing: Mark.Picture = { title: "Page", width: 100, height: 100, marks: [] }
    expect(Board.drawn(at(390), { type: { draw: () => drawing }, state: undefined })).toBe(drawing)
    expect(saidBy(Board.stillElements(at(390), { type: { draw: () => drawing }, state: undefined }))).toBe(undefined)
    const said = { draw: () => drawing, describe: () => "The page's words" }
    expect(Board.drawn(at(390), { type: said, state: undefined }).description).toBe("The page's words")
    expect(saidBy(Board.stillElements(at(390), { type: said, state: undefined }))).toBe("The page's words")
  })

  it("is said in words on every documented example of all 33 types: its drawing's own, or its type's, as a still and as a still board and a reader's board draw it, in a phone's room or none", () => {
    const names = readdirSync(new URL("./corpus/", import.meta.url))
      .filter((name) => name.endsWith("-docs.json"))
      .map((name) => name.slice(0, -"-docs.json".length))
    const reached = new Set<Type.Any>()
    const unsaid: Array<string> = []
    for (const name of names) {
      corpus(name).forEach((text, index) => {
        const rendered = renderMermaid(text)
        if (Result.isFailure(rendered)) return
        const { svg, picture, type, model } = rendered.success
        reached.add(type)
        const board: Board.Of<unknown> = { type, state: model }
        const own = type.draw(model, {}).description
        const words = [
          picture.description === (own ?? type.describe(model)),
          svg.includes("</desc>"),
          ...[undefined, 390].flatMap((room) => {
            const still = Type.still(type, model, room === undefined ? {} : { room })
            return [
              still.description !== undefined && still.description !== "",
              Board.drawn(at(room), board).description === still.description,
              Board.drawn(at(room), { ...board, allow: [Board.pin] }).description === still.description
            ]
          }),
          (saidBy(Board.stillElements(at(390), board)) ?? "") !== ""
        ]
        if (words.some((each) => !each)) unsaid.push(`${name} ${index}: ${words.map((each) => (each ? "y" : "n")).join("")}`)
      })
    }
    expect(unsaid).toEqual([])
    const byName = (one: Type.Any, other: Type.Any) => one.name.localeCompare(other.name)
    expect([...reached].sort(byName).map((type) => type.name)).toEqual(TYPES.map((module) => module.type).sort(byName).map((type) => type.name))
    expect(reached.size).toBe(33)
  })
})

describe("a type's id", () => {
  it("is on every type `Type.make` makes, and tells a type from a value that only has a type's functions", () => {
    const types = TYPES.map((module) => module.type)
    expect(TYPES.filter((module) => !Type.isType(module.type)).map((module) => module.type.name)).toEqual([])
    expect(types.every((type) => type[Type.TypeId] === Type.TypeId)).toBe(true)
    const lookalike = { name: "list", title: () => "", check: () => [], draw: () => Picture.empty(), describe: () => "" }
    expect(Type.isType(lookalike)).toBe(false)
    expect(Type.isType(Type.make(lookalike))).toBe(true)
    // A type spread into another keeps its id, as the state type spreads its wide drawing's.
    expect(Type.isType({ ...Flowchart.type, name: "another" })).toBe(true)
  })
})

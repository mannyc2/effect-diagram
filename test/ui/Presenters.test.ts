import { HtmlServer } from "@effect/ui/html"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Result, Schema } from "effect"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { Window } from "happy-dom"
import { Mark, Paint, Svg } from "effect-diagram"
import { LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { Board } from "effect-diagram/ui"
import { Flowchart } from "effect-diagram/types"
import { declarationsOf, FOLDERS, presenter } from "./declarations.ts"
import { pictureOf } from "../flowchart-drawn.ts"
import { counterfeit, lanes, ship } from "../guide.ts"

// Both presenters build from Paint's one description of each mark, so the board's Html and the SVG string put
// every mark in the same box. This holds them to it: for each mark, the box its shape takes, its turn and
// scale, and where its words are written, read back out of what each presenter made. The board is read as a page
// ships it, rendered to a string and parsed, still, so no control is drawn over a mark.

type Geometry = Readonly<{ box: string; transform: string; words: string }>

type Read = Readonly<{ tag: string; attrs: Readonly<Record<string, string>>; style: Readonly<Record<string, string>>; children: ReadonlyArray<Read | string> }>

/** An element's inline style, by each property's name as CSS writes it. */
const styleOf = (text: string | undefined): Readonly<Record<string, string>> =>
  Object.fromEntries(
    (text ?? "").split(";").flatMap((part) => {
      const cut = part.indexOf(":")
      return cut < 0 ? [] : [[part.slice(0, cut).trim(), part.slice(cut + 1).trim()]]
    })
  )

const fromDom = (node: Node): Read | string => {
  if (node.nodeType === 3) return node.textContent ?? ""
  const element = node as unknown as Element
  const attrs: Record<string, string> = {}
  for (const attr of Array.from(element.attributes)) attrs[attr.name] = attr.value
  return { tag: element.tagName.toLowerCase(), attrs, style: styleOf(attrs["style"]), children: Array.from(element.childNodes).map(fromDom) }
}

const num = (value: string | undefined): number => Number(value ?? "0")

const pathBox = (d: string): string => {
  const values = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  const xs = values.filter((_, index) => index % 2 === 0)
  const ys = values.filter((_, index) => index % 2 === 1)
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((value) => Mark.r(value)).join(" ")
}

const elements = (read: Read): ReadonlyArray<Read> => read.children.filter((child): child is Read => typeof child !== "string")

/** A mark's group, by its id, wherever it is in what a presenter drew. */
const groupIn = (root: Read, id: string): Read | undefined => {
  const all = (read: Read): ReadonlyArray<Read> => [read, ...elements(read).flatMap(all)]
  return all(root).find((read) => read.tag === "g" && read.attrs["data-mark"] === id)
}

/** The box a shape element takes, written the same way whatever drew it. */
const boxOf = (shape: Read | undefined): string => {
  if (shape === undefined) return "none"
  const a = shape.attrs
  switch (shape.tag) {
    case "rect":
      return [num(a["x"]), num(a["y"]), num(a["x"]) + num(a["width"]), num(a["y"]) + num(a["height"])].map((value) => Mark.r(value)).join(" ")
    case "ellipse":
      return [num(a["cx"]) - num(a["rx"]), num(a["cy"]) - num(a["ry"]), num(a["cx"]) + num(a["rx"]), num(a["cy"]) + num(a["ry"])].map((value) => Mark.r(value)).join(" ")
    case "path":
      return pathBox(a["d"] ?? "")
    default:
      return shape.tag
  }
}

/** Where words are written: their x and y, their size and each line's x and y, with the translate a board places them by added in. */
const wordsOf = (text: Read | undefined): string => {
  if (text === undefined) return ""
  const [dx = 0, dy = 0] = (text.style["translate"]?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  const at = (read: Read): string => `${Mark.r(num(read.attrs["x"]) + dx)},${Mark.r(num(read.attrs["y"]) + dy)}`
  return [at(text), text.attrs["font-size"], ...elements(text).flatMap((line) => (line.attrs["display"] === "none" ? [] : [at(line)]))].join(" ")
}

/** Every mark a presenter drew, by its id: its shape's box, its transform and where its words go. A card's box is its style's. */
const marksIn = (root: Read): ReadonlyMap<string, Geometry> => {
  const out = new Map<string, Geometry>()
  const walk = (read: Read): void => {
    const id = read.attrs["data-mark"]
    if (id !== undefined && read.tag === "div") {
      const box = [read.style["left"], read.style["top"], read.style["width"], read.style["height"]].map((value) => Number((value ?? "0").replace("px", "")))
      const [x = 0, y = 0, width = 0, height = 0] = box
      out.set(id, { box: [x, y, x + width, y + height].map((value) => Mark.r(value)).join(" "), transform: "", words: "card" })
    } else if (id !== undefined) {
      const children = elements(read)
      const shape = children.find((child) => child.tag === "rect" || child.tag === "ellipse" || child.tag === "path")
      // A shaped node's outline, drawn in its card, is read apart from the card.
      out.set(out.has(id) ? `${id} outline` : id, { box: boxOf(shape), transform: read.attrs["transform"] ?? "", words: wordsOf(children.find((child) => child.tag === "text")) })
    }
    elements(read).forEach(walk)
  }
  walk(root)
  return out
}

// One window for every SVG string read, since a window made per read is never let go, and a few thousand runs
// of the property test run out of memory.
const window = new Window()

const fromSvg = (svg: string): Read => {
  window.document.body.innerHTML = svg
  const root = window.document.body.firstElementChild
  if (root === null) throw new Error("no svg")
  return fromDom(root as unknown as Node) as Read
}

const PICTURE: Board.Draws<Mark.Picture> = { draw: (picture) => picture }

/**
 * The plane of the board a page ships for a picture, with the page's card in each card mark it draws one for, read
 * back out of its HTML: a still one, or one that allows what's given.
 */
const boardOf = (picture: Mark.Picture, card?: Board.Card<Mark.Picture>, allow: ReadonlyArray<Board.Allow<Mark.Picture>> = [], pinned?: string): Read => {
  const { html } = Effect.runSync(
    HtmlServer.renderToHtml(
      Board.Board,
      {
        id: "board",
        type: PICTURE,
        state: picture,
        allow,
        ...(card === undefined ? {} : { card: card as Board.Card<unknown> }),
        ...(pinned === undefined ? {} : { pin: Option.some(pinned) })
      },
      { budget: 0 }
    )
  )
  window.document.body.innerHTML = html
  const plane = window.document.querySelector(".ed-plane")
  if (plane === null) throw new Error("the board drew no plane")
  return fromDom(plane as unknown as Node) as Read
}

/** A node's card as a page draws one. */
const card: Board.Card<Mark.Picture> = (mark, _state, _look, h) => (mark.role === "node" ? h.span("card") : undefined)

/** What the board draws of a drawing, and what the SVG string writes, compared mark by mark. */
const compare = (drawing: Flowchart.Drawing): void => {
  const picture = pictureOf(drawing)
  const board = marksIn(boardOf(picture, card))
  const svg = marksIn(fromSvg(Svg.render(picture, { idPrefix: "", theme: "none" })))
  // The nodes in a shape, by the marks alone: an outline that isn't a box, or a part drawn with it.
  const shaped = new Set(
    picture.marks
      .filter((mark) => mark.of[0] === "nodes" && mark.of.length === 2 && ((mark.role === "node" && mark.shape.type !== "box") || mark.role === "node-detail"))
      .map((mark) => mark.of[1])
  )
  for (const mark of picture.marks) {
    const fromString = svg.get(mark.id)
    expect(fromString, `the SVG string draws ${mark.id}`).toBeDefined()
    const onBoard = board.get(mark.id)
    // A node in a shape has its outline and the parts drawn with it, such as a cylinder's lid, drawn by the board
    // under its card, in the box the SVG string draws them in. Its words, and a plain box's everything, are the card's.
    const isShaped = mark.of[0] === "nodes" && shaped.has(mark.of[1])
    if (mark.card === true && mark.role === "node-detail" && mark.of.length === 2 && isShaped) {
      expect(onBoard, `${mark.id}, a part of a shape, is in the same box on the board and in the SVG string`).toEqual(fromString)
      continue
    }
    if (mark.card === true && mark.role !== "node") {
      expect(onBoard, `the board leaves ${mark.id} to the page's card`).toBeUndefined()
      continue
    }
    expect(onBoard, `the board draws ${mark.id}`).toBeDefined()
    if (mark.role === "node") {
      // A card takes its mark's box, as a card of every type does: a circle's, where a layout gave its node a box
      // wider than the circle, with the outline drawn in it where the SVG string draws it.
      if (isShaped) expect(board.get(`${mark.id} outline`), `${mark.id}'s outline is in the same box on the board and in the SVG string`).toEqual(fromString)
      const at = Mark.placed(Mark.bounds(mark))
      expect(onBoard?.box, `${mark.id}'s card is in its mark's box`).toBe([at.x, at.y, at.x + at.width, at.y + at.height].map((value) => Mark.r(value)).join(" "))
      if (mark.shape.type === "box") expect(onBoard?.box, `${mark.id}'s card is where the SVG string draws its outline`).toBe(fromString?.box)
      continue
    }
    expect(onBoard, `${mark.id} is in the same box on the board and in the SVG string`).toEqual(fromString)
  }
  expect([...board.keys()].filter((id) => !svg.has(id.replace(/ outline$/, "")))).toEqual([])
}

/** The same for a figure of any picture's marks, with no card. */
/** The same for a picture of any type, with no card. */
const compareFigure = (picture: Mark.Picture): void => {
  const figure = marksIn(boardOf(picture))
  const svg = marksIn(fromSvg(Svg.render(picture, { idPrefix: "", theme: "none" })))
  expect(new Set(figure.keys())).toEqual(new Set(svg.keys()))
  for (const [id, geometry] of svg) expect(figure.get(id), id).toEqual(geometry)
}

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const Graph = Schema.Struct({
  sizes: Schema.Array(Schema.Struct({ width: between(40, 240), height: between(24, 90) })).check(Schema.isBetweenLength(1, 8)),
  edges: Schema.Array(
    Schema.Struct({
      from: between(0, 7),
      to: between(0, 7),
      label: Schema.Literals(["", "owns", "paid by wire"]),
      line: Schema.Literals(["solid", "dashed", "dotted", "thick"])
    })
  ).check(Schema.isBetweenLength(1, 12)),
  homes: Schema.Array(between(-1, 2)).check(Schema.isBetweenLength(8, 8)),
  lanes: Schema.Array(between(0, 2)).check(Schema.isBetweenLength(8, 8)),
  shapes: Schema.Array(Schema.Literals(["box", "diamond", "circle", "cylinder", "stadium"])).check(Schema.isBetweenLength(8, 8)),
  arrange: Schema.Literals(["flow-right", "flow-down", "square", "columns", "pinned"]),
  route: Schema.Boolean
})
type Graph = typeof Graph.Type

const diagramOf = (graph: Graph): Flowchart.Model => {
  const count = graph.sizes.length
  const ids = graph.sizes.map((_, index) => `n${index}`)
  const edges = graph.edges.flatMap((edge) => {
    const a = edge.from % count
    const b = edge.to % count
    return a === b ? [] : [{ from: `n${a}`, to: `n${b}`, ...(edge.label === "" ? {} : { label: edge.label }), ...(edge.line === "solid" ? {} : { line: edge.line }) }]
  })
  const isColumns = graph.arrange === "columns"
  const isPinned = graph.arrange === "pinned"
  const layout: Flowchart.Placing = isColumns
    ? { type: "columns" }
    : isPinned
    ? { type: "pinned", at: Object.fromEntries(ids.map((id, index) => [id, { x: 120 + (index % 3) * 260, y: 80 + Math.floor(index / 3) * 160 }])) }
    : {
      type: "flow",
      direction: graph.arrange === "flow-down" ? "down" : "right",
      lines: graph.arrange === "square" ? "square" : "curved",
      sizes: Object.fromEntries(graph.sizes.map((size, index) => [`n${index}`, size]))
    }
  const grouped = !isColumns && !isPinned
  return {
    title: "A random diagram",
    layout,
    nodes: graph.sizes.map((_, index) => {
      const home = graph.homes[index] ?? -1
      return {
        id: `n${index}`,
        label: `Node ${index}`,
        ...(index % 2 === 0 ? { note: "A note" } : {}),
        shape: graph.shapes[index] ?? "box",
        ...(isColumns ? { lane: `l${graph.lanes[index] ?? 0}` } : {}),
        ...(grouped && home >= 0 ? { group: `g${home}` } : {})
      }
    }),
    edges,
    ...(grouped ? { groups: [{ id: "g0", label: "In Akram’s name" }, { id: "g1" }, { id: "g2", label: "A", group: "g0" }] } : {}),
    ...(isColumns ? { lanes: [{ id: "l0", label: "Pay" }, { id: "l1", label: "Label" }, { id: "l2", label: "Hand over" }] } : {}),
    ...(graph.route && ids.length > 1 ? { route: true, steps: ids.slice(0, 3).map((id) => ({ nodes: [id], note: `At ${id}` })) } : {})
  }
}

describe("the board and the SVG string", () => {
  it("put every mark of kace's diagrams in the same box", () => {
    for (const diagram of [LabelsBank.links, LabelsBank.flowing, LabelsBank.explained, Ptr.feeds, Where.everyRecord, ship, counterfeit, lanes]) {
      compare(Result.getOrThrow(Flowchart.drawing(diagram)))
    }
  })

  it.prop("put every mark of any diagram in the same box", { graph: Graph }, ({ graph }) => {
    const drawing = Flowchart.drawing(diagramOf(graph))
    if (Result.isSuccess(drawing)) compare(drawing.success)
  }, { arbitrary: { runs: 120 } })

  it("put every mark of a picture that's no diagram in the same box, turned and scaled", () => {
    const picture: Mark.Picture = {
      title: "A dial",
      width: 200,
      height: 200,
      marks: [
        { id: "face", role: "dial", of: ["face"], shape: { type: "ellipse", cx: 100, cy: 100, rx: 60, ry: 60 }, fill: "raised", stroke: "line" },
        { id: "hand", role: "hand", of: ["angle"], shape: { type: "box", x: 96, y: 40, width: 8, height: 60, radius: 4 }, fill: "fg", turn: { angle: 30, x: 100, y: 100 }, press: true },
        { id: "slice", role: "slice", of: ["slices", 0], shape: Mark.Path.wedge(100, 100, 20, 50, 0, 90), fill: "series-1", scale: { by: 1.2, x: 100, y: 100 } },
        {
          id: "says",
          role: "label",
          of: ["angle", "label"],
          shape: { type: "text", x: 60, y: 170, width: 80, height: 16 },
          fill: "muted",
          words: { size: 12, lineHeight: 16, align: "middle", width: 30, height: 16, lines: [{ runs: [{ text: "30°" }], width: 30, baseline: 12 }] }
        }
      ]
    }
    compareFigure(picture)
    for (const diagram of [LabelsBank.links, Where.everyRecord]) compareFigure(pictureOf(Result.getOrThrow(Flowchart.drawing(diagram))))
  })

  it("draw the style a pressable mark gives its group on its control, as the SVG string draws it", () => {
    const picture: Mark.Picture = {
      title: "Styled",
      width: 200,
      height: 60,
      marks: [{ id: "a", role: "node", of: ["nodes", "a"], press: true, shape: { type: "box", x: 10, y: 10, width: 60, height: 40 }, style: { opacity: "0.5", "font-style": "italic" } }]
    }
    const control = groupIn(boardOf(picture, undefined, [Board.pin]), "a")
    const drawn = groupIn(fromSvg(Svg.render(picture, { idPrefix: "", theme: "none" })), "a")
    expect(control?.attrs["role"]).toBe("button")
    // The style's opacity is the group's attribute, where a look's fade multiplies it.
    expect([drawn?.attrs["opacity"], drawn?.style["font-style"]]).toEqual(["0.5", "italic"])
    expect([control?.attrs["opacity"], control?.style["font-style"]]).toEqual([drawn?.attrs["opacity"], drawn?.style["font-style"]])
  })

  it("fade a pressable mark by its look and by its style together, on its control as in the SVG string", () => {
    const picture: Mark.Picture = {
      title: "Styled",
      width: 200,
      height: 60,
      marks: [
        { id: "a", role: "node", of: ["nodes", "a"], press: true, shape: { type: "box", x: 10, y: 10, width: 60, height: 40 } },
        { id: "b", role: "node", of: ["nodes", "b"], press: true, shape: { type: "box", x: 100, y: 10, width: 60, height: 40 }, style: { opacity: "0.5" } }
      ]
    }
    // What a browser shows of the mark's group and of each element in it: an element's style's opacity, which it
    // takes over its attribute's, else its attribute's. A group's fades all that is in it.
    const shown = (group: Read | undefined): ReadonlyArray<number> =>
      group === undefined ? [] : [group, ...elements(group)].map((read) => Number(read.style["opacity"] ?? read.attrs["opacity"] ?? 1))
    const control = groupIn(boardOf(picture, undefined, [Board.pin], "a"), "b")
    const drawn = groupIn(fromSvg(Svg.render(Paint.lit(picture, { pin: "a" }), { idPrefix: "", theme: "none" })), "b")
    // The look leaves a part away from the pin 0.2 of itself, and the style half of that.
    expect(shown(drawn)).toEqual([0.1, 1])
    expect(shown(control)).toEqual(shown(drawn))
  })
})

// The presenter, one declaration at a time (test/declarations.ts). Its plain lines are logic the core could hold,
// but for what Effect UI asks of a binding, and its browser lines what every browser package needs, so the core
// holds the one and effect-diagram/browser the other. At origin/main 1bba588f, before the split, the board's first
// presenter held 4,417 lines, 719 of them plain and 323 the browser's (apps/sketches/diagram-redesign/numbers.ts
// draws them so).

const kinds = (text: string) => declarationsOf("example.ts", text).map((each) => `${each.name} ${each.kind}`)

describe("the scanner", () => {
  it("reads a view, Effect UI's state, the browser, plain logic and a type apart", () => {
    const text = [
      'import type { Html } from "@effect/ui/html"',
      'import { Command } from "@effect/ui"',
      'import { Option } from "effect"',
      "export type Pin = Readonly<{ id: string }>",
      "const card = (h: Html.H<never>) => h.div()",
      "const focus = Command.make('Focus')",
      "const wide = (element: Element) => element.getBoundingClientRect().width > 600",
      "/** Never `document` here: a comment names it. */",
      "export const next = (step: number): Option.Option<number> => Option.some(step + 1)"
    ].join("\n")
    expect(kinds(text)).toEqual(["Pin type", "card view", "focus state", "wide browser", "next plain"])
  })

  it("reads no name inside a string, a comment or a regular expression, and still reads a template's code", () => {
    const text = [
      'const said = "the document is open" // document again',
      "const quoted = /[\"']document/.test(said)",
      "const asked = `${window.innerWidth} wide, not document`"
    ].join("\n")
    expect(kinds(text)).toEqual(["said plain", "quoted plain", "asked browser"])
  })

  it("keeps a declaration's lines together across its body, leaving out the comment before the next", () => {
    const text = ["const sum = (a: number, b: number) => {", "  // inside", "  return a + b", "}", "", "/** The next. */", "const one = 1"].join("\n")
    expect(declarationsOf("example.ts", text).map((each) => [each.name, each.line, each.lines])).toEqual([
      ["sum", 1, 4],
      ["one", 7, 1]
    ])
  })

  it("keeps a curried declaration in one, though the formatter starts its next arrow in the first column", () => {
    const text = [
      'import type { Component } from "@effect/ui"',
      "export const carry = (options: Options) =>",
      "(parent: Parent): Component.Next<Parent, never, never> => {",
      "  return { model: parent }",
      "}"
    ].join("\n")
    expect(declarationsOf("example.ts", text).map((each) => [each.name, each.line, each.lines, each.kind])).toEqual([["carry", 2, 4, "state"]])
  })

  it("takes a name the file imports for the file's own, though a browser global has it", () => {
    const text = ['import type { Element } from "./Paint.ts"', "const shifted = (element: Element, x: number): Element => ({ ...element, x })"].join("\n")
    expect(kinds(text)).toEqual(["shifted plain"])
  })
})

describe("the Effect UI presenter, one declaration at a time", () => {
  const ROOT = join(import.meta.dirname, "../..")
  const all = presenter(ROOT)

  it("holds views, Effect UI's state and types, no browser code, and no plain logic but what Effect UI asks of a binding", () => {
    expect(all.filter((each) => each.kind === "browser").map((each) => `${each.file}:${each.line} ${each.name}`)).toEqual([])
    // What Effect UI asks of a binding, each a table, a Schema or a guard and no rule: the core's events renamed as
    // its guide names a message, each way; a component's props and a Command's args as Schemas, and the component
    // made of them; and an element's style as text and a key's payload read as data, by a guard, since a page that
    // draws only planes holds no Schema otherwise (Elements.ts keyOf).
    expect(all.filter((each) => each.kind === "plain").map((each) => `${each.file} ${each.name}`)).toEqual([
      "Board.ts received",
      "Board.ts Work",
      "Board.ts Draws",
      "Board.ts Allow",
      "Board.ts CardOf",
      "Board.ts Own",
      "Board.ts BoardProps",
      "Board.ts Board",
      "Board.ts create",
      "Still.ts Draws",
      "Still.ts CardOf",
      "Still.ts StillProps",
      "Elements.ts cssText",
      "Elements.ts MOVED",
      "Elements.ts keyOf"
    ])
  })

  it("reads View and Html as a view's, and the rest of Effect UI as state's", () => {
    const text = [
      `import { Command, Mount } from "@effect/ui"`,
      `import type { View } from "@effect/ui"`,
      `import { Html, HtmlSubscription } from "@effect/ui/html"`,
      `export const drawn = (h: View.HelperBase<never, unknown>) => h.el("g")`,
      `export const made = Html.component`,
      `export const run = Command.make`,
      `export const frames = HtmlSubscription.onAnimationFrame`,
      `export const said = (words: string) => words.trim()`
    ].join("\n")
    expect(declarationsOf("probe.ts", text).map((each) => [each.name, each.line, each.kind])).toEqual([
      ["drawn", 4, "view"],
      ["made", 5, "view"],
      ["run", 6, "state"],
      ["frames", 7, "state"],
      ["said", 8, "plain"]
    ])
  })

  it("takes the core and browser code from effect-diagram's public entries, and nothing but Effect, Effect UI and its own modules besides", () => {
    const files = FOLDERS.flatMap((folder) => readdirSync(join(ROOT, folder)).filter((name) => name.endsWith(".ts")).map((name) => join(folder, name)))
    const imports = files.flatMap((file) =>
      [...readFileSync(join(ROOT, file), "utf8").matchAll(/^(?:import|export)\s+(?:[\w$*\s{},]*?\s*from\s*)?["']([^"']+)["']/gm)].map((match) => `${file}: ${match[1]}`)
    )
    expect(imports).toContain("src/ui/Board.ts: effect-diagram/browser")
    const allowed = (path: string): boolean =>
      path === "effect" || path.startsWith("effect/") || path === "@effect/ui" || path.startsWith("@effect/ui/") ||
      ((path === "effect-diagram" || path.startsWith("effect-diagram/")) && !/\b(?:src|internal)\b/.test(path)) ||
      path.startsWith("./") || (path.startsWith("../") && !path.startsWith("../../"))
    expect(imports.filter((line) => !allowed(line.slice(line.indexOf(": ") + 2)))).toEqual([])
  })
})

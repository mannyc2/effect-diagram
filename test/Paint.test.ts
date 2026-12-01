/**
 * What a mark becomes. `Paint.mark` is the one place a mark turns into elements, for the SVG string and the
 * board alike. Each case says which element a mark is, with which attributes, and where its parts sit, as a
 * reader of the drawing would see them. A number expected here is worked out from the mark, beside it.
 */
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Drawer, Figure, Mark, Paint, Picture, type Type } from "effect-diagram"
import { TreeView } from "effect-diagram/types"

type Child = Paint.Element | Paint.Trusted | string

const isElement = (child: Child): child is Paint.Element => typeof child !== "string" && !Paint.isTrusted(child)

/** An element's own child elements, in the order they are painted. */
const within = (element: Paint.Element): ReadonlyArray<Paint.Element> => element.children.filter(isElement)

/** Every element of a tree, the root first. */
const every = (element: Paint.Element): ReadonlyArray<Paint.Element> => [element, ...within(element).flatMap(every)]

/** The one element of a tree with the tag given. */
const the = (element: Paint.Element, tag: string): Paint.Element => {
  const found = every(element).filter((each) => each.tag === tag)
  const [first] = found
  if (first === undefined || found.length > 1) throw new Error(`${found.length} ${tag} elements where one was looked for`)
  return first
}

/** The attributes named, as numbers. */
const numbers = (element: Paint.Element, ...names: ReadonlyArray<string>): ReadonlyArray<number> => names.map((name) => Number(element.attrs[name]))

/** A mark with the least a mark has, and whatever the case is about. */
const mark = (shape: Mark.Shape, more: Partial<Mark.Mark> = {}): Mark.Mark => ({ id: "a", role: "node", of: ["nodes", 0], shape, ...more })

/** A box 80 wide and 40 tall with its corner at (10, 20). */
const BOX: Mark.BoxShape = { type: "box", x: 10, y: 20, width: 80, height: 40 }
const ELLIPSE: Mark.Shape = { type: "ellipse", cx: 50, cy: 30, rx: 20, ry: 10 }
const LINE: Mark.Shape = { type: "path", segments: [["M", 0, 0], ["L", 40, 0]] }

/** A path's commands as SVG reads its `d`: each letter with the numbers after it. */
const commands = (d: string | undefined): ReadonlyArray<ReadonlyArray<string | number>> =>
  [...(d ?? "").matchAll(/([MLCZ])([^MLCZ]*)/g)].map(([, letter = "", list = ""]) => [letter, ...list.trim().split(/[\s,]+/).filter((part) => part !== "").map(Number)])

describe("a mark's shape", () => {
  it("is a rect for a box, at the box's corner and of its size", () => {
    const drawn = Paint.mark(mark(BOX))
    expect(within(drawn).map((each) => each.tag)).toEqual(["rect"])
    expect(numbers(the(drawn, "rect"), "x", "y", "width", "height")).toEqual([10, 20, 80, 40])
  })

  it("rounds a box's corners by its radius, and leaves a box with none square", () => {
    expect(the(Paint.mark(mark({ ...BOX, radius: 6 })), "rect").attrs["rx"]).toBe("6")
    expect(Object.keys(the(Paint.mark(mark(BOX)), "rect").attrs)).not.toContain("rx")
    expect(Object.keys(the(Paint.mark(mark({ ...BOX, radius: 0 })), "rect").attrs)).not.toContain("rx")
  })

  it("writes a box to a tenth of a pixel, and no size under zero", () => {
    // 10.04 is 10 to a tenth, 20.06 is 20.1 and 30.26 is 30.3. A box 4 pixels less than nothing tall has no height.
    const rect = the(Paint.mark(mark({ type: "box", x: 10.04, y: 20.06, width: 30.26, height: -4 })), "rect")
    expect(numbers(rect, "x", "y", "width", "height")).toEqual([10, 20.1, 30.3, 0])
  })

  it("is an ellipse about its centre, to a tenth of a pixel, with no radius under zero", () => {
    const drawn = Paint.mark(mark(ELLIPSE))
    expect(within(drawn).map((each) => each.tag)).toEqual(["ellipse"])
    expect(numbers(the(drawn, "ellipse"), "cx", "cy", "rx", "ry")).toEqual([50, 30, 20, 10])
    const fine = the(Paint.mark(mark({ type: "ellipse", cx: 50.04, cy: 30.06, rx: 20.26, ry: 10.04 })), "ellipse")
    expect(numbers(fine, "cx", "cy", "rx", "ry")).toEqual([50, 30.1, 20.3, 10])
    const inside = the(Paint.mark(mark({ type: "ellipse", cx: 50, cy: 30, rx: -2, ry: -1 })), "ellipse")
    expect(numbers(inside, "cx", "cy", "rx", "ry")).toEqual([50, 30, 0, 0])
  })

  it("is a path through its segments in the order given, each number to a tenth of a pixel", () => {
    const drawn = Paint.mark(mark({ type: "path", segments: [["M", 0, 0], ["L", 10.04, 0], ["C", 10, 5, 5, 10, 0, 10.06], ["Z"]] }))
    expect(within(drawn).map((each) => each.tag)).toEqual(["path"])
    expect(commands(the(drawn, "path").attrs["d"])).toEqual([["M", 0, 0], ["L", 10, 0], ["C", 10, 5, 5, 10, 0, 10.1], ["Z"]])
  })
})

/** The shape element of a mark, whichever of the three it is. */
const shapeOf = (drawn: Paint.Element): Paint.Element => {
  const [shape] = within(drawn).filter((each) => each.tag === "rect" || each.tag === "ellipse" || each.tag === "path")
  if (shape === undefined) throw new Error("no shape")
  return shape
}

const SHAPES: ReadonlyArray<readonly [string, Mark.Shape]> = [["box", BOX], ["ellipse", ELLIPSE], ["path", LINE]]

describe("a mark's paint", () => {
  it.each(SHAPES)("is none for a %s with no fill, which SVG would fill black", (_, shape) => {
    expect(shapeOf(Paint.mark(mark(shape, { stroke: "line" }))).attrs["fill"]).toBe("none")
  })

  it.each(SHAPES)("is its fill's tone and its stroke's for a %s, as variables or as the colours themselves", (_, shape) => {
    const painted = mark(shape, { fill: "raised", stroke: "line" })
    const { fill, stroke } = shapeOf(Paint.mark(painted)).attrs
    expect([fill, stroke]).toEqual([Paint.tone("raised"), Paint.tone("line")])
    const dark = shapeOf(Paint.mark(painted, { resolve: "dark" })).attrs
    expect([dark["fill"], dark["stroke"]]).toEqual([Paint.tone("raised", "dark"), Paint.tone("line", "dark")])
  })

  it.each([["no stroke", {}], ["a stroke of none", { stroke: "none" }]])("has nothing of a stroke for a mark with %s, whatever else it says of one", (_, stroke) => {
    const names = Object.keys(shapeOf(Paint.mark(mark(BOX, { fill: "bg", strokeWidth: 3, dash: "dashed", ...stroke }))).attrs)
    expect(names.filter((name) => name.startsWith("stroke"))).toEqual([])
  })

  it("draws a stroke one pixel wide unless the mark says how wide", () => {
    const widthOf = (more: Partial<Mark.Mark>): number => Number(shapeOf(Paint.mark(mark(BOX, { stroke: "line", ...more }))).attrs["stroke-width"])
    expect(widthOf({})).toBe(1)
    expect(widthOf({ strokeWidth: 2.5 })).toBe(2.5)
  })

  it("joins a stroke's corners round, so the tip of an arrow head has no spike past its point", () => {
    expect(shapeOf(Paint.mark(mark(BOX, { stroke: "line" }))).attrs["stroke-linejoin"]).toBe("round")
  })

  it("draws a line solid, dashed or dotted as the mark says", () => {
    const stroked = (more: Partial<Mark.Mark>): Readonly<Record<string, string>> => shapeOf(Paint.mark(mark(LINE, { stroke: "line", ...more }))).attrs
    const lengths = (attrs: Readonly<Record<string, string>>): ReadonlyArray<number> => (attrs["stroke-dasharray"] ?? "").split(/[\s,]+/).map(Number)
    expect(Object.keys(stroked({}))).not.toContain("stroke-dasharray")
    // A dash is longer than the gap after it. A dot is shorter than its gap, and its ends are round, or it would be a square.
    const [dash = 0, gap = 0] = lengths(stroked({ dash: "dashed" }))
    expect(dash).toBeGreaterThan(gap)
    expect(gap).toBeGreaterThan(0)
    const dotted = stroked({ dash: "dotted" })
    const [dot = 0, space = 0] = lengths(dotted)
    expect(dot).toBeGreaterThan(0)
    expect(dot).toBeLessThan(space)
    expect(dotted["stroke-linecap"]).toBe("round")
  })

  it.each(["fast", "slow"] as const)("draws a line that marches %s as Mermaid draws an animated line: dashes 9 long and 5 apart from 900 along it, round at their ends, over its own dash, its group of the class that moves them", (march) => {
    const group = Paint.mark(mark(LINE, { stroke: "line", dash: "dotted", march }))
    const { "stroke-dasharray": dashes, "stroke-dashoffset": offset, "stroke-linecap": cap } = shapeOf(group).attrs
    expect([dashes, offset, cap]).toEqual(["9 5", "900", "round"])
    expect(group.attrs["class"]?.split(" ")).toContain(`ed-march-${march}`)
    expect(Paint.mark(mark(LINE, { stroke: "line" })).attrs["class"]).not.toContain("ed-march")
  })
})

/**
 * Where SVG puts a point under a transform list. Each function is applied to what the ones after it give, so the
 * last one written is applied first. `rotate(a x y)` turns by a degrees about (x, y), clockwise on a page, where
 * y grows downward.
 */
const transformed = (transform: string | undefined, point: Mark.Point): Mark.Point => {
  const list = transform ?? ""
  const functions = [...list.matchAll(/(rotate|translate|scale)\(([^)]*)\)/g)]
  if (list.replace(/(rotate|translate|scale)\([^)]*\)/g, "").trim() !== "") throw new Error(`a transform this reads no part of: ${list}`)
  return functions.reverse().reduce((at, [, name, given = ""]) => {
    const [a = 0, b = 0, c = 0] = given.trim().split(/[\s,]+/).map(Number)
    if (name === "translate") return { x: at.x + a, y: at.y + b }
    if (name === "scale") return { x: at.x * a, y: at.y * a }
    const radians = (a * Math.PI) / 180
    const dx = at.x - b
    const dy = at.y - c
    return { x: b + dx * Math.cos(radians) - dy * Math.sin(radians), y: c + dx * Math.sin(radians) + dy * Math.cos(radians) }
  }, point)
}

/** A point is where it should be, to as many decimal places as given. */
const close = (found: Mark.Point, x: number, y: number, places = 6): void => {
  expect(found.x).toBeCloseTo(x, places)
  expect(found.y).toBeCloseTo(y, places)
}

const whole = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

describe("a turned or scaled mark", () => {
  /** Where the mark's transform puts a point of its own drawing. */
  const landed = (more: Partial<Mark.Mark>, point: Mark.Point): Mark.Point => transformed(Paint.mark(mark(BOX, more)).attrs["transform"], point)

  it("has no transform when it is neither", () => {
    expect(Object.keys(Paint.mark(mark(BOX)).attrs)).not.toContain("transform")
  })

  it("is turned clockwise about its turn's point", () => {
    const turn = { angle: 90, x: 10, y: 20 }
    close(landed({ turn }, { x: 10, y: 20 }), 10, 20)
    // A quarter turn clockwise takes the point 80 to the right of (10, 20) to 80 below it.
    close(landed({ turn }, { x: 90, y: 20 }), 10, 100)
    // And the point 40 below it to 40 to its left.
    close(landed({ turn }, { x: 10, y: 60 }), -30, 20)
  })

  it("is scaled about its scale's point", () => {
    const scale = { by: 2, x: 50, y: 40 }
    close(landed({ scale }, { x: 50, y: 40 }), 50, 40)
    // (90, 60) is 40 right and 20 down of (50, 40). At twice the size it is 80 right and 40 down.
    close(landed({ scale }, { x: 90, y: 60 }), 130, 80)
  })

  it("is scaled first and turned after", () => {
    // Twice the size about (0, 0) takes (10, 0) to (20, 0), and a quarter turn clockwise about (10, 0) takes that to
    // (10, 10). Turned first, (10, 0) would stay where it is and then be scaled to (20, 0).
    close(landed({ scale: { by: 2, x: 0, y: 0 }, turn: { angle: 90, x: 10, y: 0 } }, { x: 10, y: 0 }), 10, 10)
  })

  it("writes its scale to a ten-thousandth, in no more digits than that", () => {
    // Two thirds to a ten-thousandth is 0.6667, a third 0.3333, and a seventh, 0.142857, is 0.1429.
    const written = (by: number): string | undefined => /scale\(([^)]*)\)/.exec(Paint.mark(mark(BOX, { scale: { by, x: 0, y: 0 } })).attrs["transform"] ?? "")?.[1]
    expect([written(2 / 3), written(1 / 3), written(1 / 7), written(1.5), written(2)]).toEqual(["0.6667", "0.3333", "0.1429", "1.5", "2"])
  })

  it.prop(
    "is drawn where a press on it is looked for: each corner of its shape lands where Mark.place puts it",
    { angle: whole(-360, 360), thousandths: whole(250, 4000), turnX: whole(0, 200), turnY: whole(0, 200), scaleX: whole(0, 200), scaleY: whole(0, 200), isTurned: Schema.Boolean, isScaled: Schema.Boolean },
    ({ angle, thousandths, turnX, turnY, scaleX, scaleY, isTurned, isScaled }) => {
      const moved = mark(BOX, {
        ...(isTurned ? { turn: { angle, x: turnX, y: turnY } } : {}),
        ...(isScaled ? { scale: { by: thousandths / 1000, x: scaleX, y: scaleY } } : {})
      })
      const transform = Paint.mark(moved).attrs["transform"]
      for (const corner of [{ x: 10, y: 20 }, { x: 90, y: 20 }, { x: 10, y: 60 }, { x: 90, y: 60 }]) {
        const pressed = Mark.place(moved, corner)
        close(transformed(transform, corner), pressed.x, pressed.y)
      }
    }
  )
})

/** What an element says: its own text and its children's, in order. */
const said = (element: Paint.Element): string => element.children.map((child) => (isElement(child) ? said(child) : typeof child === "string" ? child : "")).join("")

const line = (text: string, width: number, baseline: number): Mark.TextLine => ({ runs: [{ text }], width, baseline })

/** Two lines of 14 pixel words on 16 pixel lines: 32 pixels tall, with their baselines 12 and 28 pixels down. */
const TWO: Mark.Words = { size: 14, lineHeight: 16, align: "middle", width: 60, height: 32, lines: [line("first", 60, 12), line("second", 50, 28)] }

/** A box 200 wide and 80 tall with its corner at (100, 50), and the same room for words alone. */
const ROOM: Mark.BoxShape = { type: "box", x: 100, y: 50, width: 200, height: 80 }
const ALONE: Mark.Shape = { type: "text", x: 100, y: 50, width: 200, height: 80 }

/** The classes the drawing's CSS sets in the mono face. */
const MONO = [...Paint.css(".x").matchAll(/([^{}]+)\{font-family:[^}]*monospace[^}]*\}/g)].flatMap(([, selectors = ""]) => [...selectors.matchAll(/\.(ed-[a-z-]+)/g)].map(([, name]) => name))

const ANCHORS: ReadonlyArray<readonly [Mark.Align, number]> = [["start", 100], ["middle", 200], ["end", 300]]

describe("a mark's words", () => {
  it("are a text element after the shape, with a tspan to each line", () => {
    const drawn = Paint.mark(mark(ROOM, { words: TWO }))
    expect(within(drawn).map((each) => each.tag)).toEqual(["rect", "text"])
    expect(within(the(drawn, "text")).map((each) => [each.tag, said(each)])).toEqual([["tspan", "first"], ["tspan", "second"]])
  })

  it("are all that is drawn of words alone", () => {
    expect(within(Paint.mark(mark(ALONE, { words: TWO }))).map((each) => each.tag)).toEqual(["text"])
  })

  it("sit in the middle of their box from top to bottom, each line on its own baseline", () => {
    // The words are 32 tall in a box 80 tall, which leaves 24 over them and 24 under. Their top is at 50 + 24 = 74,
    // so the baselines are at 74 + 12 = 86 and 74 + 28 = 102.
    const lines = within(the(Paint.mark(mark(ROOM, { words: TWO })), "text"))
    expect(lines.map((each) => Number(each.attrs["y"]))).toEqual([86, 102])
  })

  it.each(ANCHORS)("aligned to the %s are anchored there, every line", (align, x) => {
    // The box runs from 100 to 300 across, so its middle is at 200.
    const text = the(Paint.mark(mark(ROOM, { words: { ...TWO, align } })), "text")
    expect(text.attrs["text-anchor"]).toBe(align)
    expect(within(text).map((each) => Number(each.attrs["x"]))).toEqual([x, x])
  })

  it("are set at their size, in their weight, and in the mono face where they say so", () => {
    const plain = the(Paint.mark(mark(ROOM, { words: TWO })), "text").attrs
    expect(Number(plain["font-size"])).toBe(14)
    expect(Object.keys(plain).filter((name) => name === "font-weight" || name === "class")).toEqual([])
    const heavy = the(Paint.mark(mark(ROOM, { words: { ...TWO, weight: 600, mono: true } })), "text").attrs
    expect(heavy["font-weight"]).toBe("600")
    expect(MONO).toContain(heavy["class"])
    // Words are measured at any weight from 400 to 600, and are set at the weight they were measured at.
    expect(the(Paint.mark(mark(ROOM, { words: { ...TWO, weight: 500 } })), "text").attrs["font-weight"]).toBe("500")
  })

  it("write a line of plain words as the line's own text", () => {
    const [first] = within(the(Paint.mark(mark(ROOM, { words: TWO })), "text"))
    expect(first?.children).toEqual(["first"])
  })

  it("write a line of several runs as a tspan to each, bold, italic, code or struck as the run says", () => {
    const runs: ReadonlyArray<Mark.Run> = [{ text: "plain " }, { text: "bold", bold: true }, { text: " italic", italic: true }, { text: "code", code: true }, { text: "struck", strike: true }]
    const mixed: Mark.Words = { ...TWO, height: 16, lines: [{ runs, width: 60, baseline: 12 }] }
    const [only] = within(the(Paint.mark(mark(ROOM, { words: mixed })), "text"))
    const drawn = within(only ?? { tag: "none", attrs: {}, children: [] })
    expect(drawn.map(said)).toEqual(["plain ", "bold", " italic", "code", "struck"])
    // 600 is the weight the library measures bold words at.
    expect(drawn.map((each) => each.attrs)).toMatchObject([{}, { "font-weight": "600" }, { "font-style": "italic" }, {}, { "text-decoration": "line-through" }])
    expect(drawn.map((each) => Object.keys(each.attrs).length)).toEqual([0, 1, 1, 1, 1])
    expect(MONO).toContain(drawn[3]?.attrs["class"])
  })

  it("keep the style of a line that is one styled run", () => {
    const bold: Mark.Words = { ...TWO, height: 16, lines: [{ runs: [{ text: "bold", bold: true }], width: 30, baseline: 12 }] }
    const [only] = within(the(Paint.mark(mark(ROOM, { words: bold })), "text"))
    expect(within(only ?? { tag: "none", attrs: {}, children: [] }).map((each) => [said(each), each.attrs])).toEqual([["bold", { "font-weight": "600" }]])
  })

  it("take the mark's ink, or the fill of words alone, or the foreground", () => {
    const inkOf = (shape: Mark.Shape, more: Partial<Mark.Mark>, options: Paint.Options = {}): string | undefined => the(Paint.mark(mark(shape, { words: TWO, ...more }), options), "text").attrs["fill"]
    expect(inkOf(ROOM, { fill: "accent", ink: "on-accent" })).toBe(Paint.tone("on-accent"))
    expect(inkOf(ALONE, { fill: "muted", ink: "accent" })).toBe(Paint.tone("accent"))
    // A box's fill is what its words are read against, so words in it would not show.
    expect(inkOf(ROOM, { fill: "accent" })).toBe(Paint.tone("fg"))
    expect(inkOf(ALONE, { fill: "muted" })).toBe(Paint.tone("muted"))
    expect(inkOf(ALONE, { fill: "none" })).toBe(Paint.tone("fg"))
    expect(inkOf(ALONE, {})).toBe(Paint.tone("fg"))
    expect(inkOf(ROOM, {}, { resolve: "dark" })).toBe(Paint.tone("fg", "dark"))
  })

  it("are left to the page's card where the board asks, for a mark that has a card and for no other", () => {
    const tags = (more: Partial<Mark.Mark>, options: Paint.Options): ReadonlyArray<string> => within(Paint.mark(mark(ROOM, { words: TWO, ...more }), options)).map((each) => each.tag)
    expect(tags({ card: true }, { cards: true })).toEqual(["rect"])
    expect(tags({ card: true }, {})).toEqual(["rect", "text"])
    expect(tags({}, { cards: true })).toEqual(["rect", "text"])
  })
})

const PERSON = "M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm-9 10a9 9 0 0 1 18 0z"
const MARKUP = '<circle cx="12" cy="12" r="10" fill="currentColor"/>'

/** Room for one line of words: 200 wide and 20 tall, with its corner at (100, 40). */
const STRIP: Mark.Shape = { type: "text", x: 100, y: 40, width: 200, height: 20 }

/**
 * One line of 16 pixel words, 60 wide and 20 tall. `Picture.words` sets a line's baseline so that the line's middle
 * is 0.35 of the words' size above it: here 10 + 5.6 = 15.6 down. In STRIP the line's middle is then at 40 + 10 = 50.
 */
const lineOf = (runs: ReadonlyArray<Mark.Run>, align: Mark.Align = "start"): Mark.Words => ({ size: 16, lineHeight: 20, align, width: 60, height: 20, lines: [{ runs, width: 60, baseline: 15.6 }] })

/** Where a path drawn in a box of its own, `width` by `height`, lands: the box's two corners. */
const fitted = (path: Paint.Element, width: number, height: number): readonly [Mark.Point, Mark.Point] => [
  transformed(path.attrs["transform"], { x: 0, y: 0 }),
  transformed(path.attrs["transform"], { x: width, y: height })
]

/** A tree view's icon, which it draws alone, as words that fill a square, from what the page's resolver gives. */
const iconOf = (icons: NonNullable<Type.Drawing["icons"]>): Mark.Mark => {
  const drawn = Drawer.fromOptions({ icons }).draw(Figure.make(TreeView.type), TreeView.make({ entries: [{ name: "people", icon: "fa:fa-user" }] }))
  const icon = drawn.marks.find((each) => each.role === "icon")
  if (icon === undefined) throw new Error("the tree view drew no icon")
  return icon
}

describe("an icon or a formula in a line of words", () => {
  it("is drawn over the whole of its square when it is an icon alone", () => {
    // A tree view lays its icon out to fill a square, and an icon's own box is 24 by 24.
    const person = iconOf(() => ({ path: PERSON }))
    const square = Mark.shapeBox(person.shape)
    expect(square.width).toBe(square.height)
    const path = the(Paint.mark(person), "path")
    expect(path.attrs["d"]).toBe(PERSON)
    const [from, to] = fitted(path, 24, 24)
    close(from, square.x, square.y, 1)
    close(to, square.x + square.width, square.y + square.height, 1)
    const svg = the(Paint.mark(iconOf(() => ({ svg: MARKUP }))), "svg")
    expect(numbers(svg, "x", "y", "width", "height")).toEqual([square.x, square.y, square.width, square.height])
    expect(svg.attrs["viewBox"]).toBe("0 0 24 24")
  })

  it.each(ANCHORS)("is drawn where its line starts, for words aligned to the %s, and in the middle of the line from top to bottom", (align, anchor) => {
    const words = Picture.words("fa:fa-user Alice", { size: 16, align, icons: () => ({ path: PERSON }) })
    const [only] = words.lines
    const icon = only?.runs[0]?.inline
    if (only === undefined || icon === undefined) throw new Error("the label laid out no icon")
    // A line starts at its anchor, ends at it, or has it at its middle. The anchors are those of a box from 100 to 300.
    const left = align === "start" ? anchor : align === "end" ? anchor - only.width : anchor - only.width / 2
    const path = the(Paint.mark(mark({ type: "text", x: 100, y: 40, width: 200, height: words.height }, { words })), "path")
    const [from, to] = fitted(path, 24, 24)
    // A square icon is as large as the smaller side of its room, in the middle of the room across. The words are
    // one line, so the line's middle is the middle of the words' box.
    const side = Math.min(icon.width, icon.height)
    close({ x: to.x - from.x, y: to.y - from.y }, side, side, 1)
    close({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, left + icon.x + icon.width / 2, 40 + words.height / 2, 1)
  })

  it("is fitted whole into its room and centred there, whatever the shape of its own box", () => {
    const pathIn = (viewBox: readonly [number, number]): Paint.Element => the(Paint.mark(mark(STRIP, { words: lineOf([{ text: "icon", inline: { x: 0, width: 20, height: 20, path: PERSON, viewBox } }]) })), "path")
    // The room is 20 by 20 at (100, 40). A box twice as wide as tall is drawn 20 by 10, with 5 over it and 5 under.
    const [wideFrom, wideTo] = fitted(pathIn([48, 24]), 48, 24)
    close(wideFrom, 100, 45, 1)
    close(wideTo, 120, 55, 1)
    // A box twice as tall as wide is drawn 10 by 20, with 5 each side.
    const [tallFrom, tallTo] = fitted(pathIn([24, 48]), 24, 48)
    close(tallFrom, 105, 40, 1)
    close(tallTo, 115, 60, 1)
  })

  it("is filled in the words' tone, or outlined in it for a line icon", () => {
    const pathOf = (inline: Partial<Mark.Inline>): Readonly<Record<string, string>> => the(Paint.mark(mark(STRIP, { ink: "accent", words: lineOf([{ text: "icon", inline: { x: 0, width: 20, height: 20, path: PERSON, ...inline } }]) })), "path").attrs
    const filled = pathOf({})
    expect(filled["fill"]).toBe(Paint.tone("accent"))
    expect(Object.keys(filled).filter((name) => name.startsWith("stroke"))).toEqual([])
    const outlined = pathOf({ stroked: true })
    expect(outlined["fill"]).toBe("none")
    expect(outlined["stroke"]).toBe(Paint.tone("accent"))
  })

  it.each(ANCHORS)("has the words after it start where it ends, in a line aligned to the %s, and the words after those run on", (align, anchor) => {
    const icon: Mark.Inline = { x: 24, width: 20, height: 16, path: PERSON }
    const words = lineOf([{ text: "Hi " }, { text: "fa:fa-user", inline: icon }, { text: " there " }, { text: "now", bold: true }], align)
    const [only] = within(the(Paint.mark(mark(STRIP, { words })), "text"))
    if (only === undefined) throw new Error("no line")
    // The line is 60 wide, and STRIP's baseline is at 40 + 15.6. Each piece is set from the line's left, so that is
    // where the line is anchored whatever the alignment.
    const left = align === "start" ? anchor : align === "end" ? anchor - 60 : anchor - 30
    expect(numbers(only, "x", "y")).toEqual([left, 55.6])
    expect(only.attrs["text-anchor"]).toBe("start")
    const pieces = within(only)
    expect(pieces.map(said)).toEqual(["Hi ", " there ", "now"])
    // The icon starts 24 along the line and is 20 wide, so the words after it start 44 along.
    expect(pieces.map((each) => each.attrs["x"])).toEqual([String(left), String(left + 44), undefined])
    expect(pieces[2]?.attrs["font-weight"]).toBe("600")
  })

  it("keeps the space between it and the words beside it, in a file and on a page", () => {
    const [only] = within(the(Paint.mark(mark(STRIP, { words: lineOf([{ text: "fa:fa-user", inline: { x: 0, width: 20, height: 16, path: PERSON } }, { text: " Alice" }]) })), "text"))
    // SVG drops the spaces at the start of a run of text unless it is told to keep them: xml:space tells a file's
    // reader, and white-space a page, which reads no xml:space written as a plain attribute.
    expect(only?.attrs["xml:space"]).toBe("preserve")
    expect(only?.attrs["style"]).toBe("white-space:pre")
  })

  it("is a resolver's markup in a box of its size where it stands in its line, in the words' tone", () => {
    const formula = (more: Partial<Mark.Inline>): Paint.Element => the(Paint.mark(mark(STRIP, { ink: "accent", words: lineOf([{ text: "x^2", inline: { x: 10, width: 40, height: 12, svg: MARKUP, ...more } }]) })), "svg")
    const svg = formula({})
    // The formula starts 10 along the line. The line's middle is at 50, so a formula 12 tall runs from 44 to 56.
    expect(numbers(svg, "x", "y", "width", "height")).toEqual([110, 44, 40, 12])
    // It is drawn in pixels unless it names a box of its own.
    expect(Object.keys(svg.attrs)).not.toContain("viewBox")
    expect(formula({ viewBox: [30, 9] }).attrs["viewBox"]).toBe("0 0 30 9")
    // currentColor in the markup is the words' tone.
    expect(svg.attrs["color"]).toBe(Paint.tone("accent"))
    const [group] = within(svg)
    expect(within(svg)).toHaveLength(1)
    expect(group?.attrs["class"]).toBe("ed-trusted")
    expect(group?.children).toEqual([{ tag: "#trusted", markup: MARKUP }])
  })

  it("is drawn after its line's text, in one group with it", () => {
    const drawn = Paint.mark(mark(STRIP, { words: lineOf([{ text: "fa:fa-user", inline: { x: 0, width: 20, height: 16, path: PERSON } }, { text: " and " }, { text: "x", inline: { x: 40, width: 20, height: 16, svg: MARKUP } }]) }))
    const [group] = within(drawn)
    expect(within(drawn)).toHaveLength(1)
    expect(within(group ?? drawn).map((each) => each.tag)).toEqual(["text", "path", "svg"])
  })
})

/** An element's classes, one to a word. */
const classesOf = (element: Paint.Element): ReadonlyArray<string> => (element.attrs["class"] ?? "").split(" ")

/** A style attribute's declarations. */
const declared = (element: Paint.Element): ReadonlyArray<string> => (element.attrs["style"] ?? "").split(";").filter((each) => each !== "")

/** The elements from a tree's root down to one of its elements. */
const down = (root: Paint.Element, to: Paint.Element): ReadonlyArray<Paint.Element> =>
  root === to
    ? [root]
    : within(root).flatMap((child) => {
      const below = down(child, to)
      return below.length === 0 ? [] : [root, ...below]
    })

/** A style attribute's declarations by property. */
const styleOf = (element: Paint.Element): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(declared(element).map((each) => [each.slice(0, each.indexOf(":")), each.slice(each.indexOf(":") + 1)]))

/**
 * What CSS gives an element for a property that inherits, such as fill or font-weight: its own style's value, else
 * its own attribute's, else what its parent has.
 */
const inherited = (root: Paint.Element, element: Paint.Element, property: string): string | undefined =>
  down(root, element).reduce<string | undefined>((from, each) => styleOf(each)[property] ?? each.attrs[property] ?? from, undefined)

/**
 * How much of an element shows. Opacity is not handed down as a colour is: a group with one fades all that is in
 * it, so what shows of an element is what its own opacity leaves of it, times what each group around it leaves.
 */
const showing = (root: Paint.Element, element: Paint.Element): number =>
  down(root, element).reduce((left, each) => left * Number(styleOf(each)["opacity"] ?? each.attrs["opacity"] ?? 1), 1)

describe("what a mark carries", () => {
  it("is a group named for the mark: its role, its kind, that it can be pressed, and its id", () => {
    const plain = Paint.mark(mark(BOX))
    expect(plain.tag).toBe("g")
    expect(classesOf(plain)).toEqual(["ed-m", "ed-node"])
    expect(plain.attrs["data-mark"]).toBe("a")
    expect(classesOf(Paint.mark(mark(BOX, { kind: "charged", press: true })))).toEqual(["ed-m", "ed-node", "ed-kind-charged", "ed-pressable"])
  })

  it("puts the page's prefix before its id, so two drawings on a page share none", () => {
    expect(Paint.mark(mark(BOX), { idPrefix: "fig2-" }).attrs["data-mark"]).toBe("fig2-a")
  })

  it("writes a role and a kind as one class each, whatever is in them", () => {
    // A role with a space in it would add a class of its own, such as the one that marks a part pinned.
    const drawn = Paint.mark(mark(BOX, { role: "node ed-pinned", kind: 'x" onload="alert(1)' }))
    const classes = classesOf(drawn)
    expect(classes).toHaveLength(3)
    expect(classes[0]).toBe("ed-m")
    expect(classes[1]).toMatch(/^ed-node[A-Za-z0-9_-]*$/)
    expect(classes[2]).toMatch(/^ed-kind-x[A-Za-z0-9_-]*$/)
  })

  it("says its title first, as SVG reads a tooltip", () => {
    const [first] = within(Paint.mark(mark(BOX, { title: "Paid by wire" })))
    expect([first?.tag, first === undefined ? "" : said(first)]).toEqual(["title", "Paid by wire"])
    expect(within(Paint.mark(mark(BOX))).map((each) => each.tag)).toEqual(["rect"])
  })

  it("fades as a whole, its shape, its line and its words together", () => {
    const faded = Paint.mark(mark(BOX, { opacity: 0.5, stroke: "line", words: TWO }))
    expect(faded.attrs["opacity"]).toBe("0.5")
    expect(every(faded).flatMap((each) => Object.keys(each.attrs)).filter((name) => name.endsWith("opacity"))).toEqual(["opacity"])
    expect(Object.keys(Paint.mark(mark(BOX)).attrs)).not.toContain("opacity")
  })

  it("writes how far it is faded to a thousandth, in no more digits than that", () => {
    // A third to a thousandth is 0.333, two thirds 0.667, and a seventh, 0.142857, is 0.143.
    const written = (opacity: number): string | undefined => Paint.mark(mark(BOX, { opacity })).attrs["opacity"]
    expect([written(1 / 3), written(2 / 3), written(1 / 7), written(0.5), written(1)]).toEqual(["0.333", "0.667", "0.143", "0.5", "1"])
  })

  it("is inside its link, which opens no way back to the page", () => {
    const linked = Paint.mark(mark(BOX, { link: { href: "https://example.com/case" } }))
    expect(linked.tag).toBe("a")
    expect(linked.attrs["href"]).toBe("https://example.com/case")
    // A page opened from a link can reach the page that opened it unless the link says noopener.
    expect((linked.attrs["rel"] ?? "").split(" ")).toContain("noopener")
    expect(Object.keys(linked.attrs)).not.toContain("target")
    expect(within(linked).map((each) => [each.tag, each.attrs["data-mark"]])).toEqual([["g", "a"]])
    expect(Paint.mark(mark(BOX, { link: { href: "/cases", target: "_blank" } })).attrs["target"]).toBe("_blank")
  })

  it.each(["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "//evil.example/x"])("has no link to %s", (href) => {
    const drawn = Paint.mark(mark(BOX, { link: { href } }))
    expect(every(drawn).map((each) => each.tag)).toEqual(["g", "rect"])
    expect(every(drawn).flatMap((each) => Object.keys(each.attrs))).not.toContain("href")
  })

  it("draws its picture over its box, after its shape and before its words", () => {
    const pictured = (image: Mark.Image): Paint.Element => Paint.mark(mark(BOX, { fill: "bg", words: TWO, image }))
    const drawn = pictured({ href: "https://example.com/a.png" })
    expect(within(drawn).map((each) => each.tag)).toEqual(["rect", "image", "text"])
    const image = the(drawn, "image")
    expect(image.attrs["href"]).toBe("https://example.com/a.png")
    expect(numbers(image, "x", "y", "width", "height")).toEqual([10, 20, 80, 40])
    // SVG keeps a picture's own shape in the middle of its box with "xMidYMid meet", and stretches it to the box with "none".
    expect(image.attrs["preserveAspectRatio"]).toBe("xMidYMid meet")
    expect(the(pictured({ href: "a.png", fit: "contain" }), "image").attrs["preserveAspectRatio"]).toBe("xMidYMid meet")
    expect(the(pictured({ href: "a.png", fit: "fill" }), "image").attrs["preserveAspectRatio"]).toBe("none")
  })

  it.each([
    ["https://example.com/a.png", true],
    ["pictures/a.png", true],
    ["data:image/png;base64,AAAA", true],
    // A link may go to an http address or a mailto one. A picture is loaded as the page is read, so it may not.
    ["http://example.com/a.png", false],
    ["mailto:someone@example.com", false],
    ["javascript:alert(1)", false]
  ])("draws a picture from %s: %s", (href, isDrawn) => {
    const tags = within(Paint.mark(mark(BOX, { image: { href } }))).map((each) => each.tag)
    expect(tags).toEqual(isDrawn ? ["rect", "image"] : ["rect"])
  })

  it("puts a style on the shape itself, kept to what paints", () => {
    // A shape's own fill would win over a style its group has, so the shape has the style.
    const styled = Paint.mark(mark(BOX, { fill: "bg", words: TWO, style: { fill: "#f9f", "stroke-width": "4px", position: "fixed", background: "url(https://evil.example/x.png)" } }))
    expect(declared(the(styled, "rect"))).toEqual(["fill:#f9f", "stroke-width:4px"])
    expect(declared(the(styled, "text"))).toEqual([])
  })

  it("gives its words a style's weight through its group, and leaves them their own ink", () => {
    const styled = Paint.mark(mark(ROOM, { fill: "bg", words: TWO, style: { fill: "#f9f", "font-weight": "bold" } }))
    expect(inherited(styled, the(styled, "text"), "font-weight")).toBe("bold")
    // The fill is the shape's. The words keep the tone they are read in.
    expect(inherited(styled, the(styled, "rect"), "fill")).toBe("#f9f")
    expect(inherited(styled, the(styled, "text"), "fill")).toBe(Paint.tone("fg"))
  })

  it("fades once by a style's opacity, its shape and its words alike", () => {
    const styled = Paint.mark(mark(ROOM, { fill: "bg", words: TWO, style: { opacity: "0.5", fill: "#f9f" } }))
    expect(showing(styled, the(styled, "rect"))).toBe(0.5)
    expect(showing(styled, the(styled, "text"))).toBe(0.5)
    // The rest of the style is still on the shape, where it wins over the shape's own fill.
    expect(inherited(styled, the(styled, "rect"), "fill")).toBe("#f9f")
    const alone = Paint.mark(mark(ALONE, { words: TWO, style: { opacity: "0.5", fill: "#f9f" } }))
    expect(showing(alone, the(alone, "text"))).toBe(0.5)
    expect(inherited(alone, the(alone, "text"), "fill")).toBe("#f9f")
  })

  it("fades by its own opacity and its style's together, as a look fading a styled mark leaves it, a style's held to 1 as CSS holds it", () => {
    const shows = (opacity: number | undefined, styled: string): number => {
      const drawn = Paint.mark(mark(BOX, { ...(opacity === undefined ? {} : { opacity }), style: { opacity: styled } }))
      return showing(drawn, the(drawn, "rect"))
    }
    expect([shows(0.2, "0.5"), shows(undefined, "0.5"), shows(0.2, "2"), shows(undefined, "2")]).toEqual([0.1, 0.5, 0.2, 1])
  })

  it("puts a style on words alone, which have no shape to take it", () => {
    const styled = Paint.mark(mark(ALONE, { words: TWO, style: { fill: "#f9f" } }))
    expect(declared(the(styled, "text"))).toEqual(["fill:#f9f"])
  })

  it("has no style where the mark's style holds nothing that paints", () => {
    const styled = Paint.mark(mark(BOX, { words: TWO, style: { position: "fixed", behavior: "url(x.htc)" } }))
    expect(every(styled).flatMap((each) => Object.keys(each.attrs))).not.toContain("style")
  })

  it("draws every mark of a picture in order, each with the options given", () => {
    const picture: Mark.Picture = { title: "Two", width: 100, height: 100, marks: [mark(BOX, { id: "under", fill: "bg" }), mark(ELLIPSE, { id: "over", fill: "bg" })] }
    const drawn = Paint.marks(picture, { idPrefix: "fig2-", resolve: "dark" })
    expect(drawn.map((each) => each.attrs["data-mark"])).toEqual(["fig2-under", "fig2-over"])
    expect(drawn.map((each) => shapeOf(each).attrs["fill"])).toEqual([Paint.tone("bg", "dark"), Paint.tone("bg", "dark")])
  })
})

/**
 * What a colour written with var() comes to, given the custom properties in force: the property's value where it
 * is set, else the fallback written after it, read the same way.
 */
const cascaded = (value: string, inForce: Readonly<Record<string, string | undefined>>): string => {
  const read = /^var\((--[A-Za-z0-9-]+)(?:,(.*))?\)$/.exec(value)
  if (read === null) return value
  const [, name = "", fallback] = read
  return cascaded(inForce[name] ?? fallback ?? "nothing", inForce)
}

/** The custom properties a stylesheet sets on a scope: whatever the reader's system, and those it adds in a dark one. */
const sheet = (css: string, scope: string): Readonly<{ always: Readonly<Record<string, string>>; dark: Readonly<Record<string, string>> }> => {
  const rule = `${scope.replace(".", "\\.")}\\{([^}]*)\\}`
  const set = (text: string): Readonly<Record<string, string>> =>
    Object.fromEntries(
      [...text.matchAll(new RegExp(rule, "g"))].flatMap(([, block = ""]) => block.split(";").filter((each) => each.startsWith("--")).map((each) => [each.slice(0, each.indexOf(":")), each.slice(each.indexOf(":") + 1)]))
    )
  const [media = ""] = new RegExp(`@media \\(prefers-color-scheme:dark\\)\\{${rule}\\}`).exec(css) ?? []
  return { always: set(css.replace(media, "")), dark: set(media) }
}

const NAMES = Object.keys(Paint.TONES)
const LIGHT: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(Paint.TONES).map(([name, [light]]) => [name, light]))
const DARK: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(Paint.TONES).map(([name, [, dark]]) => [name, dark]))
const THEMES: ReadonlyArray<readonly ["light" | "dark", Readonly<Record<string, string>>]> = [["light", LIGHT], ["dark", DARK]]

/** How light a colour written as #rrggbb is, from 0 for black to 255 for white. */
const lightness = (hex: string | undefined): number => {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => Number.parseInt((hex ?? "").slice(at, at + 2), 16))
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

describe("a tone", () => {
  it("is none or currentColor as written, which are no tone's name", () => {
    const ways: ReadonlyArray<Paint.Resolve> = [undefined, "light", "dark"]
    for (const resolve of ways) expect([Paint.tone("none", resolve), Paint.tone("currentColor", resolve)]).toEqual(["none", "currentColor"])
  })

  it("has a light colour and a dark one: the foreground is darker than the page in light, and lighter than it in dark", () => {
    expect(lightness(LIGHT["fg"])).toBeLessThan(lightness(LIGHT["bg"]) - 128)
    expect(lightness(DARK["fg"])).toBeGreaterThan(lightness(DARK["bg"]) + 128)
  })

  it.each(THEMES)("written for a rasterizer is its %s colour itself", (theme, colours) => {
    for (const name of NAMES) expect(Paint.tone(name, theme), name).toBe(colours[name])
  })

  it("of no known name is still painted for a rasterizer, which reads no variable", () => {
    for (const [theme] of THEMES) {
      expect(Paint.tone("brand", theme)).not.toContain("var(")
      expect(Paint.tone("brand", theme)).not.toBe("none")
    }
  })

  it("written as a variable is the page's own colour for it, else the theme's, else its light colour", () => {
    for (const name of NAMES) {
      const written = Paint.tone(name)
      expect(cascaded(written, {}), name).toBe(LIGHT[name])
      expect(cascaded(written, { [`--ed0-${name}`]: "#010203" }), name).toBe("#010203")
      expect(cascaded(written, { [`--ed0-${name}`]: "#010203", [`--ed-${name}`]: "#0a0b0c" }), name).toBe("#0a0b0c")
    }
  })

  it("of no known name is the page's variable for it, and nothing where the page sets none", () => {
    expect(cascaded(Paint.tone("brand"), { "--ed-brand": "#0a0b0c" })).toBe("#0a0b0c")
    expect(cascaded(Paint.tone("brand"), { "--ed0-brand": "#010203" })).toBe("nothing")
  })
})

describe("the drawing's CSS", () => {
  it("gives every tone its light colour, and its dark one where the reader's system is dark", () => {
    const { always, dark } = sheet(Paint.css(".fig"), ".fig")
    for (const name of NAMES) {
      expect(cascaded(Paint.tone(name), always), name).toBe(LIGHT[name])
      expect(cascaded(Paint.tone(name), { ...always, ...dark }), name).toBe(DARK[name])
    }
  })

  it.each(THEMES)("gives every tone its %s colour whatever the reader's system, where the page says which", (theme, colours) => {
    const { always, dark } = sheet(Paint.css(".fig", theme), ".fig")
    expect(dark).toEqual({})
    for (const name of NAMES) expect(cascaded(Paint.tone(name), always), name).toBe(colours[name])
  })

  it("leaves a page's own colour for a tone in force", () => {
    const { always, dark } = sheet(Paint.css(".fig"), ".fig")
    // The page sets --ed-accent on a parent. A rule of the drawing's own that set it too would come first.
    expect(Object.keys({ ...always, ...dark }).filter((name) => !name.startsWith("--ed0-"))).toEqual([])
    expect(cascaded(Paint.tone("accent"), { ...always, ...dark, "--ed-accent": "#0a0b0c" })).toBe("#0a0b0c")
  })

  it("sets the words in the page's font where it names one, and code and mono words in its mono font", () => {
    const css = Paint.css(".fig")
    const [, words = ""] = /^[^@]*\.fig\{font-family:([^}]*)\}/.exec(css) ?? []
    expect(cascaded(words, { "--ed-font": "Inter" })).toBe("Inter")
    expect(cascaded(words, {})).toMatch(/sans-serif$/)
    const [, selectors = "", mono = ""] = /\}([^{}]*\.ed-code[^{}]*)\{font-family:([^}]*)\}/.exec(css) ?? []
    expect(selectors.split(",").sort()).toEqual([".fig .ed-code", ".fig .ed-mono"])
    expect(cascaded(mono, { "--ed-font-mono": "Menlo" })).toBe("Menlo")
    expect(cascaded(mono, {})).toMatch(/monospace$/)
  })

  it("sets fonts and no variable for a drawing written with its colours", () => {
    const css = Paint.css(".fig", "resolved")
    expect(css).not.toContain("--ed")
    expect(css).not.toContain("var(")
    expect(css).toMatch(/^\.fig\{font-family:[^}]*sans-serif\}/)
    expect(css).toMatch(/\.fig \.ed-code\{font-family:[^}]*monospace\}$/)
  })
})

describe("a chart's series", () => {
  it("are the twelve series tones in turn, counted from nought, and then round again", () => {
    const first = Array.from({ length: 12 }, (_, index) => Paint.series(index))
    expect(first).toEqual(["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "series-8", "series-9", "series-10", "series-11", "series-12"])
    for (const name of first) expect(NAMES).toContain(name)
    expect([Paint.series(12), Paint.series(13), Paint.series(35)]).toEqual(["series-1", "series-2", "series-12"])
  })

  it("name a tone for any whole number, the same one twelve further on", () => {
    for (let index = -30; index <= 30; index++) {
      expect(NAMES, String(index)).toContain(Paint.series(index))
      expect(Paint.series(index + 12), String(index)).toBe(Paint.series(index))
    }
  })
})

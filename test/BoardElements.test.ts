/**
 * The board's elements as the core describes them, with no framework: the figure, its plane and its live region,
 * each mark as Paint draws it with what makes it a control, the page's cards where they go, and each handler named
 * by the core event it sends. The presenter writes the description as Effect UI's elements and adds nothing, so what
 * is held here holds it too, as test/BoardView.test.ts in effect-diagram/ui reads them.
 */
import { describe, expect, it } from "@effect/vitest"
import { Option } from "effect"
import { Mark, Picture } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Drag } from "effect-diagram/drag"
import { Kanban } from "effect-diagram/types"

/** The page's own card is a string here, so it reads as what the page drew. */
type Element = Board.Element<string>

const isElement = (child: Board.Child<string>): child is Element => typeof child !== "string" && !Board.isOwn(child)

/** Every element of a tree, the root first. */
const every = (element: Element): ReadonlyArray<Element> => [element, ...element.children.filter(isElement).flatMap(every)]

/** The elements whose class has the names given. */
const classed = (root: Element, ...names: ReadonlyArray<string>): ReadonlyArray<Element> =>
  every(root).filter((each) => names.every((name) => (each.attrs["class"] ?? "").split(" ").includes(name)))

/** The one element the class names, or the one mark's group by its `data-mark`. */
const one = (found: ReadonlyArray<Element>): Element => {
  const [first] = found
  if (first === undefined || found.length > 1) throw new Error(`${found.length} elements where one was looked for`)
  return first
}

const groupOf = (root: Element, id: string): Element => one(every(root).filter((each) => each.tag === "g" && each.attrs["data-mark"] === id))

/** An element's tag and its classes, as a selector writes them. */
const named = (child: Board.Child<string>): string =>
  typeof child === "string" ? child : Board.isOwn(child) ? `own ${child.own}` : [child.tag, ...(child.attrs["class"] ?? "").split(" ").filter((name) => name !== "")].join(".")

/** A board's elements, with the page's card a string where it gives one. */
const elementsOf = <S>(model: Board.Model, board: Board.Of<S>, options: Board.ElementOptions<S, string> = {}): Element => Board.elements(model, board, options)

const NONE: Board.Modifiers = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }

const PICTURE: Board.Draws<Mark.Picture> = { draw: (picture) => picture }

const box = (id: string, x: number, more: Partial<Mark.Mark> = {}): Mark.Mark => ({
  id,
  role: "node",
  of: ["nodes", id],
  press: true,
  name: id.toUpperCase(),
  shape: { type: "box", x, y: 10, width: 60, height: 40 },
  ...more
})

const BOXES: Mark.Picture = { title: "Boxes", width: 200, height: 60, marks: [box("a", 10), box("b", 100)] }

const MEASURED = (width: number): Board.Event => ({ _tag: "Measured", width, sizes: {} })

/** A board after these events. */
const after = <S>(board: Board.Of<S>, events: ReadonlyArray<Board.Event>): Board.Model =>
  events.reduce((model, event) => Board.update(model, event, board)[0], Board.init({ id: "board" }))

describe("a live board's elements", () => {
  const board: Board.Of<Mark.Picture> = { type: PICTURE, state: BOXES, allow: [Board.pin] }

  it("are a figure named by its title, its ground, its plane in a box that scrolls across, and a live region", () => {
    const figure = elementsOf(after(board, [MEASURED(480)]), board, { className: "page" })
    expect([figure.tag, figure.attrs, figure.style]).toEqual(["figure", { id: "board", class: "ed-board ed-figure page", "aria-label": "Boxes" }, { position: "relative", contain: "inline-size" }])
    expect(figure.children.map(named)).toEqual(["div.ed-ground", "div.ed-wide", "div.ed-said"])
    const [ground, wide, said] = figure.children.filter(isElement)
    // The empty ground under the marks lets the pin go, and so does the plane's own.
    expect(ground?.on).toEqual({ PressedGround: { _tag: "PressedGround" } })
    expect(said).toEqual({ tag: "div", attrs: { class: "ed-said", "aria-live": "polite" }, children: [""] })
    const plane = one(classed(figure, "ed-plane"))
    expect(wide?.children).toEqual([plane])
    expect(plane.style).toEqual({ position: "relative", width: "200px", height: "60px", "margin-inline": "auto" })
    expect(plane.children.map(named)).toEqual(["div.ed-ground", "svg.ed-marks"])
    expect(one(classed(plane, "ed-marks")).attrs).toEqual({ class: "ed-marks", width: "200", height: "60", viewBox: "0 0 200 60" })
  })

  it("make each mark a reader can press a control: a button named for its part, one Tab stop, its keys and press, and a mouse over it", () => {
    const figure = elementsOf(after(board, [MEASURED(480)]), board)
    const [a, b] = [groupOf(figure, "a"), groupOf(figure, "b")]
    expect([a.key, a.attrs, a.style]).toEqual([
      "a",
      { class: "ed-m ed-node ed-pressable", "data-mark": "a", role: "button", tabindex: "0", "aria-pressed": "false", "aria-label": "A" },
      { "pointer-events": "all", cursor: "pointer" }
    ])
    // The cursor is the board's one Tab stop: the first control in reading order until a key moves it.
    expect(b.attrs["tabindex"]).toBe("-1")
    expect(a.children.map(named)).toEqual(["rect"])
    expect(a.on?.Pressed).toEqual({ _tag: "Pressed", id: "a" })
    // A key gives its event where the board takes it, and nothing where the browser keeps it: a key the board has no
    // use for, and any key with Alt, Control or Command.
    expect(a.on?.Key?.("ArrowRight", NONE)).toEqual({ _tag: "Key", key: "ArrowRight", id: Option.some("a"), shift: false })
    expect([a.on?.Key?.("q", NONE), a.on?.Key?.("Tab", NONE), a.on?.Key?.("ArrowRight", { ...NONE, metaKey: true }), a.on?.Key?.("Enter", { ...NONE, ctrlKey: true })]).toEqual([undefined, undefined, undefined, undefined])
    // A mouse coming over the part and leaving it; a touch sends neither, and a mouse already over it sends nothing more.
    expect([a.on?.Hovered?.("mouse", true), a.on?.Hovered?.("mouse", false), a.on?.Hovered?.("touch", true), a.on?.Hovered?.("pen", false)]).toEqual([
      { _tag: "Hovered", id: Option.some("a") },
      { _tag: "Hovered", id: Option.none() },
      undefined,
      undefined
    ])
    expect(groupOf(elementsOf(after(board, [MEASURED(480), { _tag: "Hovered", id: Option.some("a") }]), board), "a").on?.Hovered?.("mouse", true)).toBeUndefined()
  })

  it("show the pin: the part pressed, tinted with what it draws, the rest faded as the one look fades it, and the live region saying so", () => {
    const figure = elementsOf(after(board, [MEASURED(480), { _tag: "Pressed", id: "a" }]), board)
    const [a, b] = [groupOf(figure, "a"), groupOf(figure, "b")]
    expect([a.attrs["aria-pressed"], a.attrs["class"], a.attrs["tabindex"]]).toEqual(["true", "ed-m ed-node ed-pressable ed-pinned ed-focused", "0"])
    expect([b.attrs["aria-pressed"], b.attrs["class"], b.attrs["opacity"]]).toEqual(["false", "ed-m ed-node ed-pressable ed-far", "0.2"])
    expect(one(classed(figure, "ed-said")).children).toEqual(["A, pinned."])
  })

  it("give a control the style its mark gives its group, with the control's own declarations over it, as a still draws the mark", () => {
    // A mark's style can't set what a control sets: the allow-list passes no cursor, so the control's is drawn.
    const styled = box("a", 10, { style: { opacity: "0.5", "font-style": "italic", cursor: "help" } })
    const line: Mark.Mark = { id: "edge:a>b", role: "line", of: ["edges", 0], press: true, stroke: "line", style: { stroke: "blue" }, shape: { type: "path", segments: [["M", 70, 30], ["L", 100, 30]] } }
    const picture: Mark.Picture = { ...BOXES, marks: [styled, box("b", 100), line] }
    const live: Board.Of<Mark.Picture> = { ...board, state: picture }
    const still: Board.Of<Mark.Picture> = { type: PICTURE, state: picture }
    const figure = elementsOf(after(live, [MEASURED(480)]), live)
    const control = groupOf(figure, "a")
    // The style's opacity is the group's attribute, where a look's fade multiplies it.
    expect([control.attrs["role"], control.attrs["opacity"], control.style]).toEqual(["button", "0.5", { "font-style": "italic", "pointer-events": "all", cursor: "pointer" }])
    const drawn = groupOf(elementsOf(after(still, [MEASURED(480)]), still), "a")
    expect([drawn.attrs["opacity"], drawn.style]).toEqual(["0.5", { "font-style": "italic" }])
    // The outline a line is pressed by paints nothing, though its group's style gives what's in it a stroke.
    const edge = groupOf(figure, "edge:a>b")
    expect(edge.style).toEqual({ stroke: "blue", "pointer-events": "auto", cursor: "pointer" })
    expect(one(classed(edge, "ed-hit")).attrs).toMatchObject({ fill: "none", stroke: "none" })
  })

  it("fade a control by its look and by its mark's style together, as a browser fades a group within a group", () => {
    // A browser takes an element's style over its attribute, so a style's opacity beside the look's would undo the fade.
    const shown = (element: Element): number => Number(element.style?.["opacity"] ?? element.attrs["opacity"] ?? 1)
    const styled = box("b", 100, { style: { opacity: "0.5", "font-style": "italic" } })
    const live: Board.Of<Mark.Picture> = { ...board, state: { ...BOXES, marks: [box("a", 10), styled] } }
    const b = groupOf(elementsOf(after(live, [MEASURED(480), { _tag: "Pressed", id: "a" }]), live), "b")
    // The look leaves a part away from the pin 0.2 of itself, and the style half of that. Nothing inside fades it again.
    expect(every(b).map((each) => [each.tag, shown(each)])).toEqual([["g", 0.1], ["rect", 1]])
    // Under a mouse it shows through the pin's fade at its style's half, which the view writes as `--ed-opacity`.
    expect(b.style).toEqual({ "font-style": "italic", "--ed-opacity": "0.5", "pointer-events": "all", cursor: "pointer" })
  })

  it("write a far part's own opacity, its mark's own times its style's, as `--ed-opacity`, which board.css shows it at under a mouse, and none where the pin leaves the part or it shows whole", () => {
    const marks = [box("a", 10, { opacity: 0.6 }), box("b", 100, { opacity: 0.55 }), box("c", 140, { opacity: 0.8, style: { opacity: "0.5" } }), box("d", 180)]
    const live: Board.Of<Mark.Picture> = { ...board, state: { ...BOXES, width: 260, marks } }
    const own = (root: Element): ReadonlyArray<string | undefined> => ["a", "b", "c", "d"].map((id) => groupOf(root, id).style?.["--ed-opacity"])
    // The pin leaves a and fades the rest. b and c show at their own under a mouse, and d whole, which says nothing.
    const pinned = elementsOf(after(live, [MEASURED(480), { _tag: "Pressed", id: "a" }]), live)
    expect(own(pinned)).toEqual([undefined, "0.55", "0.4", undefined])
    expect(groupOf(pinned, "b").attrs["opacity"]).toBe("0.11")
    // With nothing pinned, nothing is far.
    expect(own(elementsOf(after(live, [MEASURED(480)]), live))).toEqual([undefined, undefined, undefined, undefined])
    // A plane whose page keeps the pin writes them the same.
    expect(own(Board.planeElements({ picture: live.state, pressed: "a", presses: () => true }))).toEqual([undefined, "0.55", "0.4", undefined])
  })

  it("press a line by an outline drawn over it with nothing painted, and a link's mark by the group inside the link", () => {
    const line: Mark.Mark = { id: "edge:a>b", role: "line", of: ["edges", 0], press: true, stroke: "line", shape: { type: "path", segments: [["M", 70, 30], ["L", 100, 30]] } }
    const linked = box("a", 10, { link: { href: "https://example.com/case" } })
    const picture: Mark.Picture = { ...BOXES, marks: [linked, line] }
    const figure = elementsOf(after({ ...board, state: picture }, [MEASURED(480)]), { ...board, state: picture })
    const edge = groupOf(figure, "edge:a>b")
    const target = Picture.target(line)
    expect(edge.style).toEqual({ "pointer-events": "auto", cursor: "pointer" })
    expect(edge.children.at(-1)).toEqual({ tag: "path", attrs: { class: "ed-hit", d: target.shape.type === "path" ? Mark.Path.d(target.shape.segments) : "", fill: "none", stroke: "none", "pointer-events": "fill" }, children: [] })
    // The link takes the key, and the group inside it is the control, so a press is the board's and the link stays a link.
    const link = one(every(figure).filter((each) => each.tag === "a"))
    expect([link.key, link.attrs["href"], link.on, link.children.map(named)]).toEqual(["a", "https://example.com/case", undefined, ["g.ed-m.ed-node.ed-pressable"]])
    const group = groupOf(figure, "a")
    expect([group.key, group.attrs["role"], group.on?.Pressed]).toEqual([undefined, "button", { _tag: "Pressed", id: "a" }])
  })

  it("place words by CSS's translate, each line from that place, with a space between the lines that draws nothing", () => {
    const line = (text: string, width: number, baseline: number): Mark.TextLine => ({ runs: [{ text }], width, baseline })
    const words: Mark.Words = { size: 14, lineHeight: 16, align: "middle", width: 60, height: 32, lines: [line("first", 60, 12), line("second", 50, 28)] }
    const picture: Mark.Picture = { ...BOXES, marks: [box("a", 10, { words })] }
    const text = one(every(elementsOf(after({ ...board, state: picture }, [MEASURED(480)]), { ...board, state: picture })).filter((each) => each.tag === "text"))
    // The box's middle is 40 across, and the words start 4 down in its 40: (40 - 32) / 2.
    expect([text.attrs["x"], text.attrs["y"], text.style?.["translate"]]).toEqual([undefined, undefined, "40px 14px"])
    expect(text.children).toEqual([
      { tag: "tspan", attrs: { x: "0", y: "12" }, children: ["first"] },
      { tag: "tspan", attrs: { display: "none" }, children: [" "] },
      { tag: "tspan", attrs: { x: "0", y: "28" }, children: ["second"] }
    ])
  })

  it("hold the zoom on the plane for a page that allows it", () => {
    const zoomed: Board.Of<Mark.Picture> = { ...board, allow: [Board.pin, Board.zoom] }
    const plane = (model: Board.Model): Element => one(classed(elementsOf(model, zoomed), "ed-plane"))
    expect(plane(after(zoomed, [MEASURED(480)])).attrs["data-zoom"]).toBe("1 0 0")
    expect(one(classed(elementsOf(after(board, [MEASURED(480)]), board), "ed-plane")).attrs["data-zoom"]).toBeUndefined()
    const model = after(zoomed, [MEASURED(480), { _tag: "Key", key: "+", id: Option.none(), shift: false }])
    expect(plane(model).attrs["data-zoom"]).toBe(`${model.zoom.scale} ${model.zoom.x} ${model.zoom.y}`)
    expect(plane(model).style).toMatchObject({ transform: `translate(${model.zoom.x}px, ${model.zoom.y}px) scale(${model.zoom.scale})`, "transform-origin": "0 0" })
  })
})

describe("a still board's elements", () => {
  const described: Mark.Picture = {
    ...BOXES,
    description: "# Boxes\n\nTwo boxes, **side** by side.\n\n## Each\n\n- A\n  - first\n- B\n\n| Box | At |\n|---|---|\n| A | 10 |\n\n1. Draw A\n2. Draw B\n\n3. Rest"
  }

  it("hold no control, no ground and no handler, and its type's words for a screen reader as elements of their own, its headings from h3 and a numbered list from the number it's written with", () => {
    const still: Board.Of<Mark.Picture> = { type: PICTURE, state: described }
    const figure = elementsOf(after(still, [MEASURED(480)]), still)
    expect(every(figure).filter((each) => each.on !== undefined || each.attrs["role"] !== undefined || each.attrs["tabindex"] !== undefined)).toEqual([])
    expect(classed(figure, "ed-ground")).toEqual([])
    const el = (tag: string, ...children: ReadonlyArray<Board.Child<string>>): Element => ({ tag, attrs: {}, children })
    expect(figure.children.at(-1)).toEqual({
      tag: "div",
      attrs: { class: "ed-said" },
      children: [
        el("h3", "Boxes"),
        el("p", "Two boxes, ", el("strong", "side"), " by side."),
        el("h4", "Each"),
        el("ul", el("li", "A", el("ul", el("li", "first"))), el("li", "B")),
        el("table", el("thead", el("tr", el("th", "Box"), el("th", "At"))), el("tbody", el("tr", el("td", "A"), el("td", "10")))),
        el("ol", el("li", "Draw A"), el("li", "Draw B")),
        { tag: "ol", attrs: { start: "3" }, children: [el("li", "Rest")] }
      ]
    })
    // A still board with no words to give has no region.
    const bare: Board.Of<Mark.Picture> = { type: PICTURE, state: BOXES }
    expect(elementsOf(after(bare, [MEASURED(480)]), bare).children.map(named)).toEqual(["div.ed-wide"])
  })
})

describe("a plane's elements, for a page that keeps the pin itself", () => {
  const look: Board.PlaneLook = { picture: BOXES, pressed: "a", presses: () => true }

  it("are the board's controls lit by the one look, each a Tab stop of its own, pressed by Enter and Space, and hearing a mouse where the page does", () => {
    const plane: Element = Board.planeElements(look)
    expect([plane.tag, plane.attrs, plane.style, plane.children.map(named)]).toEqual(["div", { class: "ed-plane" }, { position: "relative", width: "200px", height: "60px", "margin-inline": "auto" }, ["svg.ed-marks"]])
    const [a, b] = [groupOf(plane, "a"), groupOf(plane, "b")]
    // The page holds no cursor to move, so each control is a Tab stop.
    expect([a.attrs["role"], a.attrs["tabindex"], a.attrs["aria-pressed"], a.attrs["aria-label"], b.attrs["tabindex"], b.attrs["opacity"]]).toEqual(["button", "0", "true", "A", "0", "0.2"])
    expect([b.on?.Pressed, b.on?.Key?.("Enter", NONE), b.on?.Key?.(" ", NONE)]).toEqual([{ _tag: "Pressed", id: "b" }, { _tag: "Pressed", id: "b" }, { _tag: "Pressed", id: "b" }])
    expect([b.on?.Key?.("ArrowRight", NONE), b.on?.Key?.("Enter", { ...NONE, ctrlKey: true })]).toEqual([undefined, undefined])
    expect([b.on?.Hovered, groupOf(Board.planeElements({ ...look, hearsMouse: true }), "b").on?.Hovered?.("mouse", true)]).toEqual([undefined, { _tag: "Hovered", id: Option.some("b") }])
  })

  it("draw a mark still where the page sends nothing for its press", () => {
    const b = groupOf(Board.planeElements({ ...look, presses: (mark) => mark.id === "a" }), "b")
    expect([b.attrs["role"], b.attrs["tabindex"], b.on]).toEqual([undefined, undefined, undefined])
    expect(groupOf(Board.planeElements({ ...look, presses: undefined }), "a").on).toBeUndefined()
  })
})

describe("the page's own cards among a board's elements", () => {
  const cards: Mark.Picture = {
    title: "Cards",
    width: 300,
    height: 80,
    marks: [
      box("a", 10, { card: true, opacity: 0.5 }),
      box("a:label", 10, { card: true, of: ["nodes", "a", "label"], press: false }),
      box("n", 120, { card: true, shape: { type: "ellipse", cx: 150, cy: 30, rx: 30, ry: 20 } }),
      box("n:label", 120, { card: true, role: "node-label", of: ["nodes", "n", "label"], press: false, shape: { type: "text", x: 130, y: 20, width: 40, height: 20 } }),
      box("c", 220)
    ]
  }
  const board: Board.Of<Mark.Picture> = { type: PICTURE, state: cards, allow: [Board.pin] }
  const own: Board.ElementOptions<Mark.Picture, string> = { card: (mark, _, look) => (mark.role === "node" ? `${mark.id}${look.isPinned ? " pinned" : ""}` : undefined) }

  it("put the page's card in its card mark's box, with a press of its own beside it, and the card's parts its card's", () => {
    const figure = elementsOf(after(board, [MEASURED(480)]), board, own)
    const plane = one(classed(figure, "ed-plane"))
    // The marks before the first card are under the cards, and the rest over them.
    expect(plane.children.map(named)).toEqual(["div.ed-ground", "svg.ed-marks", "div.ed-card.ed-node", "div.ed-card.ed-node.ed-shaped", "svg.ed-marks.ed-over"])
    const card = one(classed(plane, "ed-card", "ed-node").filter((each) => each.attrs["data-mark"] === "a"))
    expect([card.key, card.attrs, card.style]).toEqual([
      "a",
      { class: "ed-card ed-node", "data-mark": "a" },
      { position: "absolute", left: "10px", top: "10px", width: "60px", height: "40px", display: "grid", isolation: "isolate", opacity: "0.5" }
    ])
    expect(card.children.map(named)).toEqual(["button.ed-press", "own a"])
    expect(card.on?.Hovered?.("mouse", true)).toEqual({ _tag: "Hovered", id: Option.some("a") })
    const press = card.children.filter(isElement)[0]
    expect([press?.attrs, press?.on?.Pressed]).toEqual([
      { type: "button", class: "ed-press", "data-mark": "a", tabindex: "0", "aria-pressed": "false", "aria-label": "A" },
      { _tag: "Pressed", id: "a" }
    ])
    expect(every(figure).filter((each) => each.attrs["data-mark"] === "a:label")).toEqual([])
    expect(every(figure).filter((each) => each.attrs["data-mark"] === "c").map(named)).toEqual(["g.ed-m.ed-node.ed-pressable"])
  })

  it("write a far card's own opacity as `--ed-opacity` in its box's style, which board.css shows it at under a mouse, and none where the pin leaves the card or it shows whole", () => {
    const cardA = (root: Element): Element => one(classed(root, "ed-card", "ed-node").filter((each) => each.attrs["data-mark"] === "a"))
    const pinned = elementsOf(after(board, [MEASURED(480), { _tag: "Pressed", id: "c" }]), board, own)
    expect([cardA(pinned).style?.["opacity"], cardA(pinned).style?.["--ed-opacity"]]).toEqual(["0.1", "0.5"])
    // The card in its outline shows whole, so it says nothing.
    expect(one(classed(pinned, "ed-shaped")).style?.["--ed-opacity"]).toBeUndefined()
    // Under a mouse the card shows as its box does with nothing pinned, when no card is far and none says it, and as
    // it does pinned itself, when the pin leaves it.
    for (const events of [[MEASURED(480)], [MEASURED(480), { _tag: "Pressed", id: "a" } as const]]) {
      const card = cardA(elementsOf(after(board, events), board, own))
      expect([card.style?.["opacity"], card.style?.["--ed-opacity"]]).toEqual(["0.5", undefined])
    }
    // A still a page pinned writes it as a board allowed nothing does.
    const still: Board.Of<Mark.Picture> = { type: PICTURE, state: cards }
    const lit = Board.update(Board.init({ id: "board", pinned: "c" }), MEASURED(480), still)[0]
    const drawn = Board.stillElements(lit, still, own)
    expect(drawn).toEqual(Board.elements(lit, still, own))
    expect(cardA(drawn).style?.["--ed-opacity"]).toBe("0.5")
  })

  it("draw a card in a shape that isn't a box in its outline, with the page's card in the room its words take", () => {
    const shaped = one(classed(elementsOf(after(board, [MEASURED(480)]), board, own), "ed-shaped"))
    const [, outline, words] = shaped.children.filter(isElement)
    expect([outline?.attrs, outline?.children.map(named)]).toEqual([{ class: "ed-outline", "aria-hidden": "true", viewBox: "120 10 60 40", preserveAspectRatio: "none" }, ["g.ed-m.ed-shape"]])
    expect(outline?.children.filter(isElement)[0]?.key).toBe("n")
    expect([words?.attrs, words?.style, words?.children]).toEqual([{ class: "ed-words" }, { left: "10px", top: "10px", width: "40px", height: "20px" }, [{ tag: "#own", own: "n" }]])
  })

  it("measure a copy of each of the page's cards out of sight once the board knows its room, each with nothing lit", () => {
    expect(classed(elementsOf(Board.init({ id: "board" }), board, own), "ed-measure")).toEqual([])
    expect(classed(elementsOf(after(board, [MEASURED(480)]), board), "ed-measure")).toEqual([])
    const figure = elementsOf(after(board, [MEASURED(480), { _tag: "Pressed", id: "a" }]), board, own)
    expect(every(figure).flatMap((each) => each.children.filter((child) => typeof child !== "string" && Board.isOwn(child)))).toContainEqual({ tag: "#own", own: "a pinned" })
    const measure = one(classed(figure, "ed-measure"))
    expect([measure.attrs, measure.style]).toEqual([
      { class: "ed-measure", "aria-hidden": "true", inert: "" },
      { position: "absolute", left: "0", top: "0", width: "0", height: "0", overflow: "hidden", visibility: "hidden", "pointer-events": "none", contain: "strict" }
    ])
    // A copy in a shape is as wide as the room its words take inside it.
    expect(measure.children).toEqual([
      { tag: "div", key: "a", attrs: { "data-measure": "a" }, style: { display: "grid", width: "60px" }, children: [{ tag: "#own", own: "a" }] },
      { tag: "div", key: "n", attrs: { "data-measure": "n" }, style: { display: "grid", width: "40px" }, children: [{ tag: "#own", own: "n" }] }
    ])
  })

  it("give a card of a kind its kind's class, as its mark's group has it, plain or in its outline, on a board and a still, and its copy out of sight", () => {
    const kinds: Mark.Picture = {
      ...cards,
      marks: cards.marks.map((mark) => (mark.id === "a" || mark.id === "c" ? { ...mark, kind: "server" } : mark.id === "n" ? { ...mark, kind: "data store" } : mark))
    }
    const live: Board.Of<Mark.Picture> = { ...board, state: kinds }
    const still: Board.Of<Mark.Picture> = { ...live, allow: [] }
    const model = after(live, [MEASURED(480)])
    const classOf = (figure: Element, id: string): string | undefined => one(classed(figure, "ed-card").filter((each) => each.attrs["data-mark"] === id)).attrs["class"]
    for (const figure of [elementsOf(model, live, own), Board.stillElements<Mark.Picture, string>(model, still, own)]) {
      // A kind's id is written as Paint writes it on a mark's group, each character a class can't hold as a hyphen.
      expect([classOf(figure, "a"), classOf(figure, "n")]).toEqual(["ed-card ed-node ed-kind-server", "ed-card ed-node ed-kind-data-store ed-shaped"])
      expect(one(classed(figure, "ed-shaped")).children.filter(isElement).flatMap((each) => each.children).map(named)).toContain("g.ed-m.ed-shape.ed-kind-data-store")
      expect(every(figure).filter((each) => each.attrs["data-mark"] === "c").map(named)).toEqual(["g.ed-m.ed-node.ed-kind-server.ed-pressable"])
      // So a page's rule for a kind styles a card's copy as it styles the card, and the box is as tall as the card drawn.
      expect(one(classed(figure, "ed-measure")).children.map(named)).toEqual(["div.ed-kind-server", "div.ed-kind-data-store"])
    }
  })
})

describe("a dragged board's elements", () => {
  const work = Kanban.make({ title: "Work", columns: [{ label: "Todo", cards: [{ label: "Write" }, { label: "Test" }] }, { label: "Done", cards: [{ label: "Ship" }] }] })
  const board: Board.Of<Kanban.Model> = { type: Kanban.type, state: work, allow: [Board.pin, Drag.of(Kanban)] }

  it("make a part a drag takes a draggable control that a finger drags, pressed by the drag, and the held part's plane select no words", () => {
    const write = groupOf(elementsOf(after(board, [MEASURED(640)]), board), "card:Write")
    expect([write.attrs["aria-roledescription"], write.attrs["data-drag"], write.on?.Pressed]).toEqual(["draggable", "", undefined])
    expect(write.style).toEqual({ "pointer-events": "all", cursor: "grab", "touch-action": "none", display: "block" })
    const held = elementsOf(after(board, [MEASURED(640), { _tag: "Key", key: " ", id: Option.some("card:Write"), shift: false }]), board)
    expect(groupOf(held, "card:Write").attrs).toMatchObject({ "aria-pressed": "true", class: expect.stringContaining("ed-held") })
    expect(groupOf(held, "card:Write").style?.["cursor"]).toBe("grabbing")
    const plane = one(classed(held, "ed-plane"))
    expect([plane.attrs["class"], plane.style?.["user-select"], plane.style?.["-webkit-user-select"]]).toEqual(["ed-plane ed-dragging", "none", "none"])
  })
})

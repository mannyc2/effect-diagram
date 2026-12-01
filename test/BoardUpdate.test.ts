/**
 * The core's board, with no DOM, no clock and no framework: a reader's presses, keys and frames run through
 * `Board.update` as data on three types, a flowchart, a pie and a kanban board, and `Board.shown` says what is on
 * screen after each. What the page allows decides what a reader can do, and a board allowed nothing is still.
 */
import { describe, expect, it } from "@effect/vitest"
import { Option, Result } from "effect"
import { Mark, Motion } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Drag } from "effect-diagram/drag"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart, Kanban, Pie } from "effect-diagram/types"
import { counterfeit, ship } from "./guide.ts"

// The levels Rule.PIN fades a part to: one a pin has no tie to, or a step is ahead of, and one of a step behind.
const FADED = 0.2
const SEEN = 0.55

const SOLD = Flowchart.make({
  title: "Sold",
  nodes: { buyer: { label: "Buyer" }, site: { label: "Label site" }, label: { label: "Counterfeit label" }, carrier: { label: "Carrier" } },
  edges: [{ from: "buyer", to: "site", label: "pays" }, { from: "site", to: "label", label: "prints" }, { from: "label", to: "carrier" }],
  steps: [{ nodes: ["buyer", "site"], note: "Pays." }, { nodes: ["site", "label"], note: "Prints." }, { nodes: ["label", "carrier"], note: "Ships." }]
})

const PETS = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2], ["Fish", 1]] })

const WORK = Kanban.make({ title: "Work", columns: [{ label: "Todo", cards: [{ label: "Write" }, { label: "Test" }] }, { label: "Done", cards: [{ label: "Ship" }] }] })

const flow = (allow: ReadonlyArray<Board.Allow<Flowchart.Model>> = [Board.pin, Board.steps]): Board.Of<Flowchart.Model> => ({ type: Flowchart.type, state: SOLD, allow })
const pie = (allow: ReadonlyArray<Board.Allow<Pie.Model>> = [Board.pin]): Board.Of<Pie.Model> => ({ type: Pie.type, state: PETS, allow })
const kanban = (allow: ReadonlyArray<Board.Allow<Kanban.Model>> = [Board.pin]): Board.Of<Kanban.Model> => ({ type: Kanban.type, state: WORK, allow })

/** The board after these events, and every request it made on the way. */
const run = <S>(board: Board.Of<S>, events: ReadonlyArray<Board.Event>, model: Board.Model = Board.init({ id: "b" })): Board.Next<S> =>
  events.reduce<Board.Next<S>>(([at, asked], event) => {
    const [next, requests] = Board.update(at, event, board)
    return [next, [...asked, ...requests]]
  }, [model, []])

const opacities = (picture: Mark.Picture): Readonly<Record<string, number>> => Object.fromEntries(picture.marks.map((mark) => [mark.id, mark.opacity ?? 1]))

const press = (id: string): Board.Event => ({ _tag: "Pressed", id })
const key = (key: string, id?: string, shift = false): Board.Event => ({ _tag: "Key", key, id: Option.fromUndefinedOr(id), shift })
const frame = (ticket: number, now: number, isReduced = false): Board.Event => ({ _tag: "Frame", ticket, now, isReduced })

describe("a press pins a mark, on any type the page lets pin", () => {
  it("pins a flowchart's node, fades what has no tie to it, and lets it go when pressed again, on Escape or on the ground", () => {
    const [pinned, asked] = run(flow(), [press("node:buyer")])
    expect(pinned.pinned).toEqual(Option.some("node:buyer"))
    expect(pinned.cursor).toEqual(Option.some("node:buyer"))
    expect(asked).toEqual([{ _tag: "ChangedPin", pinned: Option.some("node:buyer") }])
    const shown = opacities(Board.shown(pinned, flow()))
    // The buyer, its line to the site and the site stay; the rest fades as the one look fades it.
    expect([shown["node:buyer"], shown["edge:buyer>site"], shown["node:site"]]).toEqual([1, 1, 1])
    expect([shown["node:label"], shown["node:carrier"], shown["edge:site>label"]]).toEqual([FADED, FADED, FADED])
    for (const let_go of [press("node:buyer"), key("Escape"), { _tag: "PressedGround" } as const]) {
      const [after, told] = Board.update(pinned, let_go, flow())
      expect(after.pinned).toEqual(Option.none())
      expect(told).toEqual([{ _tag: "ChangedPin", pinned: Option.none() }])
    }
  })

  it("pins a mark a page's own control sets, as a select beside a pie does, telling the page nothing, and a reader's press then lets it go", () => {
    const board = pie()
    const pinned = Board.toPin(Board.init({ id: "p" }), Option.some("slice:Cats"))
    expect(pinned.pinned).toEqual(Option.some("slice:Cats"))
    expect(Board.shown(pinned, board)).toEqual(Board.shown(run(board, [press("slice:Cats")])[0], board))
    expect(Board.toPin(pinned, Option.some("slice:Cats"))).toBe(pinned)
    expect(Board.toPin(pinned, Option.none()).pinned).toEqual(Option.none())
    expect(Board.update(pinned, press("slice:Cats"), board)[1]).toEqual([{ _tag: "ChangedPin", pinned: Option.none() }])
  })

  it("pins a pie's slice, a type that marks nothing pressable, by the first mark of each slice", () => {
    // In reading order, by rows from the top: the last slice ends at the top of the circle, where the first starts.
    const seen = Board.seen(Board.init({ id: "p" }), pie())
    expect(seen.order).toEqual(["slice:Fish", "slice:Dogs", "slice:Cats"])
    const [pinned] = run(pie(), [press("slice:Cats")])
    const shown = opacities(Board.shown(pinned, pie()))
    expect([shown["slice:Cats"], shown["share:Cats"], shown["legend:Cats"]]).toEqual([1, 1, 1])
    expect([shown["slice:Dogs"], shown["share:Fish"], shown["legend:Dogs"]]).toEqual([FADED, FADED, FADED])
  })

  it("pins a kanban's card, and the column it's in stays, since the card is a part inside it", () => {
    const [pinned] = run(kanban(), [press("card:Test")])
    const shown = opacities(Board.shown(pinned, kanban()))
    expect([shown["card:Test"], shown["card:Test:label"], shown["column:Todo"]]).toEqual([1, 1, 1])
    expect([shown["card:Write"], shown["column:Done"], shown["card:Ship"]]).toEqual([FADED, FADED, FADED])
  })

  it("says what a pin did in the live region, as a drag says what it did: the part it pinned, or the part it let go", () => {
    // A press, Enter or Space pins a part, and the board says the part by its control's name.
    const [pinned] = run(kanban(), [press("card:Write")])
    expect(pinned.said).toBe("Write, pinned.")
    expect([run(kanban(), [key("Enter", "column:Done")])[0].said, run(pie(), [key(" ", "slice:Dogs")])[0].said]).toEqual(["Done 1, pinned.", "Dogs: 3 (50%), pinned."])
    // The pin moves to another part, and the board says the part it moved to.
    const [moved] = run(kanban(), [press("card:Test")], pinned)
    expect(moved.said).toBe("Test, pinned.")
    // A second press, Escape and a press of the ground let it go, and the board says the part it let go.
    for (const letGo of [press("card:Test"), key("Escape"), { _tag: "PressedGround" } as const]) {
      expect(Board.update(moved, letGo, kanban())[0].said).toBe("Test, unpinned.")
    }
    // With nothing pinned, Escape and the ground change nothing, so the board says nothing new.
    const [unpinned] = run(kanban(), [key("Escape")], moved)
    for (const nothing of [key("Escape"), { _tag: "PressedGround" } as const]) {
      expect(Board.update(unpinned, nothing, kanban())).toEqual([unpinned, []])
    }
  })

  it("leaves a board the page allows nothing still: no mark is a control, and a press or a key changes nothing", () => {
    for (const board of [flow([]), pie([]), kanban([])] as ReadonlyArray<Board.Of<unknown>>) {
      const model = Board.init({ id: "still" })
      expect(Board.seen(model, board).order).toEqual([])
      for (const event of [press("node:buyer"), press("slice:Dogs"), key("Enter", "card:Write"), key("ArrowRight", "card:Write"), key("+")]) {
        expect(Board.update(model, event, board)).toEqual([model, []])
      }
    }
  })
})

describe("the keys move through a board's controls and press them, with no DOM", () => {
  it("moves the cursor in reading order with the arrows, Home and End, asking for the focus to follow", () => {
    const order = Board.seen(Board.init({ id: "k" }), kanban()).order
    expect(order).toEqual(["column:Todo", "column:Done", "card:Write", "card:Ship", "card:Test"])
    const [moved, asked] = run(kanban(), [key("ArrowRight", "column:Todo"), key("ArrowDown", "column:Done"), key("End", "card:Write"), key("Home", "card:Test")])
    expect(asked).toEqual([
      { _tag: "Focus", id: "column:Done" },
      { _tag: "Focus", id: "card:Write" },
      { _tag: "Focus", id: "card:Test" },
      { _tag: "Focus", id: "column:Todo" }
    ])
    expect(moved.cursor).toEqual(Option.some("column:Todo"))
    // At an end, the arrow that way stays.
    expect(Board.update(moved, key("ArrowLeft", "column:Todo"), kanban())).toEqual([moved, []])
  })

  it("presses the control with the focus on Enter or Space, and lets the pin go on Escape", () => {
    const [pinned] = run(pie(), [{ _tag: "Focused", id: "slice:Fish" }, key("Enter", "slice:Fish")])
    expect([pinned.pinned, pinned.cursor, pinned.hover]).toEqual([Option.some("slice:Fish"), Option.some("slice:Fish"), Option.some("slice:Fish")])
    expect(run(pie(), [key(" ", "slice:Dogs")])[0].pinned).toEqual(Option.some("slice:Dogs"))
    expect(run(pie(), [key("Escape")], pinned)[0].pinned).toEqual(Option.none())
  })

  it("takes an event that changes its Model or asks for anything, and leaves every other one to the page", () => {
    const [focused] = run(kanban(), [{ _tag: "Focused", id: "card:Write" }])
    // An arrow moves the cursor, and Enter pins.
    expect([Board.takes(focused, key("ArrowRight", "card:Write"), kanban()), Board.takes(focused, key("Enter", "card:Write"), kanban())]).toEqual([true, true])
    // A letter, Tab, and Escape with nothing pinned or held change nothing and ask for nothing, so a presenter lets
    // the browser have them.
    expect(["a", "Tab", "Escape"].map((name) => Board.takes(focused, key(name, "card:Write"), kanban()))).toEqual([false, false, false])
    // A request alone is taken: a hover of the part already under the pointer leaves the Model as it was, and the
    // drag asks for the press's work.
    const drag = kanban([Board.pin, Drag.of(Kanban)])
    const over: Board.Event = { _tag: "Hovered", id: Option.some("card:Write") }
    const [hovered] = run(drag, [over])
    const [same, asked] = Board.update(hovered, over, drag)
    expect([same === hovered, asked]).toEqual([true, [{ _tag: "Prepare", part: "card:Write" }]])
    expect(Board.takes(hovered, over, drag)).toBe(true)
    // A change alone is taken too: the board's first measure keeps its room and asks for nothing, and a second of
    // the same room changes nothing.
    const measure: Board.Event = { _tag: "Measured", width: 480, sizes: {} }
    const [measured, measuring] = Board.update(focused, measure, kanban())
    expect([measured !== focused, measuring]).toEqual([true, []])
    expect([Board.takes(focused, measure, kanban()), Board.takes(measured, measure, kanban())]).toEqual([true, false])
  })

  it("tells the page of a pin, a hover or a step that changed and of a change held, and of nothing else it asks", () => {
    const told: ReadonlyArray<Board.Told["_tag"]> = ["ChangedPin", "ChangedHover", "ChangedStep", "HeldOver"]
    // @ts-expect-error A drop is the page's to keep, as `Dropped`, and no word to it.
    const dropped: Board.Told["_tag"] = "Dropped"
    // @ts-expect-error A frame is the presenter's to ask the screen for.
    const frame: Board.Told["_tag"] = "Frame"
    const [, asked] = run(pie(), [{ _tag: "Hovered", id: Option.some("slice:Dogs") }, press("slice:Dogs")])
    expect(asked.filter((request): request is Board.Told => told.includes(request._tag as Board.Told["_tag"])).map((request) => request._tag)).toEqual(["ChangedHover", "ChangedPin"])
    expect([dropped, frame]).toEqual(["Dropped", "Frame"])
  })

  it("follows the mark under a mouse and the one the keys focus, and tells the page", () => {
    const [over, asked] = run(flow(), [{ _tag: "Hovered", id: Option.some("node:site") }, { _tag: "Hovered", id: Option.some("node:site") }])
    expect(over.hover).toEqual(Option.some("node:site"))
    expect(asked).toEqual([{ _tag: "ChangedHover", hover: Option.some("node:site") }])
    expect(run(flow(), [{ _tag: "Blurred", id: "node:site" }], over)[0].hover).toEqual(Option.none())
    expect(run(flow(), [{ _tag: "Blurred", id: "node:buyer" }], over)[0].hover).toEqual(Option.some("node:site"))
    // What is under the pointer fades nothing, whatever is pinned: a hover is the view's tint alone.
    const [pinned] = run(flow(), [press("node:buyer")])
    const [both] = run(flow(), [{ _tag: "Hovered", id: Option.some("node:carrier") }], pinned)
    expect(Board.shown(over, flow())).toEqual(Board.shown(Board.init({ id: "b" }), flow()))
    expect(Board.shown(both, flow())).toEqual(Board.shown(pinned, flow()))
  })
})

describe("steps", () => {
  it("lights a step's parts, the steps before it less, and fades the rest", () => {
    const [stepped, asked] = run(flow(), [{ _tag: "PickedStep", step: Option.some(1) }])
    expect(asked).toEqual([{ _tag: "ChangedStep", step: Option.some(1) }])
    const shown = opacities(Board.shown(stepped, flow()))
    expect([shown["node:site"], shown["node:label"], shown["edge:site>label"]]).toEqual([1, 1, 1])
    expect([shown["node:buyer"], shown["edge:buyer>site"]]).toEqual([SEEN, SEEN])
    expect(shown["node:carrier"]).toBe(FADED)
    // A page that doesn't allow steps keeps the board where it was.
    expect(Board.update(Board.init({ id: "b" }), { _tag: "PickedStep", step: Option.some(1) }, flow([Board.pin]))[0].step).toEqual(Option.none())
  })

  it("keeps a way picked at a fork, and lets it go on a new step, as a reader's form shows the step's way", () => {
    const [picked] = run(flow(), [{ _tag: "PickedWay", fork: "site", to: "label" }])
    expect(picked.ways).toEqual({ site: "label" })
    // Hovering, pinning or measuring keeps the way the reader took.
    const [kept] = run(flow(), [press("node:buyer"), { _tag: "Hovered", id: Option.some("node:site") }, { _tag: "Measured", width: 400, sizes: {} }], picked)
    expect(kept.ways).toEqual({ site: "label" })
    const [stepped] = run(flow(), [{ _tag: "PickedStep", step: Option.some(0) }], kept)
    expect(stepped.ways).toEqual({})
    // Clearing the step isn't a new step: the ways picked after it stay.
    const [again] = run(flow(), [{ _tag: "PickedWay", fork: "site", to: "carrier" }, { _tag: "PickedStep", step: Option.none() }], stepped)
    expect(again.ways).toEqual({ site: "carrier" })
  })
})

describe("a reader's form: the flowchart's rail, under 600 pixels", () => {
  const shipping = (allow: ReadonlyArray<Board.Allow<Flowchart.Model>> = [Board.pin]): Board.Of<Flowchart.Model> => ({ type: Flowchart.type, state: ship, allow })
  const measured = (width: number): Board.Event => ({ _tag: "Measured", width, sizes: {} })
  const ids = (picture: Mark.Picture, role: string): ReadonlyArray<string> => picture.marks.filter((mark) => mark.role === role).map((mark) => mark.id)
  const wayTo = (picture: Mark.Picture, to: string): string => picture.marks.find((mark) => Mark.wayOf(mark)?.[1] === to)?.id ?? `no way to ${to}`

  it("draws the rail in a room under 600 pixels, and the drawing from there up where it fits, as the old board's flow did", () => {
    const [narrow] = run(shipping(), [measured(560)])
    expect(ids(Board.drawn(narrow, shipping()), "stop")).toHaveLength(5)
    const [first] = Board.drawn(narrow, shipping()).marks
    expect(first !== undefined && Board.seen(narrow, shipping()).look(first).isNarrow).toBe(true)
    // A card may set its words larger in a room under 600, and not from there up.
    const isNarrowAt = (width: number): boolean => {
      const [measuredAt] = run(shipping(), [measured(width)])
      const [mark] = Board.drawn(measuredAt, shipping()).marks
      return mark !== undefined && Board.seen(measuredAt, shipping()).look(mark).isNarrow
    }
    expect([isNarrowAt(599), isNarrowAt(600)]).toEqual([true, false])
    const [wide] = run(shipping(), [measured(1400)])
    expect(ids(Board.drawn(wide, shipping()), "stop")).toEqual([])
    expect(ids(Board.drawn(wide, shipping()), "node")).toHaveLength(ship.nodes.length)
    // A type with no reader's form keeps its drawing at any width.
    const drawing: Board.Draws<Flowchart.Model> = { draw: (state, at) => Flowchart.type.draw(state, { ...at, forms: Flowchart.forms(state).filter((form) => form.reader !== true) }) }
    expect(ids(Board.drawn(narrow, { type: drawing, state: ship, allow: [Board.pin] }), "stop")).toEqual([])
    // Before the board knows its room it draws the drawing.
    expect(ids(Board.drawn(Board.init({ id: "b" }), shipping()), "node")).toHaveLength(ship.nodes.length)
  })

  it("picks a way by a press, Enter or Space on its mark, keeps it, and lets it go on a new step", () => {
    const board = shipping([Board.pin, Board.steps])
    const [narrow] = run(board, [measured(360)])
    const [picked, asked] = run(board, [press(wayTo(Board.drawn(narrow, board), "warning"))], narrow)
    expect(picked.ways).toEqual({ scanned: "warning" })
    expect(picked.pinned).toEqual(Option.none())
    expect(asked).toEqual([])
    expect(ids(Board.drawn(picked, board), "stop")).toContain("node:collected")
    // The way's mark is a control, and Enter and Space on it pick it as a press does.
    expect(Board.pressable(Board.drawn(picked, board), board).has(wayTo(Board.drawn(picked, board), "compared"))).toBe(true)
    const [entered] = run(board, [key("Enter", wayTo(Board.drawn(picked, board), "compared"))], picked)
    expect(entered.ways).toEqual({ scanned: "compared" })
    const [spaced] = run(board, [key(" ", wayTo(Board.drawn(entered, board), "warning"))], entered)
    expect(spaced.ways).toEqual({ scanned: "warning" })
    const [stepped] = run(board, [{ _tag: "PickedStep", step: Option.some(0) }], spaced)
    expect(stepped.ways).toEqual({})
    // The ways are the board's own, so a page that allows no pin has them too.
    const stepping = shipping([Board.steps])
    const [only] = run(stepping, [measured(360)])
    const drawn = Board.drawn(only, stepping)
    expect([...Board.pressable(drawn, stepping)]).toEqual([wayTo(drawn, "compared"), wayTo(drawn, "warning")])
    expect(run(stepping, [press(wayTo(drawn, "warning"))], only)[0].ways).toEqual({ scanned: "warning" })
  })

  it("shows the way a pinned stop is on, and lets the pin go when the reader takes a way that leaves it", () => {
    const board = shipping()
    const [pinned] = run(board, [measured(360), press("node:collected")])
    expect(ids(Board.drawn(pinned, board), "stop")).toContain("node:collected")
    const [left, told] = run(board, [press(wayTo(Board.drawn(pinned, board), "compared"))], pinned)
    expect(left.pinned).toEqual(Option.none())
    expect(told).toEqual([{ _tag: "ChangedPin", pinned: Option.none() }])
    expect(ids(Board.drawn(left, board), "stop")).toContain("node:adjusted")
    // A pin above the fork stays on whichever way the reader takes.
    const [above] = run(board, [press("node:manifest"), press(wayTo(Board.drawn(left, board), "warning"))], left)
    expect(above.pinned).toEqual(Option.some("node:manifest"))
    expect(ids(Board.drawn(above, board), "stop")).toContain("node:collected")
  })

  it("says a stop the pin takes or lets go by its words, from the rail that draws it pinned, though the rail moves with the pin", () => {
    const board = shipping()
    const [narrow] = run(board, [measured(360)])
    // The rail's first way doesn't pass the stop, so the rail draws it only while it's pinned.
    expect(ids(Board.drawn(narrow, board), "stop")).not.toContain("node:collected")
    const [pinned] = run(board, [press("node:collected")], narrow)
    const [letGo] = run(board, [key("Escape")], pinned)
    expect(ids(Board.drawn(letGo, board), "stop")).not.toContain("node:collected")
    expect([pinned.said, letGo.said]).toEqual(["USPS collects the postage on the 16th of the next month, pinned.", "USPS collects the postage on the 16th of the next month, unpinned."])
  })

  it("draws every way, one under another, on a board the page allows nothing, where no reader picks one", () => {
    const still = shipping([])
    const [narrow] = run(still, [measured(360)])
    const drawn = Board.drawn(narrow, still)
    expect(ids(drawn, "stop")).toHaveLength(ship.nodes.length)
    expect(ids(drawn, "way")).toEqual([])
    expect(Board.pressable(drawn, still).size).toBe(0)
  })

  it("keeps the drawing of a flow whose rail names a stop drawn elsewhere, where it fits, and its rail where it doesn't", () => {
    const board: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: counterfeit, allow: [Board.pin] }
    expect(ids(Board.drawn(run(board, [measured(560)])[0], board), "node")).toHaveLength(counterfeit.nodes.length)
    const sellers = Result.getOrThrow(Mermaid.Flowchart.decode(
      'flowchart TD\n  usps -->|"approves in writing"| provider\n  usps -->|"its own tool"| own\n  provider -->|"postage, under an agreement"| reseller\n  provider -->|"by subscription"| shipper\n  reseller --> shipper\n  own -->|"retail prices only"| shipper'
    ))
    const selling: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: sellers, allow: [Board.pin] }
    // The type wraps its boxes' words to fit 360 pixels, at 354; in 300 it can't.
    expect(ids(Board.drawn(run(selling, [measured(360)])[0], selling), "stop")).toEqual([])
    const [narrow] = run(selling, [measured(300)])
    expect(ids(Board.drawn(narrow, selling), "jump")).toHaveLength(2)
    expect(ids(Board.drawn(run(selling, [measured(640)])[0], selling), "stop")).toEqual([])
  })
})

describe("play: a change a frame at a time, with the clock outside", () => {
  it("steps a board whose page keeps the clock by `tick`, at each time the page gives, as the screen's frames step it", () => {
    const board = flow()
    const from = Board.lit(Board.init({ id: "b" }), board)
    const to = Board.lit(run(board, [press("node:carrier")])[0], board)
    const [started] = Board.play(Board.init({ id: "b" }), from, to)
    const screen = [frame(1, 1000), frame(1, 1100)].reduce((model, event) => Board.update(model, event, board)[0], started)
    const page = [1000, 1100].reduce((model, now) => Board.tick(model, now)[0], started)
    expect(page).toEqual(screen)
    expect(Board.tick(page, 1200)).toEqual(Board.update(screen, frame(1, 1200), board))
    // A reader who asks for less motion is shown the end at once, and a board that plays nothing is left as it is.
    const [ended, asked] = Board.tick(started, 1000, true)
    expect([Option.isNone(ended.play.playing), asked]).toEqual([true, []])
    expect(Board.tick(ended, 1300)).toEqual([ended, []])
  })

  it("plays from the picture on screen to the next for its 200 ms, asking for each frame, and ends on the next", () => {
    const board = flow()
    const from = Board.lit(Board.init({ id: "b" }), board)
    const to = Board.lit(run(board, [press("node:carrier")])[0], board)
    const [started, asked] = Board.play(Board.init({ id: "b" }), from, to)
    expect(asked).toEqual([{ _tag: "Frame", ticket: 1 }])
    const [first, more] = Board.update(started, frame(1, 1000), board)
    expect(more).toEqual([{ _tag: "Frame", ticket: 1 }])
    const [half] = Board.update(first, frame(1, 1100), board)
    const plan = Option.getOrThrow(half.play.playing).plan
    expect(Board.shown(half, board)).toEqual(Motion.frame(plan, 0.5))
    // A frame for a change that has ended, or that another replaced, is let go.
    expect(Board.update(half, frame(0, 1150), board)).toEqual([half, []])
    const [ended, last] = Board.update(half, frame(1, 1200), board)
    expect([Option.isNone(ended.play.playing), last]).toEqual([true, []])
    expect(Board.shown(ended, board)).toEqual(Board.lit(ended, board))
  })

  it("shows a reader who asks for less motion the next picture at the next frame", () => {
    const board = pie()
    const [started] = Board.play(Board.init({ id: "p" }), Board.lit(Board.init({ id: "p" }), board), Board.lit(run(board, [press("slice:Dogs")])[0], board))
    const [ended, asked] = Board.update(started, frame(1, 1000, true), board)
    expect([Option.isNone(ended.play.playing), asked]).toEqual([true, []])
  })

  it("walks the steps with `next`, holding each but the last, and tells the page when a hold is over", () => {
    const board = flow()
    const [first, asked] = Board.next(Board.init({ id: "b" }), board, { hold: 800 })
    expect([first.step, asked]).toEqual([Option.some(0), [{ _tag: "Frame", ticket: 1 }]])
    const [played, held] = run(board, [frame(1, 0), frame(1, 200)], first)
    expect(held).toEqual([{ _tag: "Frame", ticket: 1 }, { _tag: "Hold", ticket: 1, ms: 800 }])
    expect(Board.update(played, { _tag: "HoldEnded", ticket: 1 }, board)[1]).toEqual([{ _tag: "HeldOver" }])
    // The last step is played and not held, and the next after it is the first again.
    const [third] = Board.next(Board.next(played, board, { hold: 800 })[0], board, { hold: 800 })
    expect(third.step).toEqual(Option.some(2))
    expect(Option.getOrThrow(third.play.hold.pipe(Option.orElse(() => Option.some(-1))))).toBe(-1)
    expect(Board.next(third, board, { hold: 800 })[0].step).toEqual(Option.some(0))
  })

  it("ends a walk at a reader's pick: the hold is let go, a change under way stops at the pick, and the hold's end tells the page nothing", () => {
    const board = flow()
    const [first] = Board.next(Board.init({ id: "b" }), board, { hold: 800 })
    const [holding] = run(board, [frame(1, 0), frame(1, 200)], first)
    const [picked, told] = Board.update(holding, { _tag: "PickedStep", step: Option.some(2) }, board)
    expect([picked.step, picked.play.hold, told]).toEqual([Option.some(2), Option.none(), [{ _tag: "ChangedStep", step: Option.some(2) }]])
    expect(Board.update(picked, { _tag: "HoldEnded", ticket: 1 }, board)).toEqual([picked, []])
    // A pick of the step being held ends the walk too, and a pick in the middle of a change shows the pick at once.
    expect(Board.update(holding, { _tag: "PickedStep", step: Option.some(0) }, board)[0].play.hold).toEqual(Option.none())
    const [moving] = run(board, [frame(1, 0), frame(1, 100)], first)
    const [cut] = Board.update(moving, { _tag: "PickedStep", step: Option.some(1) }, board)
    expect([cut.play.playing, cut.play.hold]).toEqual([Option.none(), Option.none()])
    expect(Board.shown(cut, board)).toEqual(Board.lit(cut, board))
  })

  it("ends a walk at a reader's press, Escape or a press on the ground, as at a pick, and shows the pin at once", () => {
    const board = flow()
    const [first] = Board.next(Board.init({ id: "b" }), board, { hold: 800 })
    const [holding] = run(board, [frame(1, 0), frame(1, 200)], first)
    for (const ended of [press("node:buyer"), key("Escape"), { _tag: "PressedGround" } as const]) {
      const [after] = Board.update(holding, ended, board)
      expect(after.play.hold, ended._tag).toEqual(Option.none())
      expect(Board.update(after, { _tag: "HoldEnded", ticket: 1 }, board)[1]).toEqual([])
    }
    const [moving] = run(board, [frame(1, 0), frame(1, 100)], first)
    const [cut, told] = Board.update(moving, press("node:label"), board)
    expect([cut.play.playing, cut.play.hold, cut.pinned, told]).toEqual([Option.none(), Option.none(), Option.some("node:label"), [{ _tag: "ChangedPin", pinned: Option.some("node:label") }]])
    expect(Board.shown(cut, board)).toEqual(Board.lit(cut, board))
    // With nothing playing or held, a press on the ground with nothing pinned leaves the same board.
    const still = Board.init({ id: "b" })
    expect(Board.update(still, { _tag: "PressedGround" }, board)[0]).toBe(still)
  })

  it("lets go of the hold on `Board.stopped`: the change ends where it was going, and the page isn't told", () => {
    const board = flow()
    const [first] = Board.next(Board.init({ id: "b" }), board, { hold: 800 })
    const [holding] = run(board, [frame(1, 0), frame(1, 200)], first)
    const stopped = Board.stopped(holding)
    expect(stopped.play.hold).toEqual(Option.none())
    expect(Board.update(stopped, { _tag: "HoldEnded", ticket: 1 }, board)).toEqual([stopped, []])
    const [mid] = run(board, [frame(1, 0)], first)
    const [ended, asked] = Board.update(Board.stopped(mid), frame(1, 200), board)
    expect([ended.play.playing, asked]).toEqual([Option.none(), []])
    expect(ended.step).toEqual(Option.some(0))
    // A board with nothing held is the same board.
    expect(Board.stopped(ended)).toBe(ended)
  })

  it("leaves a board whose type has no steps as it was when it's walked", () => {
    const model = Board.init({ id: "p" })
    const [walked, asked] = Board.next(model, pie(), { hold: 800 })
    expect(walked).toBe(model)
    expect(asked).toEqual([])
  })

  it("starts a change while one plays from the frame on screen, so nothing jumps", () => {
    const board = pie()
    const model = Board.init({ id: "p" })
    const rest = Board.lit(model, board)
    const dogs = Board.lit(run(board, [press("slice:Dogs")])[0], board)
    const cats = Board.lit(run(board, [press("slice:Cats")])[0], board)
    const [half] = run(board, [frame(1, 0), frame(1, 100)], Board.play(model, rest, dogs)[0])
    const onScreen = Board.shown(half, board)
    const [again] = Board.play(half, dogs, cats)
    expect(Option.getOrThrow(again.play.playing).plan).toEqual(Motion.plan(onScreen, cats, Motion.TRANSITION))
  })
})

describe("measure and zoom", () => {
  it("keeps the room and each card's size, and a measure that finds what it holds leaves the Model as it is", () => {
    const sizes = { "node:buyer": { height: 64 } }
    const [measured] = run(flow(), [{ _tag: "Measured", width: 480, sizes }])
    expect([measured.width, measured.sizes]).toEqual([Option.some(480), sizes])
    expect(Board.update(measured, { _tag: "Measured", width: 480, sizes: { "node:buyer": { height: 64 } } }, flow())[0]).toBe(measured)
  })

  it("draws each card at least as big as the page measured it, by its mark's id, and the board at the sizes it measured", () => {
    const height = (picture: Mark.Picture, id: string): number => Mark.bounds(picture.marks.find((mark) => mark.id === id)!).height
    const tall = { "node:buyer": { height: 150 } }
    const plain = Flowchart.type.draw(SOLD)
    expect(height(plain, "node:buyer")).toBeLessThan(150)
    expect(height(Flowchart.type.draw(SOLD, { sizes: tall }), "node:buyer")).toBeGreaterThanOrEqual(150)
    // A card that needs less than its words keeps their room, and a node nobody measured keeps its own.
    expect(height(Flowchart.type.draw(SOLD, { sizes: { "node:buyer": { height: 4 } } }), "node:buyer")).toBe(height(plain, "node:buyer"))
    expect(height(Flowchart.type.draw(SOLD, { sizes: tall }), "node:carrier")).toBe(height(plain, "node:carrier"))
    // The board draws at the sizes it measured.
    const [measured] = run(flow(), [{ _tag: "Measured", width: 900, sizes: tall }])
    expect(height(Board.drawn(measured, flow()), "node:buyer")).toBeGreaterThanOrEqual(150)
  })

  it("zooms by keys about the middle, by a wheel about the pointer, and pans, held a quarter in the room, for a page that allows it", () => {
    const board = pie([Board.zoom])
    const picture = Board.lit(Board.init({ id: "z" }), board)
    const [zoomed] = run(board, [key("+")])
    expect(zoomed.zoom.scale).toBe(1.25)
    expect(zoomed.zoom).toEqual(Board.bounded(Board.zoomedAbout(Board.UNZOOMED, 1.25, { x: picture.width / 2, y: picture.height / 2 }), picture.width, picture.height))
    expect(run(board, [key("0")], zoomed)[0].zoom).toEqual(Board.UNZOOMED)
    expect(run(board, [{ _tag: "Wheeled", by: 2, at: { x: 0, y: 0 } }])[0].zoom).toEqual({ scale: 2, x: 0, y: 0 })
    const [panned] = run(board, [{ _tag: "Panned", x: 10_000, y: 0 }])
    expect(panned.zoom.x).toBe(Math.round(picture.width * 0.75))
    expect(run(board, [key("ArrowLeft", undefined, true)])[0].zoom).toEqual({ scale: 1, x: 40, y: 0 })
    expect(run(pie([Board.pin]), [key("+")])[0].zoom).toEqual(Board.UNZOOMED)
  })
})

describe("a kind of the page's own", () => {
  it("takes the events it answers in the shape of Board.pin, and a board passes the rest to the next kind", () => {
    const counted: Board.Allow<Pie.Model> = {
      name: "count",
      pressable: (picture) => new Set(picture.marks.filter((mark: Mark.Mark) => mark.role === "legend").map((mark: Mark.Mark) => mark.id)),
      update: (model, event) => (event._tag === "Pressed" && event.id.startsWith("legend:") ? [{ ...model, said: `pressed ${event.id}` }, []] : undefined)
    }
    const board = pie([counted, Board.pin])
    expect(Board.seen(Board.init({ id: "p" }), board).order).toEqual(["slice:Fish", "slice:Dogs", "slice:Cats", "legend:Dogs", "legend:Cats", "legend:Fish"])
    expect(run(board, [press("legend:Cats")])[0].said).toBe("pressed legend:Cats")
    expect(run(board, [press("slice:Cats")])[0].pinned).toEqual(Option.some("slice:Cats"))
  })
})

describe("a page's boards, and what the board names", () => {
  it("gives a page a new board for an id it has none for, and the one it keeps for one it has, each pinned on its own", () => {
    const [kept] = run(flow(), [press("node:site")], Board.init({ id: "scheme" }))
    expect(Board.at({}, "scheme")).toEqual(Board.init({ id: "scheme" }))
    expect(Board.at({ scheme: kept }, "scheme")).toBe(kept)
    expect(Board.at({ scheme: kept }, "caught").pinned).toEqual(Option.none())
  })

  it("keeps a pinned line pinned when the diagram is edited under it, since a line's id names its ends and not its place", () => {
    const nodes = { buyer: { label: "Buyer" }, site: { label: "Label site" }, bank: { label: "Bank" } }
    const paid = [{ from: "buyer", to: "site", label: "pays" }, { from: "site", to: "bank", label: "deposits" }] as const
    const PAID = Flowchart.make({ title: "Paid", nodes, edges: paid })
    // The same diagram edited: a line comes first, so each line before it is one further on in `edges`.
    const EDITED = Flowchart.make({ title: "Paid", nodes, edges: [{ from: "buyer", to: "bank", label: "refunds" }, ...paid] })
    const board = (state: Flowchart.Model): Board.Of<Flowchart.Model> => ({ type: Flowchart.type, state, allow: [Board.pin] })
    const [pinned] = run(board(PAID), [press("edge:site>bank")])
    for (const state of [PAID, EDITED]) {
      const shown = opacities(Board.shown(pinned, board(state)))
      // A pinned line leaves itself and its two ends.
      expect([shown["edge:site>bank"], shown["node:site"], shown["node:bank"]]).toEqual([1, 1, 1])
      expect([shown["edge:buyer>site"], shown["node:buyer"]]).toEqual([FADED, FADED])
    }
  })

  it("says a part whose title is a sentence with one stop, leaving the stop to what the live region says after it", () => {
    const picture: Mark.Picture = {
      title: "Said",
      width: 200,
      height: 40,
      marks: [
        { id: "step:1", role: "marker", of: ["steps", 0], title: "Pays the site.", press: true, shape: { type: "box", x: 0, y: 0, width: 20, height: 20 } },
        { id: "card:Write", role: "card", of: ["cards", 0], press: true, shape: { type: "box", x: 40, y: 0, width: 60, height: 20 } },
        { id: "card:Write:label", role: "label", of: ["cards", 0, "label"], shape: { type: "text", x: 44, y: 4, width: 40, height: 12 }, words: { size: 12, lineHeight: 16, align: "start", width: 40, height: 12, lines: [{ runs: [{ text: "Write" }], width: 40, baseline: 10 }] } }
      ]
    }
    expect(Board.spoken(picture, "step:1")).toBe("Pays the site")
    expect(Board.spoken(picture, "card:Write")).toBe("Write")
  })
})

describe("a flowchart on the board is the flowchart's own drawing", () => {
  it("draws a line from a box back to itself as the flowchart does, a loop beside its box, in every room", () => {
    // The old board laid a flow out itself and drew no loop; the board now draws the picture its type draws.
    const looped = Result.getOrThrow(Mermaid.Flowchart.decode("flowchart LR\n  a[Ask] --> b[Check]\n  b -->|again| b\n  b --> c[Done]"))
    const board: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: looped, allow: [Board.pin] }
    for (const width of [undefined, 900, 390]) {
      const model = width === undefined ? Board.init({ id: "b" }) : run(board, [{ _tag: "Measured", width, sizes: {} }])[0]
      const loop = Board.drawn(model, board).marks.find((mark) => mark.id === "edge:b>b")
      expect(loop, `a loop in a room of ${width}`).toBeDefined()
      expect(loop).toEqual(Flowchart.type.draw(looped, width === undefined ? {} : { room: width }).marks.find((mark) => mark.id === "edge:b>b"))
    }
  })
})

describe("a legend's kind", () => {
  it("lights its kind through the one look when a reader pins the legend's entry for it: the kind's parts, its lines' ends and the lines that touch its parts", () => {
    const at = (x: number): Mark.Shape => ({ type: "box", x, y: 0, width: 40, height: 20 })
    const node = (index: number, extra: Partial<Mark.Mark> = {}): Mark.Mark => ({ id: `node:${"abcd"[index]}`, role: "node", of: ["nodes", index], press: true, shape: at(index * 80), ...extra })
    const line = (from: number, to: number, index: number, extra: Partial<Mark.Mark> = {}): Mark.Mark => ({
      id: `edge:${"abcd"[from]}>${"abcd"[to]}`,
      role: "edge",
      of: ["edges", index],
      joins: [["nodes", from], ["nodes", to]],
      press: true,
      shape: { type: "path", segments: [["M", from * 80 + 40, 10], ["L", to * 80, 10]] },
      ...extra
    })
    const entry = (kind: string, index: number): ReadonlyArray<Mark.Mark> => [
      { id: `legend:${kind}`, role: "legend", of: ["kinds", index], kind, press: true, shape: { type: "box", x: index * 80, y: 40, width: 12, height: 12 } },
      { id: `legend:${kind}:label`, role: "legend-label", of: ["kinds", index, "label"], shape: { type: "text", x: index * 80 + 16, y: 40, width: 40, height: 12 } }
    ]
    const picture: Mark.Picture = {
      title: "Money",
      width: 320,
      height: 60,
      marks: [
        node(0, { kind: "money" }), node(1), node(2), node(3),
        line(0, 1, 0), line(1, 2, 1, { kind: "money" }), line(2, 3, 2),
        ...entry("money", 0), ...entry("goods", 1)
      ]
    }
    const board: Board.Of<Mark.Picture> = { type: { draw: (state) => state }, state: picture, allow: [Board.pin] }
    const [pinned, told] = run(board, [press("legend:money")])
    expect([pinned.pinned, told]).toEqual([Option.some("legend:money"), [{ _tag: "ChangedPin", pinned: Option.some("legend:money") }]])
    const shown = opacities(Board.shown(pinned, board))
    // The kind's node and line, the ends of its line and the line that touches its node; the entry and its words.
    expect(["node:a", "edge:b>c", "node:b", "node:c", "edge:a>b", "legend:money", "legend:money:label"].map((id) => shown[id])).toEqual([1, 1, 1, 1, 1, 1, 1])
    expect(["node:d", "edge:c>d", "legend:goods", "legend:goods:label"].map((id) => shown[id])).toEqual(Array(4).fill(FADED))
  })
})

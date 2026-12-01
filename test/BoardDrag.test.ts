/**
 * A drag as a kind a board allows, through `Board.update` with no DOM. A pointer presses, moves and lets go; the
 * keys pick up, walk and drop; and the frames of the motion a drop plays. The drags are dragology's list, slider,
 * dial and chain of links, and the drag each type's Schema gives on a kanban, a pie and a flowchart. The board
 * keeps a drag as plain data and asks the page to keep a drop (`Dropped`), which the page here does.
 */
import { describe, expect, it } from "@effect/vitest"
import { Option, Schema } from "effect"
import { Mark, Motion, Picture as PictureOps } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Drag } from "effect-diagram/drag"
import { TestDrag } from "effect-diagram/testing"
import { Flowchart, Kanban, Pie } from "effect-diagram/types"
import { hundred } from "../bench/drag.ts"
import * as ChainOfLinks from "../examples/drag/chainOfLinks.ts"
import * as ReorderableList from "../examples/drag/reorderableList.ts"
import * as RotaryDial from "../examples/drag/rotaryDial.ts"
import * as Slider from "../examples/drag/slider.ts"

type List = ReorderableList.State

const START: List = { items: ["Apples", "Bananas", "Cherries", "Dates"] }

const LIST = Drag.allow({ drag: ReorderableList.drag })

const list = (state: List = START, allow: ReadonlyArray<Board.Allow<List>> = [LIST]): Board.Of<List> => ({ type: { draw: ReorderableList.draw }, state, allow })

/** The board after these events, with the page keeping each drop, and every request on the way. */
const run = <S>(board: Board.Of<S>, events: ReadonlyArray<Board.Event>, model: Board.Model = Board.init({ id: "b" })) => {
  let current = { model, state: board.state }
  const asked: Array<Board.Request<S>> = []
  for (const event of events) {
    const [next, requests] = Board.update(current.model, event, { ...board, state: current.state })
    asked.push(...requests)
    const dropped = requests.find((request) => request._tag === "Dropped")
    current = { model: next, state: dropped?._tag === "Dropped" ? dropped.state : current.state }
  }
  return { ...current, asked, tags: asked.map((request) => request._tag) }
}

const grab = (id: string, at: Mark.Point): Board.Event => ({ _tag: "Grabbed", id, at })
const moveTo = (at: Mark.Point): Board.Event => ({ _tag: "Moved", at })
const release = (at: Mark.Point): Board.Event => ({ _tag: "Released", at })
const key = (name: string, id?: string, shift = false): Board.Event => ({ _tag: "Key", key: name, id: Option.fromUndefinedOr(id), shift })
const frame = (ticket: number, now: number, isReduced = false): Board.Event => ({ _tag: "Frame", ticket, now, isReduced })

const middleOf = (picture: Mark.Picture, id: string): Mark.Point => Mark.middle(PictureOps.find(picture, id)!)

const APPLES = ReorderableList.itemId("Apples")
const BANANAS = ReorderableList.itemId("Bananas")
const at = middleOf(ReorderableList.draw(START), APPLES)

/** The state a drop would leave now: what Enter drops for a part the keys hold. */
const dropNow = <S>(board: Board.Of<S>, model: Board.Model): S => run(board, [key("Enter")], model).state

describe("a drag by the pointer", () => {
  it("holds the part at a press, and the preview leaves it where it was", () => {
    const { model, asked } = run(list(), [grab(APPLES, at)])
    const held = Option.getOrThrow(model.held)
    expect([held.part, held.grabbed, held.by]).toEqual([APPLES, APPLES, "pointer"])
    expect(held.anchor).toEqual({ x: 0.5, y: 0.5 })
    expect(middleOf(Board.shown(model, list()), APPLES)).toEqual(at)
    expect(asked).toEqual([])
  })

  it("steps at each move: the part follows the pointer and the list makes room", () => {
    const { model } = run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 100 })])
    expect(middleOf(Option.getOrThrow(model.held).shown, APPLES)).toEqual({ x: at.x, y: at.y + 100 })
    const { state, tags } = run(list(), [release({ x: at.x, y: at.y + 100 })], model)
    expect(state.items).toEqual(["Bananas", "Cherries", "Apples", "Dates"])
    expect(tags[0]).toBe("Dropped")
  })

  it("asks the page to keep the state the step reached at a release, and plays the drop from the next frame", () => {
    const { model, state, tags } = run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 60 }), release({ x: at.x, y: at.y + 100 })])
    expect(Option.isNone(model.held)).toBe(true)
    expect(state.items).toEqual(["Bananas", "Cherries", "Apples", "Dates"])
    expect(tags.filter((tag) => tag === "Dropped")).toHaveLength(1)
    expect(Option.isSome(model.play.playing)).toBe(true)
    expect(tags.at(-1)).toBe("Frame")
    expect(model.said).toBe("Apples, dropped.")
  })

  it("asks nothing of the page when the drop is the state as it was", () => {
    const { state, model, tags } = run(list(), [grab(APPLES, at), moveTo({ x: at.x + 5, y: at.y + 5 }), release({ x: at.x + 5, y: at.y + 5 })])
    expect(tags).not.toContain("Dropped")
    expect(state).toBe(START)
    expect(model.said).toBe("Apples, put back.")
  })

  it("takes a press let go where it was, or within the slop, as a press: nothing held, moved or said, and the part pinned where the page pins, as the pin says", () => {
    for (const to of [at, { x: at.x + 2, y: at.y - 1 }]) {
      const still = run(list(), [grab(APPLES, at), moveTo(to), release(to)])
      expect(Option.isNone(still.model.held)).toBe(true)
      expect(Option.isNone(still.model.play.playing)).toBe(true)
      expect([still.model.said, still.tags]).toEqual(["", []])
      const pinned = run(list(START, [Board.pin, LIST]), [grab(APPLES, at), moveTo(to), release(to)])
      expect([pinned.model.pinned, pinned.model.said]).toEqual([Option.some(APPLES), "Apples, pinned."])
      expect(pinned.tags).toEqual(["ChangedPin"])
    }
  })

  it("holds still inside the slop, and once past it the drag is a drag even back at the press", () => {
    const inside = run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 3 })])
    expect(Option.getOrThrow(inside.model.held).isMoved).toBe(false)
    const back = run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 30 }), moveTo(at), release(at)])
    expect(back.tags).not.toContain("Dropped")
    expect(back.model.said).toBe("Apples, put back.")
  })

  it("puts the part back when the drag is cancelled, from where it was on screen", () => {
    const { tags, model } = run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 100 }), { _tag: "Cancelled" }])
    expect(tags).not.toContain("Dropped")
    expect(Option.isNone(model.held)).toBe(true)
    expect(Option.isSome(model.play.playing)).toBe(true)
  })

  it("ignores a press on a part the page has no drag for", () => {
    const { model, asked } = run(list(), [grab("nothing", at)])
    expect(Option.isNone(model.held)).toBe(true)
    expect(asked).toEqual([])
  })

  it("blends a change of branch a frame at a time, and never the part held", () => {
    // Apples past Bananas: the list's order changes, which is a change of branch.
    const { model, tags } = run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 50 })])
    expect(Option.isSome(model.play.playing)).toBe(true)
    expect(tags).toEqual(["Frame"])
    const shown = Board.shown(model, list())
    expect(middleOf(shown, APPLES)).toEqual({ x: at.x, y: at.y + 50 })
    // Bananas starts where it was, under the pointer's way, and slides up.
    expect(middleOf(shown, BANANAS)).toEqual(middleOf(ReorderableList.draw(START), BANANAS))
  })

  it("keeps the drag as data a page can write down and read back, and drops the same from it", () => {
    const { model } = run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 60 })])
    const written = Schema.encodeSync(Schema.toCodecJson(Board.Model))(model)
    const read = Schema.decodeSync(Schema.toCodecJson(Board.Model))(JSON.parse(JSON.stringify(written)))
    // A kind made again knows nothing of the drag but what the Model says.
    const again = list(START, [Drag.allow({ drag: ReorderableList.drag })])
    expect(run(again, [release({ x: at.x, y: at.y + 100 })], read).state.items).toEqual(["Bananas", "Cherries", "Apples", "Dates"])
  })
})

describe("a drop's motion", () => {
  const dropped = () => run(list(), [grab(APPLES, at), moveTo({ x: at.x, y: at.y + 100 }), release({ x: at.x + 30, y: at.y + 100 })])

  it("moves the part from where it was let go to its place, a frame at a time, and ends on the page's own picture", () => {
    const { model, state } = dropped()
    const board = list(state)
    const home = middleOf(ReorderableList.draw(state), APPLES)
    // The pointer let go 30 across and 4 down from the middle of the place the item drops into.
    const away = { x: home.x + 30, y: home.y + 4 }
    expect(middleOf(Board.shown(model, board), APPLES)).toEqual(away)
    // The first frame is the motion's start, so the part is still where it was let go.
    const first = run(board, [frame(model.play.tickets, 1000)], model)
    expect(middleOf(Board.shown(first.model, board), APPLES)).toEqual(away)
    expect(first.tags).toEqual(["Frame"])
    // Half of the 200 ms gone, eased: an eighth of the way is left.
    const half = run(board, [frame(model.play.tickets, 1100)], first.model)
    const left = 1 - Motion.ease("cubic-out", 0.5)
    const shown = middleOf(Board.shown(half.model, board), APPLES)
    expect([shown.x, shown.y]).toEqual([home.x + 30 * left, home.y + 4 * left])
    const done = run(board, [frame(model.play.tickets, 1200)], half.model)
    expect(Option.isNone(done.model.play.playing)).toBe(true)
    expect(done.asked).toEqual([])
    expect(Board.shown(done.model, board)).toEqual(Board.lit(done.model, board))
  })

  it("starts from what is on screen, so a part a change of branch was still moving doesn't jump", () => {
    const to = { x: at.x, y: at.y + 50 }
    const moved = run(list(), [grab(APPLES, at), moveTo(to)])
    const ticket = moved.model.play.tickets
    const blending = run(list(), [frame(ticket, 0), frame(ticket, 60)], moved.model)
    const before = middleOf(Board.shown(blending.model, list()), BANANAS)
    const from = middleOf(ReorderableList.draw(START), BANANAS)
    const end = middleOf(Option.getOrThrow(blending.model.held).shown, BANANAS)
    expect(before.y).toBeLessThan(from.y)
    expect(before.y).toBeGreaterThan(end.y)
    const let_go = run(list(), [release(to)], blending.model)
    expect(Option.isSome(let_go.model.play.playing)).toBe(true)
    expect(middleOf(Board.shown(let_go.model, list(let_go.state)), BANANAS)).toEqual(before)
  })

  it("lets go of a frame for a motion that has ended, and ends at once for a reader who asks for less motion", () => {
    const { model, state } = dropped()
    const ticket = model.play.tickets
    expect(run(list(state), [frame(ticket - 1, 1000)], model).model).toBe(model)
    expect(Option.isNone(run(list(state), [frame(ticket, 1000, true)], model).model.play.playing)).toBe(true)
  })

  it("turns a part back as an angle, a frame at a time, and stops at the end", () => {
    // The dial put back: its hand turns back.
    type Dial = RotaryDial.State
    const start: Dial = RotaryDial.example.initial
    const dial: Board.Of<Dial> = { type: { draw: RotaryDial.draw }, state: start, allow: [Drag.allow({ drag: RotaryDial.example.drag })] }
    const picture = RotaryDial.draw(start)
    const hand = PictureOps.find(picture, "dial:hand")!
    const grabbed = Mark.middle(hand)
    const turning = run(dial, [grab(hand.id, grabbed), moveTo({ x: grabbed.x + 120, y: grabbed.y + 120 })])
    const turned = Option.getOrThrow(turning.model.held).shown
    const back = run(dial, [{ _tag: "Cancelled" }], turning.model)
    const ticket = back.model.play.tickets
    const half = run(dial, [frame(ticket, 0), frame(ticket, 100)], back.model)
    expect(half.tags).toEqual(["Frame", "Frame"])
    const angle = (shown: Mark.Picture) => shown.marks.find((mark) => mark.id === hand.id)?.turn?.angle ?? 0
    const now = angle(Board.shown(half.model, dial))
    expect(now).toBeGreaterThan(angle(picture))
    expect(now).toBeLessThan(angle(turned))
    expect(Option.isNone(run(dial, [frame(ticket, 250)], half.model).model.play.playing)).toBe(true)
  })
})

describe("a drag by the keyboard", () => {
  it("picks up with Space, walks to the next place with an arrow, and drops with Enter", () => {
    const picked = run(list(), [key(" ", APPLES)])
    expect(Option.getOrThrow(picked.model.held).by).toBe("keyboard")
    expect(picked.model.said).toBe("Apples, held.")
    const walked = run(list(), [key("ArrowDown", APPLES)], picked.model)
    expect(dropNow(list(), walked.model).items).toEqual(["Bananas", "Apples", "Cherries", "Dates"])
    const twice = run(list(), [key("ArrowDown", APPLES)], walked.model)
    expect(dropNow(list(), twice.model).items).toEqual(["Bananas", "Cherries", "Apples", "Dates"])
    expect(run(list(), [key("Enter", APPLES)], twice.model).state.items).toEqual(["Bananas", "Cherries", "Apples", "Dates"])
  })

  it("moves a part back with the first arrow after the arrows ran it into its limit", () => {
    // The slider's thumb stops at 240, the end of its track. An arrow that pushes on from there moves nothing,
    // and the next arrow back moves the thumb from where it is, not from where the pushes would have taken it.
    const slider: Board.Of<Slider.State> = { type: { draw: Slider.draw }, state: { value: 230 }, allow: [Drag.allow({ drag: Slider.example.drag })] }
    let model = Board.init({ id: "slider" })
    const arrow = (name: string): number => {
      model = run(slider, [key(name, "thumb")], model).model
      // The solver's answer, to a thousandth of a pixel.
      return Math.round(dropNow(slider, model).value * 1000) / 1000
    }
    arrow(" ")
    expect([1, 2, 3, 4, 5].map(() => arrow("ArrowRight"))).toEqual([238, 240, 240, 240, 240])
    expect([1, 2, 3].map(() => arrow("ArrowLeft"))).toEqual([232, 224, 216])
  })

  it("puts the part back with Escape", () => {
    const { tags, model } = run(list(), [key(" ", APPLES), key("ArrowDown", APPLES), key("Escape", APPLES)])
    expect(tags).not.toContain("Dropped")
    expect(Option.isNone(model.held)).toBe(true)
  })

  it("moves between the parts with the arrows while nothing is held, and focuses the next", () => {
    const { model, asked } = run(list(), [key("ArrowDown", APPLES)])
    expect(model.cursor).toEqual(Option.some(BANANAS))
    expect(asked).toEqual([{ _tag: "Focus", id: BANANAS }])
    expect(run(list(), [key("End", APPLES)]).model.cursor).toEqual(Option.some(ReorderableList.itemId("Dates")))
  })

  it("keeps the focus on the part the keys drag, which a new order moves in the page", () => {
    const { model, asked } = run(list(), [key(" ", APPLES), key("ArrowDown", APPLES), key(" ", APPLES)])
    // A focus after the pick, the nudge and the drop; the drop's motion focuses it again when it ends.
    expect(asked.filter((request) => request._tag === "Focus")).toHaveLength(3)
    expect(model.play.focus).toEqual(Option.some(APPLES))
    const ended = run(list(), [frame(model.play.tickets, 0, true)], model)
    expect(Option.isNone(ended.model.play.playing)).toBe(true)
    expect(ended.asked).toEqual([{ _tag: "Focus", id: APPLES }])
  })

  it("leaves the arrows alone during a pointer's drag", () => {
    const { model } = run(list(), [grab(APPLES, at), key("ArrowDown", APPLES)])
    expect(run(list(), [release(at)], model).state).toBe(START)
  })

  it("leaves Enter to a pin the page names first, and picks the part up with Space", () => {
    const both = list(START, [Board.pin, LIST])
    const entered = run(both, [key("Enter", APPLES)])
    expect([entered.model.pinned, entered.model.held]).toEqual([Option.some(APPLES), Option.none()])
    const spaced = run(both, [key(" ", APPLES)])
    expect([spaced.model.pinned, Option.getOrThrow(spaced.model.held).by]).toEqual([Option.none(), "keyboard"])
  })
})

describe("a press's preparation", () => {
  it("asks for a part's targets to be worked out when the pointer comes over it or the keys focus it, where the page drags it", () => {
    expect(run(list(), [{ _tag: "Hovered", id: Option.some(APPLES) }]).asked).toEqual([{ _tag: "ChangedHover", hover: Option.some(APPLES) }, { _tag: "Prepare", part: APPLES }])
    expect(run(list(), [{ _tag: "Focused", id: BANANAS }]).tags).toEqual(["ChangedHover", "Prepare"])
    expect(run(list(), [{ _tag: "Hovered", id: Option.some("nothing") }]).tags).toEqual(["ChangedHover"])
  })

  it("gives the work as a kind's steps, which leave a press nothing to place", () => {
    const model = Board.init({ id: "b" })
    const steps = LIST.prepare?.(model, list(), BANANAS)
    let count = 0
    while (steps !== undefined && steps.next().done !== true) count += 1
    expect(count).toBeGreaterThan(0)
  })
})

describe("a chain", () => {
  it("drops what the drag reached from each place it started again, as Drag's own move finds it", () => {
    type Chain = ChainOfLinks.State
    const start: Chain = ChainOfLinks.example.initial
    const chain: Board.Of<Chain> = { type: { draw: ChainOfLinks.draw }, state: start, allow: [Drag.allow({ drag: ChainOfLinks.drag })] }
    const dot = ChainOfLinks.dotId(4)
    const from = middleOf(ChainOfLinks.draw(start), dot)
    const way = [10, 20, 40, 60].map((by) => ({ x: from.x + by, y: from.y - by }))
    const { model } = run(chain, [grab(dot, from), ...way.map(moveTo)])
    expect(Option.getOrThrow(model.held).chains.length).toBeGreaterThan(1)
    // Drag's own run of the same points, from the same press.
    const context: Drag.Context<Chain> = { draw: Board.drawer(model, chain), part: dot, anchor: { x: 0.5, y: 0.5 }, start, drag: ChainOfLinks.drag }
    let held = Drag.press(ChainOfLinks.drag(start, dot)!, context)
    let step = Drag.move(held, from).step
    for (const point of way) ({ held, step } = Drag.move(held, point))
    const kept = run(chain, [release(way.at(-1)!)], model)
    expect(kept.state).toEqual(step.drop)
    // And from the Model alone, with a kind that kept nothing.
    const fresh: Board.Of<Chain> = { ...chain, allow: [Drag.allow({ drag: ChainOfLinks.drag })] }
    expect(run(fresh, [release(way.at(-1)!)], model).state).toEqual(step.drop)
  })
})

describe("the drag a type's Schema gives, on any type", () => {
  /** A drag of a part to where a state puts it, as the board draws that state, and the state the page then keeps. */
  const dragTo = <S>(board: Board.Of<S>, part: string, target: S): S => {
    const model = Board.init({ id: "d" })
    const draw = Board.drawer(model, board)
    const mark = PictureOps.find(draw(board.state), part)!
    const from = Mark.middle(mark)
    const to = Drag.grabIn(PictureOps.find(draw(target), part)!, Drag.anchorOf(mark, from))
    const { state, tags } = run(board, [grab(part, from), moveTo(to), release(to)], model)
    expect(tags).toContain("Dropped")
    return state
  }

  it("moves a kanban's card into another column", () => {
    const work = Kanban.make({ title: "Work", columns: [{ label: "Todo", cards: [{ label: "Write" }, { label: "Test" }] }, { label: "Done", cards: [{ label: "Ship" }] }] })
    const drag = Drag.of(Kanban)
    const board: Board.Of<Kanban.Model> = { type: Kanban.type, state: work, allow: [drag] }
    expect(Board.seen(Board.init({ id: "k" }), board).look(PictureOps.find(Kanban.type.draw(work), "card:Write")!).isGrabbable).toBe(true)
    const target = drag.moves(work, ["columns", 0, "cards", 0]).states.map((moved) => moved.state).find((state) => state.columns[1]?.cards.some((card) => card.label === "Write") === true)!
    expect(dragTo(board, "card:Write", target)).toEqual(target)
  })

  it("reorders a pie's slices, leaving their values the data", () => {
    const pets = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2], ["Fish", 1]] })
    const drag = Drag.of(Pie)
    const board: Board.Of<Pie.Model> = { type: Pie.type, state: pets, allow: [drag] }
    const target = drag.moves(pets, ["slices", 2]).states.map((moved) => moved.state).find((state) => state.slices[0]?.label === "Fish")!
    const kept = dragTo(board, "slice:Fish", target)
    expect(kept.slices.map((slice) => [slice.label, slice.value])).toEqual([["Fish", 1], ["Dogs", 3], ["Cats", 2]])
  })

  it("moves a flowchart's node into a group", () => {
    const grouped = Flowchart.make({
      title: "Grouped",
      nodes: { a: { label: "Alpha" }, b: { label: "Beta", group: "g" }, c: { label: "Gamma" } },
      groups: { g: { label: "Group" } },
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }]
    })
    const drag = Drag.of(Flowchart)
    const board: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: grouped, allow: [drag] }
    const target = drag.moves(grouped, ["nodes", 0]).states.map((moved) => moved.state).find((state) => state.nodes.find((node) => node.id === "a")?.group === "g")!
    expect(dragTo(board, "node:a", target).nodes.find((node) => node.id === "a")?.group).toBe("g")
  })
})

describe("a board's drag of a type that places without paint", () => {
  const FLOW = Flowchart.make({
    title: "Mail",
    lanes: { post: { label: "Post" }, home: { label: "Home" } },
    layout: { type: "columns" },
    nodes: { drop: { label: "Drop off", lane: "post" }, sort: { label: "Sort", lane: "post" }, route: { label: "Route", lane: "post" }, carry: { label: "Carry", lane: "home" }, hand: { label: "Hand over", lane: "home" } },
    edges: [{ from: "drop", to: "sort" }, { from: "sort", to: "route" }, { from: "route", to: "carry" }, { from: "carry", to: "hand" }]
  })
  const DRAG = Drag.of(Flowchart)

  /** The flowchart as a board draws it, each of its drawings and placements counted, a fresh type each time. */
  const counted = (places = true) => {
    const count = { draws: 0, places: 0 }
    const type: Board.Draws<Flowchart.Model> = {
      ...Flowchart.type,
      draw: (model, options) => {
        count.draws += 1
        return Flowchart.type.draw(model, options)
      },
      place: places ? (model, options) => {
        count.places += 1
        return Flowchart.type.place?.(model, options) ?? Flowchart.type.draw(model, options)
      } : undefined
    }
    return { board: { type, state: FLOW, allow: [DRAG] } satisfies Board.Of<Flowchart.Model>, count }
  }

  const from = middleOf(Flowchart.type.draw(FLOW), "node:sort")
  const to = middleOf(Flowchart.type.draw(FLOW), "node:hand")
  const way = [0.1, 0.4, 0.8, 1].map((share) => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share + 20 }))

  it("probes each state a press on a node tries by the board's placement of it, and draws only the states it shows", () => {
    const { board, count } = counted()
    const model = Board.init({ id: "p" })
    Board.drawn(model, board)
    const drawn = count.draws
    run(board, [grab("node:sort", from)], model)
    expect(count.places).toBeGreaterThan(4)
    expect(count.draws - drawn).toBeLessThanOrEqual(1)
  })

  it("drops, shows and asks what a drag that draws each state does, on the same moves", () => {
    const events = [grab("node:sort", from), ...way.map(moveTo), release(way.at(-1)!)]
    const placed = counted()
    const drawn = counted(false)
    const [byPlace, byDraw] = [run(placed.board, events), run(drawn.board, events)]
    expect(byPlace.state).toEqual(byDraw.state)
    expect(byPlace.state).not.toEqual(FLOW)
    expect(byPlace.tags).toEqual(byDraw.tags)
    expect(placed.count.places).toBeGreaterThan(0)
    expect(drawn.count.places).toBe(0)
    for (const at of way.keys()) {
      const [one, other] = [run(placed.board, events.slice(0, at + 2)), run(drawn.board, events.slice(0, at + 2))]
      expect(Option.getOrUndefined(one.model.held)?.shown, `move ${at}`).toEqual(Option.getOrUndefined(other.model.held)?.shown)
    }
  })

  it("finds a line, which no placement runs, in each state's drawing, and drops it where a drag that draws each state does", () => {
    const line = middleOf(Flowchart.type.draw(FLOW), "edge:route>carry")
    const events = [grab("edge:route>carry", line), ...way.map(moveTo), release(way.at(-1)!)]
    const placed = counted()
    const drawn = counted(false)
    const [byPlace, byDraw] = [run(placed.board, events), run(drawn.board, events)]
    expect([byPlace.state, byPlace.tags]).toEqual([byDraw.state, byDraw.tags])
    expect(placed.count.draws).toBeGreaterThan(4)
  })

  it("places every candidate state without painting on a hundred-node flowchart press", () => {
    expect(TestDrag.press(Flowchart, hundred, "node:n41")).toEqual(Option.some({ draws: 0, placed: 185, placements: 183 }))
  })
})

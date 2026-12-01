/**
 * The same frames in the Effect UI board and the core: each of dragology's nine examples and three flowcharts
 * dragged by the pointer and by the keys, each event driven through core `Board.update` and through the Effect UI
 * board's `update`, as a page would. After every event, and every frame the drag plays, the two boards' Models are
 * the same, so is the picture each shows (`Board.shown`) and the state each keeps, and the page has been told the
 * same. Both run on the core's `update`, so this holds the Effect UI binding to adding nothing to it.
 */
import { Component } from "@effect/ui"
import { Story } from "@effect/ui/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { Mark, Picture as PictureOps } from "effect-diagram"
import { Board as Core } from "effect-diagram/board"
import { Drag } from "effect-diagram/drag"
import { Board as EffectUi } from "effect-diagram/ui"
import { EXAMPLES, LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"

/** A figure a reader drags: its state at the start, what draws it, and the drag the page allows. */
type Figure = Readonly<{ id: string; initial: unknown; type: Core.Draws<unknown>; allow: ReadonlyArray<Core.Allow<unknown>> }>

// The flowchart in its forms but its rail, as the drag-frames sketch draws it, so its parts drag at any width.
const UNRAILED: Core.Draws<Flowchart.Model> = {
  ...Flowchart.type,
  draw: (diagram, at) => Flowchart.type.draw(diagram, { ...at, forms: Flowchart.forms(diagram).filter((form) => form.reader !== true) })
}
const FLOWCHART_DRAG = Drag.of(Flowchart)

const FIGURES: ReadonlyArray<Figure> = [
  ...EXAMPLES.map((example): Figure => ({ id: example.id, initial: example.initial, type: { draw: example.draw }, allow: [Drag.allow<unknown>({ drag: example.drag, check: example.check })] })),
  ...[["ptr-feeds", Ptr.feeds], ["labelsbank-links", LabelsBank.links], ["where-every-record", Where.everyRecord]].map(
    ([id, diagram]): Figure => ({ id: String(id), initial: diagram, type: UNRAILED, allow: [FLOWCHART_DRAG] })
  )
]

/** A core-driven page of one board: its Model and the state it keeps, and what the board told it at the last event. */
type Page = Readonly<{ board: Core.Model; state: unknown; told: ReadonlyArray<unknown> }>

const boardOf = (figure: Figure, state: unknown): Core.Of<unknown> => ({ type: figure.type, state, allow: figure.allow })

const stepCore = (figure: Figure, page: Page, event: Core.Event): Page => {
  const [board, requests] = Core.update(page.board, event, boardOf(figure, page.state))
  let state = page.state
  const told: Array<unknown> = []
  for (const request of requests) {
    if (request._tag === "Focus" || request._tag === "Frame" || request._tag === "Hold" || request._tag === "Prepare") continue
    if (request._tag === "Dropped") state = request.state
    told.push(request)
  }
  return { board, state, told }
}

/** What a reader does, read off the board as it stands: each step an event, or none when the board offers none. */
type Script = ReadonlyArray<(page: Page) => Core.Event | undefined>

/** The parts a reader can take hold of, by their ids, a flowchart's nodes first: those the drag lets a pointer grab. */
const partsOf = (figure: Figure, page: Page): ReadonlyArray<string> => {
  const board = boardOf(figure, page.state)
  const picture = Core.shown(page.board, board)
  const isNode = (id: string): number => (id.startsWith("node:") ? 0 : 1)
  return [...(figure.allow[0]?.grabbable?.(picture, board) ?? [])].filter((id) => PictureOps.find(picture, id) !== undefined).sort((a, b) => isNode(a) - isNode(b) || a.localeCompare(b))
}

const middleOf = (figure: Figure, page: Page, id: string): Mark.Point =>
  Mark.middle(PictureOps.find(Core.shown(page.board, boardOf(figure, page.state)), id)!)

/** The pointer pressed on the part `pick` names, moved along each leg in twelve steps, and let go at the end of the last. */
const byPointer = (figure: Figure, pick: number, legs: ReadonlyArray<Mark.Point>) => (): Script => {
  let part: string | undefined
  let from: Mark.Point = { x: 0, y: 0 }
  const points = legs.flatMap((leg, index) => {
    const start = index === 0 ? { x: 0, y: 0 } : legs[index - 1]!
    return Array.from({ length: 12 }, (_, step) => ({ x: start.x + ((leg.x - start.x) * (step + 1)) / 12, y: start.y + ((leg.y - start.y) * (step + 1)) / 12 }))
  })
  const end = legs[legs.length - 1]!
  return [
    (page) => {
      part = partsOf(figure, page)[pick]
      if (part === undefined) return undefined
      from = middleOf(figure, page, part)
      return { _tag: "Grabbed", id: part, at: from }
    },
    ...points.map((by) => (): Core.Event | undefined => (part === undefined ? undefined : { _tag: "Moved", at: { x: from.x + by.x, y: from.y + by.y } })),
    () => (part === undefined ? undefined : { _tag: "Released", at: { x: from.x + end.x, y: from.y + end.y } })
  ]
}

/** The keys: Space picks up the part `pick` names, the arrows walk it, and Enter drops it. */
const byKeys = (figure: Figure, pick: number, arrows: ReadonlyArray<string>) => (): Script => {
  let part: string | undefined
  const key = (name: string) => (): Core.Event | undefined => (part === undefined ? undefined : { _tag: "Key", key: name, id: Option.some(part), shift: false })
  return [
    (page) => {
      part = partsOf(figure, page)[pick]
      return part === undefined ? undefined : { _tag: "Key", key: " ", id: Option.some(part), shift: false }
    },
    ...arrows.map(key),
    key("Enter")
  ]
}

/** The ways a pointer goes and the arrows the keys press, tried in turn on each of the first six parts for one that drops a new state. */
const PICKS = [0, 1, 2, 3, 4, 5]
const LEGS: ReadonlyArray<ReadonlyArray<Mark.Point>> = [
  [{ x: 48, y: 36 }, { x: -30, y: 72 }],
  ...[120, 260].flatMap((far) => [{ x: far, y: 0 }, { x: 0, y: far }, { x: -far, y: 0 }, { x: 0, y: -far }].map((leg) => [leg])),
  [{ x: 90, y: 90 }]
]
const ARROWS: ReadonlyArray<ReadonlyArray<string>> = [
  ["ArrowDown", "ArrowRight", "ArrowDown"],
  ...["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].flatMap((arrow) => [[arrow], [arrow, arrow], [arrow, arrow, arrow]])
]

/** Runs a script on the core board alone, as `both` runs it, and says whether the page was asked to keep a drop. */
const drops = (figure: Figure, script: Script): boolean => {
  let page: Page = { board: Core.init({ id: figure.id }), state: figure.initial, told: [] }
  let dropped = false
  let now = 0
  const step = (event: Core.Event) => {
    page = stepCore(figure, page, event)
    dropped ||= page.told.some((told) => (told as { _tag: string })._tag === "Dropped")
  }
  const frame = () =>
    Option.match(page.board.play.playing, {
      onNone: () => false,
      onSome: ({ ticket }) => {
        step({ _tag: "Frame", ticket, now: (now += 16), isReduced: false })
        return true
      }
    })
  for (const next of script) {
    const event = next(page)
    if (event !== undefined) step(event)
    frame()
  }
  for (let count = 0; count < 100 && frame(); count++);
  return dropped
}

/** The first of the scripts that drops a new state, or the first where none does. */
const dropping = (figure: Figure, scripts: ReadonlyArray<() => Script>): Readonly<{ script: Script; drops: boolean }> => {
  const found = scripts.find((make) => drops(figure, make()))
  return { script: (found ?? scripts[0]!)(), drops: found !== undefined }
}

/**
 * Runs a script on both boards, a frame after each step while a change plays and then frames until none does, and
 * holds the two to each other after every event. Gives how many events each board took, and how many were frames.
 */
const both = (figure: Figure, script: Script) =>
  Effect.gen(function*() {
    let page: Page = { board: Core.init({ id: figure.id }), state: figure.initial, told: [] }
    const s = yield* Story.make(EffectUi.Board, { id: figure.id, ...boardOf(figure, figure.initial) })
    let now = 0
    let events = 0
    let frames = 0
    const step = (event: Core.Event) => {
      page = stepCore(figure, page, event)
      s.send(EffectUi.BoardMessage.Received({ event }))
      events++
      if (event._tag === "Frame") frames++
      const where = `${figure.id}, event ${events} (${event._tag})`
      const [told, ...more] = s.current.emitted
      assert.deepStrictEqual(s.current.emitted, page.told, `${where}: what the page is told`)
      if (told !== undefined) s.emitted(told, ...more)
      if (page.told.some((told) => (told as { _tag: string })._tag === "Dropped")) s.props({ id: figure.id, ...boardOf(figure, page.state) })
      // The board's Model is the core's and the page's state as it took it, which is the drop's.
      const { taken, takes: _takes, ...model } = s.model
      assert.deepStrictEqual(model, page.board, `${where}: the Model`)
      assert.deepStrictEqual(taken, page.state, `${where}: the state the board took`)
      assert.deepStrictEqual(s.current.props.state, page.state, `${where}: the state the page keeps`)
      assert.deepStrictEqual(EffectUi.shown(s.model, boardOf(figure, s.current.props.state)), Core.shown(page.board, boardOf(figure, page.state)), `${where}: the picture`)
    }
    const frame = () => {
      const playing = Option.getOrUndefined(page.board.play.playing)
      if (playing === undefined) return false
      now += 16
      step({ _tag: "Frame", ticket: playing.ticket, now, isReduced: false })
      return true
    }
    for (const next of script) {
      const event = next(page)
      if (event === undefined) continue
      step(event)
      frame()
    }
    for (let count = 0; count < 100 && frame(); count++);
    assert.isTrue(Option.isNone(page.board.play.playing), `${figure.id}: the drop's motion ends`)
    // What the browser answers of the board's own Commands left running: a focus given, a press's work done.
    for (const pending of s.pending) {
      const name = pending.command.name
      assert.include(["FocusBoardMark", "PrepareBoard"], name, `${figure.id}: no Command but a focus or a preparation is left`)
      s.resolve(name === "FocusBoardMark" ? EffectUi.FocusBoardMark : EffectUi.PrepareBoard, Component.noop)
    }
    return { events, frames }
  })

// What a pointer or the keys can't drop on a figure from any of its first six grabbable parts, along any way tried: a
// drag there puts the part back, which plays its motion all the same. LabelsBank's flowchart has no lanes or bands,
// and each node tried stays where it is among its mates.
const PUT_BACK: ReadonlyArray<string> = ["labelsbank-links by the pointer", "labelsbank-links by the keys"]

describe("the same frames on the core board and Effect UI's", () => {
  it("drags each of dragology's nine examples and three flowcharts", () => {
    assert.strictEqual(FIGURES.length, 12)
  })

  for (const figure of FIGURES) {
    for (const [by, scripts] of [["pointer", PICKS.flatMap((pick) => LEGS.map((legs) => byPointer(figure, pick, legs)))], ["keys", PICKS.flatMap((pick) => ARROWS.map((arrows) => byKeys(figure, pick, arrows)))]] as const) {
      it.effect(`${figure.id}: dragged by the ${by}, every Model, picture and state the same, and the drop's every frame`, () =>
        Effect.gen(function*() {
          const { script, drops } = dropping(figure, scripts)
          assert.strictEqual(drops, !PUT_BACK.includes(`${figure.id} by the ${by}`), `${figure.id} by the ${by}: drops a new state`)
          const { events, frames } = yield* both(figure, script)
          assert.isAbove(events, by === "pointer" ? 20 : 4)
          assert.isAbove(frames, 10)
        }))
    }
  }
})

/**
 * A board as a film's host: its parts as the page a film reads, a film's contacts as a hand's pointer on it, each drop
 * checked against its model, and a film's picture shown over it.
 *
 * On the small kanban's example (`kanban.ts`), 640 px wide: Write the docs is 192 by 56 at (32, 76) in Todo, Parse the
 * grammar the same at (236, 76) in Done, so a card's middle is 96 px in and 28 px down, and Done is 204 px right.
 */
import * as Board from "@effect-diagram/board/Board"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Host from "@effect-diagram/motion/Host"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"
import { until } from "./logs.ts"
import { Talk } from "./talk.ts"

const DOCS = "cards/docs"
const GRAMMAR = "cards/#1"
const TODO = "columns/todo"
const DONE = "columns/done"
const docs: Scene.Point = { x: 128, y: 104 }
const inDone: Scene.Point = { x: 332, y: 104 }

const isHover = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Hover")
const kanban = (options?: Board.Options<Kanban>) => handOn(Kanban, Kanban.guide.example, options)
const columnOf = (m: Kanban) => m.cards[0]?.column

const contactOf = /*#__PURE__*/ Schema.decodeEffect(Script.Contact)
/** A film's contact, at a point where it names one. */
const contact = (fact: Script.ContactFact, point?: Scene.Point) =>
  Effect.orDie(
    contactOf({
      fact,
      index: 0,
      time: 0,
      frame: 0,
      force: 1,
      with: "hand",
      ...(point === undefined ? {} : { point })
    })
  )

/** A board's pointer as a film's input: each contact it is sent. */
const inputOf = <Model>(board: Board.Board<Model>, options?: Board.PageOptions) =>
  Effect.map(Layer.build(Board.host(board, options)), (all) => {
    const input = Context.get(all, Host.Input)
    return {
      move: input.move,
      perform: (fact: Script.ContactFact, point?: Scene.Point) => Effect.flatMap(contact(fact, point), input.perform)
    }
  })

describe("Board.page", () => {
  it.effect("is each part under the board's name: its box, its words and its top to stand on", () =>
    Effect.gen(function*() {
      const { board, state } = yield* kanban()
      const page = Context.get(yield* Layer.build(Board.page(board, { name: "flow" })), Page.Page)
      const now = yield* page.now
      expect(Array.sort(HashMap.keys(now.parts), Order.String)).toEqual([
        `flow#${GRAMMAR}`,
        `flow#${DOCS}`,
        `flow#${DONE}`,
        `flow#${TODO}`
      ])
      expect(HashMap.get(now.parts, `flow#${DOCS}`)).toEqual(
        Option.some({ box: { x: 32, y: 76, width: 192, height: 56 }, label: "Write the docs" })
      )
      expect(Array.filter(now.surfaces, (s) => s.part === `flow#${GRAMMAR}`)).toEqual([
        { part: `flow#${GRAMMAR}`, from: { x: 236, y: 76 }, to: { x: 428, y: 76 } }
      ])
      const { height, width } = (yield* state).scene
      expect([now.view, now.surfaces.length]).toEqual([{ x: 0, y: 0, width, height }, 4])
      // Read again with nothing changed, it is the same reading.
      expect(yield* page.now).toBe(now)
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("is read again once a drop lands, and not on what a drag draws", () =>
    Effect.gen(function*() {
      const s = yield* kanban()
      const page = Context.get(yield* Layer.build(Board.page(s.board)), Page.Page)
      const read: Array<Page.Snapshot> = []
      yield* Effect.forkScoped(
        Stream.runForEach(page.changes, (r) => Effect.sync(() => void read.push(r))),
        { startImmediately: true }
      )
      yield* s.carry(docs, inDone)
      yield* s.board.select([GRAMMAR])
      yield* s.settle
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      expect(read).toEqual([yield* page.now])
      yield* s.up(inDone)
      const boxes = Array.map(read, (r) => Option.map(HashMap.get(r.parts, DOCS), (p) => p.box))
      // Its card has no key and stands before the other in the model, so it takes the first place in Done.
      expect(boxes).toEqual([
        Option.some({ x: 32, y: 76, width: 192, height: 56 }),
        Option.some(Scene.bounds(Scene.ofPart((yield* s.state).scene, DOCS)))
      ])
      expect(columnOf((yield* s.state).model)).toBe("done")
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

describe("a film's contacts on a board", () => {
  it.effect("hover the middle of the part they name, or the point they touch, wherever the camera is", () =>
    Effect.gen(function*() {
      const s = yield* kanban()
      const input = yield* inputOf(s.board)
      const over = Effect.andThen(
        s.settle,
        Effect.map(s.state, ({ interaction: i }) => isHover(i) ? i.part : undefined)
      )
      yield* input.perform({ _tag: "Hovered", part: DOCS })
      expect(yield* over).toBe(DOCS)
      yield* input.perform({ _tag: "Hovered", part: DOCS }, inDone)
      expect(yield* over).toBe(GRAMMAR)
      yield* SubscriptionRef.update(s.board.camera, (c) => ({ ...c, x: c.x + 90, y: c.y - 40, zoom: 2 }))
      yield* input.perform({ _tag: "Hovered", part: DOCS })
      expect(yield* over).toBe(DOCS)
      yield* input.move(inDone)
      expect(yield* over).toBe(GRAMMAR)
    }).pipe(Effect.scoped, Effect.provide(measured)))

  // Where presses pin, a press on the part pinned lets it go, so what is selected counts the presses.
  const presses: ReadonlyArray<readonly [string, Script.ContactFact, ReadonlyArray<string>]> = [
    ["once unless told", { _tag: "Pressed", part: DOCS }, [DOCS]],
    ["once for a click", { _tag: "Pressed", part: DOCS, clicks: 1 }, [DOCS]],
    ["twice for two", { _tag: "Pressed", part: DOCS, clicks: 2 }, []],
    ["three times for three", { _tag: "Pressed", part: DOCS, clicks: 3 }, [DOCS]]
  ]
  for (const [says, fact, selection] of presses) {
    it.effect(`press and let go ${says}`, () =>
      Effect.gen(function*() {
        const s = yield* kanban({ pin: true })
        yield* (yield* inputOf(s.board)).perform(fact)
        yield* s.settle
        expect([(yield* s.state).selection, (yield* s.state).version]).toEqual([selection, 0])
      }).pipe(Effect.scoped, Effect.provide(measured)))
  }

  const refused: ReadonlyArray<readonly [Script.ContactFact, string]> = [
    [{ _tag: "Typed", part: DOCS, text: "hi" }, "a board takes no typing"],
    [{ _tag: "Scrolled", to: DOCS }, "a board doesn't scroll"],
    [{ _tag: "Hovered", part: "cards/nope" }, "cards/nope is not on the board"],
    [{ _tag: "Held", part: "flow" }, "flow is not on the board"]
  ]
  for (const [fact, reason] of refused) {
    it.effect(`fail where ${reason}`, () =>
      Effect.gen(function*() {
        const { board } = yield* kanban()
        const error = yield* Effect.flip((yield* inputOf(board)).perform(fact))
        expect(error).toEqual(new Host.HostError({ operation: "perform", reason }))
      }).pipe(Effect.scoped, Effect.provide(measured)))
  }
})

/** The docs gripped at its middle and carried into Done, in eight moves; then dropped there, as `drop` says. */
const dropped = (
  s: Effect.Success<ReturnType<typeof kanban>>,
  drop: { readonly part: string; readonly into?: string },
  options?: Board.PageOptions
) =>
  Effect.gen(function*() {
    const input = yield* inputOf(s.board, options)
    yield* input.perform({ _tag: "Held", part: drop.part })
    for (const i of Array.range(1, 8)) {
      yield* input.move({ x: docs.x + (204 * i) / 8, y: docs.y })
      yield* s.settle
    }
    yield* input.perform({ _tag: "Dropped", ...drop }, inDone)
  })

describe("a film's drop on a board", () => {
  it.effect("lands as a hand's would, once the page has said yes to it", () =>
    Effect.gen(function*() {
      // The page's answer comes a while after the drop.
      const accept = () => Effect.as(Effect.repeat(Effect.yieldNow, { times: 50 }), Board.accepted)
      const s = yield* kanban({ accept })
      yield* dropped(s, { part: DOCS, into: DONE })
      const { model, version } = yield* s.state
      expect([columnOf(model), version]).toEqual(["done", 1])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("fails where the model puts the part elsewhere than it says, landed all the same", () =>
    Effect.gen(function*() {
      const s = yield* kanban()
      const error = yield* Effect.flip(dropped(s, { part: DOCS, into: TODO }))
      expect(error.reason).toBe("cards/docs is in columns/done, not columns/todo")
      expect(error.message).toBe("the host's perform failed: cards/docs is in columns/done, not columns/todo")
      expect(columnOf((yield* s.state).model)).toBe("done")
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("fails where the page refuses it, the part left in its place", () =>
    Effect.gen(function*() {
      const s = yield* kanban({ accept: () => Effect.succeed(Board.rejected("no")) })
      const error = yield* Effect.flip(dropped(s, { part: DOCS, into: DONE }))
      expect(error.reason).toBe("cards/docs is in columns/todo, not columns/done")
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("under a name is of that board's parts: another's is not on it, and a place on another goes unchecked", () =>
    Effect.gen(function*() {
      const flow = { name: "flow" }
      const s = yield* kanban()
      const wrong = yield* Effect.flip(dropped(s, { part: `flow#${DOCS}`, into: `flow#${TODO}` }, flow))
      expect(wrong.reason).toBe("cards/docs is in columns/done, not columns/todo")
      for (const part of [DOCS, `flo#${DOCS}`, `flower#${DOCS}`]) {
        const other = yield* Effect.flip(dropped(s, { part }, flow))
        expect(other.reason).toBe(`${part} is not on the board`)
      }
      const t = yield* kanban()
      yield* dropped(t, { part: `flow#${DOCS}`, into: `other#${TODO}` }, flow)
      expect(columnOf((yield* t.state).model)).toBe("done")
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

const Nested = Diagram.make(
  M.model({
    groups: Part.collection(M.struct({ id: Part.Id }, "Group"), { role: "group" }),
    items: Part.collection(
      M.struct({ id: Part.Id, in: M.optRef("groups", true), near: M.optRef("items") }, "Item"),
      { role: "node" }
    )
  }, { identifier: "Nested", title: "Nested" }),
  {
    name: "nested",
    drawing: () => Effect.succeed(Scene.empty(100, 100)),
    guide: {
      use: "Things in groups.",
      avoid: "Anything else.",
      example: {
        groups: [{ id: "g" }, { id: "h" }],
        items: [{ id: "a", in: "g", near: "b" }, { id: "b" }]
      }
    }
  }
)

describe("Board.landed", () => {
  const places: ReadonlyArray<readonly [string, string, string, Option.Option<Board.Landed>]> = [
    ["inside", "items/a", "groups/g", Option.some({ inside: true, where: "groups/g" })],
    ["elsewhere, and where", "items/a", "groups/h", Option.some({ inside: false, where: "groups/g" })],
    ["in no part", "items/b", "groups/g", Option.some({ inside: false, where: "no part" })],
    ["nothing of a part that names the other, but not as its parent", "items/a", "items/b", Option.none()],
    ["nothing of a part whose kind has no parent", "groups/g", "groups/h", Option.none()],
    ["nothing of a part the model lacks", "items/z", "groups/g", Option.none()],
    ["nothing of a kind the model lacks", "cards/a", "groups/g", Option.none()],
    ["nothing where the key names no part", "a", "groups/g", Option.none()]
  ]
  for (const [says, part, into, where] of places) {
    it.effect(`says ${says}: ${part} for ${into}`, () =>
      Effect.gen(function*() {
        const { board } = yield* handOn(Nested, Nested.guide.example)
        expect(yield* Board.landed(board, { part, into })).toEqual(where)
      }).pipe(Effect.scoped, Effect.provide(measured)))
  }

  it.effect("lets a film drop a part wherever its model says nothing of a parent", () =>
    Effect.gen(function*() {
      const s = yield* handOn(Talk, Talk.guide.example)
      const input = yield* inputOf(s.board)
      yield* input.perform({ _tag: "Held", part: "participants/a" })
      yield* input.perform({ _tag: "Dropped", part: "participants/a", into: "participants/c" })
      yield* s.settle
      expect((yield* s.state).version).toBe(0)
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

describe("a film's picture on a board", () => {
  it.effect("reaches the board's view, the newest kept, and changes nothing of the board", () =>
    Effect.gen(function*() {
      const s = yield* kanban()
      const before = yield* s.state
      const screen = Context.get(yield* Layer.build(Board.host(s.board)), Host.Screen)
      const { changes, shown } = s.board.viewAdapter
      expect(shown()).toEqual(Option.none())
      const first = Scene.empty(10, 10)
      const second = Scene.empty(20, 20)
      const heard: Array<unknown> = []
      yield* Effect.forkScoped(
        Stream.runForEach(changes, (u) => Effect.sync(() => void heard.push(u))),
        { startImmediately: true }
      )
      const showing = (scene: Scene.Scene) => screen.show({ index: 0, time: Duration.zero, scene, scroll: 0, cues: [] })
      // A picture is told to whoever listens by then, and the reader does so some turns after it is forked.
      const early = Scene.empty(5, 5)
      const reads = Effect.andThen(s.settle, Effect.sync(() => Array.some(heard, (u) => u === early)))
      expect(yield* until(Effect.andThen(showing(early), reads))).toBe(true)
      for (const scene of [first, second]) {
        yield* showing(scene)
        expect(Option.getOrUndefined(shown())).toBe(scene)
        yield* s.settle
      }
      expect(Array.filter(heard, (u) => u === first || u === second)).toEqual([first, second])
      expect(yield* s.state).toBe(before)
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

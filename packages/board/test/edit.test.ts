/**
 * One change of a board: what it is given (a patch, a function of the model, an optic, a patch of the look), what the page
 * is asked, what lands and is told, and why a change is refused. On the small kanban (`kanban.ts`), the clock standing at
 * 0, so the board r1's changes are at 0 ms, counted 1, 2, 3.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"
import {
  accent,
  isEdited,
  isRefused,
  kanban,
  move,
  named,
  paths,
  relook,
  rename,
  retitle,
  run,
  START
} from "./changes.ts"
import { Kanban } from "./kanban.ts"

const hlc = (logical: number) => ({ wallMs: 0, logical, replicaId: "r1" })
const drawn = (version: number): Board.Event => ({ _tag: "Drawn", version, provisional: false })
/** Every problem a refused change fails with: its code, where it is, and what it says. */
const said = (problems: ReadonlyArray<Problem.Problem>) => Array.map(problems, (p) => [p.code, p.at, p.message])

/** Three cards in Todo whose ids are not their places: `1` is the first. */
const three: Kanban = {
  columns: [{ id: "todo", name: "Todo" }, { id: "done", name: "Done" }],
  cards: Array.map([["1", "one"], ["b", "bee"], ["c", "sea"]] as const, ([id, name]) => ({ id, name, column: "todo" }))
}
const cardsOf = (m: Kanban) => Array.map(m.cards, (c) => `${c.id} ${c.name}`)
const FRONT: Patch.Patch = [{ op: "add", path: "/cards/0", value: { id: "z", name: "zed", column: "done" } }]

describe("a change that lands", () => {
  it.effect("is one version, told as an edit then as drawn, and gives the version it landed at", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban({ replica: "r1" })
      expect((yield* state).hlc).toEqual(hlc(0))
      expect(yield* board.edit(retitle("a"))).toBe(1)
      expect(yield* board.edit(move("done"), { by: "agent:ada" })).toBe(2)
      expect(yield* events).toEqual([
        { _tag: "Edited", version: 1, hlc: hlc(1), patch: retitle("a"), by: "user" },
        drawn(1),
        { _tag: "Edited", version: 2, hlc: hlc(2), patch: move("done"), by: "agent:ada" },
        drawn(2)
      ])
      const s = yield* state
      expect([named(s.model), s.version, s.hlc]).toEqual([{ todo: "Todo", column: "done", title: "a" }, 2, hlc(2)])
      // The card is drawn where it is now, at the left of the column Done's.
      expect(Scene.bounds(Scene.ofPart(s.scene, "cards/docs")).x).toBe(236)
    })))

  it.effect("asks the page first, with the patch, who made it and the model it leaves", () =>
    run(Effect.gen(function*() {
      const asked: Array<Board.Change<Kanban>> = []
      const { board, state } = yield* kanban({
        accept: (change) => Effect.as(Effect.sync(() => asked.push(change)), Board.accepted)
      })
      yield* board.edit(retitle("a"), { by: "fix" })
      const model = (yield* state).model
      yield* board.restyle(accent("#aa0000"), { by: "agent:ada" })
      const look = (yield* state).look
      yield* board.undo
      // A look goes back by its outermost fields, each as it was.
      const lightBack = [{ op: "replace", path: "/light", value: Look.standard.light }]
      expect(asked).toEqual([
        { target: "model", patch: retitle("a"), by: "fix", next: model },
        { target: "look", patch: accent("#aa0000"), by: "agent:ada", next: look },
        { target: "look", patch: lightBack, by: "undo", next: Look.standard }
      ])
      expect(look.light["accent"]).toBe("#aa0000")
    })))

  it.effect("made of a function of the model is the difference it makes, by whom it says", () =>
    run(Effect.gen(function*() {
      const { board, events } = yield* kanban({ replica: "r1" })
      const closed = (m: Kanban): Kanban => ({ ...m, columns: Array.map(m.columns, (c) => ({ ...c, name: "Closed" })) })
      expect(yield* board.update(closed, { by: "agent:ada" })).toBe(1)
      const told = Array.filter(yield* events, isEdited)
      expect(Array.map(told, (e) => [e.by, e.patch])).toEqual([[
        "agent:ada",
        [...rename("Closed"), { op: "replace", path: "/columns/done/name", value: "Closed" }]
      ]])
    })))

  it.effect("made through an optic changes the part it names", () =>
    run(Effect.gen(function*() {
      const { board, events } = yield* kanban()
      const second = Optic.id<Kanban>().key("cards").at(1).key("name")
      expect(yield* board.modify(second, (name) => `${name}!`, { by: "agent:ada" })).toBe(1)
      expect(yield* board.modify(second, (name) => `${name}?`)).toBe(2)
      const told = Array.filter(yield* events, isEdited)
      expect(Array.map(told, (e) => [e.by, ...Array.map(e.patch, (op) => "value" in op ? op.value : op.op)])).toEqual([
        ["agent:ada", "Parse the grammar!"],
        ["user", "Parse the grammar!?"]
      ])
    })))

  it.effect("that changes nothing lands nothing: the version stands, the page is not asked, nothing is told", () =>
    run(Effect.gen(function*() {
      const asked: Array<unknown> = []
      const { board, events, state } = yield* kanban({
        accept: (change) => Effect.as(Effect.sync(() => asked.push(change)), Board.accepted)
      })
      yield* board.edit(retitle("a"))
      const before = yield* state
      expect(yield* board.update((m) => ({ ...m }))).toBe(1)
      expect(yield* board.modify(Optic.id<Kanban>().key("cards").at(7).key("name"), () => "x")).toBe(1)
      expect(yield* state).toBe(before)
      expect([asked.length, (yield* events).length]).toEqual([1, 2])
    })))

  it.effect("the page's answer may take its time and read the page's services", () =>
    run(Effect.gen(function*() {
      class Rule extends Context.Service<Rule, { readonly most: number }>()("board/test/Rule") {}
      const { after, board, state } = yield* kanban({
        accept: (change) =>
          Effect.gen(function*() {
            const { most } = yield* Rule
            yield* Effect.sleep(100)
            const n = change.target === "model" ? Array.countBy(change.next.cards, (c) => c.column === "done") : 0
            return Board.acceptWhen(n <= most, `Done holds ${most}`)
          })
      }).pipe(Effect.provideService(Rule, { most: 1 }))
      const edit = yield* Effect.forkChild(Effect.exit(board.edit(retitle("a"))))
      const over = yield* Effect.forkChild(Effect.flip(board.edit(move("done"))))
      yield* after(99)
      expect((yield* state).version).toBe(0)
      yield* after(1)
      expect(yield* Fiber.join(edit)).toEqual(Exit.succeed(1))
      expect(said((yield* Fiber.join(over)).problems)).toEqual([
        ["wrong-value", "", "the page refused the change: Done holds 1"]
      ])
    })))
})

describe("a change refused", () => {
  it.effect("by the page changes nothing, and is told with its patch, its author and the page's reason", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban({ accept: () => Effect.succeed(Board.rejected("not today")) })
      const before = yield* state
      const model = yield* Effect.flip(board.edit(retitle("a"), { by: "agent:ada" }))
      const look = yield* Effect.flip(board.restyle(accent("#aa0000")))
      expect(yield* state).toBe(before)
      expect(said(model.problems)).toEqual([["wrong-value", "", "the page refused the change: not today"]])
      expect(yield* events).toEqual([
        { _tag: "Refused", patch: retitle("a"), problems: model.problems, by: "agent:ada" },
        { _tag: "Refused", patch: accent("#aa0000"), problems: look.problems, by: "user" }
      ])
    })))

  it.effect("for what it would leave is not asked of the page", () =>
    run(Effect.gen(function*() {
      const asked: Array<unknown> = []
      const { board, events, state } = yield* kanban({
        accept: (change) => Effect.as(Effect.sync(() => asked.push(change)), Board.accepted)
      })
      const cards = Array.makeBy(2_001, (i) => ({ id: `n${i}`, name: "N", column: "todo" }))
      const error = yield* Effect.flip(board.edit([{ op: "replace", path: "/cards", value: cards }]))
      // 2,001 cards and the two columns.
      expect(said(error.problems)).toEqual([["too-large", "", "2003 parts, past the budget of 2000"]])
      expect([asked, Array.map(yield* events, (e) => e._tag), (yield* state).version]).toEqual([[], ["Refused"], 0])
    })))

  const wrongLooks: ReadonlyArray<readonly [string, Patch.Patch]> = [
    ["takes away what is not there", [{ op: "remove", path: "/light/nowhere" }]],
    ["leaves no look", [{ op: "replace", path: "/light", value: 7 }]],
    ["takes the whole look away", [{ op: "replace", path: "", value: null }]]
  ]
  for (const [does, patch] of wrongLooks) {
    it.effect(`is one of the look that ${does}`, () =>
      run(Effect.gen(function*() {
        const { board, state } = yield* kanban()
        const error = yield* Effect.flip(board.restyle(patch))
        expect(said(error.problems)).toEqual([["wrong-value", "", "the look patch does not apply"]])
        expect([(yield* state).look, (yield* state).version]).toEqual([Look.standard, 0])
      })))
  }

  it.effect("is one made inside the board's own accept; another board takes it", () =>
    run(Effect.gen(function*() {
      const other = (yield* kanban()).board
      const inside: Array<unknown> = []
      let self: Board.Board<Kanban> | undefined
      const { board, events, state } = yield* kanban({
        accept: () =>
          Effect.gen(function*() {
            if (self === undefined) return Board.accepted
            const nested = yield* Effect.orDie(Effect.flip(self.edit(rename("nested"))))
            // A fiber the page starts there is there too.
            const forked = yield* Fiber.join(
              yield* Effect.forkChild(Effect.orDie(Effect.flip(self.restyle(accent("#aa0000")))))
            )
            yield* self.resize(300)
            inside.push(
              said(nested.problems),
              said(forked.problems),
              yield* Effect.orDie(other.edit(rename("elsewhere")))
            )
            return Board.accepted
          })
      })
      self = board
      yield* board.edit(retitle("a"))
      const no = [["wrong-value", "", "cannot edit or restyle re-entrantly inside accept"]]
      expect(inside).toEqual([no, no, 1])
      const s = yield* state
      expect([named(s.model), s.version, s.width]).toEqual([{ ...START, title: "a" }, 1, 640])
      expect(Array.map(yield* events, (e) => e._tag)).toEqual(["Edited", "Drawn"])
    })))
})

describe("a change made against an older version", () => {
  it.effect("lands past the changes since: a place moves with them, an id names its part where it is", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban({}, three)
      yield* board.edit(FRONT, { base: 0 })
      // By its place, the third card is c; by its id, `1` is the first card, whatever stands second.
      expect(yield* board.edit([{ op: "replace", path: "/cards/2/name", value: "C" }], { base: 0 })).toBe(2)
      expect(yield* board.edit([{ op: "replace", path: "/cards/1/name", value: "I" }], { base: 0 })).toBe(3)
      expect(yield* board.edit([{ op: "replace", path: "/cards/b/name", value: "B" }], { base: 0 })).toBe(4)
      expect(cardsOf((yield* state).model)).toEqual(["z zed", "1 I", "b B", "c C"])
      expect(Array.map(Array.filter(yield* events, isEdited), (e) => paths(e.patch))).toEqual([
        ["/cards/0"],
        ["/cards/3/name"],
        ["/cards/1/name"],
        ["/cards/b/name"]
      ])
    })))

  it.effect("moves past the changes since its own version alone", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban({}, three)
      yield* board.edit(FRONT)
      yield* board.edit([{ op: "add", path: "/cards/0", value: { id: "y", name: "why", column: "done" } }])
      // At version 1 the cards stood z, 1, b, c: the third was b.
      yield* board.edit([{ op: "replace", path: "/cards/2/name", value: "B" }], { base: 1 })
      expect(cardsOf((yield* state).model)).toEqual(["y why", "z zed", "1 one", "b B", "c sea"])
    })))

  it.effect("of the look moves past the looks since", () =>
    run(Effect.gen(function*() {
      const rule = (weight: 400 | 500 | 600 | 700) => ({ when: { collection: "cards" }, set: { weight } }) as const
      const { board, state } = yield* kanban({ look: Look.merge(Look.standard, { rules: [rule(400), rule(500)] }) })
      yield* board.edit(retitle("a"))
      yield* board.restyle([{ op: "add", path: "/rules/0", value: rule(700) }])
      yield* board.restyle([{ op: "replace", path: "/rules/1/set/weight", value: 600 }], { base: 0 })
      expect(Array.map((yield* state).look.rules, (r) => r.set.weight)).toEqual([700, 400, 600])
    })))

  /** Two changes landed on the three cards, version 2: the card b gone, and the column Todo renamed. */
  const refused: ReadonlyArray<readonly [string, Patch.Patch, number, string, string]> = [
    ["-1 is no version", retitle("x"), -1, "", "invalid base version -1"],
    ["1.5 is no version", retitle("x"), 1.5, "", "invalid base version 1.5"],
    ["not a number is no version", retitle("x"), Number.NaN, "", "invalid base version NaN"],
    ["3 is not reached yet", retitle("x"), 3, "", "made against version 3, past the board's 2"],
    [
      "0, where the part it names by its place is gone since",
      [{ op: "replace", path: "/cards/1/name", value: "x" }, { op: "replace", path: "/cards/2/name", value: "x" }],
      0,
      "/cards/1/name",
      "removed by a change since its version"
    ],
    [
      "0, where the second of its three changes names one gone since",
      [
        { op: "replace", path: "/columns/0/name", value: "x" },
        { op: "replace", path: "/cards/1/name", value: "x" },
        { op: "replace", path: "/cards/2/name", value: "x" }
      ],
      0,
      "/cards/1/name",
      "removed by a change since its version"
    ]
  ]
  const lettered: Kanban = {
    ...three,
    cards: Array.map(three.cards, (c, i) => ({ ...c, id: ["a", "b", "c"][i] ?? "" }))
  }
  for (const [base, patch, version, at, message] of refused) {
    it.effect(`is refused where its version is ${base}`, () =>
      run(Effect.gen(function*() {
        const { board, events, state } = yield* kanban({}, lettered)
        yield* board.edit([{ op: "remove", path: "/cards/b" }])
        yield* board.edit(rename("Doing"))
        const before = yield* state
        const error = yield* Effect.flip(board.edit(patch, { base: version }))
        expect(said(error.problems)).toEqual([["wrong-value", at, message]])
        expect(yield* state).toBe(before)
        const last = Array.filter(yield* events, isRefused)
        expect(Array.map(last, (e) => [e.patch, e.by, e.problems])).toEqual([[patch, "user", error.problems]])
      })))
  }

  it.effect("is refused past the changes the board keeps, as many as its undo steps", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban({ history: 1 }, three)
      yield* board.edit(FRONT)
      yield* board.edit(rename("Doing"))
      const C: Patch.Patch = [{ op: "replace", path: "/cards/3/name", value: "C" }]
      const error = yield* Effect.flip(board.edit(C, { base: 0 }))
      expect(said(error.problems)).toEqual([["wrong-value", "", "made against version 0, older than kept"]])
      expect(yield* board.edit(C, { base: 1 })).toBe(3)
    })))
})

describe("a new look", () => {
  it.effect("that only paints keeps every mark, in the colours the model has of its own", () =>
    run(Effect.gen(function*() {
      const own: Kanban = { ...Kanban.guide.example, look: { light: { text: "#7a1fa2" } } }
      const { board, events, state } = yield* kanban({}, own)
      const before = yield* state
      expect(before.scene.palette["text"]?.light).toBe("#7a1fa2")
      yield* board.restyle([{
        op: "add",
        path: "/defs/effects/glow",
        value: { _tag: "Glow", blur: 2, color: "danger" }
      }])
      const after = yield* state
      expect(after.scene).not.toBe(before.scene)
      expect(after.scene.marks).toBe(before.scene.marks)
      expect(after.scene.palette["text"]?.light).toBe("#7a1fa2")
      expect(Array.map(yield* events, (e) => e._tag)).toEqual(["Restyled", "Drawn"])
    })))

  it.effect("that a drawing reads is drawn again; one that says the same keeps the drawing", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban()
      const before = (yield* state).scene
      expect(yield* board.restyle(accent(Look.standard.light["accent"] ?? ""))).toBe(1)
      expect((yield* state).scene).toBe(before)
      yield* board.restyle([{ op: "replace", path: "/light/canvas", value: "#000000" }])
      const after = (yield* state).scene
      expect(after.marks).not.toBe(before.marks)
      expect(after.palette["canvas"]?.light).toBe("#000000")
    })))

  const undone: ReadonlyArray<readonly [string, Patch.Patch]> = [
    ["a field changed", relook("mine")],
    ["a field that was not there", [{ op: "add", path: "/types", value: { kanban: { light: { text: "#7a1fa2" } } } }]],
    ["a field taken away", [{ op: "remove", path: "/dark" }]],
    ["two fields at once", [...relook("mine"), ...accent("#aa0000")]]
  ]
  for (const [what, patch] of undone) {
    it.effect(`puts ${what} back as it was when it is undone, and lands it again when it is done again`, () =>
      run(Effect.gen(function*() {
        const { board, state } = yield* kanban()
        yield* board.restyle(patch)
        const { look } = yield* state
        expect(look).not.toEqual(Look.standard)
        yield* board.undo
        expect((yield* state).look).toStrictEqual(Look.standard)
        yield* board.redo
        expect((yield* state).look).toStrictEqual(look)
      })))
  }
})

describe("what a change takes with it", () => {
  it.effect("a part gone is no longer selected nor hovered, and the page hears of the hover before the drawing", () =>
    run(Effect.gen(function*() {
      const { at, board, events, move: over, state } = yield* kanban()
      yield* over(yield* at("cards/docs"))
      yield* board.select(["cards/docs", "columns/done"])
      const told = (yield* events).length
      yield* board.edit([{ op: "remove", path: "/cards/docs" }])
      const s = yield* state
      expect([s.selection, s.interaction]).toEqual([["columns/done"], { _tag: "Idle" }])
      expect(Array.map(Array.drop(yield* events, told), (e) => e._tag)).toEqual(["Edited", "Hovered", "Drawn"])
      expect((yield* events)[told + 1]).toEqual({ _tag: "Hovered", part: Option.none() })
    })))

  it.effect("a part that stays keeps its selection and its hover, and nothing is told of them", () =>
    run(Effect.gen(function*() {
      const { at, board, events, move: over, state } = yield* kanban()
      yield* over(yield* at("cards/docs"))
      yield* board.select(["cards/docs"])
      const { interaction } = yield* state
      expect(interaction).toEqual({ _tag: "Hover", part: "cards/docs" })
      const told = (yield* events).length
      yield* board.edit([{ op: "remove", path: "/cards/1" }])
      expect([(yield* state).selection, (yield* state).interaction]).toEqual([["cards/docs"], interaction])
      expect(Array.map(Array.drop(yield* events, told), (e) => e._tag)).toEqual(["Edited", "Drawn"])
    })))
})

describe("a board as a value", () => {
  it.effect("says its version, its clock and what is selected as JSON, and what it shows as a snapshot", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban({ replica: "r1" })
      yield* board.edit(move("done"))
      yield* board.select(["cards/docs"])
      expect(board.toJSON()).toEqual({ _id: "Board", version: 1, hlc: hlc(1), selection: ["cards/docs"] })
      expect(board.toString()).toContain("cards/docs")
      const snapshot = yield* board.snapshot
      expect({ ...snapshot, svg: "" }).toEqual({
        version: 1,
        model: (yield* state).model,
        description: "A kanban board of 2 cards in 2 columns: Todo 0; Done 2.",
        problems: [],
        svg: ""
      })
      expect(snapshot.svg).toContain("Write the docs")
      expect(yield* board.viewAdapter.snapshot).toEqual(snapshot)
    })))

  it.effect("is told from anything else by its brand", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      expect(Array.map(
        [board, { ...board }, { [Board.TypeId]: "another" }, {}, null, undefined, "board"],
        Board.isBoard
      )).toEqual([true, true, false, false, false, false, false])
    })))

  it.effect("is made with its model first or last, in the look it is given, else the one in context", () =>
    run(Effect.gen(function*() {
      const model = Kanban.guide.example
      const boards = [
        yield* Board.make(Kanban, model),
        yield* Kanban.pipe(Board.make(model, { width: 300, look: Look.print })),
        yield* Effect.provide(Board.make(Kanban, model, { width: 300 }), Look.layer(Look.contrast))
      ]
      const seen = yield* Effect.forEach(boards, (b) => SubscriptionRef.get(b.state), { concurrency: 1 })
      expect(Array.map(seen, (s) => [s.model === model, s.width, s.look.name, s.version, s.canUndo, s.canRedo]))
        .toEqual([
          [true, undefined, Look.standard.name, 0, false, false],
          [true, 300, Look.print.name, 0, false, false],
          [true, 300, Look.contrast.name, 0, false, false]
        ])
    })))
})

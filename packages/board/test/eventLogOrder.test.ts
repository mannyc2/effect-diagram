/**
 * Boards that edit apart end at one model, whatever the order in which their edits reach the log. What that model is, is
 * worked out here the plainest way: a list of cards, and the edits done to it one after another in the order of their
 * times, an edit passed over where it names a card that is gone or would put a third card in Doing.
 *
 * A time is a ms, how many edits its board had made in that ms before it, and the board: worked out from when each edit
 * was made, never read off the board.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Patch from "@effect-diagram/doc/Patch"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import { at, boardOn, cardsOf, inMemory, put, rename, sync, until, wrote } from "./logs.ts"
import { accept, initial } from "./two-boards.ts"

const BOARDS = ["a", "b", "c"] as const
const CARDS = ["a", "b", "e", "c", "d"] as const
const COLUMNS = ["todo", "doing", "done"] as const

const below = (n: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: n - 1 }))
const Edit = Schema.Struct({
  board: below(BOARDS.length),
  /** The ms since the edit before it. */
  wait: below(3),
  does: Schema.Literals(["name", "move", "move again", "take away", "add"]),
  card: below(CARDS.length),
  column: below(COLUMNS.length)
})
type Edit = typeof Edit.Type
const edits = Arbitrary.schema(Schema.Array(Edit).check(Schema.isMinLength(4), Schema.isMaxLength(14)))
const syncs = Arbitrary.schema(Schema.Array(below(BOARDS.length)).check(Schema.isMaxLength(6)))

interface Card {
  readonly id: string
  readonly name: string
  readonly column: string
}
const start: ReadonlyArray<Card> = Array.map(initial.cards, ({ column, id = "", name }) => ({ id, name, column }))

/** The `n`th edit as a board is given it, and as it is done by hand: none where it can't be. */
const both = ({ card, column, does }: Edit, n: number) => {
  const id = CARDS[card] ?? ""
  const to = COLUMNS[column] ?? ""
  const has = (cards: ReadonlyArray<Card>) => Array.some(cards, (c) => c.id === id)
  const each = (cards: ReadonlyArray<Card>, f: (card: Card) => Card) =>
    has(cards) ? Array.map(cards, (c) => (c.id === id ? f(c) : c)) : undefined
  const made: {
    readonly patch: Patch.Patch
    readonly by: (cards: ReadonlyArray<Card>) => ReadonlyArray<Card> | undefined
  } = does === "name"
    ? { patch: rename(id, `n${n}`), by: (cards) => each(cards, (c) => ({ ...c, name: `n${n}` })) }
    : does === "take away"
    ? {
      patch: [{ op: "remove", path: `/cards/${id}` }],
      by: (cards) => (has(cards) ? Array.filter(cards, (c) => c.id !== id) : undefined)
    }
    : does === "add"
    ? {
      patch: [{ op: "add", path: "/cards/-", value: { id: `x${n}`, name: "New", column: to } }],
      by: (cards) => [...cards, { id: `x${n}`, name: "New", column: to }]
    }
    : { patch: put(id, to), by: (cards) => each(cards, (c) => ({ ...c, column: to })) }
  return made
}

interface Made {
  readonly ms: number
  readonly nth: number
  readonly board: string
  readonly by: ReturnType<typeof both>["by"]
}
const byTime = Order.combineAll<Made>([
  Order.mapInput(Order.Number, (m: Made) => m.ms),
  Order.mapInput(Order.Number, (m: Made) => m.nth),
  Order.mapInput(Order.String, (m: Made) => m.board)
])

/** The cards all the edits leave, done by hand, as `cardsOf` writes them. */
const byHand = (made: ReadonlyArray<Made>) => {
  let cards = start
  for (const { by } of Array.sort(made, byTime)) {
    const next = by(cards)
    if (next !== undefined && Array.filter(next, (c) => c.column === "doing").length <= 2) cards = next
  }
  return Array.map(cards, (c) => `${c.id} ${c.name} in ${c.column}`)
}

const options = { accept: (c: Parameters<typeof accept>[0]) => Effect.succeed(accept(c)) }

/** `wrong` run on random cases: none may say anything. */
const holds = <A>(
  cases: Arbitrary.Arbitrary<A>,
  runs: number,
  wrong: (value: A) => Effect.Effect<string | undefined>
) =>
  Effect.gen(function*() {
    const seen = { cases: 0 }
    const result = yield* Arbitrary.checkEffect(
      cases,
      (value) =>
        Effect.flatMap(wrong(value), (why) => {
          seen.cases += 1
          return why === undefined ? Effect.succeed(true) : Effect.fail(why)
        }),
      { seed: 2026, runs, maxShrinks: 60 }
    )
    expect(Arbitrary.formatCheckFailure(result)).toBeUndefined()
    expect(seen.cases).toBeGreaterThanOrEqual(runs)
  })
const differ = (expected: ReadonlyArray<string>, got: ReadonlyArray<ReadonlyArray<string>>) =>
  Array.every(got, (cards) => Array.join(cards, "; ") === Array.join(expected, "; "))
    ? undefined
    : `by hand ${Array.join(expected, "; ")}\n${Array.join(Array.map(got, Array.join("; ")), "\n")}`

describe("three boards that edit one document apart", () => {
  it.effect("end at the edits done in the order of their times, whichever syncs first", () =>
    holds(Arbitrary.all([edits, syncs]), 25, ([all, first]) =>
      Effect.gen(function*() {
        const boards = yield* Effect.forEach(BOARDS, (id) => boardOn(id, options), { concurrency: 1 })
        yield* TestClock.adjust(1)
        const made: Array<Made> = []
        let ms = 0
        for (const [n, edit] of all.entries()) {
          yield* TestClock.adjust(edit.wait)
          ms += edit.wait
          const { by, patch } = both(edit, n)
          const board = BOARDS[edit.board] ?? "a"
          const landed = yield* Effect.exit(boards[edit.board]?.board.edit(patch) ?? Effect.die("no such board"))
          // An edit its own page refuses is no edit.
          if (Exit.isFailure(landed)) continue
          const nth = Array.filter(made, (m) => m.board === board && m.ms === ms).length
          made.push({ ms, nth, board, by })
        }
        for (const i of Array.dedupe([...first, 0, 1, 2])) {
          yield* sync(boards[i]?.board ?? (yield* Effect.die("no board")))
        }
        const expected = byHand(made)
        const shows = Effect.forEach(boards, (b) => Effect.map(b.state, (s) => cardsOf(s.model)), { concurrency: 1 })
        yield* until(Effect.map(shows, (got) => differ(expected, got) === undefined))
        return differ(expected, yield* shows)
      }).pipe(Effect.scoped, Effect.provide(inMemory))))
})

describe("a board that opens a document", () => {
  it.effect("ends at its edits done in the order of their times, whatever order the log took them in", () =>
    holds(edits, 40, (all) =>
      Effect.gen(function*() {
        const a = yield* boardOn("own", options)
        const made: Array<Made> = []
        for (const [n, edit] of all.entries()) {
          const { by, patch } = both(edit, n)
          // Times at random and not in the log's order: `wait` for the ms, the card's index for the count.
          const one = { ms: edit.wait, nth: edit.card, board: BOARDS[edit.board] ?? "a", by }
          if (Array.some(made, (m) => byTime(m, one) === 0)) continue
          made.push(one)
          yield* Effect.orDie(wrote(at(one.board, one.nth, one.ms), patch))
        }
        yield* sync(a.board)
        return differ(byHand(made), [cardsOf((yield* a.state).model)])
      }).pipe(Effect.scoped, Effect.provide(inMemory))))
})

it("the page's rule done by hand is the page's", () => {
  const three = Array.map(initial.cards, (c) => ({ ...c, column: "doing" }))
  const change = (cards: typeof initial.cards) =>
    ({ target: "model", patch: [], by: "user", next: { ...initial, cards } }) as const
  expect([accept(change(initial.cards)), accept(change(three))]).toEqual([
    Board.accepted,
    Board.rejected("Doing holds two cards at most")
  ])
})

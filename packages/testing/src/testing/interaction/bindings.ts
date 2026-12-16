/**
 * Suite 3 of spec 04 §4.2: a board keeps its bindings (`bindingHoldsLaw`), and an order key sorts between the two it
 * is made between (`keyBetweenOrderedLaw`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Order from "@effect-diagram/doc/Order"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { type BoardMaker, counted, overModelsDrawn } from "../../internal/testing/interaction.ts"
import { broken, check } from "../../internal/testing/run.ts"
import { type Edit, edits } from "../edits.ts"
import type { LawResult } from "../law.ts"
import type { LawOptions } from "../models.ts"

/** The first binding whose `react` on `model`, at either of its ends, still asks for a change: none when all hold. */
const unheld = <M>(bindings: ReadonlyArray<Board.Binding<M>>, model: M) =>
  Array.findFirst(bindings, (b) => Option.isSome(b.react(model, b.from)) || Option.isSome(b.react(model, b.to)))

/**
 * A board keeps its bindings: a board made for a model with `bindings`, given each of a run of random valid edits
 * (`edits`, `count` of them at most, 6 unless given) as `update`s to the model the edit makes. After each edit that
 * lands, every binding's `react` answers none at both its ends on the model landed: the board landed the reactions to
 * a fixpoint. Each lands as one commit and one `Edited` event, and as one undo step: undoing once for each edit landed
 * puts back the model the board was made for, and leaves nothing to undo. The guide example and the models `arbitrary`
 * draws (those given in their place), each with edits drawn for it; a law whose edits never landed checked nothing.
 */
export const bindingHoldsLaw = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  bindings: ReadonlyArray<Board.Binding<M>>,
  make: BoardMaker<M, R>,
  options?: LawOptions & { readonly count?: number | undefined }
): Effect.Effect<LawResult, never, R> =>
  counted("no edit landed", (tally) => {
    const holds = ([model, drawn]: readonly [M, ReadonlyArray<Edit<M>>]) =>
      Effect.scoped(Effect.gen(function*() {
        const { board, events, settle } = yield* make(model, { bindings, animate: false })
        let landed = 0
        for (const [i, edit] of drawn.entries()) {
          const before = yield* SubscriptionRef.get(board.state)
          const told = (yield* events).length
          yield* Effect.exit(board.update(() => edit.model))
          yield* settle
          const after = yield* SubscriptionRef.get(board.state)
          const edited = Array.filter(Array.drop(yield* events, told), (e) => e._tag === "Edited")
          if (after.version === before.version && edited.length === 0) continue
          if (after.version !== before.version + 1 || edited.length !== 1) {
            return yield* broken(
              { model, edit: i },
              `edit ${i} moved the version from ${before.version} to ${after.version} and told ${edited.length} edits: ` +
                `an edit and its reactions land as one commit`
            )
          }
          landed += 1
          tally.checked += 1
          const loose = unheld(bindings, after.model)
          if (Option.isSome(loose)) {
            return yield* broken(
              { model, edit: i, landed: after.model },
              `after edit ${i} ${loose.value.type} still reacts`
            )
          }
        }
        for (let n = 0; n < landed; n++) yield* board.undo
        yield* settle
        const back = yield* SubscriptionRef.get(board.state)
        if (!Equal.equals(back.model, model) || back.canUndo) {
          return yield* broken(
            { model, landed },
            `${landed} undos ${back.canUndo ? "left more to undo" : "did not put the model back"}: each edit and its ` +
              `reactions are one undo step`
          )
        }
      }))
    return overModelsDrawn(
      "bindingHoldsLaw",
      diagram,
      (model) => edits(diagram, model, { count: options?.count ?? 6 }),
      holds,
      options
    )
  })

/** Where a key is made: the key below, the key above, none for an end of the list. */
type Bounds = readonly [Option.Option<Order.OrderKey>, Option.Option<Order.OrderKey>]

const key = (s: string): Order.OrderKey => Order.OrderKey.make(s)

const LONG = "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVV"

/**
 * The ends and the neighbours worked by hand, `""` an end of the list: an empty list, each end, neighbours, a key and
 * its own extension, and neighbours thirty digits long.
 */
const EXTREMES: ReadonlyArray<readonly [string, string]> = [
  ["", ""],
  ["", "01"],
  ["", "1"],
  ["zz", ""],
  ["z", ""],
  ["1", "2"],
  ["V", "V1"],
  ["V", "V001"],
  ["1z", "2"],
  ["V5", "V6"],
  [`${LONG}1`, `${LONG}2`]
]

const bound = (k: string): Option.Option<Order.OrderKey> => (k === "" ? Option.none() : Option.some(key(k)))

/** A long key: up to six keys `OrderKey`'s Schema draws, one after another (each ends in a digit above the lowest). */
const longKey = /*#__PURE__*/ Arbitrary.map(
  /*#__PURE__*/ Arbitrary.array(/*#__PURE__*/ Arbitrary.schema(Order.OrderKey), { minLength: 1, maxLength: 6 }),
  (parts) => key(Array.join(parts, ""))
)

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

/** `k` with its last digit one higher: its neighbour above at its own length; none when that digit is the highest. */
const nextAt = (k: string): Option.Option<string> =>
  Option.flatMap(
    String.at(k, -1),
    (last) =>
      Option.flatMap(String.indexOf(DIGITS, last), (digit) =>
        Option.map(String.at(DIGITS, digit + 1), (up) => String.slice(k, 0, -1) + up))
  )

/**
 * The bounds a shape makes of two drawn keys: an empty list, the list's start, its end, two keys in order, a key and
 * its own extension (`a` then `a0…01`), neighbours in the last digit (`…5`, `…6`), and a key past its neighbour's
 * highest digit (`…z`, the next).
 */
const shaped = ([a, b, shape]: readonly [Order.OrderKey, Order.OrderKey, number]): Bounds => {
  const [low, high] = a < b ? [a, b] : [b, a]
  const ordered: Bounds = a === b
    ? [Option.some(a), Option.some(key(`${a}1`))]
    : [Option.some(low), Option.some(high)]
  switch (shape % 7) {
    case 0:
      return [Option.none(), Option.none()]
    case 1:
      return [Option.none(), Option.some(a)]
    case 2:
      return [Option.some(a), Option.none()]
    case 3:
      return ordered
    case 4:
      return [Option.some(a), Option.some(key(`${a}${String.repeat(b.length % 3)("0")}1`))]
    case 5:
      return Option.match(nextAt(a), { onNone: () => ordered, onSome: (n) => [Option.some(a), Option.some(key(n))] })
    default:
      return Option.match(nextAt(a), {
        onNone: () => ordered,
        onSome: (n) => [Option.some(key(`${a}z`)), Option.some(key(n))]
      })
  }
}

const Shape = /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 6 }))

/**
 * A key made between two others sorts between them: over the ends and neighbours worked by hand, then bounds drawn from
 * long keys in every shape (an empty list, either end, keys in order, a key and its own extension, neighbours in the
 * last digit, and a carry past the highest digit), `keyBetween(before, after)` is an order key, above `before` where
 * there is one and below `after` where there is one.
 */
export const keyBetweenOrderedLaw = (
  keyBetween: (before: Option.Option<Order.OrderKey>, after: Option.Option<Order.OrderKey>) => Order.OrderKey,
  options?: LawOptions
): Effect.Effect<LawResult> =>
  check(
    "keyBetweenOrderedLaw",
    Arbitrary.map(Arbitrary.all([longKey, longKey, Arbitrary.schema(Shape)]), shaped),
    Array.map(EXTREMES, ([before, after]): Bounds => [bound(before), bound(after)]),
    ([before, after]) =>
      Effect.gen(function*() {
        const made = keyBetween(before, after)
        const above = Option.match(before, { onNone: () => true, onSome: (b) => b < made })
        const below = Option.match(after, { onNone: () => true, onSome: (a) => made < a })
        if (!Order.isOrderKey(made) || !above || !below) {
          const at = { before: Option.getOrUndefined(before), after: Option.getOrUndefined(after), made }
          return yield* broken(at, `${made} is ${Order.isOrderKey(made) ? "not between them" : "no order key"}`)
        }
      }),
    options
  )

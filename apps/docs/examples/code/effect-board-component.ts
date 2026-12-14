// A board inside an Effect UI component. The page keeps the pin and the step in its own model, and the board tells it
// what changed: the page subscribes to the board's state, so a part the reader pins on the board (a press, or the
// arrows) comes back as the page's `Pinned` message. The page's own buttons step through the messages by asking the
// board to pin the next one (`Board.select`), and hear the result the same way, so the two never disagree.
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Part from "effect-diagram/Part"
import { TestSession } from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Sequence } from "effect-diagram/types/sequence"
import { mermaid } from "effect-diagram/types/sequence/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import pkce from "../sequence-oauth-pkce.ts"

const model = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(pkce.text))

/** The messages, in order: the steps the page walks, by their parts on the board, each with its words. */
const messages = Array.flatMap(model.steps, (s) => (s.type === "message" ? [s.text ?? ""] : []))
export const steps = Array.map(
  Part.select(Sequence)(model, { collection: "steps", where: { type: { is: "message" } } }),
  (r) => `${r.collection}/${r.id}`
)

const Message = UiSchema.TaggedEnum({ Pinned: { part: Schema.optional(Schema.String) }, Next: {}, Back: {} })

/** The page: its model is the pin and the step; the board inside it is a value it holds, never its state. */
export const Page = (board: Board.Board<typeof model>) => {
  const pin = Command.make("Pin", { args: { part: Schema.String } }, ({ part }) => board.select([part]))
  const view = BoardView.make(board, { label: "Where PKCE's code verifier travels" })
  return Html.component({
    name: "PkceBoard",
    model: Schema.Struct({ pinned: Schema.optional(Schema.String), step: Schema.Finite }),
    message: Message
  }).make({
    init: () => ({ step: -1 }),
    update: ($, message) =>
      Message.match(message, {
        Pinned: ({ part }) =>
          $.evolve({ pinned: () => part, step: () => (part === undefined ? -1 : steps.indexOf(part)) }),
        Next: () =>
          $.run(pin.make({ part: steps[Math.min(steps.length - 1, $.model.step + 1)] ?? "" }).pipe(Command.asNoop)),
        Back: () => $.run(pin.make({ part: steps[Math.max(0, $.model.step - 1)] ?? "" }).pipe(Command.asNoop))
      }),
    subscriptions: () => [
      Subscription.make(
        "board",
        SubscriptionRef.changes(board.state).pipe(
          Stream.map((s) => s.selection[0]),
          Stream.changes,
          Stream.map((part) => Message.Pinned({ part }))
        )
      )
    ],
    view: (h, { pinned, step }) =>
      h.section.attrs({ class: "pkce" }).children(
        h.p.attrs({ class: "pkce-step", "aria-live": "polite" }).children(
          pinned === undefined
            ? "Nothing pinned."
            : step < 0
            ? "Pinned a part that is not a message."
            : `Message ${step + 1} of ${steps.length}: ${messages[step]}.`
        ),
        h.button.attrs({ type: "button" }).on("click", () => Message.Back()).children("Back"),
        h.button.attrs({ type: "button" }).on("click", () => Message.Next()).children("Next"),
        view(h)
      )
  })
}

/** The page driven by a reader: Next twice, an arrow on the board, then Back; what the page said after each. */
export const session = Effect.gen(function*() {
  const test = yield* TestSession.make(Sequence)(model, { animate: false, pin: true, width: 390 })
  const root = yield* TestHost.mount(Page(test.board), {})
  const settle = Effect.andThen(TestHost.settle, Effect.andThen(test.settle, TestHost.settle))
  yield* settle
  const record = (action: string) =>
    Effect.map(test.state, (s): readonly [action: string, page: string, board: string] => [
      action,
      Locator.textOf(root.get(Locator.className("pkce-step"))),
      Array.join(s.selection, " ")
    ])
  const press = (label: string) =>
    Effect.andThen(Effect.sync(() => Locator.fire(root.get(Locator.text(label, { exact: true })), "click", {})), settle)
  return [
    yield* record("load"),
    yield* Effect.andThen(press("Next"), record("Next")),
    yield* Effect.andThen(press("Next"), record("Next")),
    yield* Effect.andThen(test.key("ArrowDown"), Effect.andThen(settle, record("ArrowDown on the board"))),
    yield* Effect.andThen(press("Back"), record("Back"))
  ]
}).pipe(
  Effect.scoped,
  Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin))
)

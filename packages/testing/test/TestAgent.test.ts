/** `TestAgent`: an agent at a page's board. It looks, asks its verbs about what it saw, and proposes; the page answers. */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Board from "@effect-diagram/board/Board"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing"
import * as TestAgent from "@effect-diagram/testing/testing/agent"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Boxes, example, type Model } from "./boxes.ts"

const isEdited = Data.taggedEnum<Board.Event>().$is("Edited")

/** Font files, which no verb asks for unless it writes a picture: none here does. */
const noFonts = Layer.succeed(
  Text.Fonts,
  Text.Fonts.of({ table: () => Effect.die("a font's table"), inline: () => Effect.die("a font's file") })
)
/** What an agent's verbs are served with: its memory of what it read, a text measure, fonts and the type. */
const served = Agent.handlers.pipe(
  Layer.provideMerge(Layer.mergeAll(Agent.refs(), Testing.fixedText(), noFonts, Diagram.register([Boxes])))
)

/** An agent at a page with the example on its board. */
const page = (options?: Board.Options<Model>, agent?: { readonly name?: string }) =>
  Effect.gen(function*() {
    const session = yield* Testing.TestSession.make(Boxes)(example, { width: 640, animate: false, ...options })
    return { session, agent: yield* TestAgent.make(Boxes)(session, agent) }
  })
const LABEL = [{ op: "replace", path: "/nodes/a/label", value: "Ho" }] as const
const label = (model: Model) => model.nodes[0]?.label

describe("TestAgent", () => {
  it.effect("looks at the board's own model, by a ref its verbs take, and at its version", () =>
    Effect.gen(function*() {
      const { agent, session } = yield* page()
      const seen = yield* agent.look
      expect(seen.version).toBe(0)
      const found = yield* agent.verbs.check({ diagram: { ref: seen.ref } })
      expect(found.problems).toEqual([])
      yield* session.board.edit(LABEL)
      const again = yield* agent.look
      expect(again.version).toBe(1)
      expect(again.ref).not.toBe(seen.ref)
      const changes = yield* agent.verbs.diff({ before: { ref: seen.ref }, after: { ref: again.ref } })
      expect(changes.patch).toEqual([expect.objectContaining({ op: "replace", value: "Ho" })])
    }).pipe(Effect.provide(served)))

  it.effect("proposes a change under its name, and is told the version it made", () =>
    Effect.gen(function*() {
      const { agent, session } = yield* page()
      yield* agent.look
      expect(yield* agent.propose(LABEL)).toEqual({ ok: true, version: 1, problems: [] })
      expect(label((yield* session.state).model)).toBe("Ho")
      expect(Array.filter(yield* session.events, isEdited)).toMatchObject([
        { version: 1, patch: LABEL, by: "agent:test" }
      ])
    }).pipe(Effect.provide(served)))

  it.effect("is told why the page refuses, and that the board stays as it was", () =>
    Effect.gen(function*() {
      const accept = ({ by }: Board.Change<Model>) =>
        Effect.succeed(Board.acceptWhen(by !== "agent:planner", "not from you"))
      const { agent, session } = yield* page({ accept }, { name: "planner" })
      yield* session.board.edit([{ op: "replace", path: "/nodes/b/y", value: 31 }])
      yield* agent.look
      const answer = yield* agent.propose(LABEL)
      expect(answer).toMatchObject({
        ok: false,
        version: 1,
        problems: [{ message: "the page refused the change: not from you" }]
      })
      expect(label((yield* session.state).model)).toBe("Hi")
    }).pipe(Effect.provide(served)))

  it.effect("proposes against the version it last looked at, or the one it names", () =>
    Effect.gen(function*() {
      const { agent, session } = yield* page()
      const bases: Array<number | undefined> = []
      const { edit } = session.board
      const spied: Testing.TestSession.TestSession<Model> = {
        ...session,
        board: { ...session.board, edit: (patch, options) => (bases.push(options?.base), edit(patch, options)) }
      }
      const other = yield* TestAgent.make(Boxes)(spied)
      yield* other.propose(LABEL)
      yield* other.look
      yield* agent.propose([{ op: "replace", path: "/nodes/a/label", value: "He" }])
      yield* other.propose([{ op: "replace", path: "/nodes/b/y", value: 32 }])
      yield* other.propose([{ op: "replace", path: "/nodes/b/y", value: 33 }], 2)
      // Before it looked it had seen version 0; it looked at 1.
      expect(bases).toEqual([0, 1, 2])
    }).pipe(Effect.provide(served)))
})

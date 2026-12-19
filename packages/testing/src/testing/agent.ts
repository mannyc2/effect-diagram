/**
 * `TestAgent`: the agent verbs in memory (RpcTest), connected to a TestSession's board, for flows such as "the agent
 * proposes a move, the page refuses it". The agent reads the board's diagram as a ref any verb takes, and proposes a
 * patch as `agent:<name>` against the version it read: the patch lands through the page's `accept` like any edit,
 * and the answer says what the page did with it. Its own entry, `effect-diagram/testing/agent`: the testing barrel
 * does not load the verbs.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Agent from "@effect-diagram/agent/Agent"
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import type * as Rpc from "effect/rpc/Rpc"
import type * as RpcClient from "effect/rpc/RpcClient"
import * as RpcTest from "effect/rpc/RpcTest"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import { isTooLarge } from "../internal/testing/tags.ts"
import type { TestSession } from "./session.ts"

/** What the page did with a proposal. */
export interface Answer {
  /** Whether the page took it. */
  readonly ok: boolean
  /** The board's version after it: the new one, or the one it stays at. */
  readonly version: number
  /** Why the page did not take it: its refusal, or what was wrong with the patch. */
  readonly problems: ReadonlyArray<Problem.Problem>
}

/**
 * An agent at a page.
 * @stability unstable
 */
export interface TestAgent {
  /** The verbs in memory, against the types the layer serves. */
  readonly verbs: RpcClient.RpcClient<Agent.Verbs>
  /** The board's diagram as the agent reads it: a ref every verb takes, and the version it was read at. */
  readonly look: Effect.Effect<{ readonly ref: Agent.RefId; readonly version: number }>
  /** A patch made against `base` (by default the version last looked at), sent to the board as `agent:<name>`. */
  readonly propose: (patch: Patch.Patch, base?: number) => Effect.Effect<Answer>
}

/**
 * An agent connected to a session's board for the life of the scope, its verbs served by the handlers in context.
 * @stability unstable
 */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>) => {
  const encode = Schema.encodeEffect(diagram.schema)
  return (
    session: TestSession<M>,
    options?: { readonly name?: string | undefined }
  ): Effect.Effect<TestAgent, never, Scope.Scope | Agent.Refs | Rpc.ToHandler<Agent.Verbs>> =>
    Effect.gen(function*() {
      const verbs = yield* RpcTest.makeClient(Agent.Verbs)
      const refs = yield* Agent.Refs
      const by: `agent:${string}` = `agent:${options?.name ?? "test"}`
      let seen = 0
      return {
        verbs,
        look: Effect.gen(function*() {
          const s = yield* session.state
          seen = s.version
          // The board's model is valid, so it encodes.
          const model = yield* Effect.orDie(encode(s.model))
          return { ref: yield* refs.put({ type: diagram.name, model }), version: s.version }
        }),
        propose: (patch, base) =>
          Effect.gen(function*() {
            const r = yield* Effect.result(session.board.edit(patch, { base: base ?? seen, by }))
            yield* session.settle
            const { version } = yield* session.state
            const ok = Result.isSuccess(r)
            const reason = ok ? undefined : r.failure.reason
            const problems: ReadonlyArray<Problem.Problem> = !reason
              ? []
              : isTooLarge(reason)
              ? [Problem.make("too-large", "", `past the budget of ${reason.max} ${reason.limit}`)]
              : reason.problems
            return { ok, version, problems }
          })
      }
    })
}

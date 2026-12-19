/**
 * The view's message log (effect/ui's `MessageLog`, which the test host keeps), read as a test asserts on it: each
 * `update`, by its component and its message's tag, and each Command it started, by name.
 */
import * as Array from "effect/Array"
import * as Match from "effect/Match"
import * as Predicate from "effect/Predicate"
import type { MessageLog } from "effect/ui"
import type { TestHost } from "effect/ui/testing"

/** A page whose log is read: a mounted root. */
type Logged = Pick<TestHost.TestRoot<unknown, never, unknown>, "log">

/** How far a page's log reaches now: what `logged` reads from. */
export const mark = (page: Logged): number => page.log().length

/** An entry as `logged` reads it: an update by its component and its message's tag, a run by its Command; else none. */
const said = /*#__PURE__*/ Match.type<MessageLog.Entry>().pipe(
  Match.tag("Update", (entry): ReadonlyArray<string> => {
    const tag = Predicate.hasProperty(entry.message, "_tag") ? globalThis.String(entry.message._tag) : "?"
    return [`${entry.component.definition.name}: ${tag}`]
  }),
  Match.tag(
    "CommandStarted",
    (entry): ReadonlyArray<string> => [`${entry.component.definition.name} runs ${entry.name}`]
  ),
  Match.orElse((): ReadonlyArray<string> => [])
)

/** The page's log from entry `from` on: `Component: Message` for an update, `Component runs Command` for a run. */
export const logged = (page: Logged, from = 0): ReadonlyArray<string> =>
  Array.flatMap(page.log().slice(from), (entry) => said(entry))

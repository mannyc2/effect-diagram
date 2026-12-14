/**
 * The view's message log (effect/ui's `MessageLog`, which the test host keeps), read as a test asserts on it: each
 * `update`, by its component and its message's tag, and each Command it started, by name.
 */
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import type { TestHost } from "effect/ui/testing"

/** A page whose log is read: a mounted root. */
type Logged = Pick<TestHost.TestRoot<unknown, never, unknown>, "log">

/** How far a page's log reaches now: what `logged` reads from. */
export const mark = (page: Logged): number => page.log().length

/** The page's log from entry `from` on: `Component: Message` for an update, `Component runs Command` for a run. */
export const logged = (page: Logged, from = 0): ReadonlyArray<string> =>
  Array.flatMap(page.log().slice(from), (entry) => {
    if (entry._tag === "Update") {
      const tag = Predicate.hasProperty(entry.message, "_tag") ? globalThis.String(entry.message._tag) : "?"
      return [`${entry.component.definition.name}: ${tag}`]
    }
    return entry._tag === "CommandStarted" ? [`${entry.component.definition.name} runs ${entry.name}`] : []
  })

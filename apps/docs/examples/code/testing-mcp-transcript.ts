// An agent's transcript as a test. mcp-agent-fix's session was run once and every answer written down; replaying
// it makes the same calls against the verbs (the server's handlers, in memory) and compares answer by answer. When
// the server starts to answer differently, the test fails at the turn and the field that changed.
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { data } from "../../src/files.ts"
import { session } from "./mcp-agent-fix.ts"

const Recording = Schema.fromJsonString(Schema.Struct({ turns: Schema.Array(Schema.Unknown) }))
export const recorded = Schema.decodeSync(Recording)(data("mcp-agent-fix.session.json").text).turns

/** The session run again, now. */
export const replay = Effect.runPromise(session)

/** Every JSON pointer at which two answers differ. */
export const drift = (was: unknown, now: unknown, at = ""): ReadonlyArray<string> => {
  if (typeof was !== "object" || typeof now !== "object" || was === null || now === null) {
    return Object.is(was, now) ? [] : [at]
  }
  const keys = new Set([...Object.keys(was), ...Object.keys(now)])
  return [...keys].flatMap((k) =>
    drift((was as Record<string, unknown>)[k], (now as Record<string, unknown>)[k], `${at}/${k}`)
  )
}

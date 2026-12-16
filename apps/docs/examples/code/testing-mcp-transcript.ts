// An agent's transcript as a test. mcp-agent-fix's session was run once and every answer written down; replaying
// it makes the same calls against the verbs (the server's handlers, in memory) and compares answer by answer. When
// the server starts to answer differently, the test fails at the turn and the field that changed.
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import { dataJson } from "../../src/files.ts"
import { session } from "./mcp-agent-fix.ts"

export const recorded = dataJson("mcp-agent-fix.session.json", Schema.Struct({ turns: Schema.Array(Schema.Unknown) }))
  .value.turns

/** The session, to run again now. */
export const replay = session

/** Every JSON pointer at which two answers differ. */
export const drift = (was: unknown, now: unknown, at = ""): ReadonlyArray<string> => {
  if (typeof was !== "object" || typeof now !== "object" || was === null || now === null) {
    return Object.is(was, now) ? [] : [at]
  }
  const before = was as Record.ReadonlyRecord<string, unknown>
  const after = now as Record.ReadonlyRecord<string, unknown>
  const keys = new Set([...Record.keys(before), ...Record.keys(after)])
  return Array.flatMap([...keys], (k) => drift(before[k], after[k], `${at}/${k}`))
}

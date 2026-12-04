// A model check with an exact place in the text. Reading Mermaid keeps where each part came from, so a problem
// names the model's path (`/tasks/v24a/after/0`) and the span of text it was read from, for an editor to underline,
// and carries its fix: a JSON Patch that points the reference at the nearest id, if one is within a third of the
// name's length in edits. v24curent is five from v24c, so its fix unsets the reference instead: salvage's removal,
// which check --fix never writes.
import * as Mermaid from "effect-diagram/Mermaid"
import { mermaid } from "effect-diagram/types/gantt/mermaid"
import * as Result from "effect/Result"
import releases from "../check-gantt-missing-dependency.ts"

export const misspelt = releases.text.replace("after v24c,", "after v24curent,")

const read = Mermaid.read([mermaid])(misspelt)
export const problems = Result.isFailure(read) && read.failure.reason._tag !== "TooLarge"
  ? read.failure.reason.problems
  : []

/** The text a problem's span covers: what an editor underlines. */
export const underlined = (span: (typeof problems)[number]["span"]): string | undefined =>
  span === undefined ? undefined : misspelt.split("\n")[span.line - 1]?.slice(span.column - 1, span.endColumn - 1)

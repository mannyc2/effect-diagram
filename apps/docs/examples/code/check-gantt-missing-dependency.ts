// A model check with an exact place in the text. Reading Mermaid keeps where each part came from, so a problem
// names the model's path (`/tasks/v24a/after/0`) and the span of text it was read from, for an editor to underline,
// and offers its fix: a JSON Patch that points the reference at the nearest id, if one is within a third of the
// name's length in edits. v24curent is five from v24c, so it offers none rather than guess. The read goes on: the
// after that names no task is dropped, as salvage drops it, and the rest draws.
import * as Mermaid from "effect-diagram/Mermaid"
import { mermaid } from "effect-diagram/types/gantt/mermaid"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import releases from "../check-gantt-missing-dependency.ts"

export const misspelt = String.replace(releases.text, "after v24c,", "after v24curent,")

export const read = Mermaid.read([mermaid])(misspelt)
export const problems = Result.isSuccess(read) ? read.success.problems : []

/** The text a problem's span covers: what an editor underlines. */
export const underlined = (span: (typeof problems)[number]["span"]): string | undefined =>
  span === undefined ? undefined : Array.get(String.split(misspelt, "\n"), span.line - 1).pipe(
    Option.map(String.slice(span.column - 1, span.endColumn - 1)),
    Option.getOrUndefined
  )

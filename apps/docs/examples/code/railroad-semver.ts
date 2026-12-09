// Checking a railroad grammar before drawing: the SemVer 2.0.0 model has zero problems; repeating a rule id raises
// `duplicate-id` with a rename fix, and an unclosed group in Mermaid raises `syntax` with its exact span.
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Patch from "effect-diagram/Patch"
import { Railroad } from "effect-diagram/types/railroad"
import { mermaid } from "effect-diagram/types/railroad/mermaid"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import semver from "../railroad-semver.ts"

export const clean = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(semver.text))
export const cleanProblems = Diagram.problems(Railroad)(clean)

/** Repeating `version-core` raises `duplicate-id` and offers a JSON Patch that renames the later rule. */
export const duplicated = { ...clean, rules: [...clean.rules, ...clean.rules.slice(1, 2)] }
export const duplicateProblems = Diagram.problems(Railroad)(duplicated)
export const repaired = Patch.apply(Railroad)(duplicated, duplicateProblems[0]?.fix ?? [])

/** An unclosed parenthesis in Mermaid text fails reading with `syntax` at the exact line and column. */
export const unclosed = Mermaid.read([mermaid])(`${semver.text}\n  broken = ( major "." minor ;`)

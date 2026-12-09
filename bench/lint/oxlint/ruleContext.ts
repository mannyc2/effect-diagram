/**
 * The file a rule lints, as an Effect service: a rule's `create` and its handlers read the source and report through
 * it. Vendored from effect-oxlint 0.4.0 (MIT, LICENSE beside this file), the part the repo's rules use.
 */
import type { Context as OxlintContext, Diagnostic, SourceCode } from "@oxlint/plugins"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"

/** One file's lint: report a diagnostic, read the source. */
export class RuleContext extends Context.Service<RuleContext, {
  /** Reports a diagnostic on the file. */
  readonly report: (diagnostic: Diagnostic) => Effect.Effect<void>
  /** The file's source: its text, tokens, scopes and syntax tree. */
  readonly sourceCode: SourceCode
}>()("bench/lint/RuleContext") {}

/** The service over oxlint's context for one file. */
export const fromOxlint = (context: OxlintContext): RuleContext["Service"] =>
  RuleContext.of({
    report: (diagnostic) => Effect.sync(() => context.report(diagnostic)),
    sourceCode: context.sourceCode
  })

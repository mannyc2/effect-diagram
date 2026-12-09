/**
 * What a rule reads of the file's source, as Effects on `RuleContext`. Vendored from effect-oxlint 0.4.0 (MIT,
 * LICENSE beside this file), the part the repo's rules use.
 */
import type { ESTree, Scope, SourceCode, Token } from "@oxlint/plugins"
import * as Effect from "effect/Effect"
import { RuleContext } from "./ruleContext.ts"

const withSourceCode = <A>(read: (sourceCode: SourceCode) => A): Effect.Effect<A, never, RuleContext> =>
  Effect.map(Effect.service(RuleContext), (context) => read(context.sourceCode))

/** A node's source text. */
export const getNodeText = (node: ESTree.Node): Effect.Effect<string, never, RuleContext> =>
  withSourceCode((sourceCode) => sourceCode.getText(node))

/** A node's tokens, comments left out. */
export const getTokens = (node: ESTree.Node): Effect.Effect<ReadonlyArray<Token>, never, RuleContext> =>
  withSourceCode((sourceCode) => sourceCode.getTokens(node))

/** The innermost scope that holds a node. */
export const getScope = (node: ESTree.Node): Effect.Effect<Scope, never, RuleContext> =>
  withSourceCode((sourceCode) => sourceCode.getScope(node))

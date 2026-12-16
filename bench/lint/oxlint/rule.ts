/**
 * The rule builder: a rule's `create` is an Effect generator that returns its visitor. Vendored from effect-oxlint
 * 0.4.0 (MIT, LICENSE beside this file), the part the repo's rules use.
 */
import type { CreateRule, RuleMeta } from "@oxlint/plugins"
import * as Effect from "effect/Effect"
import { fromOxlint, RuleContext } from "./ruleContext.ts"
import type { EffectVisitor } from "./visitor.ts"
import { toOxlint } from "./visitor.ts"

/** A rule: its name (as the plugin lists it), its metadata, and what it builds for each file. */
export interface Config {
  readonly name: string
  readonly meta: RuleMeta
  /** Runs once a file, with the file's `RuleContext`; returns the visitor. */
  readonly create: () => Effect.gen.Return<EffectVisitor, never, RuleContext>
}

/**
 * oxlint's rule for `config`. The create generator runs once a file and each handler once a node its guard keeps
 * (`Visitor.on`), through `Effect.runSync`: the boundary between oxlint's synchronous plugin API and the rule's
 * Effects. A node the guard drops never starts a fiber.
 */
export const define = (config: Config): CreateRule => ({
  meta: config.meta,
  create: (context) => {
    const service = fromOxlint(context)
    const run = <A>(effect: Effect.Effect<A, never, RuleContext>): A =>
      Effect.runSync(Effect.provideService(effect, RuleContext, service))
    return toOxlint(run(Effect.gen(config.create)), run)
  }
})

/** A rule's metadata: what kind of finding it reports, what it checks, and its messages by id. */
export const meta = (options: {
  readonly type: "problem" | "suggestion" | "layout"
  readonly description: string
  readonly messages: Readonly<Record<string, string>>
}): RuleMeta => ({ type: options.type, docs: { description: options.description }, messages: options.messages })

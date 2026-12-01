/**
 * A rule selects parts and sets channels on them, while a named selection holds where it says one, and sets its
 * `else` where that doesn't. A plain record whose Schema is the value of its name, as a problem's is; `schemaOf`
 * gives one type's, its parts as literals. `resolve` runs the rules over a model's instances, each later one winning
 * per channel, and gives what each instance is set, by the stage that reads it, with no Schema. `PIN` is the look a
 * pin and a step give a picture, as rules, which `Paint.lit` runs.
 *
 * @since 0.1.0
 */
import { Function, Schema } from "effect"
import * as Channel from "./Channel.ts"
import type * as Part from "./Part.ts"
import * as Selector from "./Selector.ts"

export { type Held, resolve, type Resolved } from "../internal/model/Picks.ts"
export { PIN } from "../internal/model/Pin.ts"

/**
 * While which selection a rule holds: a selection's name, held while it picks a part, or a name with what an empty
 * selection means, every part or none.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const When = Schema.Union([
  Schema.String,
  Schema.Struct({
    selection: Schema.String,
    empty: Schema.optionalKey(Schema.Literals(["all", "none"]).annotate({ description: "What the rule takes an empty selection to hold for: every part or none" }))
  })
])

/**
 * The type of a rule's `when`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type When = typeof When.Type

const ruleOf = (select: Schema.Codec<Selector.Selector>) =>
  Schema.Struct({
    select,
    when: Schema.optionalKey(When),
    set: Channel.Channels,
    else: Schema.optionalKey(Channel.Channels.annotate({ description: "What the rule sets where its selection doesn't hold" }))
  })

/**
 * Any type's rule: what it selects, the channels it sets, and while which selection.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Rule = ruleOf(Selector.Selector)

/**
 * The type of a rule.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Rule = typeof Rule.Type

/**
 * A named selection: the parts it picks, and how far it reaches, to those alone or to the parts they join too.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Selection = Schema.Struct({ select: Selector.Selector, reach: Schema.optionalKey(Schema.Literals(["self", "joined"])) })

/**
 * The type of a named selection.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Selection = typeof Selection.Type

/**
 * Selections by name.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Selections = Schema.Record(Schema.String, Selection)

/**
 * The type of selections by name.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Selections = typeof Selections.Type

/**
 * One type's rule, its selector of that type's parts, so a misspelt part or channel fails to decode, under
 * `onExcessProperty: "error"`, with the names listed.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const schemaOf = (parts: Part.Parts): Schema.Codec<Rule> => ruleOf(Selector.schemaOf(parts))

/**
 * The rule that sets the channels on what the selector picks.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = (select: Selector.Selector, set: Channel.Channels): Rule => ({ select, set })

/**
 * The rule, held while the selection holds.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const when: {
  (when: When): (self: Rule) => Rule
  (self: Rule, when: When): Rule
} = /* @__PURE__ */ Function.dual(2, (self: Rule, when: When): Rule => ({ ...self, when }))

/**
 * The rule, setting these channels where its selection doesn't hold: its `else`, a word a function can't be named.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const orElse: {
  (set: Channel.Channels): (self: Rule) => Rule
  (self: Rule, set: Channel.Channels): Rule
} = /* @__PURE__ */ Function.dual(2, (self: Rule, set: Channel.Channels): Rule => ({ ...self, else: set }))

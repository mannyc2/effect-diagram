/**
 * What a selector picks, which part a mark falls in, and what the rules set on each part, with no Schema, so a board
 * that lights a picture loads none: `Selector`, `Part` and `Rule` give these by their own names, beside the Schemas
 * an agent's JSON decodes through.
 *
 * @since 0.1.0
 */
import { Predicate, Struct } from "effect"
import type * as Channel from "../../model/Channel.ts"
import type { Instance, Path } from "../../model/Part.ts"
import type { Rule, When } from "../../model/Rule.ts"
import type { Key, Range, Selector, Test } from "../../model/Selector.ts"

const always: Predicate.Predicate<Instance> = () => true
const never: Predicate.Predicate<Instance> = () => false

const isRange = (test: Key | ReadonlyArray<Key> | Range): test is Range => Predicate.isObject(test) && !Array.isArray(test)

/** One field's test: its value, any of some values, or a range. */
const fieldTest = (test: Key | ReadonlyArray<Key> | Range): Predicate.Predicate<unknown> => {
  if (isRange(test)) {
    const { lt, lte, gt, gte } = test
    return (value) =>
      typeof value === "number" && (lt === undefined || value < lt) && (lte === undefined || value <= lte) && (gt === undefined || value > gt) && (gte === undefined || value >= gte)
  }
  if (Array.isArray(test)) return (value) => test.some((key: Key) => key === value)
  return (value) => value === test
}

const isTest = (pick: unknown): pick is Test => Predicate.isObject(pick) && !Array.isArray(pick)

/** What one part's pick keeps of its instances. */
const pickTest = (pick: unknown): Predicate.Predicate<Instance> => {
  if (pick === true) return always
  if (typeof pick === "string" || typeof pick === "number") return (instance) => instance.key === String(pick)
  if (Array.isArray(pick)) {
    const keys = new Set(pick.map(String))
    return (instance) => keys.has(instance.key)
  }
  if (!isTest(pick)) return never
  const fields = Predicate.Struct(Object.fromEntries(Object.entries(pick).map(([field, test]) => [field, fieldTest(test)])))
  return Predicate.mapInput(fields, (instance: Instance) => instance.fields)
}

const isSelector = (value: unknown): value is Selector => typeof value === "string" || Array.isArray(value) || Predicate.isObject(value)

/**
 * The selector's meaning, as Predicate's algebra, compiled once: a list is `Predicate.some` of its selectors, a
 * record's parts are `some` of each part's pick, its `and` is `Predicate.every`, and its `not` is `and` with
 * `Predicate.not` of what that picks.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const toPredicate = (self: Selector): Predicate.Predicate<Instance> => {
  if (typeof self === "string") return (instance) => instance.part === self
  if (Array.isArray(self)) return Predicate.some(self.filter(isSelector).map(toPredicate))
  if (!Predicate.isObject(self)) return never
  const { not: without, and: also, ...parts } = self
  const named = Object.entries(parts).map(([part, pick]) => Predicate.and((instance: Instance) => instance.part === part, pickTest(pick)))
  const kept = named.length > 0 ? Predicate.some(named) : without !== undefined || also !== undefined ? always : never
  const both = Array.isArray(also) ? Predicate.and(kept, Predicate.every(also.filter(isSelector).map(toPredicate))) : kept
  return isSelector(without) ? Predicate.and(both, Predicate.not(toPredicate(without))) : both
}

const keyOf = (of: Path): string => of.join("\u001f")

/**
 * The instance a mark draws, given its `of`: the instance whose path is the longest start of it, the diagram where
 * no other's is, or undefined where the instances hold no diagram.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const find = (instances: ReadonlyArray<Instance>): ((of: Path) => Instance | undefined) => {
  const byPath = new Map(instances.map((instance) => [keyOf(instance.of), instance]))
  return (of) => {
    for (let length = of.length; length >= 0; length--) {
      const found = byPath.get(keyOf(of.slice(0, length)))
      if (found !== undefined) return found
    }
    return undefined
  }
}

/** The channels layout reads, then paint's, then motion's, as `Channel`'s three Schemas name them. */
export const LAYOUT = ["grow", "size", "shape", "words", "order", "hidden"] as const satisfies ReadonlyArray<keyof Channel.Layout>
export const PAINT = ["fill", "stroke", "width", "dash", "opacity", "ink"] as const satisfies ReadonlyArray<keyof Channel.Paint>
const MOTION = ["enter", "leave", "move"] as const satisfies ReadonlyArray<keyof Channel.Motion>

/** Whether a channel's name is one of these. */
export const isIn = (names: ReadonlyArray<string>, name: string): boolean => names.includes(name)

/**
 * The selections a page or a board holds now, by name, as what each holds of the instances: a pin, a step, a hover,
 * or one the page names. A rule's `when` names one.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Held = Readonly<Record<string, Predicate.Predicate<Instance>>>

/**
 * What the rules set on each instance, in the instances' order, by the stage that reads each channel: layout's,
 * paint's and motion's. `laysOut` names each selection a rule that sets a layout channel reads, so a change of one
 * lays the figure out again, and a change of any other repaints it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Resolved = Readonly<{
  instances: ReadonlyArray<Instance>
  layout: ReadonlyArray<Channel.Layout>
  paint: ReadonlyArray<Channel.Paint>
  motion: ReadonlyArray<Channel.Motion>
  laysOut: ReadonlySet<string>
}>

/**
 * Every rule in order over every instance it picks, each later one winning channel by channel. Where a rule has a
 * `when`, it sets its channels on an instance its selection holds and its `else` on one it doesn't, read instance by
 * instance; a selection that holds nothing, or that isn't held at all, holds every instance for `empty: "all"` and
 * none otherwise.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const resolve = (rules: ReadonlyArray<Rule>, instances: ReadonlyArray<Instance>, held: Held = {}): Resolved => {
  const channels: Array<Channel.Channels> = instances.map(() => ({}))
  const laysOut = new Set<string>()
  for (const rule of rules) {
    const picks = toPredicate(rule.select)
    const when: Exclude<When, string> | undefined = typeof rule.when === "string" ? { selection: rule.when } : rule.when
    const holds = when === undefined ? always : held[when.selection] ?? never
    // Where the selection holds nothing, whether the rule takes it to hold every instance.
    const all = when !== undefined && !instances.some(holds) ? when.empty === "all" : undefined
    if (when !== undefined && [rule.set, rule.else ?? {}].some((set) => Object.keys(set).some((name) => isIn(LAYOUT, name)))) laysOut.add(when.selection)
    instances.forEach((instance, at) => {
      const set = !picks(instance) ? undefined : (all ?? holds(instance)) ? rule.set : rule.else
      if (set !== undefined) channels[at] = { ...channels[at], ...set }
    })
  }
  return {
    instances,
    layout: channels.map((own) => Struct.pick(own, LAYOUT)),
    paint: channels.map((own) => Struct.pick(own, PAINT)),
    motion: channels.map((own) => Struct.pick(own, MOTION)),
    laysOut
  }
}

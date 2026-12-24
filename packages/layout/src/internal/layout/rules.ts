/**
 * What every reader of a layout rule shares: where its author wrote it, the form it is for, and the parts it names. A
 * rule put in other words (its parts by key, or the part of it one level holds) keeps its `pointer`, so whoever cannot
 * meet it names the author's rule without counting. Plain.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"

type Rule = Layout.Rule
type Asked = Layout.Asked

/** Where a model keeps its layout rules: the pointer of a rule a type makes from the author's data, no rule of theirs. */
export const RULES = "/layout/rules"

/** The pointer of a rule the library asks for itself: the composer says nothing about it. */
export const OWN = "/layout"

/** Where the layout rule at `index` sits in a model, for a problem about it or a fix that removes it. */
export const ruleAt = (index: number): string => `${RULES}/${index}`

/** Where a rule was written: where it says, else its place in the list it is read from. */
export const pointerOf = (rule: Asked, index: number): string => rule.pointer ?? (index < 0 ? RULES : ruleAt(index))

/** Whether a rule is for a form: any is, but a `Pin` that names another. */
export const isFor = (rule: Rule, form: string | undefined): boolean =>
  !P.isPin(rule) || !rule.form || rule.form === form

/** The rules asked in a form, each with where it was written; one that named the form is a rule like any other. */
export const asked = (rules: ReadonlyArray<Asked>, form?: string): ReadonlyArray<Asked> =>
  Array.flatMap(rules, (rule, i): ReadonlyArray<Asked> => {
    if (!isFor(rule, form)) return []
    const pointer = pointerOf(rule, i)
    if (!P.isPin(rule)) return [{ ...rule, pointer }]
    const { form: _, ...pin } = rule
    return [{ ...pin, pointer }]
  })

/** What a rule names, as targets: a port rule's lines, any other's parts and groups. */
const targetsIn = (rule: Rule): Layout.Targets =>
  "targets" in rule
    ? rule.targets
    : "lines" in rule
    ? rule.lines
    : "part" in rule
    ? [rule.part]
    : "group" in rule
    ? [rule.group]
    : [rule.from, rule.to]

/** How a reader takes targets: as the ids of its own parts. */
type Read = (targets: Layout.Targets) => ReadonlyArray<string>

/** Every part, group and line a rule names, as `read` takes them (default, the ids as written). */
export const namesOf = (rule: Rule, read: Read = P.targetIds): ReadonlyArray<string> => read(targetsIn(rule))

/** A rule with every name in it as `read` takes it: a place for one name gets the first, a list all of them. */
export const renamed = (rule: Asked, read: Read): Asked => {
  const one = (id: string) => read([id])[0] ?? id
  if (P.isPin(rule)) return { ...rule, part: one(rule.part) }
  if (P.isGap(rule)) return { ...rule, from: one(rule.from), to: one(rule.to) }
  if (P.isGroup(rule)) return { ...rule, group: one(rule.group) }
  return P.isPort(rule) ? { ...rule, lines: read(rule.lines) } : { ...rule, targets: read(rule.targets) }
}

/** A problem about the rule at `at`, with the fix that removes it unless it is none of the author's. */
export const refused = (code: Problem.Problem["code"], at: string, message: string): Problem.Problem =>
  at === RULES ? Problem.make(code, at, message) : Problem.removable(code, at, message)

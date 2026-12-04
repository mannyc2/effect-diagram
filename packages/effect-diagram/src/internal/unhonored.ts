/**
 * The layout rules of a type that places its parts itself (cynefin, ishikawa, packet, railroad, treemap, wardley), each
 * `unhonored`, the look rules of a type with no parts (info), and what look rules set that a type painting its parts
 * itself draws on no mark (venn). Apart from compose, which holds every engine, and from the order kit's painting: a
 * page of such a type loads none of them for this.
 */
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import { picks } from "./keys.ts"
import * as Looks from "./look.ts"

/** What a look rule sets that no mark takes: words are measured before, and no part takes a shape. */
export const UNDRAWN = ["size", "weight", "font", "shape", "head", "tail", "icon"] as const

/** Every rule `unhonored`, for a type that places its parts itself: none is dropped silently. */
export const honorsNone = (type: string, rules: ReadonlyArray<Layout.Rule> = []): Array<Problem.Problem> =>
  rules.map((r, i) => ({
    code: "unhonored",
    severity: "warning",
    at: `/layout/rules/${i}`,
    message: `a ${type} places its parts itself and honours no ${r._tag} rule`
  }))

/**
 * Every look rule for a type with no parts `unhonored`, since it sets nothing: a rule is for the type by its `type`, or
 * held in the look's rules for the type or in the model's own look (`own`), where it is said with a fix removing it.
 */
export const looksNone = (
  type: string,
  look: Look.Look,
  own: ReadonlyArray<Look.Rule> = []
): Array<Problem.Problem> => {
  const typed = look.types?.[type]?.rules ?? []
  return [...look.rules, ...typed].flatMap((r) => {
    const mine = own.includes(r) || typed.includes(r)
    if (r.when.state !== undefined || (r.when.type ?? (mine ? type : undefined)) !== type) return []
    const at = own.includes(r) ? `/look/rules/${own.indexOf(r)}` : ""
    const message = `a ${type} diagram has no parts, so a look rule for it sets nothing`
    return [{
      code: "unhonored",
      severity: "warning",
      at,
      message,
      ...(at === "" ? {} : { fix: [{ op: "remove", path: at }] })
    }]
  })
}

/**
 * For a type that paints its parts itself (venn), what a look rule that picks one of its parts (`keyed`: collection,
 * key, element) sets and no mark takes, each field `unhonored` at the rule in the model's own look (`own`), with a fix
 * that removes it: the report the order kit's `styled` gives with its painting.
 */
export const looksUndrawn = (
  type: string,
  look: Look.Look,
  keyed: ReadonlyArray<readonly [collection: string, key: string, element: unknown, ...rest: Array<unknown>]>,
  own: ReadonlyArray<Look.Rule> = []
): Array<Problem.Problem> =>
  Looks.rulesOf(look, type).flatMap((r) => {
    if (r.when.state !== undefined || !keyed.some(([c, k, e]) => picks(r.when, type, c, k, e))) return []
    const j = own.indexOf(r)
    return UNDRAWN.filter((f) => r.set[f] !== undefined).map((f) => {
      const at = j < 0 ? "" : `/look/rules/${j}/set/${f}`
      const message = `${type} does not draw a look rule's ${f}`
      return {
        code: "unhonored",
        severity: "warning",
        at,
        message,
        ...(j < 0 ? {} : { fix: [{ op: "remove", path: at }] })
      }
    })
  })

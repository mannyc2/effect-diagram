/**
 * The layout rules of a type that places its parts itself (cynefin, ishikawa, packet, railroad, treemap, wardley), each
 * `unhonored`, and the look rules of a type with no parts (info). Apart from compose, which holds every engine: a page
 * of such a type loads none of them for this.
 */
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"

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

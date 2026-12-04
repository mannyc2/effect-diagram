/**
 * The layout rules of a type that places its parts itself (cynefin, ishikawa, packet, railroad, treemap, wardley), each
 * `unhonored`. Apart from compose, which holds every engine: a page of such a type loads none of them for this.
 */
import type * as Layout from "../Layout.ts"
import type * as Problem from "../Problem.ts"

/** Every rule `unhonored`, for a type that places its parts itself: none is dropped silently. */
export const honorsNone = (type: string, rules: ReadonlyArray<Layout.Rule> = []): Array<Problem.Problem> =>
  rules.map((r, i) => ({
    code: "unhonored",
    severity: "warning",
    at: `/layout/rules/${i}`,
    message: `a ${type} places its parts itself and honours no ${r._tag} rule`
  }))
